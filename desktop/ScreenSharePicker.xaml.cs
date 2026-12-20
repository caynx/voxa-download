using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Linq;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Forms;

namespace Voxa;

public partial class ScreenSharePicker : Window
{
    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT { public int Left, Top, Right, Bottom; }

    public ScreenShareConfig? Result { get; private set; }

    private int _selectedTabIndex; // 0 = monitors, 1 = apps

    public ScreenSharePicker()
    {
        InitializeComponent();
        PickerTitle.Text = Loc.T("Ekran Paylaşımı", "Screen Share");
        PickerSubtitle.Text = Loc.T("Paylaşmak istediğin ekranı veya uygulamayı seç.", "Choose the screen or app to share.");
        MonitorLabel.Text = Loc.T("Ekranlar", "Monitors");
        AppLabel.Text = Loc.T("Çalışan uygulamalar", "Running apps");
        CancelBtn.Content = Loc.T("İptal", "Cancel");
        StartBtn.Content = Loc.T("Paylaşımı Başlat", "Start Sharing");

        TabCtrl.SelectionChanged += TabCtrl_SelectionChanged;
        LoadMonitors();
        LoadApps();
        _selectedTabIndex = 0;
    }

    private sealed class MonitorItem
    {
        public int Index { get; set; }
        public string Name { get; set; } = "";
        public string ResText { get; set; } = "";
        public List<string> Resolutions { get; set; } = new();
        public string SelectedResolution { get; set; } = "";
        public Rectangle Bounds { get; set; }
    }

    private sealed class AppItem
    {
        public IntPtr Handle { get; set; }
        public string Title { get; set; } = "";
        public string ResText { get; set; } = "";
        public Rectangle Bounds { get; set; }
    }

    private static IEnumerable<string> ResolutionsFor(Rectangle bounds)
    {
        var native = $"{bounds.Width} x {bounds.Height}";
        var list = new List<string> { native + "  (yerel)" };
        var downs = new[] { "1920 x 1080", "1280 x 720", "854 x 480" };
        foreach (var d in downs)
        {
            var parts = d.Split('x').Select(s => int.Parse(s.Trim())).ToArray();
            if (parts.Length == 2 && parts[0] < bounds.Width && parts[1] < bounds.Height)
                list.Add(d);
        }
        return list;
    }

    private static Rectangle ToBounds(IntPtr hwnd)
    {
        if (GetWindowRect(hwnd, out var rect))
            return new Rectangle(rect.Left, rect.Top, rect.Right - rect.Left, rect.Bottom - rect.Top);
        return Rectangle.Empty;
    }

    private void LoadMonitors()
    {
        MonitorList.Items.Clear();
        var screens = Screen.AllScreens;
        for (int i = 0; i < screens.Length; i++)
        {
            var s = screens[i];
            var item = new MonitorItem
            {
                Index = i,
                Name = i == 0 ? Loc.T("Birincil ekran", "Primary monitor") : $"Ekran {i + 1}",
                Bounds = s.Bounds,
                Resolutions = ResolutionsFor(s.Bounds).ToList(),
            };
            item.SelectedResolution = item.Resolutions.First();
            item.ResText = $"· {item.SelectedResolution}";
            MonitorList.Items.Add(item);
        }
        if (MonitorList.Items.Count > 0)
            MonitorList.SelectedIndex = 0;
    }

    private void LoadApps()
    {
        AppList.Items.Clear();
        try
        {
            foreach (var p in Process.GetProcesses())
            {
                try
                {
                    if (p.MainWindowHandle == IntPtr.Zero || string.IsNullOrWhiteSpace(p.MainWindowTitle)) continue;
                    var bounds = ToBounds(p.MainWindowHandle);
                    if (bounds.IsEmpty || bounds.Width <= 0 || bounds.Height <= 0) continue;
                    AppList.Items.Add(new AppItem
                    {
                        Handle = p.MainWindowHandle,
                        Title = p.MainWindowTitle,
                        Bounds = bounds,
                        ResText = $"· {bounds.Width} × {bounds.Height}",
                    });
                }
                catch { }
            }
        }
        catch { }
        if (AppList.Items.Count == 0)
        {
            AppList.Items.Add(new AppItem { Title = Loc.T("Uygulama bulunamadı", "No apps found"), ResText = "", Handle = IntPtr.Zero, Bounds = Rectangle.Empty });
        }
    }

    private void TabCtrl_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        _selectedTabIndex = TabCtrl.SelectedIndex;
    }

    private void RootBorder_MouseLeftButtonDown(object sender, System.Windows.Input.MouseButtonEventArgs e)
    {
        DragMove();
    }

    private void MonitorResCombo_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (sender is System.Windows.Controls.ComboBox cb && cb.SelectedItem is string res)
        {
            // Find the monitor item that owns this combo via DataContext
            if (cb.DataContext is MonitorItem item)
            {
                item.SelectedResolution = res;
                item.ResText = $"· {res}";
            }
        }
    }

    private void CancelBtn_Click(object sender, RoutedEventArgs e) => DialogResult = false;

    private void StartBtn_Click(object sender, RoutedEventArgs e)
    {
        ScreenShareConfig? config = null;

        if (_selectedTabIndex == 0)
        {
            if (MonitorList.SelectedItem is MonitorItem mi)
            {
                ParseResolution(mi.SelectedResolution, out var w, out var h);
                config = new ScreenShareConfig
                {
                    Kind = ShareKind.Monitor,
                    MonitorIndex = mi.Index,
                    Bounds = mi.Bounds,
                    Resolution = w > 0 && h > 0 ? new System.Drawing.Size(w, h) : System.Drawing.Size.Empty,
                    FrameRate = 30,
                };
            }
        }
        else
        {
            if (AppList.SelectedItem is AppItem ai && ai.Handle != IntPtr.Zero && !ai.Bounds.IsEmpty)
            {
                config = new ScreenShareConfig
                {
                    Kind = ShareKind.Window,
                    WindowHandle = ai.Handle,
                    Bounds = ai.Bounds,
                    Resolution = System.Drawing.Size.Empty,
                    FrameRate = 30,
                };
            }
        }

        if (config == null)
        {
            System.Windows.MessageBox.Show(this, Loc.T("Lütfen bir ekran veya uygulama seçin.", "Please select a screen or app."), Loc.T("Ekran Paylaşımı", "Screen Share"), System.Windows.MessageBoxButton.OK, System.Windows.MessageBoxImage.Warning);
            return;
        }

        Result = config;
        DialogResult = true;
    }

    private void ParseResolution(string s, out int w, out int h)
    {
        w = 0; h = 0;
        try
        {
            var digits = new string(s.Where(c => char.IsDigit(c) || c == ' ').ToArray());
            var parts = digits.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length >= 2) { w = int.Parse(parts[0]); h = int.Parse(parts[1]); }
        }
        catch { }
    }
}
