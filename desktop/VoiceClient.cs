using System.IO;
using System.Runtime.InteropServices;
using Concentus.Enums;
using Concentus.Structs;
using NAudio.Wave;
using OpenCvSharp;

namespace Voxa;

/// <summary>
/// What to share when starting screen sharing.
/// </summary>
public enum ShareKind { Monitor, Window }

public class ScreenShareConfig
{
    public ShareKind Kind { get; set; } = ShareKind.Monitor;
    public int MonitorIndex { get; set; }
    public IntPtr WindowHandle { get; set; }
    public System.Drawing.Rectangle Bounds { get; set; }
    public System.Drawing.Size Resolution { get; set; }
    public int FrameRate { get; set; } = 30;
}

/// <summary>
/// Native voice room media: microphone (Opus 48 kHz mono), camera and screen (JPEG frames).
/// All media goes through the realtime WebSocket as binary packets.
/// </summary>
public sealed class VoiceClient : IDisposable
{
    private const int SampleRate = 48000;
    private const int FrameSamples = 960; // 20 ms
    private const int FrameBytes = FrameSamples * 2;
    private const int Channels = 1;

    private readonly Realtime _rt;
    private readonly object _gate = new();
    private WaveInEvent? _waveIn;
    private WaveOutEvent? _waveOut;
    private BufferedWaveProvider? _buffer;
    private OpusEncoder? _encoder;
    private readonly Dictionary<int, OpusDecoder> _decoders = new();
    private readonly byte[] _accum = new byte[FrameBytes * 4];
    private int _accumCount;
    private readonly short[] _pcm = new short[FrameSamples];
    private readonly byte[] _encodeOut = new byte[512];
    private readonly short[] _decodePcm = new short[FrameSamples * 6];

    private VideoCapture? _camera;
    private Thread? _cameraThread;
    private volatile bool _cameraStop;
    private Thread? _screenThread;
    private volatile bool _screenStop;
    private ScreenShareConfig? _screenConfig;

    public int SelfUserId { get; set; }
    public int? ChannelId { get; private set; }
    public bool Muted { get; private set; }
    public bool Deafened { get; private set; }
    public bool CameraOn { get; private set; }
    public bool ScreenOn { get; private set; }

    public event Action<string>? Notice;
    /// <summary>(senderUserId, isCamera, jpeg bytes). Raised on a background thread.</summary>
    public event Action<int, bool, byte[]>? OnVideoFrame;

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT { public int Left, Top, Right, Bottom; }

    public VoiceClient(Realtime rt)
    {
        _rt = rt;
        _rt.OnBinary += OnBinary;
    }

    public void Join(int channelId)
    {
        lock (_gate)
        {
            if (ChannelId == channelId) return;
            StopAudioLocked();
            StopCameraLocked();
            StopScreenLocked();
            ChannelId = channelId;
            _accumCount = 0;
            _decoders.Clear();
            CameraOn = false;
            ScreenOn = false;
            StartAudioLocked();
        }
        _ = _rt.SendAsync(new { type = "voice:room:join", channelId, muted = Muted, deafened = Deafened });
        UiSounds.Play(UiSound.Join);
    }

    public void Leave(bool notifyServer = true)
    {
        int? old;
        lock (_gate)
        {
            old = ChannelId;
            ChannelId = null;
            StopAudioLocked();
            StopCameraLocked();
            StopScreenLocked();
            CameraOn = false;
            ScreenOn = false;
            _accumCount = 0;
        }
        if (old != null)
        {
            if (notifyServer) _ = _rt.SendAsync(new { type = "voice:room:leave" });
            UiSounds.Play(UiSound.Leave);
        }
    }

    public void SetMuted(bool muted)
    {
        if (muted == Muted) return;
        Muted = muted;
        UiSounds.Play(muted ? UiSound.Mute : UiSound.Unmute);
        SendState();
    }

    public void SetDeafened(bool deafened)
    {
        if (deafened == Deafened) return;
        Deafened = deafened;
        if (deafened)
        {
            try { _buffer?.ClearBuffer(); } catch { }
        }
        UiSounds.Play(deafened ? UiSound.Deafen : UiSound.Undeafen);
        SendState();
    }

    public bool SetCamera(bool on)
    {
        lock (_gate)
        {
            if (on == CameraOn) return true;
            StopCameraLocked();
            if (on)
            {
                if (ChannelId == null) return false;
                if (!StartCameraLocked())
                {
                    CameraOn = false;
                    return false;
                }
            }
            CameraOn = on;
        }
        SendState();
        return CameraOn == on;
    }

