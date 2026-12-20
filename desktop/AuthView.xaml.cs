using System.Windows;
using System.Windows.Controls;

namespace Voxa;

public partial class AuthView : UserControl
{
    private readonly Action<AuthResponse> _onAuthenticated;
    private bool _registerMode;
    private bool _busy;

    public AuthView(Action<AuthResponse> onAuthenticated)
    {
        _onAuthenticated = onAuthenticated;
        InitializeComponent();
        UsernameBox.Text = Prefs.Data.LastUsername;
        LoginTab_Click(this, new RoutedEventArgs());
        ApplyLanguage();
    }

    private void ApplyLanguage()
    {
        SubText.Text = Loc.T("Kendi topluluğun, kendi sesin.", "Your community, your voice.");
        LoginTab.Content = Loc.T("Giriş Yap", "Sign In");
        RegisterTab.Content = Loc.T("Kayıt Ol", "Sign Up");
        UsernameLabel.Text = Loc.T("Kullanıcı adı", "Username");
        DisplayNameLabel.Text = Loc.T("Görünen ad", "Display name");
        PasswordLabel.Text = Loc.T("Şifre", "Password");
        UsernameBox.ToolTip = Loc.T("Küçük harf, rakam ve alt çizgi (3-20 karakter)", "Lowercase letters, digits and underscore (3-20 characters)");
        HintText.Text = Loc.T("Hesabın yoksa Kayıt Ol sekmesinden yeni hesap açabilirsin.", "If you don't have an account, use the Sign Up tab.");
        ErrorText.Visibility = Visibility.Collapsed;
        UpdateModeVisuals();
    }

    private void UpdateModeVisuals()
    {
        LoginTab.Style = (Style)FindResource(_registerMode ? "GhostButton" : "PrimaryButton");
        RegisterTab.Style = (Style)FindResource(_registerMode ? "PrimaryButton" : "GhostButton");
        LoginTab.Padding = new Thickness(8, 8, 8, 8);
        RegisterTab.Padding = new Thickness(8, 8, 8, 8);
        DisplayNamePanel.Visibility = _registerMode ? Visibility.Visible : Visibility.Collapsed;
        SubmitBtn.Content = _busy
            ? Loc.T("Lütfen bekle...", "Please wait...")
            : (_registerMode ? Loc.T("Hesap Oluştur", "Create Account") : Loc.T("Giriş Yap", "Sign In"));
    }

    private void TrBtn_Click(object sender, RoutedEventArgs e) => SetLang("tr");
    private void EnBtn_Click(object sender, RoutedEventArgs e) => SetLang("en");

    private void SetLang(string lang)
    {
        if (Prefs.Data.Lang == lang) return;
        Prefs.Data.Lang = lang;
        Prefs.Save();
        ApplyLanguage();
    }

    private void LoginTab_Click(object sender, RoutedEventArgs e)
    {
        _registerMode = false;
        ErrorText.Visibility = Visibility.Collapsed;
        SubmitBtn.IsEnabled = true;
        _busy = false;
        UpdateModeVisuals();
    }

    private void RegisterTab_Click(object sender, RoutedEventArgs e)
    {
        _registerMode = true;
        ErrorText.Visibility = Visibility.Collapsed;
        SubmitBtn.IsEnabled = true;
        _busy = false;
        UpdateModeVisuals();
    }

    private async void SubmitBtn_Click(object sender, RoutedEventArgs e)
    {
        if (_busy) return;
        ErrorText.Visibility = Visibility.Collapsed;
        var username = UsernameBox.Text.Trim();
        var password = PasswordBox.Password;
        if (string.IsNullOrEmpty(username) || string.IsNullOrEmpty(password))
        {
            ShowError(Loc.T("Kullanıcı adı ve şifre gerekli.", "Username and password are required."));
            return;
        }
        if (_registerMode)
        {
            var displayName = DisplayNameBox.Text.Trim();
            if (displayName.Length < 2)
            {
                ShowError(Loc.T("Görünen ad en az 2 karakter olmalı.", "Display name must be at least 2 characters."));
                return;
            }
            if (password.Length < 6)
            {
                ShowError(Loc.T("Şifre en az 6 karakter olmalı.", "Password must be at least 6 characters."));
                return;
            }
        }

        _busy = true;
        SubmitBtn.IsEnabled = false;
        UpdateModeVisuals();
        try
        {
            AuthResponse response;
            if (_registerMode)
            {
                response = await Api.PostAsync<AuthResponse>("/api/auth/register",
                    new { username, displayName = DisplayNameBox.Text.Trim(), password }, auth: false);
            }
            else
            {
                response = await Api.PostAsync<AuthResponse>("/api/auth/login", new { username, password }, auth: false);
            }
            _onAuthenticated(response);
        }
        catch (ApiException ex)
        {
            ShowError(ex.Message);
        }
        catch
        {
            ShowError(Loc.T("Bir şeyler ters gitti. Lütfen tekrar dene.", "Something went wrong. Please try again."));
        }
        finally
        {
            _busy = false;
            SubmitBtn.IsEnabled = true;
            UpdateModeVisuals();
        }
    }

    private void ShowError(string message)
    {
        ErrorText.Text = message;
        ErrorText.Visibility = Visibility.Visible;
    }
}
