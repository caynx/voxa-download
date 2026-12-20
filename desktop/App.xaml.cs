using System.Windows;

namespace Voxa;

public partial class App : System.Windows.Application
{
    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);
        Prefs.Load();
        var window = new MainWindow();
        MainWindow = window;
        window.Show();
    }
}