    public bool SetScreen(bool on, ScreenShareConfig? config = null)
    {
        lock (_gate)
        {
            if (on == ScreenOn) return true;
            StopScreenLocked();
            if (on)
            {
                if (ChannelId == null) return false;
                _screenConfig = config;
                StartScreenLocked();
            }
            else
            {
                _screenConfig = null;
            }
            ScreenOn = on;
        }
        UiSounds.Play(on ? UiSound.ScreenStart : UiSound.ScreenStop);
        SendState();
        return ScreenOn == on;
    }

    private void SendState()
    {
        if (ChannelId == null) return;
        _ = _rt.SendAsync(new { type = "voice:state", muted = Muted, deafened = Deafened, camera = CameraOn, screen = ScreenOn });
    }

    // ------------------------------------------------------------------
    // Audio
    // ------------------------------------------------------------------

    private void StartAudioLocked()
    {
        try
        {
            _encoder = new OpusEncoder(SampleRate, Channels, OpusApplication.OPUS_APPLICATION_VOIP)
            {
                Bitrate = 32000,
                UseVBR = true,
                Complexity = 5,
            };
        }
        catch
        {
            _encoder = null;
        }
        StartPlaybackLocked();
        StartCaptureLocked();
    }

    private void StartPlaybackLocked()
    {
        try
        {
            if (WaveOut.DeviceCount <= 0)
            {
                Notice?.Invoke(Loc.T("Hoparlör bulunamadı. Yalnızca mikrofonun gönderilir.", "No speaker found. Only your microphone is sent."));
                return;
            }
            var device = Prefs.Data.VoiceOutputDevice;
            if (device < 0 || device >= WaveOut.DeviceCount) device = -1;
            _buffer = new BufferedWaveProvider(new WaveFormat(SampleRate, 16, Channels))
            {
                BufferDuration = TimeSpan.FromMilliseconds(250),
                DiscardOnBufferOverflow = true,
                ReadFully = true,
            };
            _waveOut = new WaveOutEvent { DeviceNumber = device, DesiredLatency = 60, NumberOfBuffers = 2 };
            _waveOut.Init(_buffer);
            _waveOut.Volume = Prefs.Data.OutputVolume / 100f;
            _waveOut.Play();
        }
        catch (Exception ex)
        {
            _waveOut?.Dispose();
            _waveOut = null;
            _buffer = null;
            Notice?.Invoke(Loc.T("Ses çıkışı başlatılamadı: ", "Could not start audio output: ") + ex.Message);
        }
    }

    private void StartCaptureLocked()
    {
        try
        {
            if (WaveIn.DeviceCount <= 0)
            {
                Notice?.Invoke(Loc.T("Mikrofon bulunamadı. Yalnızca dinleyebilirsin.", "No microphone found. You can only listen."));
                return;
            }
            var device = Prefs.Data.VoiceInputDevice;
            if (device < 0 || device >= WaveIn.DeviceCount) device = -1;
            _waveIn = new WaveInEvent
            {
                DeviceNumber = device,
                WaveFormat = new WaveFormat(SampleRate, 16, Channels),
                BufferMilliseconds = 20,
                NumberOfBuffers = 4,
            };
            _waveIn.DataAvailable += OnMicData;
            _waveIn.StartRecording();
        }
        catch (Exception ex)
        {
            _waveIn?.Dispose();
            _waveIn = null;
            Notice?.Invoke(Loc.T("Mikrofon başlatılamadı: ", "Could not start microphone: ") + ex.Message);
        }
    }

    private void OnMicData(object? sender, WaveInEventArgs e)
    {
        if (ChannelId == null || Muted || Deafened) return;
        var count = e.BytesRecorded;
        if (count <= 0) return;
        if (_accumCount + count > _accum.Length) _accumCount = 0;
        Buffer.BlockCopy(e.Buffer, 0, _accum, _accumCount, count);
        _accumCount += count;

        while (_accumCount >= FrameBytes)
        {
            Buffer.BlockCopy(_accum, 0, _pcm, 0, FrameBytes);
            var remaining = _accumCount - FrameBytes;
            if (remaining > 0) Buffer.BlockCopy(_accum, FrameBytes, _accum, 0, remaining);
            _accumCount = remaining;

            byte[]? packet = null;
            lock (_gate)
            {
                if (_encoder == null || ChannelId == null || Muted || Deafened) continue;
                try
                {
                    var len = _encoder.Encode(_pcm, 0, FrameSamples, _encodeOut, 0, _encodeOut.Length);
                    if (len > 0)
                    {
                        packet = new byte[len + 1];
                        packet[0] = 0; // kind: audio
                        Buffer.BlockCopy(_encodeOut, 0, packet, 1, len);
                    }
                }
                catch
                {
                    // skip this frame
                }
            }
            if (packet != null)
            {
                _ = _rt.SendBinaryAsync(packet);
            }
        }
    }

