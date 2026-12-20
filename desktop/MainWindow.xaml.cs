using System.ComponentModel;
using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using Drawing = System.Drawing;
using WinForms = System.Windows.Forms;

namespace Voxa;

public partial class MainWindow : Window
{
    private readonly Realtime _realtime = new();
    private WinForms.NotifyIcon? _tray;
    private MainView? _mainView;
    private bool _exiting;
    private bool _closingInProgress;
    private bool _unauthorizedHooked;

    public MainWindow()
    {
        InitializeComponent();
        ApplyWindowIcon();
        Loaded += async (_, _) => await BootAsync();
        Closing += OnClosing;
        Closed += (_, _) => DisposeTray();
    }

    private void ApplyWindowIcon()
    {
        try
        {
            var iconPath = Path.Combine(ServerHost.AppDir(), "icon.ico");
            if (!File.Exists(iconPath)) iconPath = Path.Combine(AppContext.BaseDirectory, "icon.ico");
            Drawing.Icon? source = File.Exists(iconPath) ? new Drawing.Icon(iconPath, 64, 64) : null;
            if (source is null) return;
            var bitmap = System.Windows.Interop.Imaging.CreateBitmapSourceFromHIcon(
                source.Handle, Int32Rect.Empty,
                System.Windows.Media.Imaging.BitmapSizeOptions.FromEmptyOptions());
            bitmap.Freeze();
            Icon = bitmap;
            _windowIcon = source;
        }
        catch
        {
            // Windows falls back to the exe icon.
        }
    }

    private Drawing.Icon? _windowIcon;

    private void ShowLoading()
    {
        var panel = new StackPanel
        {
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center,
        };
        var logo = new Border
        {
            Width = 64,
            Height = 64,
            CornerRadius = new CornerRadius(18),
            Background = (Brush)FindResource("BrandGradient"),
            HorizontalAlignment = HorizontalAlignment.Center,
            Child = new TextBlock
            {
                Text = "V",
                FontSize = 34,
                FontWeight = FontWeights.Black,
                Foreground = Brushes.White,
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center,
            },
        };
        panel.Children.Add(logo);
        panel.Children.Add(new TextBlock
        {
            Text = Loc.T("Voxa başlatılıyor...", "Starting Voxa..."),
            Margin = new Thickness(0, 16, 0, 0),
            Foreground = (Brush)FindResource("MutedBrush"),
            HorizontalAlignment = HorizontalAlignment.Center,
        });
        Root.Content = new Grid { Background = (Brush)FindResource("BgBrush"), Children = { panel } };
    }

    private void ShowStartupError(string? detail = null)
    {
        var panel = new StackPanel
        {
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center,
            MaxWidth = 430,
        };
        panel.Children.Add(new TextBlock
        {
            Text = Loc.T("Voxa sunucusu başlatılamadı", "Could not start the Voxa server"),
            FontSize = 20,
            FontWeight = FontWeights.Bold,
            HorizontalAlignment = HorizontalAlignment.Center,
        });
        panel.Children.Add(new TextBlock
        {
            Text = detail ?? Loc.T(
                "Uygulamayı yeniden başlatmayı dene. Sorun devam ederse Voxa'yı yeniden yükle.",
                "Try restarting the app. If the problem continues, reinstall Voxa."),
            Foreground = (Brush)FindResource("MutedBrush"),
            TextWrapping = TextWrapping.Wrap,
            TextAlignment = TextAlignment.Center,
            Margin = new Thickness(0, 8, 0, 18),
        });
        var retry = new Button
        {
            Content = Loc.T("Tekrar Dene", "Try Again"),
            Style = (Style)FindResource("PrimaryButton"),
            HorizontalAlignment = HorizontalAlignment.Center,
        };
        retry.Click += async (_, _) => await BootAsync();
        panel.Children.Add(retry);
        Root.Content = new Grid { Background = (Brush)FindResource("BgBrush"), Children = { panel } };
    }

    private async Task BootAsync()
    {
        ShowLoading();
        var ok = await ServerHost.EnsureAsync();
        if (!ok)
        {
            ShowStartupError();
            return;
        }
        EnsureTray();

        if (!string.IsNullOrEmpty(Prefs.Data.Token))
        {
            try
            {
                var state = await Api.GetAsync<AppState>("/api/state");
                await ShowMainAsync(state);
                return;
            }
            catch (ApiException ex) when (ex.Status == 401)
            {
                Prefs.Data.Token = "";
                Prefs.Save();
            }
            catch
            {
                // Server unreachable: show the login screen.
            }
        }
        ShowAuth();
    }

    private void ShowAuth()
    {
        _mainView?.Detach();
        _mainView = null;
        Root.Content = new AuthView(OnAuthenticated);
    }

