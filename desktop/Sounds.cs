using System.IO;
using NAudio.Wave;

namespace Voxa;

public enum UiSound
{
    Join,
    Leave,
    Mute,
    Unmute,
    Deafen,
    Undeafen,
    ScreenStart,
    ScreenStop,
    Notification,
}

/// <summary>
/// Short synthesized UI sound effects (Discord-like chirps). No audio files needed.
/// </summary>
public static class UiSounds
{
    private const int Rate = 48000;
    private const double Volume = 0.22;
    private static readonly Dictionary<UiSound, byte[]> Cache = new();
    private static readonly object Gate = new();

    public static void Play(UiSound sound, bool force = false)
    {
        if (!force)
        {
            if (sound == UiSound.Notification)
            {
                if (!Prefs.Data.NotificationSound) return;
            }
            else if (!Prefs.Data.UiSounds)
            {
                return;
            }
        }

        try
        {
            byte[] pcm;
            lock (Gate)
            {
                if (!Cache.TryGetValue(sound, out pcm!))
                {
                    pcm = Synthesize(sound);
                    Cache[sound] = pcm;
                }
            }

            var stream = new MemoryStream(pcm, writable: false);
            var raw = new RawSourceWaveStream(stream, new WaveFormat(Rate, 16, 1));
            var output = new WaveOutEvent { DesiredLatency = 70, NumberOfBuffers = 2 };
            output.PlaybackStopped += (_, _) =>
            {
                try { output.Dispose(); } catch { }
                try { raw.Dispose(); } catch { }
            };
            output.Init(raw);
            output.Play();
        }
        catch
        {
            // audio output is optional
        }
    }

    private static byte[] Synthesize(UiSound sound)
    {
        // (start Hz, end Hz, milliseconds)
        (double, double, int)[] notes = sound switch
        {
            UiSound.Join => new[] { (523.25, 523.25, 70), (783.99, 783.99, 150) },
            UiSound.Leave => new[] { (783.99, 783.99, 70), (523.25, 523.25, 150) },
            UiSound.Mute => new[] { (440.0, 300.0, 110) },
            UiSound.Unmute => new[] { (300.0, 460.0, 110) },
            UiSound.Deafen => new[] { (360.0, 235.0, 130) },
            UiSound.Undeafen => new[] { (235.0, 360.0, 130) },
            UiSound.ScreenStart => new[] { (587.33, 587.33, 60), (880.0, 880.0, 140) },
            UiSound.ScreenStop => new[] { (880.0, 880.0, 60), (587.33, 587.33, 140) },
            UiSound.Notification => new[] { (880.0, 880.0, 80), (1318.51, 1318.51, 180) },
            _ => new[] { (660.0, 660.0, 100) },
        };

        int total = 0;
        foreach (var n in notes) total += Rate * n.Item3 / 1000;
        var samples = new short[total];
        int offset = 0;
        double phase = 0;
        foreach (var (from, to, ms) in notes)
        {
            int count = Rate * ms / 1000;
            double attack = 0.004 * Rate;
            double release = Math.Min(0.03 * Rate, count * 0.4);
            for (int i = 0; i < count; i++)
            {
                double t = count <= 1 ? 0 : (double)i / (count - 1);
                double freq = from + (to - from) * t;
                phase += 2 * Math.PI * freq / Rate;
                double env = 1.0;
                if (i < attack) env = i / attack;
                if (i > count - release) env = Math.Min(env, (count - 1 - i) / release);
                // gentle fade so notes end soft, like a UI chime
                env *= 0.55 + 0.45 * (1 - t);
                double value = Math.Sin(phase) + 0.18 * Math.Sin(phase * 2);
                samples[offset + i] = (short)(value * env * Volume * short.MaxValue);
            }
            offset += count;
        }

        var bytes = new byte[samples.Length * 2];
        Buffer.BlockCopy(samples, 0, bytes, 0, bytes.Length);
        return bytes;
    }
}
