using System.IO;
using System.Text.Json;

namespace Voxa;

public class PrefsData
{
    public string Token { get; set; } = "";
    public string LastUsername { get; set; } = "";
    public string Lang { get; set; } = "tr";
    public bool CompactMessages { get; set; } = false;
    public string MessageTextSize { get; set; } = "normal";
    public bool NotificationSound { get; set; } = true;
    public bool UiSounds { get; set; } = true;
    public bool DesktopNotifications { get; set; } = true;
    public bool KeepRunning { get; set; } = true;
    public string ServerUrl { get; set; } = "";
    public int VoiceInputDevice { get; set; } = -1;
    public int VoiceOutputDevice { get; set; } = -1;
    public int OutputVolume { get; set; } = 100;
}

public static class Prefs
{
    private static readonly string Dir = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Voxa");
    private static readonly string FilePath = Path.Combine(Dir, "native-settings.json");

    public static PrefsData Data { get; private set; } = new();

    public static void Load()
    {
        try
        {
            if (File.Exists(FilePath))
            {
                Data = JsonSerializer.Deserialize<PrefsData>(File.ReadAllText(FilePath)) ?? new PrefsData();
            }
        }
        catch
        {
            Data = new PrefsData();
        }
        if (Data.Lang != "en") Data.Lang = "tr";
    }

    public static void Save()
    {
        try
        {
            Directory.CreateDirectory(Dir);
            File.WriteAllText(FilePath, JsonSerializer.Serialize(Data, new JsonSerializerOptions { WriteIndented = true }));
        }
        catch
        {
            // ignore
        }
    }

    public const string DefaultServerUrl = "https://voxa-backend.fly.dev";

    public static string BaseUrl
    {
        get
        {
            var raw = (Data.ServerUrl ?? "").Trim().TrimEnd('/');
            if (raw.StartsWith("http://") || raw.StartsWith("https://")) return raw;
            return DefaultServerUrl;
        }
    }

    public static bool UsesLocalServer => BaseUrl == "http://127.0.0.1:3001";
}

public static class Loc
{
    public static string T(string tr, string en) => Prefs.Data.Lang == "en" ? en : tr;
}
