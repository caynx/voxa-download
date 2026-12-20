using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using NAudio.Wave;
using Microsoft.Win32;

namespace Voxa;

public partial class SettingsWindow : Window
{
    private static readonly string[] ProfileAccentColors =
    {
        "#ef4444", "#dc2626", "#f43f5e", "#f97316", "#8b5cf6", "#6d7cff", "#22c55e", "#38bdf8",
    };

    private readonly Action<User> _onUpdated;
    private readonly Action _onLanguageChanged;
    private readonly Action _onPrefsChanged;
    private User _me;
    private string _accent;
    private string? _avatarUrl;
    private string _activePane = "profile";
    private bool _busy;
    private bool _audioDevicesLoaded;

    public SettingsWindow(User me, Action<User> onUpdated, Action onLanguageChanged, Action onPrefsChanged)
    {
        _me = me;
        _onUpdated = onUpdated;
        _onLanguageChanged = onLanguageChanged;
        _onPrefsChanged = onPrefsChanged;
        _accent = string.IsNullOrWhiteSpace(me.Accent) ? "#ef4444" : me.Accent;
        _avatarUrl = me.AvatarUrl;
        InitializeComponent();
        ProfileDisplayName.Text = me.DisplayName;
        ProfileBio.Text = me.Bio;
        BuildAccentSwatches();
        UpdatePrefsControls();
        ApplyLanguage();
        RenderAvatarPreview();
        ShowPane("profile");
    }

    // ------------------------------------------------------------------
    // Language
    // ------------------------------------------------------------------