    // ------------------------------------------------------------------
    // Camera & screen capture
    // ------------------------------------------------------------------

    private bool StartCameraLocked()
    {
        try
        {
            VideoCapture cap;
            try
            {
                cap = new VideoCapture(0, VideoCaptureAPIs.DSHOW);
            }
            catch
            {
                cap = new VideoCapture(0);
            }
            if (!cap.IsOpened())
            {
                try { cap.Dispose(); } catch { }
                try { cap = new VideoCapture(0); } catch { cap = null!; }
            }
            if (cap == null || !cap.IsOpened())
            {
                try { cap?.Dispose(); } catch { }
                Notice?.Invoke(Loc.T("Kamera bulunamadı veya açılamadı.", "No camera was found or it could not be opened."));
                return false;
            }
            _camera = cap;
            _cameraStop = false;
            _cameraThread = new Thread(CameraLoop) { IsBackground = true, Name = "VoxaCamera" };
            _cameraThread.Start();
            return true;
        }
        catch (Exception ex)
        {
            Notice?.Invoke(Loc.T("Kamera başlatılamadı: ", "Could not start the camera: ") + ex.Message);
            return false;
        }
    }

    private void CameraLoop()
    {
        var cap = _camera;
        if (cap == null) return;
        try
        {
            using var frame = new Mat();
            while (!_cameraStop)
            {
                try
                {
                    if (!cap.Read(frame) || frame.Empty())
                    {
                        Thread.Sleep(40);
                        continue;
                    }
                    // Keep the camera's native resolution and frame rate.
                    Cv2.ImEncode(".jpg", frame, out var jpeg, new ImageEncodingParam(ImwriteFlags.JpegQuality, 80));
                    if (jpeg is { Length: > 0 }) SendVideoPacket(1, jpeg);
                }
                catch
                {
                    // skip bad frame
                }
            }
        }
        catch
        {
            // camera stopped
        }
    }

    private void StopCameraLocked()
    {
        _cameraStop = true;
        var cap = _camera;
        _camera = null;
        _cameraThread = null;
        try { cap?.Dispose(); } catch { }
        CameraOn = false;
    }

    private void StartScreenLocked()
    {
        System.Drawing.Rectangle bounds;
        System.Drawing.Size resolution = System.Drawing.Size.Empty;
        int frameRate = 30;

        var cfg = _screenConfig;
        if (cfg != null)
        {
            frameRate = cfg.FrameRate > 0 ? cfg.FrameRate : 30;
            if (cfg.Kind == ShareKind.Window && cfg.WindowHandle != IntPtr.Zero)
            {
                if (GetWindowRect(cfg.WindowHandle, out var rect))
                {
                    bounds = new System.Drawing.Rectangle(rect.Left, rect.Top, rect.Right - rect.Left, rect.Bottom - rect.Top);
                }
                else
                {
                    Notice?.Invoke(Loc.T("Uygulama penceresi bulunamadı.", "Application window could not be found."));
                    return;
                }
            }
            else
            {
                var screens = System.Windows.Forms.Screen.AllScreens;
                var idx = cfg.MonitorIndex >= 0 && cfg.MonitorIndex < screens.Length ? cfg.MonitorIndex : 0;
                bounds = screens[idx].Bounds;
            }
            if (cfg.Resolution.Width > 0 && cfg.Resolution.Height > 0)
                resolution = cfg.Resolution;
        }
        else
        {
            var primary = System.Windows.Forms.Screen.PrimaryScreen;
            bounds = primary?.Bounds ?? new System.Drawing.Rectangle(0, 0, 1920, 1080);
        }

        if (bounds.Width <= 0 || bounds.Height <= 0)
        {
            Notice?.Invoke(Loc.T("Ekran yakalanamadı.", "The screen could not be captured."));
            return;
        }
        _screenStop = false;
        _screenThread = new Thread(() => ScreenLoop(bounds, resolution, frameRate)) { IsBackground = true, Name = "VoxaScreen" };
        _screenThread.Start();
    }

