using System.Windows;

namespace Voxa;

public partial class PromptWindow : Window
{
    public string? Result { get; private set; }

    public PromptWindow(string title, string label, string? initial, string? placeholder)
    {
        InitializeComponent();
        Title = title;
        LabelText.Text = label;
        ValueBox.Text = initial ?? "";
        ValueBox.ToolTip = placeholder;
        CancelBtn.Content = Loc.T("Vazgeç", "Cancel");
        OkBtn.Content = Loc.T("Tamam", "OK");
        Loaded += (_, _) =>
        {
            ValueBox.Focus();
            ValueBox.SelectAll();
        };
    }

    private void OkBtn_Click(object sender, RoutedEventArgs e)
    {
        var value = ValueBox.Text.Trim();
        if (string.IsNullOrEmpty(value))
        {
            ErrorText.Text = Loc.T("Bu alan boş olamaz.", "This field cannot be empty.");
            ErrorText.Visibility = Visibility.Visible;
            return;
        }
        Result = value;
        DialogResult = true;
    }

    private void CancelBtn_Click(object sender, RoutedEventArgs e)
    {
        DialogResult = false;
    }
}