    private void ApplyLanguage()
    {
        Title = Loc.T("Ayarlar", "Settings");
        SettingsNavTitle.Text = Loc.T("AYARLAR", "SETTINGS");
        NavProfile.Content = Loc.T("Profil", "Profile");
        NavAppearance.Content = Loc.T("Görünüm & Dil", "Appearance & Lang");
        NavNotifications.Content = Loc.T("Bildirimler", "Notifications");
        NavApp.Content = Loc.T("Uygulama", "App");
        NavAudio.Content = Loc.T("Ses", "Audio");
        NavAbout.Content = Loc.T("Hakkında", "About");

        ProfileTitle.Text = Loc.T("Profil", "Profile");
        ProfileSubtitle.Text = Loc.T("Profilini buradan düzenle.", "Edit your profile here.");
        UploadBtn.Content = Loc.T("Fotoğraf Yükle", "Upload Photo");
        RemoveAvatarBtn.Content = Loc.T("Kaldır", "Remove");
        AvatarHint.Text = Loc.T("PNG, JPG, WEBP veya GIF yükle (en fazla 4 MB).", "Upload PNG, JPG, WEBP or GIF (max 4 MB).");
        DisplayNameLabel.Text = Loc.T("Görünen ad", "Display name");
        DisplayNameHint.Text = Loc.T("2-32 karakter. Arkadaşların ve sunucu üyeleri bu adı görür.", "2-32 characters. Friends and server members see this name.");
        BioLabel.Text = Loc.T("Durum mesajı", "Status message");
        BioHint.Text = Loc.T("İsteğe bağlı. Profilinde görünür.", "Optional. Shown on your profile.");
        AccentLabel.Text = Loc.T("Profil rengin", "Profile color");
        AccountLabel.Text = Loc.T("Kullanıcı adı", "Username");
        AccountHint.Text = Loc.T("Kullanıcı adı değiştirilemez. Arkadaşların seni bu adla ekler.", "Username cannot be changed. Friends add you with this username.");
        SaveProfileBtn.Content = Loc.T("Profili Kaydet", "Save Profile");

        AppearanceTitle.Text = Loc.T("Görünüm & Dil", "Appearance & Language");
        AppearanceSubtitle.Text = Loc.T("Uygulama dilini ve sohbet görünümünü seç. Değişiklikler hemen uygulanır.", "Choose the app language and chat appearance. Changes apply immediately.");
        LanguageLabel.Text = Loc.T("Dil", "Language");
        LanguageHint.Text = Loc.T("Uygulama arayüz dilini seç.", "Choose the app display language.");
        LangTrBtn.Content = "Türkçe (TR)";
        LangEnBtn.Content = "English (EN)";
        ChatSectionLabel.Text = Loc.T("Sohbet görünümü", "Chat appearance");
        CompactCheck.Content = Loc.T("Mesajları kompakt göster", "Compact message layout");
        TextSizeLabel.Text = Loc.T("Mesaj yazı boyutu", "Message text size");
        SizeSmallBtn.Content = Loc.T("Küçük", "Small");
        SizeNormalBtn.Content = Loc.T("Normal", "Normal");
        SizeLargeBtn.Content = Loc.T("Büyük", "Large");
        AppearanceNote.Text = Loc.T("Bu tercihler yalnızca bu cihazda saklanır.", "These preferences are stored only on this device.");

        NotificationsTitle.Text = Loc.T("Bildirimler", "Notifications");
        NotificationsSubtitle.Text = Loc.T("Yeni mesajlarda nasıl uyarılmak istediğini seç.", "Choose how you want to be notified about new messages.");
        DesktopSectionLabel.Text = Loc.T("Masaüstü bildirimleri", "Desktop notifications");
        NotifDesktopCheck.Content = Loc.T("Yeni mesajlarda masaüstü bildirimi göster", "Show desktop notifications for new messages");
        NotifDesktopNote.Text = Loc.T("Bildirimler yalnızca Voxa penceresi arka plandayken gösterilir.", "Notifications only appear while Voxa is in the background.");
        SoundSectionLabel.Text = Loc.T("Bildirim sesi", "Notification sound");
        NotifSoundCheck.Content = Loc.T("Yeni mesaj geldiğinde kısa bir ses çal", "Play a short sound on new messages");
        UiSoundsCheck.Content = Loc.T("Sesli kanal, susturma ve ekran paylaşımı sesleri", "Voice, mute and screen share sounds");
        TestSoundBtn.Content = Loc.T("Sesi dene", "Test sound");
        NotifNote.Text = Loc.T("Ses yalnızca başka birinden gelen yeni mesajlarda çalar.", "The sound only plays for messages from others.");

        AppTitle.Text = Loc.T("Uygulama", "App");
        AppSubtitle.Text = Loc.T("Bağlantı ve arka planda çalışma davranışı.", "Connection and background behavior.");
        ServerUrlLabel.Text = Loc.T("Sunucu adresi", "Server URL");
        ServerUrlHint.Text = Loc.T($"Boş bırakırsan Voxa sunucusuna bağlanır ({Prefs.DefaultServerUrl}). Değişiklikten sonra uygulamayı yeniden başlat.", $"Leave blank to connect to the Voxa server ({Prefs.DefaultServerUrl}). Restart the app after changing.");
        RestartBtn.Content = Loc.T("Uygulamayı yeniden başlat", "Restart app");
        BackgroundLabel.Text = Loc.T("Arka planda çalışma", "Run in background");
        KeepRunningCheck.Content = Loc.T("Kapatınca Voxa arka planda çalışsın ve görev çubuğundaki simgesinde kalsın", "Keep Voxa running in the system tray when closed");
        KeepRunningNote.Text = Loc.T("Açıkken pencereyi kapatsan bile Voxa çalışmaya devam eder. Görev çubuğundaki Voxa simgesine tıklayarak yeniden açabilir ya da sağ tıklayıp çıkabilirsin.", "When enabled, closing the window keeps Voxa running in the tray. Click the tray icon to reopen or right-click to quit.");
        MaintenanceLabel.Text = Loc.T("Bakım", "Maintenance");
        MaintenanceHint.Text = Loc.T("Görünüm ve bildirim tercihlerini varsayılan hâline döndür.", "Reset appearance and notification preferences to defaults.");
        ResetPrefsBtn.Content = Loc.T("Tercihleri sıfırla", "Reset preferences");

        AboutTagline.Text = Loc.T("Kendi topluluğun, kendi sesin.", "Your community, your voice.");
        AboutVersion.Text = Loc.T("Sürüm 1.0.0", "Version 1.0.0");

        AudioTitle.Text = Loc.T("Ses Ayarları", "Audio Settings");
        AudioSubtitle.Text = Loc.T("Mikrofon, hoparlör ve ses seviyesini seç.", "Choose microphone, speaker and volume.");
        AudioInputLabel.Text = Loc.T("Mikrofon (giriş)", "Microphone (input)");
        AudioInputHint.Text = Loc.T("Sesli kanalda konuşmak için kullanılan cihaz.", "Device used to speak in voice channels.");
        AudioOutputLabel.Text = Loc.T("Hoparlör (çıkış)", "Speaker (output)");
        AudioOutputHint.Text = Loc.T("Diğer kullanıcıların sesini duyacağın cihaz.", "Device used to hear other users.");
        AudioVolumeLabel.Text = Loc.T("Çıkış ses seviyesi", "Output volume");
        AudioVolumeHint.Text = Loc.T("Kanal üzerinden gelen sesin gücü.", "Volume of audio coming from the channel.");
        AboutInfoLabel.Text = Loc.T("Uygulama bilgileri", "App info");
        AboutServerLabel.Text = Loc.T("Sunucu", "Server");
        AboutConnectionLabel.Text = Loc.T("Bağlantı", "Connection");
        AboutPlatformLabel.Text = Loc.T("Platform", "Platform");
        CheckServerBtn.Content = Loc.T("Sunucuyu kontrol et", "Check server");
        ShortcutsLabel.Text = Loc.T("Klavye kısayolları", "Keyboard shortcuts");
        SendMsgLabel.Text = Loc.T("Mesajı gönder", "Send message");
        NewLineLabel.Text = Loc.T("Yeni satır", "New line");
        AboutFooter.Text = Loc.T("Voxa ile arkadaşlarınla mesajlaş, sesli ve görüntülü sohbet et, ekranını paylaş.", "Message friends, jump into voice and video calls, and share your screen with Voxa.");

        UpdateLanguageStyles();
        UpdatePrefsControls();
        RenderAboutInfo();
    }

