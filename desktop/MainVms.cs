using System.Windows;
using System.Windows.Media;

namespace Voxa;

public static class UiHelpers
{
    public static SolidColorBrush Brush(string? hex, Color? fallback = null)
    {
        try
        {
            if (!string.IsNullOrWhiteSpace(hex))
            {
                var c = (Color)ColorConverter.ConvertFromString(hex);
                var b = new SolidColorBrush(c);
                b.Freeze();
                return b;
            }
        }
        catch
        {
            // use fallback
        }
        var fb = new SolidColorBrush(fallback ?? Color.FromRgb(0xEF, 0x44, 0x44));
        fb.Freeze();
        return fb;
    }

    public static SolidColorBrush TransparentBrush { get; } = MakeTransparent();
    private static SolidColorBrush MakeTransparent()
    {
        var b = new SolidColorBrush(Colors.Transparent);
        b.Freeze();
        return b;
    }

    public static SolidColorBrush SelectedBrush { get; } = Brush("#33EF4444");
    public static SolidColorBrush AccentBrush { get; } = Brush("#EF4444");
    public static SolidColorBrush Panel3Brush { get; } = Brush("#24171D");
    public static SolidColorBrush TextBrush { get; } = Brush("#F7EEF1");
    public static SolidColorBrush LightAccentBrush { get; } = Brush("#FCA5A5");

    public static string Initials(string? name)
    {
        var parts = (name ?? "").Trim().Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length == 0) return "?";
        if (parts.Length == 1)
        {
            var one = parts[0];
            return one.Length >= 2 ? one[..2].ToUpperInvariant() : one.ToUpperInvariant();
        }
        return char.ToUpperInvariant(parts[0][0]).ToString() + char.ToUpperInvariant(parts[1][0]);
    }
}

public class ServerVm
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string Initials { get; set; } = "";
    public Brush AccentBrush { get; set; } = Brushes.Red;
    public string IconSource { get; set; } = "";
    public bool HasIcon { get; set; }
    public bool Selected { get; set; }
    public Brush Background { get; set; } = Brushes.Transparent;
    public Brush TitleBrush { get; set; } = Brushes.White;
    public string Tooltip { get; set; } = "";
}

public class DmVm
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string Initials { get; set; } = "";
    public Brush AccentBrush { get; set; } = Brushes.Red;
    public string AvatarSource { get; set; } = "";
    public bool HasAvatar { get; set; }
    public string Preview { get; set; } = "";
    public bool Online { get; set; }
    public Brush Background { get; set; } = Brushes.Transparent;
}

public class FriendVm
{
    public int UserId { get; set; }
    public string Name { get; set; } = "";
    public string Handle { get; set; } = "";
    public string Initials { get; set; } = "";
    public Brush AccentBrush { get; set; } = Brushes.Red;
    public string AvatarSource { get; set; } = "";
    public bool HasAvatar { get; set; }
    public bool Online { get; set; }
    public string StatusText { get; set; } = "";
    public string MessageLabel { get; set; } = "";
}

public class RequestVm
{
    public int RequestId { get; set; }
    public string Name { get; set; } = "";
    public string Handle { get; set; } = "";
    public string Initials { get; set; } = "";
    public Brush AccentBrush { get; set; } = Brushes.Red;
    public string AvatarSource { get; set; } = "";
    public bool HasAvatar { get; set; }
    public string AcceptLabel { get; set; } = "";
    public string DeclineLabel { get; set; } = "";
    public string CancelLabel { get; set; } = "";
}

public class ChannelVm
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public Brush Background { get; set; } = Brushes.Transparent;
    public Brush Foreground { get; set; } = Brushes.White;
    public bool Selected { get; set; }
    public bool IsVoice { get; set; }
    public string CountText { get; set; } = "";
    public List<VoiceMiniVm> Participants { get; set; } = new();
}

public class VoiceMiniVm
{
    public string Name { get; set; } = "";
    public string Initials { get; set; } = "";
    public Brush AccentBrush { get; set; } = Brushes.Red;
    public string AvatarSource { get; set; } = "";
    public bool HasAvatar { get; set; }
    public string StatusGlyph { get; set; } = "";
    public Brush StatusBrush { get; set; } = Brushes.Gray;
    public Brush RingBrush { get; set; } = Brushes.Transparent;
}

public class VoiceVideoVm : System.ComponentModel.INotifyPropertyChanged
{
    private System.Windows.Media.Imaging.BitmapImage? _image;
    public int UserId { get; set; }
    public string Name { get; set; } = "";
    public string KindText { get; set; } = "";
    public System.Windows.Media.Imaging.BitmapImage? Image
    {
        get => _image;
        set
        {
            if (ReferenceEquals(_image, value)) return;
            _image = value;
            PropertyChanged?.Invoke(this, new System.ComponentModel.PropertyChangedEventArgs(nameof(Image)));
        }
    }
    public bool IsScreen { get; set; }
    public event System.ComponentModel.PropertyChangedEventHandler? PropertyChanged;
}

public class VoiceParticipantVm
{
    public int UserId { get; set; }
    public string Name { get; set; } = "";
    public string Initials { get; set; } = "";
    public Brush AccentBrush { get; set; } = Brushes.Red;
    public string AvatarSource { get; set; } = "";
    public bool HasAvatar { get; set; }
    public bool Speaking { get; set; }
    public Brush SpeakingBrush { get; set; } = Brushes.Transparent;
    public string StatusText { get; set; } = "";
    public Brush StatusBrush { get; set; } = Brushes.Gray;
}

public class MemberVm
{
    public string Name { get; set; } = "";
    public string Initials { get; set; } = "";
    public Brush AccentBrush { get; set; } = Brushes.Red;
    public string AvatarSource { get; set; } = "";
    public bool HasAvatar { get; set; }
    public string RoleText { get; set; } = "";
    public bool RoleVis { get; set; }
    public double RowOpacity { get; set; } = 1;
}

public class MessageVm
{
    public int Id { get; set; }
    public int AuthorId { get; set; }
    public string AuthorName { get; set; } = "";
    public string Initials { get; set; } = "";
    public Brush AccentBrush { get; set; } = Brushes.Red;
    public Brush AuthorBrush { get; set; } = Brushes.White;
    public string AvatarSource { get; set; } = "";
    public bool HasAvatar { get; set; }
    public string TimeText { get; set; } = "";
    public string Content { get; set; } = "";
    public bool Edited { get; set; }
    public string EditedLabel { get; set; } = "";
    public double TextSize { get; set; } = 14;
    public Thickness Spacing { get; set; } = new(0, 10, 0, 4);
}

public class MessageResponse
{
    public Message Message { get; set; } = new();
}

public class JoinResponse
{
    public int ServerId { get; set; }
    public bool AlreadyMember { get; set; }
}