    public async Task RestartAsync()
    {
        var exe = Environment.ProcessPath;
        _exiting = true;
        DisposeTray();
        _mainView?.Detach();
        _realtime.Dispose();
        await ServerHost.ShutdownAsync();
        try
        {
            if (!string.IsNullOrEmpty(exe))
            {
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(exe) { UseShellExecute = true });
            }
        }
        catch
        {
            // ignore
        }
        System.Windows.Application.Current.Shutdown();
    }

    private async void OnAuthenticated(AuthResponse auth)
    {
        Prefs.Data.Token = auth.Token;
        Prefs.Data.LastUsername = auth.User.Username;
        Prefs.Save();
        try
        {
            var state = await Api.GetAsync<AppState>("/api/state");
            await ShowMainAsync(state);
        }
        catch (ApiException ex)
        {
            Prefs.Data.Token = "";
            Prefs.Save();
            ShowStartupError(ex.Message);
        }
    }

    private async Task ShowMainAsync(AppState state)
    {
        if (!_unauthorizedHooked)
        {
            _unauthorizedHooked = true;
            Api.OnUnauthorized += () => Dispatcher.BeginInvoke(new Action(async () =>
            {
                if (_mainView == null) return;
                await _realtime.StopAsync();
                Prefs.Data.Token = "";
                Prefs.Save();
                ShowAuth();
            }));
        }
        _mainView?.Detach();
        _mainView = new MainView(state, _realtime, OnLogout, OnUserUpdated, Notify);
        Root.Content = _mainView;
        await _realtime.StartAsync(Prefs.Data.Token);
    }

    private void OnUserUpdated(User user)
    {
        _mainView?.ApplyUserUpdate(user);
    }

    private async void OnLogout()
    {
        try
        {
            await Api.PostAsync<SimpleOk>("/api/auth/logout");
        }
        catch
        {
            // Signing out locally is still fine.
        }
        await _realtime.StopAsync();
        Prefs.Data.Token = "";
        Prefs.Save();
        ShowAuth();
    }

    private void Notify(string title, string body)
    {
        if (!IsActive && Prefs.Data.DesktopNotifications)
        {
            try
            {
                EnsureTray();
                _tray?.ShowBalloonTip(3000, title, body, WinForms.ToolTipIcon.None);
            }
            catch
            {
                // Notifications are optional.
            }
        }
    }

    private void EnsureTray()
    {
        if (_tray != null) return;
        var tray = new WinForms.NotifyIcon { Text = "Voxa" };
        try
        {
            var iconPath = Path.Combine(ServerHost.AppDir(), "icon.ico");
            if (!File.Exists(iconPath)) iconPath = Path.Combine(AppContext.BaseDirectory, "icon.ico");
            tray.Icon = File.Exists(iconPath) ? new Drawing.Icon(iconPath) : _windowIcon ?? Drawing.SystemIcons.Application;
        }
        catch
        {
            tray.Icon = Drawing.SystemIcons.Application;
        }

        var menu = new WinForms.ContextMenuStrip();
        var openItem = new WinForms.ToolStripMenuItem(Loc.T("Voxa'yı Aç", "Open Voxa"));
        openItem.Click += (_, _) => RestoreWindow();
        var exitItem = new WinForms.ToolStripMenuItem(Loc.T("Çıkış", "Quit"));
        exitItem.Click += async (_, _) => await ExitAsync();
        menu.Items.Add(openItem);
        menu.Items.Add(exitItem);
        tray.ContextMenuStrip = menu;
        tray.DoubleClick += (_, _) => RestoreWindow();
        tray.Visible = true;
        _tray = tray;
    }

    private void RestoreWindow()
    {
        Show();
        if (WindowState == WindowState.Minimized) WindowState = WindowState.Normal;
        Activate();
        Topmost = true;
        Topmost = false;
        Focus();
    }

    private async Task ExitAsync()
    {
        if (_exiting) return;
        _exiting = true;
        DisposeTray();
        _realtime.Dispose();
        await ServerHost.ShutdownAsync();
        Close();
        System.Windows.Application.Current.Shutdown();
    }

    private void DisposeTray()
    {
        if (_tray == null) return;
        try
        {
            _tray.Visible = false;
            _tray.Dispose();
        }
        catch
        {
            // ignore
        }
        _tray = null;
    }

    private async void OnClosing(object? sender, CancelEventArgs e)
    {
        if (_exiting) return;
        e.Cancel = true;
        if (_closingInProgress) return;
        _closingInProgress = true;
        if (Prefs.Data.KeepRunning)
        {
            Hide();
            EnsureTray();
            _closingInProgress = false;
            return;
        }
        await ExitAsync();
    }
}