    // ------------------------------------------------------------------
    // Panes
    // ------------------------------------------------------------------

    private void Nav_Click(object sender, RoutedEventArgs e)
    {
        if (sender is FrameworkElement fe && fe.Tag is string key) ShowPane(key);
    }

    private void ShowPane(string key)
    {
        _activePane = key;
        PaneProfile.Visibility = key == "profile" ? Visibility.Visible : Visibility.Collapsed;
        PaneAppearance.Visibility = key == "appearance" ? Visibility.Visible : Visibility.Collapsed;
        PaneNotifications.Visibility = key == "notifications" ? Visibility.Visible : Visibility.Collapsed;
        PaneApp.Visibility = key == "app" ? Visibility.Visible : Visibility.Collapsed;
        PaneAudio.Visibility = key == "audio" ? Visibility.Visible : Visibility.Collapsed;
        PaneAbout.Visibility = key == "about" ? Visibility.Visible : Visibility.Collapsed;

        if (key == "audio" && !_audioDevicesLoaded)
        {
            _audioDevicesLoaded = true;
            PopulateAudioDevices();
        }

        var active = (Style)FindResource("PrimaryButton");
        var idle = (Style)FindResource("GhostButton");
        NavProfile.Style = key == "profile" ? active : idle;
        NavAppearance.Style = key == "appearance" ? active : idle;
        NavNotifications.Style = key == "notifications" ? active : idle;
        NavApp.Style = key == "app" ? active : idle;
        NavAudio.Style = key == "audio" ? active : idle;
        NavAbout.Style = key == "about" ? active : idle;
        foreach (var nav in new[] { NavProfile, NavAppearance, NavNotifications, NavApp, NavAbout })
        {
            nav.HorizontalContentAlignment = HorizontalAlignment.Left;
            nav.Padding = new Thickness(10, 9, 10, 9);
            nav.FontSize = 13;
        }
    }

    // ------------------------------------------------------------------
    // Profile
    // ------------------------------------------------------------------