    private void ScreenLoop(System.Drawing.Rectangle bounds, System.Drawing.Size targetResolution, int frameRate)
    {
        try
        {
            var delayMs = frameRate > 0 ? 1000 / frameRate : 33;
            using var full = new System.Drawing.Bitmap(bounds.Width, bounds.Height, System.Drawing.Imaging.PixelFormat.Format24bppRgb);
            using var g = System.Drawing.Graphics.FromImage(full);
            var codec = System.Drawing.Imaging.ImageCodecInfo.GetImageEncoders()
                .First(c => c.FormatID == System.Drawing.Imaging.ImageFormat.Jpeg.Guid);
            var encParams = new System.Drawing.Imaging.EncoderParameters(1);
            encParams.Param[0] = new System.Drawing.Imaging.EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 70L);
            while (!_screenStop)
            {
                try
                {
                    g.CopyFromScreen(bounds.Left, bounds.Top, 0, 0, bounds.Size, System.Drawing.CopyPixelOperation.SourceCopy);
                    System.Drawing.Bitmap toSend = full;
                    if (!targetResolution.IsEmpty && (targetResolution.Width != bounds.Width || targetResolution.Height != bounds.Height))
                    {
                        toSend = new System.Drawing.Bitmap(full, targetResolution.Width, targetResolution.Height);
                    }
                    using var ms = new MemoryStream();
                    toSend.Save(ms, codec, encParams);
                    if (!targetResolution.IsEmpty && toSend != full) toSend.Dispose();
                    SendVideoPacket(2, ms.ToArray());
                }
                catch
                {
                    // skip bad frame
                }
                Thread.Sleep(delayMs);
            }
        }
        catch (Exception ex)
        {
            Notice?.Invoke(Loc.T("Ekran paylaşımı başlatılamadı: ", "Could not start screen sharing: ") + ex.Message);
        }
    }

    private void StopScreenLocked()
    {
        _screenStop = true;
        _screenThread = null;
        ScreenOn = false;
    }

    private void SendVideoPacket(int kind, byte[] jpeg)
    {
        if (ChannelId == null) return;
        var packet = new byte[jpeg.Length + 1];
        packet[0] = (byte)kind;
        Buffer.BlockCopy(jpeg, 0, packet, 1, jpeg.Length);
        _ = _rt.SendVideoAsync(packet);
        OnVideoFrame?.Invoke(SelfUserId, kind == 1, jpeg);
    }

    // ------------------------------------------------------------------
    // Incoming media
    // ------------------------------------------------------------------

    private void OnBinary(byte[] data)
    {
        if (data.Length <= 5) return;
        var senderId = BitConverter.ToInt32(data, 0);
        var kind = data[4];
        var payloadLength = data.Length - 5;
        if (payloadLength <= 0) return;

        if (kind == 1 || kind == 2)
        {
            var jpeg = new byte[payloadLength];
            Buffer.BlockCopy(data, 5, jpeg, 0, payloadLength);
            OnVideoFrame?.Invoke(senderId, kind == 1, jpeg);
            return;
        }
        if (kind != 0) return;
        if (ChannelId == null || Deafened) return;
        byte[]? pcmBytes = null;

        lock (_gate)
        {
            if (ChannelId == null || Deafened) return;
            if (!_decoders.TryGetValue(senderId, out var decoder))
            {
                try
                {
                    decoder = new OpusDecoder(SampleRate, Channels);
                }
                catch
                {
                    return;
                }
                _decoders[senderId] = decoder;
            }
            try
            {
                var payload = new byte[payloadLength];
                Buffer.BlockCopy(data, 5, payload, 0, payloadLength);
                var samples = decoder.Decode(payload, 0, payloadLength, _decodePcm, 0, FrameSamples, false);
                if (samples > 0)
                {
                    pcmBytes = new byte[samples * 2];
                    Buffer.BlockCopy(_decodePcm, 0, pcmBytes, 0, pcmBytes.Length);
                }
            }
            catch
            {
                // ignore corrupt packet
            }
        }

        if (pcmBytes == null) return;
        var buffer = _buffer;
        if (buffer == null) return;
        try
        {
            buffer.AddSamples(pcmBytes, 0, pcmBytes.Length);
        }
        catch
        {
            // ignore
        }
    }

    private void StopAudioLocked()
    {
        try
        {
            if (_waveIn != null)
            {
                _waveIn.DataAvailable -= OnMicData;
                _waveIn.StopRecording();
                _waveIn.Dispose();
            }
        }
        catch
        {
            // ignore
        }
        _waveIn = null;

        try
        {
            if (_waveOut != null)
            {
                _waveOut.Stop();
                _waveOut.Dispose();
            }
        }
        catch
        {
            // ignore
        }
        _waveOut = null;
        _buffer = null;
        _encoder = null;
        foreach (var decoder in _decoders.Values)
        {
            try { decoder.Dispose(); } catch { }
        }
        _decoders.Clear();
    }

    public void Dispose()
    {
        _rt.OnBinary -= OnBinary;
        lock (_gate)
        {
            ChannelId = null;
            StopAudioLocked();
            StopCameraLocked();
            StopScreenLocked();
        }
    }
}
