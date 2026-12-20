using System.Diagnostics;
using System.IO;
using System.Net.Http;

namespace Voxa;

public static class ServerHost
{
    private static readonly HttpClient PingHttp = new() { Timeout = TimeSpan.FromMilliseconds(700) };
    private static readonly HttpClient ShutdownHttp = new() { Timeout = TimeSpan.FromSeconds(2) };
    private static Process? _serverProcess;

    public static string AppDir()
    {
        var baseDir = Path.GetDirectoryName(Environment.ProcessPath) ?? ".";
        return File.Exists(Path.Combine(baseDir, "VoxaServer.exe")) ? baseDir : AppContext.BaseDirectory;
    }

    public static async Task<bool> IsRunningAsync()
    {
        try
        {
            using var response = await PingHttp.GetAsync("http://127.0.0.1:3001/api/ping");
            if (!response.IsSuccessStatusCode) return false;
            var text = await response.Content.ReadAsStringAsync();
            return text.Contains("voxa", StringComparison.OrdinalIgnoreCase);
        }
        catch
        {
            return false;
        }
    }

    public static async Task<bool> EnsureAsync()
    {
        if (!Prefs.UsesLocalServer) return true;
        if (await IsRunningAsync()) return true;

        var dir = AppDir();
        var serverPath = Path.Combine(dir, "VoxaServer.exe");
        if (File.Exists(serverPath))
        {
            try
            {
                var psi = new ProcessStartInfo(serverPath)
                {
                    WorkingDirectory = Path.GetDirectoryName(serverPath) ?? dir,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                };
                psi.Environment["ORBIT_NO_WINDOW"] = "1";
                psi.Environment["VOXA_DESKTOP"] = "1";
                psi.Environment["PORT"] = "3001";
                _serverProcess = Process.Start(psi);
            }
            catch
            {
                // The caller shows an error screen when the ping below fails.
            }
        }

        for (var i = 0; i < 80; i++)
        {
            if (await IsRunningAsync()) return true;
            if (_serverProcess is { HasExited: true }) break;
            await Task.Delay(150);
        }
        return await IsRunningAsync();
    }

    public static async Task ShutdownAsync()
    {
        if (!Prefs.UsesLocalServer) return;
        try
        {
            using var content = new StringContent(string.Empty);
            await ShutdownHttp.PostAsync("http://127.0.0.1:3001/api/shutdown", content);
        }
        catch
        {
            // The server may already be stopped.
        }
        try
        {
            if (_serverProcess is { HasExited: false })
            {
                await Task.Delay(400);
                if (!_serverProcess.HasExited) _serverProcess.Kill(true);
            }
        }
        catch
        {
            // ignore
        }
    }
}