    private void BuildAccentSwatches()
    {
        ProfileAccents.Children.Clear();
        foreach (var color in ProfileAccentColors)
        {
            var selected = string.Equals(color, _accent, StringComparison.OrdinalIgnoreCase);
            var outer = new Border
            {
                Width = 32,
                Height = 32,
                CornerRadius = new CornerRadius(10),
                Margin = new Thickness(0, 0, 8, 8),
                Background = UiHelpers.Brush(color),
                BorderBrush = selected ? Brushes.White : UiHelpers.TransparentBrush,
                BorderThickness = new Thickness(2),
                Cursor = System.Windows.Input.Cursors.Hand,
                Tag = color,
                ToolTip = color,
            };
            if (selected)
            {
                outer.Child = new TextBlock
                {
                    Text = "✓",
                    Foreground = Brushes.White,
                    FontWeight = FontWeights.Bold,
                    FontSize = 13,
                    HorizontalAlignment = HorizontalAlignment.Center,
                    VerticalAlignment = VerticalAlignment.Center,
                };
            }
            outer.MouseLeftButtonDown += (_, _) =>
            {
                _accent = color;
                BuildAccentSwatches();
                RenderAvatarPreview();
            };
            ProfileAccents.Children.Add(outer);
        }
    }

    private void RenderAvatarPreview()
    {
        PreviewBorder.Background = UiHelpers.Brush(_accent);
        PreviewInitials.Text = UiHelpers.Initials(ProfileDisplayName.Text.Trim().Length > 0 ? ProfileDisplayName.Text : _me.DisplayName);
        PreviewName.Text = string.IsNullOrWhiteSpace(ProfileDisplayName.Text) ? _me.DisplayName : ProfileDisplayName.Text.Trim();
        PreviewHandle.Text = _me.Handle;
        var url = Api.MediaUrl(_avatarUrl);
        if (!string.IsNullOrEmpty(url))
        {
            var img = LoadImage(url);
            if (img != null)
            {
                PreviewImage.Source = img;
                PreviewImage.Visibility = Visibility.Visible;
                PreviewInitials.Visibility = Visibility.Collapsed;
                RemoveAvatarBtn.Visibility = Visibility.Visible;
                return;
            }
        }
        PreviewImage.Visibility = Visibility.Collapsed;
        PreviewInitials.Visibility = Visibility.Visible;
        RemoveAvatarBtn.Visibility = Visibility.Collapsed;
    }

    private static ImageSource? LoadImage(string url)
    {
        try
        {
            var bmp = new BitmapImage();
            bmp.BeginInit();
            bmp.UriSource = new Uri(url);
            bmp.CacheOption = BitmapCacheOption.OnLoad;
            bmp.CreateOptions = BitmapCreateOptions.IgnoreImageCache;
            bmp.EndInit();
            return bmp;
        }
        catch
        {
            return null;
        }
    }

    private async void UploadBtn_Click(object sender, RoutedEventArgs e)
    {
        if (_busy) return;
        var dialog = new OpenFileDialog
        {
            Filter = Loc.T("Görseller (*.png;*.jpg;*.jpeg;*.webp;*.gif)|*.png;*.jpg;*.jpeg;*.webp;*.gif", "Images (*.png;*.jpg;*.jpeg;*.webp;*.gif)|*.png;*.jpg;*.jpeg;*.webp;*.gif"),
            Multiselect = false,
        };
        if (dialog.ShowDialog(this) != true) return;
        var path = dialog.FileName;
        var ext = Path.GetExtension(path).ToLowerInvariant();
        var mime = ext switch
        {
            ".png" => "png",
            ".jpg" or ".jpeg" => "jpeg",
            ".webp" => "webp",
            ".gif" => "gif",
            _ => null,
        };
        if (mime == null)
        {
            ShowProfileStatus(Loc.T("Desteklenmeyen görsel formatı. PNG, JPG, WEBP veya GIF kullan.", "Unsupported image format. Use PNG, JPG, WEBP or GIF."), false);
            return;
        }
        try
        {
            var bytes = await File.ReadAllBytesAsync(path);
            if (bytes.Length > 4 * 1024 * 1024)
            {
                ShowProfileStatus(Loc.T("Görsel çok büyük. En fazla 4 MB olabilir.", "Image is too large. Maximum 4 MB."), false);
                return;
            }
            _busy = true;
            UploadBtn.IsEnabled = false;
            var dataUrl = $"data:image/{mime};base64,{Convert.ToBase64String(bytes)}";
            var response = await Api.PostAsync<UploadResponse>("/api/upload", new { dataUrl });
            _avatarUrl = response.Url;
            RenderAvatarPreview();
            ShowProfileStatus(Loc.T("Fotoğraf yüklendi. Kaydetmeyi unutma.", "Photo uploaded. Don't forget to save."), true);
        }
        catch (ApiException ex)
        {
            ShowProfileStatus(ex.Message, false);
        }
        catch
        {
            ShowProfileStatus(Loc.T("Fotoğraf yüklenemedi.", "Could not upload the photo."), false);
        }
        finally
        {
            _busy = false;
            UploadBtn.IsEnabled = true;
        }
    }

