using System.IO;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;

namespace Voxa;

public sealed class Realtime : IDisposable
{
    private ClientWebSocket? _socket;
    private CancellationTokenSource? _cts;
    private string _token = "";
    private readonly SemaphoreSlim _sendLock = new(1, 1);

    public event Action<JsonElement>? OnEvent;
    public event Action<byte[]>? OnBinary;
    public event Action<bool>? OnConnectionChanged;

    public async Task StartAsync(string token)
    {
        await StopAsync();
        _token = token;
        _cts = new CancellationTokenSource();
        var ct = _cts.Token;
        _ = Task.Run(() => RunAsync(ct), ct);
    }

    public async Task StopAsync()
    {
        try
        {
            _cts?.Cancel();
            if (_socket is { State: WebSocketState.Open })
            {
                await _socket.CloseAsync(WebSocketCloseStatus.NormalClosure, "bye", CancellationToken.None);
            }
        }
        catch
        {
            // ignore
        }
        try { _socket?.Dispose(); } catch { }
        _socket = null;
        _cts?.Dispose();
        _cts = null;
    }

    private async Task RunAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try
            {
                var socket = new ClientWebSocket();
                _socket = socket;
                var wsBase = Prefs.BaseUrl.StartsWith("https://")
                    ? "wss://" + Prefs.BaseUrl[8..]
                    : "ws://" + Prefs.BaseUrl[7..];
                var uri = new Uri(wsBase + "/ws?token=" + Uri.EscapeDataString(_token));
                await socket.ConnectAsync(uri, ct);
                OnConnectionChanged?.Invoke(true);

                var buffer = new byte[16 * 1024];
                using var ms = new MemoryStream();
                WebSocketMessageType? messageType = null;
                while (socket.State == WebSocketState.Open && !ct.IsCancellationRequested)
                {
                    var result = await socket.ReceiveAsync(buffer, ct);
                    if (result.MessageType == WebSocketMessageType.Close) break;
                    messageType ??= result.MessageType;
                    ms.Write(buffer, 0, result.Count);
                    if (!result.EndOfMessage) continue;
                    var payload = ms.ToArray();
                    ms.SetLength(0);
                    var kind = messageType;
                    messageType = null;

                    if (kind == WebSocketMessageType.Binary)
                    {
                        OnBinary?.Invoke(payload);
                        continue;
                    }

                    var text = Encoding.UTF8.GetString(payload);
                    try
                    {
                        using var doc = JsonDocument.Parse(text);
                        if (doc.RootElement.ValueKind == JsonValueKind.Object)
                        {
                            OnEvent?.Invoke(doc.RootElement.Clone());
                        }
                    }
                    catch
                    {
                        // ignore malformed event
                    }
                }
            }
            catch (OperationCanceledException)
            {
                break;
            }
            catch
            {
                // connection dropped
            }
            finally
            {
                if (_socket is { State: WebSocketState.Open } s)
                {
                    try { await s.CloseAsync(WebSocketCloseStatus.NormalClosure, "bye", CancellationToken.None); } catch { }
                }
                try { _socket?.Dispose(); } catch { }
                _socket = null;
            }

            if (ct.IsCancellationRequested) break;
            OnConnectionChanged?.Invoke(false);
            try { await Task.Delay(1500, ct); } catch { break; }
        }
    }

    public async Task SendAsync(object payload)
    {
        var socket = _socket;
        if (socket is not { State: WebSocketState.Open }) return;
        var data = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(payload));
        await _sendLock.WaitAsync();
        try
        {
            if (socket.State != WebSocketState.Open) return;
            await socket.SendAsync(data, WebSocketMessageType.Text, true, CancellationToken.None);
        }
        catch
        {
            // ignore
        }
        finally
        {
            _sendLock.Release();
        }
    }

    public async Task SendBinaryAsync(byte[] payload)
    {
        var socket = _socket;
        if (socket is not { State: WebSocketState.Open }) return;
        await _sendLock.WaitAsync();
        try
        {
            if (socket.State != WebSocketState.Open) return;
            await socket.SendAsync(payload, WebSocketMessageType.Binary, true, CancellationToken.None);
        }
        catch
        {
            // ignore
        }
        finally
        {
            _sendLock.Release();
        }
    }

    /// <summary>Video frame send: drops the frame instead of waiting if the socket is busy.</summary>
    public async Task SendVideoAsync(byte[] payload)
    {
        var socket = _socket;
        if (socket is not { State: WebSocketState.Open }) return;
        if (!await _sendLock.WaitAsync(0)) return;
        try
        {
            if (socket.State != WebSocketState.Open) return;
            await socket.SendAsync(payload, WebSocketMessageType.Binary, true, CancellationToken.None);
        }
        catch
        {
            // ignore
        }
        finally
        {
            _sendLock.Release();
        }
    }

    public void Dispose()
    {
        try { _cts?.Cancel(); } catch { }
        try { _socket?.Dispose(); } catch { }
        _sendLock.Dispose();
    }
}