    private void RemoveAvatarBtn_Click(object sender, RoutedEventArgs e)
    {
        _avatarUrl = null;
        RenderAvatarPreview();
    }

    private async void SaveProfileBtn_Click(object sender, RoutedEventArgs e)
    {
        if (_busy) return;
        var displayName = ProfileDisplayName.Text.Trim();
        if (displayName.Length < 2)
        {
            ShowProfileStatus(Loc.T("Görünen ad en az 2 karakter olmalı.", "Display name must be at least 2 characters."), false);
            return;
        }
        _busy = true;
        SaveProfileBtn.IsEnabled = false;
        try
        {
            var response = await Api.PatchAsync<UserResponse>("/api/me", new
            {
                displayName,
                bio = ProfileBio.Text.Trim(),
                accent = _accent,
                avatarUrl = _avatarUrl,
            });
            _me = response.User;
            ProfileHandle.Text = _me.Handle;
            _onUpdated(_me);
            ShowProfileStatus(Loc.T("Profilin güncellendi.", "Profile updated."), true);
            RenderAvatarPreview();
        }
        catch (ApiException ex)
        {
            ShowProfileStatus(ex.Message, false);
        }
        finally
        {
            _busy = false;
            SaveProfileBtn.IsEnabled = true;
        }
    }

    private void ShowProfileStatus(string message, bool success)
    {
        ProfileStatus.Text = message;
        ProfileStatus.Foreground = success ? UiHelpers.Brush("#86EFAC") : UiHelpers.Brush("#F87171");
        ProfileStatus.Visibility = Visibility.Visible;
    }

    // ------------------------------------------------------------------
    // Appearance
    // ------------------------------------------------------------------

    private void LangTrBtn_Click(object sender, RoutedEventArgs e) => SetLanguage("tr");
    private void LangEnBtn_Click(object sender, RoutedEventArgs e) => SetLanguage("en");

    private void SetLanguage(string lang)
    {
        if (Prefs.Data.Lang == lang) return;
        Prefs.Data.Lang = lang;
        Prefs.Save();
        ApplyLanguage();
        _onLanguageChanged();
    }

    private void UpdateLanguageStyles()
    {
        LangTrBtn.Style = (Style)FindResource(Prefs.Data.Lang == "tr" ? "PrimaryButton" : "SecondaryButton");
        LangEnBtn.Style = (Style)FindResource(Prefs.Data.Lang == "en" ? "PrimaryButton" : "SecondaryButton");
    }

    private void UpdatePrefsControls()
    {
        CompactCheck.IsChecked = Prefs.Data.CompactMessages;
        NotifDesktopCheck.IsChecked = Prefs.Data.DesktopNotifications;
        NotifSoundCheck.IsChecked = Prefs.Data.NotificationSound;
        UiSoundsCheck.IsChecked = Prefs.Data.UiSounds;
        KeepRunningCheck.IsChecked = Prefs.Data.KeepRunning;
        ServerUrlBox.Text = Prefs.Data.ServerUrl;
        SizeSmallBtn.Style = (Style)FindResource(Prefs.Data.MessageTextSize == "small" ? "PrimaryButton" : "SecondaryButton");
        SizeNormalBtn.Style = (Style)FindResource(Prefs.Data.MessageTextSize == "normal" ? "PrimaryButton" : "SecondaryButton");
        SizeLargeBtn.Style = (Style)FindResource(Prefs.Data.MessageTextSize == "large" ? "PrimaryButton" : "SecondaryButton");
        UpdateLanguageStyles();
    }

    private void CompactCheck_Click(object sender, RoutedEventArgs e)
    {
        Prefs.Data.CompactMessages = CompactCheck.IsChecked == true;
        Prefs.Save();
        _onPrefsChanged();
    }

    private void SizeSmallBtn_Click(object sender, RoutedEventArgs e) => SetTextSize("small");
    private void SizeNormalBtn_Click(object sender, RoutedEventArgs e) => SetTextSize("normal");
    private void SizeLargeBtn_Click(object sender, RoutedEventArgs e) => SetTextSize("large");

    private void SetTextSize(string size)
    {
        Prefs.Data.MessageTextSize = size;
        Prefs.Save();
        UpdatePrefsControls();
        _onPrefsChanged();
    }

    // ------------------------------------------------------------------
    // Notifications
    // ------------------------------------------------------------------

    private void NotifDesktopCheck_Click(object sender, RoutedEventArgs e)
    {
        Prefs.Data.DesktopNotifications = NotifDesktopCheck.IsChecked == true;
        Prefs.Save();
    }

    private void NotifSoundCheck_Click(object sender, RoutedEventArgs e)
    {
        Prefs.Data.NotificationSound = NotifSoundCheck.IsChecked == true;
        Prefs.Save();
    }

    private void UiSoundsCheck_Click(object sender, RoutedEventArgs e)
    {
        Prefs.Data.UiSounds = UiSoundsCheck.IsChecked == true;
        Prefs.Save();
    }

    private void TestSoundBtn_Click(object sender, RoutedEventArgs e)
    {
        UiSounds.Play(UiSound.Notification, force: true);
    }

    // ------------------------------------------------------------------
    // App
    // ------------------------------------------------------------------

    private void KeepRunningCheck_Click(object sender, RoutedEventArgs e)
    {
        Prefs.Data.KeepRunning = KeepRunningCheck.IsChecked == true;
        Prefs.Save();
    }

    private async void RestartBtn_Click(object sender, RoutedEventArgs e)
    {
        Prefs.Data.ServerUrl = ServerUrlBox.Text.Trim();
        Prefs.Save();
        if (Owner is MainWindow main)
        {
            await main.RestartAsync();
        }
    }

    private void ResetPrefsBtn_Click(object sender, RoutedEventArgs e)
    {
        Prefs.Data.CompactMessages = false;
        Prefs.Data.MessageTextSize = "normal";
        Prefs.Data.NotificationSound = true;
        Prefs.Data.UiSounds = true;
        Prefs.Data.DesktopNotifications = true;
        Prefs.Data.VoiceInputDevice = -1;
        Prefs.Data.VoiceOutputDevice = -1;
        Prefs.Data.OutputVolume = 100;
        Prefs.Save();
        UpdatePrefsControls();
        _onPrefsChanged();
    }

    // ------------------------------------------------------------------
    // Audio
    // ------------------------------------------------------------------

    private sealed class AudioDeviceItem
    {
        public int Index { get; }
        public string Name { get; }
        public override string ToString() => Name;
        public AudioDeviceItem(int index, string name) { Index = index; Name = name; }
    }

    private void PopulateAudioDevices()
    {
        try
        {
            AudioInputCombo.Items.Clear();
            AudioOutputCombo.Items.Clear();

            try
            {
                for (int i = 0; i < WaveIn.DeviceCount; i++)
                {
                    try
                    {
                        var caps = WaveIn.GetCapabilities(i);
                        AudioInputCombo.Items.Add(new AudioDeviceItem(i, caps.ProductName));
                    }
                    catch { }
                }
            }
            catch { }
            AudioInputCombo.Items.Add(new AudioDeviceItem(-1, Loc.T("Varsayılan cihaz", "Default device")));
            AudioInputCombo.SelectedIndex = 0;

            try
            {
                for (int i = 0; i < WaveOut.DeviceCount; i++)
                {
                    try
                    {
                        var caps = WaveOut.GetCapabilities(i);
                        AudioOutputCombo.Items.Add(new AudioDeviceItem(i, caps.ProductName));
                    }
                    catch { }
                }
            }
            catch { }
            AudioOutputCombo.Items.Add(new AudioDeviceItem(-1, Loc.T("Varsayılan cihaz", "Default device")));
            AudioOutputCombo.SelectedIndex = 0;

            // Restore saved selections
            var savedIn = Prefs.Data.VoiceInputDevice;
            var savedOut = Prefs.Data.VoiceOutputDevice;
            foreach (AudioDeviceItem it in AudioInputCombo.Items)
            {
                if (it.Index == savedIn) { AudioInputCombo.SelectedItem = it; break; }
            }
            foreach (AudioDeviceItem it in AudioOutputCombo.Items)
            {
                if (it.Index == savedOut) { AudioOutputCombo.SelectedItem = it; break; }
            }

            AudioVolumeSlider.Value = Prefs.Data.OutputVolume;
            UpdateVolumeText();

            AudioInputCombo.SelectionChanged += AudioInputCombo_SelectionChanged;
            AudioOutputCombo.SelectionChanged += AudioOutputCombo_SelectionChanged;
            AudioVolumeSlider.ValueChanged += AudioVolumeSlider_ValueChanged;
        }
        catch
        {
            // If audio subsystem is unavailable, leave empty combos with default option
            try
            {
                AudioInputCombo.Items.Clear();
                AudioOutputCombo.Items.Clear();
                AudioInputCombo.Items.Add(new AudioDeviceItem(-1, Loc.T("Varsayılan cihaz", "Default device")));
                AudioOutputCombo.Items.Add(new AudioDeviceItem(-1, Loc.T("Varsayılan cihaz", "Default device")));
                AudioInputCombo.SelectedIndex = 0;
                AudioOutputCombo.SelectedIndex = 0;
                AudioVolumeSlider.Value = 100;
                UpdateVolumeText();
            }
            catch { }
        }
    }

    private void AudioInputCombo_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (AudioInputCombo.SelectedItem is AudioDeviceItem it)
        {
            Prefs.Data.VoiceInputDevice = it.Index;
            Prefs.Save();
        }
    }

    private void AudioOutputCombo_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (AudioOutputCombo.SelectedItem is AudioDeviceItem it)
        {
            Prefs.Data.VoiceOutputDevice = it.Index;
            Prefs.Save();
        }
    }

    private void AudioVolumeSlider_ValueChanged(object sender, RoutedPropertyChangedEventArgs<double> e)
    {
        Prefs.Data.OutputVolume = (int)AudioVolumeSlider.Value;
        Prefs.Save();
        UpdateVolumeText();
    }

    private void UpdateVolumeText()
    {
        AudioVolumeText.Text = $"{(int)AudioVolumeSlider.Value}%";
    }

    // ------------------------------------------------------------------
    // About
    // ------------------------------------------------------------------

    private void RenderAboutInfo()
    {
        AboutServerText.Text = Prefs.BaseUrl;
        AboutConnectionText.Text = System.Net.NetworkInformation.NetworkInterface.GetIsNetworkAvailable()
            ? Loc.T("Çevrimiçi", "Online")
            : Loc.T("Çevrimdışı", "Offline");
        AboutPlatformText.Text = Environment.OSVersion.VersionString;
    }

    private async void CheckServerBtn_Click(object sender, RoutedEventArgs e)
    {
        CheckServerBtn.IsEnabled = false;
        AboutServerStatus.Text = Loc.T("Kontrol ediliyor...", "Checking...");
        try
        {
            var response = await Api.GetAsync<SimpleOk>("/api/ping");
            AboutServerStatus.Text = Loc.T($"Sunucu çalışıyor: {Prefs.BaseUrl}", $"Server is running: {Prefs.BaseUrl}");
        }
        catch (ApiException)
        {
            AboutServerStatus.Text = Loc.T("Sunucuya ulaşılamadı. Adresi kontrol et.", "Could not reach the server. Check the URL.");
        }
        finally
        {
            CheckServerBtn.IsEnabled = true;
        }
    }
}
