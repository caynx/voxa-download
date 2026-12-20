using System.Globalization;
using System.IO;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using System.Windows.Threading;

namespace Voxa;

public partial class MainView : UserControl
{
    private readonly Realtime _realtime;
    private readonly Action _onLogout;
    private readonly Action<User> _onUserUpdated;
    private readonly Action<string, string> _notify;
    private AppState _state;
    private User _me;
    private ServerDetail? _detail;
    private string _mode = "friends"; // friends | dm | server | empty
    private int? _selectedServerId;
    private int? _activeChannelId;
    private int? _activeDmId;
    private string _friendsTab = "all";
    private readonly HashSet<int> _online = new();
    private readonly List<Message> _rawMessages = new();
    private readonly System.Collections.ObjectModel.ObservableCollection<MessageVm> _messageVms = new();
    private bool _messageTargetIsDm;
    private int _messageTargetId;
    private int _loadSeq;
    private readonly DispatcherTimer _toastTimer = new() { Interval = TimeSpan.FromSeconds(3) };
    private readonly VoiceClient _voice;
    private readonly Dictionary<int, List<VoiceParticipant>> _voiceRooms = new();
    private readonly Dictionary<int, BitmapImage> _camFrames = new();
    private readonly Dictionary<int, BitmapImage> _screenFrames = new();
    private readonly Dictionary<int, byte[]> _camJpegs = new();
    private readonly Dictionary<int, byte[]> _screenJpegs = new();
    private readonly System.Collections.ObjectModel.ObservableCollection<VoiceVideoVm> _videoVms = new();
    private readonly Dictionary<(int UserId, bool IsCamera), VoiceVideoVm> _videoVmMap = new();
    private bool _zoomOpen;
    private int _zoomUserId;
    private bool _zoomIsCamera;
    private double _membersColWidth = 226;

    public MainView(AppState state, Realtime realtime, Action onLogout, Action<User> onUserUpdated, Action<string, string> notify)
    {
        _state = state;
        _me = state.User;
        _realtime = realtime;
        _onLogout = onLogout;
        _onUserUpdated = onUserUpdated;
        _notify = notify;
        InitializeComponent();
        _voice = new VoiceClient(realtime) { SelfUserId = _me.Id };
        _voice.Notice += message => Dispatcher.BeginInvoke(new Action(() => ShowToast(message, true)));
        _voice.OnVideoFrame += OnVoiceVideoFrame;
        MessageItems.ItemsSource = _messageVms;
        VoiceVideoItems.ItemsSource = _videoVms;
        SendBtn.IsEnabled = false;
        _toastTimer.Tick += (_, _) =>
        {
            _toastTimer.Stop();
            ToastBorder.Visibility = Visibility.Collapsed;
        };
        _realtime.OnEvent += OnRealtimeEvent;
        foreach (var f in state.Friends) if (f.Online) _online.Add(f.Id);
        foreach (var d in state.Dms) if (d.User.Online) _online.Add(d.User.Id);
        ApplyLanguage();
        ApplyPrefs();
        RebuildRail();
        UpdateMePanel();
        OpenFriends();
    }

    public void Detach()
    {
        _voice.OnVideoFrame -= OnVoiceVideoFrame;
        _voice.Leave();
        _voice.Dispose();
        _realtime.OnEvent -= OnRealtimeEvent;
        _toastTimer.Stop();
    }

    // ------------------------------------------------------------------
    // Language & prefs
    // ------------------------------------------------------------------

    public void ApplyLanguage()
    {
        HomeTitle.Text = Loc.T("Arkadaşların ve mesajların", "Your friends and messages");
        HomeSubtitle.Text = Loc.T("Kendi topluluğun, kendi sesin.", "Your community, your voice.");
        FriendsBtnText.Text = Loc.T("Arkadaşlar", "Friends");
        DmSectionLabel.Text = Loc.T("MESAJLAR", "DIRECT MESSAGES");
        CreateServerBtn.ToolTip = Loc.T("Sunucu oluştur", "Create server");
        JoinServerBtn.ToolTip = Loc.T("Davetle katıl", "Join with invite");
        TextChannelsLabel.Text = Loc.T("METİN KANALLARI", "TEXT CHANNELS");
        VoiceChannelsLabel.Text = Loc.T("SESLİ KANALLAR", "VOICE CHANNELS");
        VoiceNoteText.Text = Loc.T("Sesli kanala tıklayınca odaya katılırsın.", "Click a voice channel to join the room.");
        FriendsTitle.Text = Loc.T("Arkadaşlar", "Friends");
        TabAll.Content = Loc.T("Tümü", "All");
        TabOnline.Content = Loc.T("Çevrimiçi", "Online");
        TabPending.Content = Loc.T("Bekleyen", "Pending");
        TabAdd.Content = Loc.T("Ekle", "Add Friend");
        IncomingLabel.Text = Loc.T("GELEN İSTEKLER", "INCOMING REQUESTS");
        OutgoingLabel.Text = Loc.T("GÖNDERİLEN İSTEKLER", "OUTGOING REQUESTS");
        IncomingEmptyText.Text = Loc.T("Gelen istek yok.", "No incoming requests.");
        OutgoingEmptyText.Text = Loc.T("Gönderilen istek yok.", "No outgoing requests.");
        AddFriendHint.Text = Loc.T("Kullanıcı adıyla arkadaşlık isteği gönder. Örn: can", "Send a friend request with username. E.g. can");
        AddFriendBox.ToolTip = "kullanıcıadı";
        AddFriendBtn.Content = Loc.T("İstek Gönder", "Send Request");
        SendBtn.Content = Loc.T("Gönder", "Send");
        ComposerBox.ToolTip = Loc.T("Mesajını yaz... (Shift+Enter yeni satır)", "Type a message... (Shift+Enter for new line)");
        EmptyTitle.Text = Loc.T($"Hoş geldin, {_me.DisplayName}", $"Welcome, {_me.DisplayName}");
        EmptyBody.Text = Loc.T("Soldan bir sohbet seç veya arkadaşlarına göz at.", "Pick a conversation on the left or check your friends.");
        HomeTitle.Text = Loc.T("Arkadaşların ve mesajların", "Your friends and messages");
        HomeSubtitle.Text = Loc.T("Kendi topluluğun, kendi sesin.", "Your community, your voice.");
        ServersEmptyText.Text = Loc.T("Henüz sunucun yok. Oluştur veya davetle katıl.", "No servers yet. Create one or join with an invite.");
        RailHomeBtn.ToolTip = Loc.T("Ana Sayfa", "Home");
        ZoomHint.Text = Loc.T("Kapatmak için tıkla veya Esc", "Click or press Esc to close");
        UpdateVoiceControls();
        RebuildAll();
    }

    public void ApplyPrefs()
    {
        RebuildMessages();
    }

    public void ApplyUserUpdate(User user)
    {
        MergeUser(_me, user);
        _state.User = _me;
        MergeUserInState(user);
        if (_detail != null)
        {
            foreach (var m in _detail.Members) MergeUser(m.User, user);
        }
        RebuildAll();
        UpdateMePanel();
    }

    private static void MergeUser(User target, User source)
    {
        if (target.Id != source.Id) return;
        if (!string.IsNullOrEmpty(source.Username)) target.Username = source.Username;
        if (!string.IsNullOrEmpty(source.Tag)) target.Tag = source.Tag;
        if (!string.IsNullOrEmpty(source.Handle)) target.Handle = source.Handle;
        if (!string.IsNullOrEmpty(source.DisplayName)) target.DisplayName = source.DisplayName;
        if (source.Bio != null) target.Bio = source.Bio;
        if (!string.IsNullOrEmpty(source.Accent)) target.Accent = source.Accent;
        target.AvatarUrl = source.AvatarUrl;
        if (source.CreatedAt != 0) target.CreatedAt = source.CreatedAt;
    }

    private void MergeUserInState(User source)
    {
        foreach (var f in _state.Friends) MergeUser(f, source);
        foreach (var dm in _state.Dms) MergeUser(dm.User, source);
        foreach (var r in _state.Incoming) MergeUser(r.User, source);
        foreach (var r in _state.Outgoing) MergeUser(r.User, source);
    }

    // ------------------------------------------------------------------
    // Rebuild helpers
    // ------------------------------------------------------------------

    private void RebuildAll()
    {
        RebuildRail();
        RebuildSidebar();
        UpdateMePanel();
        if (_mode == "friends") RebuildFriends();
        else if (_mode == "dm") UpdateChatHeader();
        else if (_mode == "server") { UpdateChatHeader(); RebuildMembers(); }
        UpdateVoiceStage(false);
    }

    private void RebuildRail()
    {
        var list = new List<ServerVm>();
        foreach (var s in _state.Servers)
        {
            var selected = _selectedServerId == s.Id && _mode != "friends" && _mode != "dm";
            var icon = Api.MediaUrl(s.IconUrl);
            list.Add(new ServerVm
            {
                Id = s.Id,
                Name = s.Name,
                Initials = UiHelpers.Initials(s.Name),
                AccentBrush = UiHelpers.AccentBrush,
                Tooltip = s.Name,
                IconSource = icon,
                HasIcon = !string.IsNullOrEmpty(icon),
                Selected = selected,
                Background = selected ? UiHelpers.SelectedBrush : UiHelpers.TransparentBrush,
                TitleBrush = selected ? UiHelpers.TextBrush : UiHelpers.Brush("#D9C6CD"),
            });
        }
        ServerItems.ItemsSource = list;
        ServersEmptyText.Visibility = _state.Servers.Count == 0 ? Visibility.Visible : Visibility.Collapsed;
        RailHomeSelected.Visibility = _mode == "friends" || _mode == "dm" ? Visibility.Visible : Visibility.Collapsed;
    }

    private void RebuildSidebar()
    {
        var serverContext = _selectedServerId != null && _detail != null;
        ServerSidebar.Visibility = serverContext ? Visibility.Visible : Visibility.Collapsed;
        HomeSidebar.Visibility = serverContext ? Visibility.Collapsed : Visibility.Visible;
        if (serverContext)
        {
            ServerNameText.Text = _detail!.Name;
            ServerRoleText.Text = _detail.Role == "owner"
                ? Loc.T("Kurucu", "Owner")
                : _detail.Role == "admin"
                    ? Loc.T("Yönetici", "Admin")
                    : Loc.T($"{_detail.Members.Count} üye", $"{_detail.Members.Count} members");

            var textChannels = _detail.Channels.Where(c => c.Type == "text").OrderBy(c => c.Position).ToList();
            TextChannelItems.ItemsSource = textChannels.Select(c => new ChannelVm
            {
                Id = c.Id,
                Name = c.Name,
                Selected = _activeChannelId == c.Id && _mode == "server",
                Background = _activeChannelId == c.Id && _mode == "server" ? UiHelpers.SelectedBrush : UiHelpers.TransparentBrush,
                Foreground = _activeChannelId == c.Id && _mode == "server" ? UiHelpers.TextBrush : UiHelpers.Brush("#D9C6CD"),
            }).ToList();

            var voiceChannels = _detail.Channels.Where(c => c.Type == "voice").OrderBy(c => c.Position).ToList();
            VoiceChannelItems.ItemsSource = voiceChannels.Select(c =>
            {
                var inRoom = _voice.ChannelId == c.Id;
                var participants = _voiceRooms.TryGetValue(c.Id, out var roomList) ? roomList : new List<VoiceParticipant>();
                return new ChannelVm
                {
                    Id = c.Id,
                    Name = c.Name,
                    IsVoice = true,
                    Selected = inRoom,
                    Background = inRoom ? UiHelpers.SelectedBrush : UiHelpers.TransparentBrush,
                    Foreground = inRoom ? UiHelpers.TextBrush : UiHelpers.Brush("#BDA7B0"),
                    CountText = participants.Count > 0 ? participants.Count.ToString() : "",
                    Participants = participants.Select(MakeVoiceMini).ToList(),
                };
            }).ToList();
            return;
        }

        FriendsBtnBorder.Background = _mode == "friends" ? UiHelpers.SelectedBrush : UiHelpers.TransparentBrush;

        var dms = _state.Dms.OrderByDescending(d => d.LastMessage?.CreatedAt ?? d.CreatedAt).ToList();
        DmItems.ItemsSource = dms.Select(d =>
        {
            var selected = _mode == "dm" && _activeDmId == d.Id;
            var avatar = Api.MediaUrl(d.User.AvatarUrl);
            var preview = d.LastMessage == null
                ? Loc.T("Henüz mesaj yok", "No messages yet")
                : (d.LastMessage.AuthorId == _me.Id ? Loc.T("Sen: ", "You: ") : "") + d.LastMessage.Content;
            return new DmVm
            {
                Id = d.Id,
                Name = d.User.DisplayName,
                Initials = UiHelpers.Initials(d.User.DisplayName),
                AccentBrush = UiHelpers.Brush(d.User.Accent),
                AvatarSource = avatar,
                HasAvatar = !string.IsNullOrEmpty(avatar),
                Preview = preview,
                Online = _online.Contains(d.User.Id),
                Background = selected ? UiHelpers.SelectedBrush : UiHelpers.TransparentBrush,
            };
        }).ToList();
        DmEmptyText.Text = Loc.T("Henüz mesajın yok. Bir arkadaşına Mesaj de gönder.", "No messages yet. Pick a friend and press Message.");
        DmEmptyText.Visibility = _state.Dms.Count == 0 ? Visibility.Visible : Visibility.Collapsed;
    }

    private void UpdateMePanel()
    {
        MeName.Text = _me.DisplayName;
        MeHandle.Text = _me.Handle;
        MeInitials.Text = UiHelpers.Initials(_me.DisplayName);
        var avatar = Api.MediaUrl(_me.AvatarUrl);
        if (!string.IsNullOrEmpty(avatar))
        {
            var img = LoadImage(avatar);
            if (img != null)
            {
                MeAvatarImage.Source = img;
                MeAvatarImage.Visibility = Visibility.Visible;
                MeInitials.Visibility = Visibility.Collapsed;
                return;
            }
        }
        MeAvatarImage.Visibility = Visibility.Collapsed;
        MeInitials.Visibility = Visibility.Visible;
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

    private void RebuildFriends()
    {
        TabAll.Style = (Style)FindResource(_friendsTab == "all" ? "PrimaryButton" : "GhostButton");
        TabOnline.Style = (Style)FindResource(_friendsTab == "online" ? "PrimaryButton" : "GhostButton");
        TabPending.Style = (Style)FindResource(_friendsTab == "pending" ? "PrimaryButton" : "GhostButton");
        TabAdd.Style = (Style)FindResource(_friendsTab == "add" ? "PrimaryButton" : "GhostButton");

        FriendsListPanel.Visibility = _friendsTab is "all" or "online" ? Visibility.Visible : Visibility.Collapsed;
        PendingPanel.Visibility = _friendsTab == "pending" ? Visibility.Visible : Visibility.Collapsed;
        AddPanel.Visibility = _friendsTab == "add" ? Visibility.Visible : Visibility.Collapsed;

        if (_friendsTab is "all" or "online")
        {
            var friends = _state.Friends
                .Where(f => _friendsTab == "all" || _online.Contains(f.Id))
                .OrderByDescending(f => _online.Contains(f.Id))
                .ThenBy(f => f.DisplayName, StringComparer.Create(new CultureInfo("tr-TR"), true))
                .Select(f =>
                {
                    var online = _online.Contains(f.Id);
                    var avatar = Api.MediaUrl(f.AvatarUrl);
                    return new FriendVm
                    {
                        UserId = f.Id,
                        Name = f.DisplayName,
                        Handle = f.Handle,
                        Initials = UiHelpers.Initials(f.DisplayName),
                        AccentBrush = UiHelpers.Brush(f.Accent),
                        AvatarSource = avatar,
                        HasAvatar = !string.IsNullOrEmpty(avatar),
                        Online = online,
                        StatusText = online ? Loc.T("Çevrimiçi", "Online") : Loc.T("Çevrimdışı", "Offline"),
                        MessageLabel = Loc.T("Mesaj", "Message"),
                    };
                }).ToList();
            FriendItems.ItemsSource = friends;
            FriendsEmptyText.Visibility = friends.Count == 0 ? Visibility.Visible : Visibility.Collapsed;
            FriendsEmptyText.Text = _state.Friends.Count == 0
                ? Loc.T("Henüz arkadaşın yok. \"Ekle\" sekmesinden arkadaş ekleyebilirsin.", "No friends yet. Use the Add Friend tab to add some.")
                : Loc.T("Şu an çevrimiçi arkadaşın yok.", "No friends online right now.");
        }

        if (_friendsTab == "pending")
        {
            IncomingItems.ItemsSource = _state.Incoming.Select(r => MakeRequestVm(r, incoming: true)).ToList();
            IncomingEmptyText.Visibility = _state.Incoming.Count == 0 ? Visibility.Visible : Visibility.Collapsed;
            OutgoingItems.ItemsSource = _state.Outgoing.Select(r => MakeRequestVm(r, incoming: false)).ToList();
            OutgoingEmptyText.Visibility = _state.Outgoing.Count == 0 ? Visibility.Visible : Visibility.Collapsed;
        }
    }

    private static RequestVm MakeRequestVm(FriendRequest r, bool incoming)
    {
        var avatar = Api.MediaUrl(r.User.AvatarUrl);
        return new RequestVm
        {
            RequestId = r.Id,
            Name = r.User.DisplayName,
            Handle = r.User.Handle,
            Initials = UiHelpers.Initials(r.User.DisplayName),
            AccentBrush = UiHelpers.Brush(r.User.Accent),
            AvatarSource = avatar,
            HasAvatar = !string.IsNullOrEmpty(avatar),
            AcceptLabel = Loc.T("Kabul Et", "Accept"),
            DeclineLabel = Loc.T("Reddet", "Decline"),
            CancelLabel = Loc.T("İptal Et", "Cancel"),
        };
    }

    private void RebuildMembers()
    {
        if (_detail == null || _mode != "server")
        {
            SetMembersVisible(false);
            return;
        }
        SetMembersVisible(true);

        var online = _detail.Members.Where(m => _online.Contains(m.User.Id))
            .OrderBy(m => RoleRank(m.Role)).ThenBy(m => m.User.DisplayName, StringComparer.Create(new CultureInfo("tr-TR"), true)).ToList();
        var offline = _detail.Members.Where(m => !_online.Contains(m.User.Id))
            .OrderBy(m => RoleRank(m.Role)).ThenBy(m => m.User.DisplayName, StringComparer.Create(new CultureInfo("tr-TR"), true)).ToList();

        MembersOnlineLabel.Text = Loc.T($"ÇEVRİMİÇİ — {online.Count}", $"ONLINE — {online.Count}");
        MembersOfflineLabel.Text = Loc.T($"ÇEVRİMDIŞI — {offline.Count}", $"OFFLINE — {offline.Count}");
        OnlineMemberItems.ItemsSource = online.Select(m => MakeMemberVm(m, true)).ToList();
        OfflineMemberItems.ItemsSource = offline.Select(m => MakeMemberVm(m, false)).ToList();
        MembersOfflineLabel.Visibility = offline.Count == 0 ? Visibility.Collapsed : Visibility.Visible;
    }

    private void SetMembersVisible(bool visible)
    {
        if (visible)
        {
            var curWidth = MembersCol.Width.Value;
            if (curWidth >= 140) _membersColWidth = curWidth;
            MembersCol.MinWidth = 150;
            MembersCol.MaxWidth = 360;
            MembersCol.Width = new GridLength(Math.Clamp(_membersColWidth, 150, 360));
            MembersPanel.Visibility = Visibility.Visible;
            MembersSplitter.Visibility = Visibility.Visible;
        }
        else
        {
            if (MembersCol.Width.Value >= 1) _membersColWidth = MembersCol.Width.Value;
            MembersCol.MinWidth = 0;
            MembersCol.Width = new GridLength(0);
            MembersPanel.Visibility = Visibility.Collapsed;
            MembersSplitter.Visibility = Visibility.Collapsed;
        }
    }

    private static int RoleRank(string role) => role == "owner" ? 0 : role == "admin" ? 1 : 2;

    private static MemberVm MakeMemberVm(ServerMember m, bool online)
    {
        var avatar = Api.MediaUrl(m.User.AvatarUrl);
        var roleText = m.Role == "owner" ? Loc.T("Kurucu", "Owner") : m.Role == "admin" ? Loc.T("Yönetici", "Admin") : "";
        return new MemberVm
        {
            Name = m.User.DisplayName,
            Initials = UiHelpers.Initials(m.User.DisplayName),
            AccentBrush = UiHelpers.Brush(m.User.Accent),
            AvatarSource = avatar,
            HasAvatar = !string.IsNullOrEmpty(avatar),
            RoleText = roleText,
            RoleVis = roleText.Length > 0,
            RowOpacity = online ? 1 : 0.5,
        };
    }

    private void RebuildMessages()
    {
        _messageVms.Clear();
        foreach (var m in _rawMessages) _messageVms.Add(MakeMessageVm(m));
    }

    private MessageVm MakeMessageVm(Message m)
    {
        var isOwn = m.Author.Id == _me.Id;
        var avatar = Api.MediaUrl(m.Author.AvatarUrl);
        var sizeKey = Prefs.Data.MessageTextSize;
        var fontSize = sizeKey == "small" ? 12.5 : sizeKey == "large" ? 16.5 : 14;
        var spacing = Prefs.Data.CompactMessages ? 4 : 10;
        return new MessageVm
        {
            Id = m.Id,
            AuthorId = m.Author.Id,
            AuthorName = m.Author.DisplayName,
            Initials = UiHelpers.Initials(m.Author.DisplayName),
            AccentBrush = UiHelpers.Brush(m.Author.Accent),
            AuthorBrush = isOwn ? UiHelpers.LightAccentBrush : UiHelpers.TextBrush,
            AvatarSource = avatar,
            HasAvatar = !string.IsNullOrEmpty(avatar),
            TimeText = FormatTime(m.CreatedAt),
            Content = m.Content,
            Edited = m.EditedAt != null,
            EditedLabel = Loc.T("(düzenlendi)", "(edited)"),
            TextSize = fontSize,
            Spacing = new Thickness(0, spacing, 0, 4),
        };
    }

    private static string FormatTime(long ms)
    {
        try
        {
            var local = DateTimeOffset.FromUnixTimeMilliseconds(ms).ToLocalTime();
            var now = DateTimeOffset.Now;
            return local.Date == now.Date
                ? local.ToString("HH:mm", new CultureInfo("tr-TR"))
                : local.ToString("dd.MM HH:mm", new CultureInfo("tr-TR"));
        }
        catch
        {
            return "";
        }
    }

    private void ScrollToBottom()
    {
        Dispatcher.BeginInvoke(DispatcherPriority.Background, new Action(() =>
        {
            try { MessagesScroll.ScrollToEnd(); } catch { }
        }));
    }

    // ------------------------------------------------------------------
    // Navigation
    // ------------------------------------------------------------------

    private void ShowMainPanel(UIElement panel)
    {
        EmptyPanel.Visibility = panel == EmptyPanel ? Visibility.Visible : Visibility.Collapsed;
        FriendsPanel.Visibility = panel == FriendsPanel ? Visibility.Visible : Visibility.Collapsed;
        ChatPanel.Visibility = panel == ChatPanel ? Visibility.Visible : Visibility.Collapsed;
    }

    private void OpenFriends()
    {
        _mode = "friends";
        _selectedServerId = null;
        _detail = null;
        _activeDmId = null;
        _activeChannelId = null;
        SetMembersVisible(false);
        ShowMainPanel(FriendsPanel);
        RebuildRail();
        RebuildSidebar();
        RebuildFriends();
    }

    private void OpenDmAsync(int dmId)
    {
        _ = OpenDmCoreAsync(dmId);
    }

    private async Task OpenDmCoreAsync(int dmId)
    {
        _mode = "dm";
        _activeDmId = dmId;
        _selectedServerId = null;
        _detail = null;
        _activeChannelId = null;
        SetMembersVisible(false);
        ShowMainPanel(ChatPanel);
        RebuildRail();
        RebuildSidebar();
        UpdateChatHeader();
        await LoadMessagesAsync(true, dmId);
        ComposerBox.Focus();
    }

    private async Task<bool> LoadDetailAsync(int serverId)
    {
        try
        {
            _detail = await Api.GetAsync<ServerDetail>($"/api/servers/{serverId}");
            foreach (var m in _detail.Members)
            {
                if (m.User.Online) _online.Add(m.User.Id);
            }
            return true;
        }
        catch (ApiException ex)
        {
            ShowToast(ex.Message, true);
            return false;
        }
    }

    private void OpenServerAsync(int serverId)
    {
        _ = OpenServerCoreAsync(serverId);
    }

    private async Task OpenServerCoreAsync(int serverId)
    {
        _mode = "server";
        _selectedServerId = serverId;
        _activeDmId = null;
        _activeChannelId = null;
        _detail = null;
        _rawMessages.Clear();
        _messageVms.Clear();
        RebuildSidebar();
        var ok = await LoadDetailAsync(serverId);
        if (!ok || _mode != "server" || _selectedServerId != serverId)
        {
            if (_mode == "server" && _selectedServerId == serverId) OpenFriends();
            return;
        }
        RebuildRail();
        RebuildSidebar();
        UpdateMePanel();

        var textChannels = _detail!.Channels.Where(c => c.Type == "text").OrderBy(c => c.Position).ToList();
        var channel = textChannels.FirstOrDefault();
        if (channel == null)
        {
            _mode = "empty";
            ShowMainPanel(EmptyPanel);
            SetMembersVisible(false);
            return;
        }
        _activeChannelId = channel.Id;
        ShowMainPanel(ChatPanel);
        UpdateChatHeader();
        RebuildSidebar();
        RebuildMembers();
        UpdateVoiceStage(false);
        await LoadMessagesAsync(false, channel.Id);
        ComposerBox.Focus();
    }

    private async Task LoadMessagesAsync(bool isDm, int targetId)
    {
        var seq = ++_loadSeq;
        _messageTargetIsDm = isDm;
        _messageTargetId = targetId;
        List<Message> messages;
        try
        {
            var path = (isDm ? $"/api/dms/{targetId}/messages" : $"/api/channels/{targetId}/messages") + "?limit=50";
            messages = (await Api.GetAsync<MessageList>(path)).Messages;
        }
        catch (ApiException ex)
        {
            if (seq == _loadSeq) ShowToast(ex.Message, true);
            return;
        }
        if (seq != _loadSeq) return;
        _rawMessages.Clear();
        _rawMessages.AddRange(messages);
        RebuildMessages();
        ScrollToBottom();
    }

    private void UpdateChatHeader()
    {
        if (_mode == "dm")
        {
            var dm = _state.Dms.FirstOrDefault(d => d.Id == _activeDmId);
            if (dm == null) return;
            ChatTitle.Text = dm.User.DisplayName;
            var online = _online.Contains(dm.User.Id);
            ChatSubtitle.Text = dm.User.Handle + " · " + (online ? Loc.T("Çevrimiçi", "Online") : Loc.T("Çevrimdışı", "Offline"));
            ChatMeta.Text = "";
            return;
        }
        if (_mode == "server" && _detail != null)
        {
            var channel = _detail.Channels.FirstOrDefault(c => c.Id == _activeChannelId);
            if (channel == null) return;
            ChatTitle.Text = "# " + channel.Name;
            ChatSubtitle.Text = string.IsNullOrWhiteSpace(channel.Topic)
                ? Loc.T("Genel sohbet", "General chat")
                : channel.Topic;
            ChatMeta.Text = Loc.T($"{_detail.Members.Count} üye", $"{_detail.Members.Count} members");
        }
    }

    private static VoiceMiniVm MakeVoiceMini(VoiceParticipant p)
    {
        var avatar = Api.MediaUrl(p.User?.AvatarUrl);
        var status = p.Screen ? Loc.T("ekran", "screen") : p.Camera ? Loc.T("kamera", "camera") : p.Deafened ? Loc.T("sağır", "deaf") : p.Muted ? Loc.T("sessiz", "muted") : "";
        var speaking = p.Speaking && !p.Muted && !p.Deafened;
        return new VoiceMiniVm
        {
            Name = p.User?.DisplayName ?? "?",
            Initials = UiHelpers.Initials(p.User?.DisplayName),
            AccentBrush = UiHelpers.Brush(p.User?.Accent),
            AvatarSource = avatar,
            HasAvatar = !string.IsNullOrEmpty(avatar),
            StatusGlyph = status,
            StatusBrush = UiHelpers.Brush("#8E7A83"),
            RingBrush = speaking ? UiHelpers.AccentBrush : UiHelpers.TransparentBrush,
        };
    }

    private void UpdateVoiceControls()
    {
        var accent = (Brush)FindResource("AccentBrush");
        var line = (Brush)FindResource("LineStrongBrush");
        var panel3 = (Brush)FindResource("Panel3Brush");
        var micOff = _voice.Muted || _voice.Deafened;
        VoiceMicSlash.Visibility = micOff ? Visibility.Visible : Visibility.Collapsed;
        VoiceMicBtn.Background = micOff ? accent : panel3;
        VoiceMicBtn.BorderBrush = micOff ? accent : line;
        VoiceMicBtn.ToolTip = micOff ? Loc.T("Mikrofonu aç", "Unmute microphone") : Loc.T("Mikrofonu kapat", "Mute microphone");
        VoiceDeafenSlash.Visibility = _voice.Deafened ? Visibility.Visible : Visibility.Collapsed;
        VoiceDeafenBtn.Background = _voice.Deafened ? accent : panel3;
        VoiceDeafenBtn.BorderBrush = _voice.Deafened ? accent : line;
        VoiceDeafenBtn.ToolTip = _voice.Deafened ? Loc.T("Sesi aç", "Undeafen") : Loc.T("Sesi kapat", "Deafen");
        VoiceCamSlash.Visibility = _voice.CameraOn ? Visibility.Collapsed : Visibility.Visible;
        VoiceCamBtn.Background = _voice.CameraOn ? accent : panel3;
        VoiceCamBtn.BorderBrush = _voice.CameraOn ? accent : line;
        VoiceCamBtn.ToolTip = _voice.CameraOn ? Loc.T("Kamerayı kapat", "Turn camera off") : Loc.T("Kamerayı aç", "Turn camera on");
        VoiceScreenSlash.Visibility = _voice.ScreenOn ? Visibility.Collapsed : Visibility.Visible;
        VoiceScreenBtn.Background = _voice.ScreenOn ? accent : panel3;
        VoiceScreenBtn.BorderBrush = _voice.ScreenOn ? accent : line;
        VoiceScreenBtn.ToolTip = _voice.ScreenOn ? Loc.T("Ekran paylaşımını durdur", "Stop sharing screen") : Loc.T("Ekranı paylaş", "Share screen");
        VoiceLeaveBtn.ToolTip = Loc.T("Odadan ayrıl", "Leave room");
    }

    private static BitmapImage? DecodeJpeg(byte[] data, int decodeWidth = 480)
    {
        try
        {
            using var ms = new MemoryStream(data);
            var bmp = new BitmapImage();
            bmp.BeginInit();
            bmp.CacheOption = BitmapCacheOption.OnLoad;
            bmp.StreamSource = ms;
            if (decodeWidth > 0) bmp.DecodePixelWidth = decodeWidth;
            bmp.EndInit();
            bmp.Freeze();
            return bmp;
        }
        catch
        {
            return null;
        }
    }

    private void OnVoiceVideoFrame(int userId, bool isCamera, byte[] jpeg)
    {
        Dispatcher.BeginInvoke(new Action(() =>
        {
            if (_voice.ChannelId == null) return;
            if (isCamera) _camJpegs[userId] = jpeg;
            else _screenJpegs[userId] = jpeg;
            var image = DecodeJpeg(jpeg);
            if (image == null) return;
            if (isCamera) _camFrames[userId] = image;
            else _screenFrames[userId] = image;
            if (_videoVmMap.TryGetValue((userId, isCamera), out var vm))
            {
                vm.Image = image;
            }
            else
            {
                RebuildVideoStrip(StageParticipants());
            }
            if (_zoomOpen && _zoomUserId == userId && _zoomIsCamera == isCamera)
            {
                var full = DecodeJpeg(jpeg, 0);
                if (full != null) ZoomImage.Source = full;
            }
        }));
    }

    private List<VoiceParticipant> StageParticipants()
    {
        var id = _voice.ChannelId;
        return id != null && _voiceRooms.TryGetValue(id.Value, out var list) ? list : new List<VoiceParticipant>();
    }

    private void PruneVideoFrames(List<VoiceParticipant> participants)
    {
        foreach (var uid in _camFrames.Keys.ToList())
        {
            var active = uid == _me.Id ? _voice.CameraOn : participants.Any(p => p.UserId == uid && p.Camera);
            if (!active) _camFrames.Remove(uid);
        }
        foreach (var uid in _screenFrames.Keys.ToList())
        {
            var active = uid == _me.Id ? _voice.ScreenOn : participants.Any(p => p.UserId == uid && p.Screen);
            if (!active) _screenFrames.Remove(uid);
        }
        foreach (var uid in _camJpegs.Keys.ToList())
        {
            var active = uid == _me.Id ? _voice.CameraOn : participants.Any(p => p.UserId == uid && p.Camera);
            if (!active) _camJpegs.Remove(uid);
        }
        foreach (var uid in _screenJpegs.Keys.ToList())
        {
            var active = uid == _me.Id ? _voice.ScreenOn : participants.Any(p => p.UserId == uid && p.Screen);
            if (!active) _screenJpegs.Remove(uid);
        }
        if (_zoomOpen && !(_zoomUserId == _me.Id
                ? (_zoomIsCamera ? _voice.CameraOn : _voice.ScreenOn)
                : participants.Any(p => p.UserId == _zoomUserId && (_zoomIsCamera ? p.Camera : p.Screen))))
        {
            CloseZoom();
        }
    }

    private void RebuildVideoStrip(List<VoiceParticipant> participants)
    {
        var tiles = new List<VoiceVideoVm>();
        foreach (var p in participants)
        {
            var name = p.User?.DisplayName ?? "?";
            if (p.Screen && _screenFrames.TryGetValue(p.UserId, out var screenImg))
            {
                tiles.Add(new VoiceVideoVm { UserId = p.UserId, Name = name, KindText = Loc.T("ekran", "screen"), Image = screenImg, IsScreen = true });
            }
            if (p.Camera && _camFrames.TryGetValue(p.UserId, out var camImg))
            {
                tiles.Add(new VoiceVideoVm { UserId = p.UserId, Name = name, KindText = Loc.T("kamera", "camera"), Image = camImg, IsScreen = false });
            }
        }
        if (_voice.ScreenOn && _screenFrames.TryGetValue(_me.Id, out var ownScreen) && tiles.All(t => !(t.UserId == _me.Id && t.IsScreen)))
        {
            tiles.Add(new VoiceVideoVm { UserId = _me.Id, Name = _me.DisplayName + Loc.T(" (sen)", " (you)"), KindText = Loc.T("ekran", "screen"), Image = ownScreen, IsScreen = true });
        }
        if (_voice.CameraOn && _camFrames.TryGetValue(_me.Id, out var ownCam) && tiles.All(t => !(t.UserId == _me.Id && !t.IsScreen)))
        {
            tiles.Add(new VoiceVideoVm { UserId = _me.Id, Name = _me.DisplayName + Loc.T(" (sen)", " (you)"), KindText = Loc.T("kamera", "camera"), Image = ownCam, IsScreen = false });
        }
        var desired = new List<VoiceVideoVm>();
        foreach (var t in tiles)
        {
            var key = (t.UserId, IsCamera: !t.IsScreen);
            if (_videoVmMap.TryGetValue(key, out var existing))
            {
                existing.Name = t.Name;
                existing.KindText = t.KindText;
                if (!ReferenceEquals(existing.Image, t.Image)) existing.Image = t.Image;
                desired.Add(existing);
            }
            else
            {
                _videoVmMap[key] = t;
                desired.Add(t);
            }
        }
        foreach (var key in _videoVmMap.Keys.ToList())
        {
            if (!desired.Any(d => d.UserId == key.UserId && !d.IsScreen == key.IsCamera))
            {
                _videoVmMap.Remove(key);
            }
        }
        if (!_videoVms.SequenceEqual(desired))
        {
            _videoVms.Clear();
            foreach (var d in desired) _videoVms.Add(d);
        }
        VoiceVideoItems.Visibility = _videoVms.Count > 0 ? Visibility.Visible : Visibility.Collapsed;
    }

    private void VideoTile_Click(object sender, MouseButtonEventArgs e)
    {
        if (sender is not FrameworkElement fe || fe.DataContext is not VoiceVideoVm vm) return;
        e.Handled = true;
        var raw = vm.IsScreen
            ? (_screenJpegs.TryGetValue(vm.UserId, out var s) ? s : null)
            : (_camJpegs.TryGetValue(vm.UserId, out var c) ? c : null);
        ImageSource? full = raw != null ? DecodeJpeg(raw, 0) : vm.Image;
        if (full == null) return;
        _zoomOpen = true;
        _zoomUserId = vm.UserId;
        _zoomIsCamera = !vm.IsScreen;
        ZoomImage.Source = full;
        ZoomCaption.Text = vm.Name + " · " + vm.KindText;
        ZoomOverlay.Visibility = Visibility.Visible;
        ZoomOverlay.Focus();
    }

    private void CloseZoom()
    {
        if (!_zoomOpen) return;
        _zoomOpen = false;
        ZoomImage.Source = null;
        ZoomOverlay.Visibility = Visibility.Collapsed;
    }

    private void ZoomOverlay_Click(object sender, MouseButtonEventArgs e) => CloseZoom();

    private void ZoomCloseBtn_Click(object sender, RoutedEventArgs e) => CloseZoom();

    private void ZoomOverlay_KeyDown(object sender, KeyEventArgs e)
    {
        if (e.Key == Key.Escape)
        {
            CloseZoom();
            e.Handled = true;
        }
    }

    private void UpdateVoiceStage(bool animate)
    {
        var channelId = _voice.ChannelId;
        var visible = channelId != null && _mode == "server" && _detail != null && _detail.Channels.Any(c => c.Id == channelId);
        if (!visible)
        {
            VoiceStage.Visibility = Visibility.Collapsed;
            return;
        }
        var channel = _detail!.Channels.FirstOrDefault(c => c.Id == channelId);
        var participants = _voiceRooms.TryGetValue(channelId!.Value, out var list) ? list : new List<VoiceParticipant>();
        PruneVideoFrames(participants);
        VoiceStageName.Text = channel?.Name ?? Loc.T("Sesli kanal", "Voice channel");
        var stateText = _voice.Deafened
            ? Loc.T("Sesin kapalı", "Audio off")
            : _voice.Muted
                ? Loc.T("Mikrofonun kapalı", "Mic muted")
                : Loc.T("Konuşabilirsin", "You can talk");
        VoiceStageMeta.Text = Loc.T("Bağlı", "Connected") + " · " + Loc.T($"{participants.Count} kişi", $"{participants.Count} in room") + " · " + stateText;
        VoiceStageItems.ItemsSource = participants.Select(p =>
        {
            var isSelf = p.UserId == _me.Id;
            var avatar = Api.MediaUrl(p.User?.AvatarUrl);
            var speaking = p.Speaking && !p.Muted && !p.Deafened;
            var status = speaking
                ? Loc.T("Konuşuyor", "Speaking")
                : p.Screen
                    ? Loc.T("Ekran paylaşıyor", "Sharing screen")
                    : p.Camera
                        ? Loc.T("Kamera açık", "Camera on")
                        : p.Deafened
                            ? Loc.T("Sağırlaştırıldı", "Deafened")
                            : p.Muted
                                ? Loc.T("Sessiz", "Muted")
                                : Loc.T("Bağlı", "Connected");
            return new VoiceParticipantVm
            {
                UserId = p.UserId,
                Name = (p.User?.DisplayName ?? "?") + (isSelf ? Loc.T(" (sen)", " (you)") : ""),
                Initials = UiHelpers.Initials(p.User?.DisplayName),
                AccentBrush = UiHelpers.Brush(p.User?.Accent),
                AvatarSource = avatar,
                HasAvatar = !string.IsNullOrEmpty(avatar),
                Speaking = speaking,
                SpeakingBrush = speaking ? UiHelpers.AccentBrush : UiHelpers.TransparentBrush,
                StatusText = status,
                StatusBrush = speaking ? UiHelpers.Brush("#FCA5A5") : UiHelpers.Brush("#8E7A83"),
            };
        }).ToList();
        RebuildVideoStrip(participants);
        UpdateVoiceControls();
        if (VoiceStage.Visibility != Visibility.Visible)
        {
            VoiceStage.Visibility = Visibility.Visible;
            if (animate)
            {
                VoiceStage.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(220))
                {
                    EasingFunction = new QuadraticEase { EasingMode = EasingMode.EaseOut },
                });
                VoiceStageSlide.BeginAnimation(TranslateTransform.YProperty, new DoubleAnimation(-10, 0, TimeSpan.FromMilliseconds(280))
                {
                    EasingFunction = new QuadraticEase { EasingMode = EasingMode.EaseOut },
                });
            }
            else
            {
                VoiceStage.Opacity = 1;
                VoiceStageSlide.Y = 0;
            }
        }
    }

    private void OnVoiceRoomsChanged()
    {
        RebuildSidebar();
        UpdateVoiceStage(false);
    }

    private void ShowToast(string message, bool error = false)
    {
        ToastText.Text = message;
        ToastBorder.BorderBrush = error
            ? UiHelpers.Brush("#F87171")
            : (Brush)FindResource("LineStrongBrush");
        ToastBorder.Visibility = Visibility.Visible;
        _toastTimer.Stop();
        _toastTimer.Start();
    }

    // ------------------------------------------------------------------
    // Event handlers: navigation
    // ------------------------------------------------------------------

    private void HomeBtn_Click(object sender, MouseButtonEventArgs e) => OpenFriends();

    private void FriendsBtn_Click(object sender, MouseButtonEventArgs e) => OpenFriends();

    private void SettingsBtn_Click(object sender, MouseButtonEventArgs e)
    {
        var win = new SettingsWindow(_me, user => _onUserUpdated(user), () =>
        {
            ApplyLanguage();
        }, () =>
        {
            ApplyPrefs();
        })
        {
            Owner = Window.GetWindow(this),
        };
        win.ShowDialog();
        ApplyLanguage();
        ApplyPrefs();
    }

    private void ServerItem_Click(object sender, MouseButtonEventArgs e)
    {
        if (sender is FrameworkElement fe && fe.Tag is int id) OpenServerAsync(id);
    }

    private void DmItem_Click(object sender, MouseButtonEventArgs e)
    {
        if (sender is FrameworkElement fe && fe.Tag is int id) OpenDmAsync(id);
    }

    private void ChannelItem_Click(object sender, MouseButtonEventArgs e)
    {
        if (_detail == null) return;
        if (sender is FrameworkElement fe && fe.Tag is int id)
        {
            _mode = "server";
            _activeChannelId = id;
            ShowMainPanel(ChatPanel);
            UpdateChatHeader();
            RebuildSidebar();
            RebuildRail();
            RebuildMembers();
            UpdateVoiceStage(false);
            _ = LoadMessagesAsync(false, id);
            ComposerBox.Focus();
        }
    }

    private void VoiceItem_Click(object sender, MouseButtonEventArgs e)
    {
        if (_detail == null) return;
        if (sender is not FrameworkElement fe || fe.Tag is not int id) return;
        _voice.Join(id);
        var textChannels = _detail.Channels.Where(c => c.Type == "text").OrderBy(c => c.Position).ToList();
        var hasCurrent = _mode == "server" && _activeChannelId != null && textChannels.Any(c => c.Id == _activeChannelId);
        if (!hasCurrent)
        {
            var first = textChannels.FirstOrDefault();
            if (first != null)
            {
                _mode = "server";
                _activeChannelId = first.Id;
                ShowMainPanel(ChatPanel);
                UpdateChatHeader();
                _ = LoadMessagesAsync(false, first.Id);
            }
            else
            {
                _mode = "empty";
                _activeChannelId = null;
                ShowMainPanel(EmptyPanel);
            }
        }
        RebuildSidebar();
        RebuildRail();
        RebuildMembers();
        UpdateVoiceStage(true);
    }

    private void VoiceMicBtn_Click(object sender, RoutedEventArgs e)
    {
        if (_voice.ChannelId == null) return;
        _voice.SetMuted(!_voice.Muted);
        UpdateVoiceStage(false);
    }

    private void VoiceDeafenBtn_Click(object sender, RoutedEventArgs e)
    {
        if (_voice.ChannelId == null) return;
        _voice.SetDeafened(!_voice.Deafened);
        UpdateVoiceStage(false);
    }

    private void VoiceCamBtn_Click(object sender, RoutedEventArgs e)
    {
        if (_voice.ChannelId == null) return;
        if (_voice.CameraOn)
        {
            _voice.SetCamera(false);
            _camFrames.Remove(_me.Id);
        }
        else
        {
            _voice.SetCamera(true);
        }
        UpdateVoiceStage(false);
    }

    private void VoiceScreenBtn_Click(object sender, RoutedEventArgs e)
    {
        if (_voice.ChannelId == null) return;
        if (_voice.ScreenOn)
        {
            _voice.SetScreen(false);
            _screenFrames.Remove(_me.Id);
        }
        else
        {
            var owner = Window.GetWindow(this);
            var picker = new ScreenSharePicker { Owner = owner };
            if (picker.ShowDialog() == true && picker.Result is { } cfg)
            {
                _voice.SetScreen(true, cfg);
            }
        }
        UpdateVoiceStage(false);
    }

    private void VoiceLeaveBtn_Click(object sender, RoutedEventArgs e)
    {
        if (_voice.ChannelId == null) return;
        _voice.Leave();
        _camFrames.Clear();
        _screenFrames.Clear();
        VideoStrip_Clear();
        UpdateVoiceStage(false);
        RebuildSidebar();
        ShowToast(Loc.T("Sesli odadan ayrıldın.", "You left the voice room."));
        if (_mode == "server") ComposerBox.Focus();
    }

    private void VideoStrip_Clear()
    {
        _videoVmMap.Clear();
        _videoVms.Clear();
        _camJpegs.Clear();
        _screenJpegs.Clear();
        CloseZoom();
        VoiceVideoItems.Visibility = Visibility.Collapsed;
    }

    // ------------------------------------------------------------------
    // Event handlers: friends
    // ------------------------------------------------------------------

    private void TabAll_Click(object sender, RoutedEventArgs e) { _friendsTab = "all"; RebuildFriends(); }
    private void TabOnline_Click(object sender, RoutedEventArgs e) { _friendsTab = "online"; RebuildFriends(); }
    private void TabPending_Click(object sender, RoutedEventArgs e) { _friendsTab = "pending"; RebuildFriends(); }
    private void TabAdd_Click(object sender, RoutedEventArgs e) { _friendsTab = "add"; RebuildFriends(); }

    private async void MessageFriend_Click(object sender, RoutedEventArgs e)
    {
        if (sender is not FrameworkElement fe || fe.Tag is not int userId) return;
        try
        {
            var response = await Api.PostAsync<DmResponse>("/api/dms", new { userId });
            await ReloadStateAsync();
            await OpenDmCoreAsync(response.Id);
        }
        catch (ApiException ex)
        {
            ShowToast(ex.Message, true);
        }
    }

    private async void AcceptRequest_Click(object sender, RoutedEventArgs e)
    {
        if (sender is not FrameworkElement fe || fe.Tag is not int requestId) return;
        try
        {
            await Api.PostAsync<SimpleOk>("/api/friends/respond", new { requestId, accept = true });
            await ReloadStateAsync();
            ShowToast(Loc.T("Arkadaşlık isteği kabul edildi.", "Friend request accepted."));
        }
        catch (ApiException ex) { ShowToast(ex.Message, true); }
    }

    private async void DeclineRequest_Click(object sender, RoutedEventArgs e)
    {
        if (sender is not FrameworkElement fe || fe.Tag is not int requestId) return;
        try
        {
            await Api.PostAsync<SimpleOk>("/api/friends/respond", new { requestId, accept = false });
            await ReloadStateAsync();
        }
        catch (ApiException ex) { ShowToast(ex.Message, true); }
    }

    private async void CancelRequest_Click(object sender, RoutedEventArgs e)
    {
        if (sender is not FrameworkElement fe || fe.Tag is not int requestId) return;
        try
        {
            await Api.DeleteAsync<SimpleOk>($"/api/friends/requests/{requestId}");
            await ReloadStateAsync();
        }
        catch (ApiException ex) { ShowToast(ex.Message, true); }
    }

    private async void AddFriendBtn_Click(object sender, RoutedEventArgs e)
    {
        var handle = AddFriendBox.Text.Trim();
        if (string.IsNullOrEmpty(handle))
        {
            ShowAddFriendStatus(Loc.T("Kullanıcı adı yaz.", "Enter a username."), false);
            return;
        }
        AddFriendBtn.IsEnabled = false;
        try
        {
            var result = await Api.PostAsync<SimpleOk>("/api/friends/request", new { handle });
            if (result.Status == "accepted")
            {
                ShowAddFriendStatus(Loc.T("Bu kişi isteğini zaten göndermişti. Artık arkadaşsınız!", "They already sent you a request. You are now friends!"), true);
                await ReloadStateAsync();
            }
            else
            {
                ShowAddFriendStatus(Loc.T("Arkadaşlık isteği gönderildi.", "Friend request sent."), true);
            }
            AddFriendBox.Clear();
        }
        catch (ApiException ex)
        {
            ShowAddFriendStatus(ex.Message, false);
        }
        finally
        {
            AddFriendBtn.IsEnabled = true;
        }
    }

    private void ShowAddFriendStatus(string message, bool success)
    {
        AddFriendStatus.Text = message;
        AddFriendStatus.Foreground = success ? UiHelpers.Brush("#86EFAC") : UiHelpers.Brush("#F87171");
        AddFriendStatus.Visibility = Visibility.Visible;
    }

    // ------------------------------------------------------------------
    // Event handlers: servers
    // ------------------------------------------------------------------

    private async void CreateServerBtn_Click(object sender, RoutedEventArgs e)
    {
        var owner = Window.GetWindow(this);
        if (owner == null) return;
        var dlg = new PromptWindow(
            Loc.T("Sunucu Oluştur", "Create Server"),
            Loc.T("Sunucu adı (2-48 karakter)", "Server name (2-48 characters)"),
            null, null) { Owner = owner };
        if (dlg.ShowDialog() != true || string.IsNullOrWhiteSpace(dlg.Result)) return;
        try
        {
            var response = await Api.PostAsync<ServerDetailResponse>("/api/servers", new { name = dlg.Result });
            await ReloadStateAsync();
            await OpenServerCoreAsync(response.Server.Id);
        }
        catch (ApiException ex) { ShowToast(ex.Message, true); }
    }

    private void CreateServerBtn_Click(object sender, MouseButtonEventArgs e) => CreateServerBtn_Click(sender, new RoutedEventArgs());

    private async void JoinServerBtn_Click(object sender, RoutedEventArgs e)
    {
        var owner = Window.GetWindow(this);
        if (owner == null) return;
        var dlg = new PromptWindow(
            Loc.T("Sunucuya Katıl", "Join Server"),
            Loc.T("Davet kodunu yapıştır", "Paste the invite code"),
            null, null) { Owner = owner };
        if (dlg.ShowDialog() != true || string.IsNullOrWhiteSpace(dlg.Result)) return;
        try
        {
            var response = await Api.PostAsync<JoinResponse>("/api/servers/join", new { code = dlg.Result });
            await ReloadStateAsync();
            await OpenServerCoreAsync(response.ServerId);
            ShowToast(response.AlreadyMember
                ? Loc.T("Bu sunucunun zaten üyesisin.", "You are already a member of this server.")
                : Loc.T("Sunucuya katıldın!", "You joined the server!"));
        }
        catch (ApiException ex) { ShowToast(ex.Message, true); }
    }

    // ------------------------------------------------------------------
    // Event handlers: chat
    // ------------------------------------------------------------------

    private void ComposerBox_PreviewKeyDown(object sender, KeyEventArgs e)
    {
        if (e.Key == Key.Enter && !Keyboard.IsKeyDown(Key.LeftShift) && !Keyboard.IsKeyDown(Key.RightShift))
        {
            e.Handled = true;
            _ = SendCurrentMessageAsync();
        }
    }

    private void ComposerBox_TextChanged(object sender, TextChangedEventArgs e)
    {
        SendBtn.IsEnabled = !string.IsNullOrWhiteSpace(ComposerBox.Text) && (_mode == "dm" || _mode == "server");
    }

    private void SendBtn_Click(object sender, RoutedEventArgs e) => _ = SendCurrentMessageAsync();

    private async Task SendCurrentMessageAsync()
    {
        if (_mode != "dm" && _mode != "server") return;
        var content = ComposerBox.Text.Trim();
        if (string.IsNullOrEmpty(content)) return;
        var isDm = _mode == "dm";
        var targetId = _messageTargetId;
        ComposerBox.Clear();
        try
        {
            var path = isDm ? $"/api/dms/{targetId}/messages" : $"/api/channels/{targetId}/messages";
            var response = await Api.PostAsync<MessageResponse>(path, new { content });
            if (isDm && _mode == "dm" && _messageTargetId == targetId)
            {
                AddOrUpdateMessage(response.Message);
                UpdateDmPreview(targetId, response.Message);
            }
            else if (!isDm && _mode == "server" && _messageTargetId == targetId)
            {
                AddOrUpdateMessage(response.Message);
            }
            ScrollToBottom();
        }
        catch (ApiException ex)
        {
            ShowToast(ex.Message, true);
            if (string.IsNullOrEmpty(ComposerBox.Text)) ComposerBox.Text = content;
        }
        ComposerBox.Focus();
    }

    private void AddOrUpdateMessage(Message message)
    {
        var index = _rawMessages.FindIndex(m => m.Id == message.Id);
        if (index >= 0)
        {
            _rawMessages[index] = message;
            if (index < _messageVms.Count) _messageVms[index] = MakeMessageVm(message);
        }
        else
        {
            _rawMessages.Add(message);
            _messageVms.Add(MakeMessageVm(message));
        }
    }

    private void RemoveMessage(int messageId)
    {
        var index = _rawMessages.FindIndex(m => m.Id == messageId);
        if (index < 0) return;
        _rawMessages.RemoveAt(index);
        if (index < _messageVms.Count) _messageVms.RemoveAt(index);
    }

    private void UpdateDmPreview(int dmId, Message message)
    {
        var dm = _state.Dms.FirstOrDefault(d => d.Id == dmId);
        if (dm == null) return;
        var clean = message.Content.Replace('\n', ' ');
        dm.LastMessage = new LastMessagePreview
        {
            Content = clean.Length > 100 ? clean[..100] : clean,
            CreatedAt = message.CreatedAt,
            AuthorId = message.Author.Id,
            AuthorName = message.Author.DisplayName,
        };
    }

    // ------------------------------------------------------------------
    // Realtime events
    // ------------------------------------------------------------------

    private void OnRealtimeEvent(JsonElement ev)
    {
        Dispatcher.BeginInvoke(new Action(async () =>
        {
            try
            {
                await HandleEventAsync(ev);
            }
            catch
            {
                // Never crash on a malformed realtime event.
            }
        }));
    }

    private static string? Str(JsonElement e, string name)
        => e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    private static List<VoiceParticipant> ParseVoiceParticipants(JsonElement container)
    {
        var list = new List<VoiceParticipant>();
        if (!container.TryGetProperty("participants", out var arr) || arr.ValueKind != JsonValueKind.Array) return list;
        foreach (var item in arr.EnumerateArray())
        {
            try
            {
                var p = item.Deserialize<VoiceParticipant>(JsonDefaults.Options);
                if (p == null) continue;
                p.User ??= new VoiceUserInfo();
                if (p.UserId == 0) p.UserId = p.User.Id;
                if (p.User.DisplayName.Length == 0) p.User.DisplayName = "?";
                list.Add(p);
            }
            catch
            {
                // skip malformed participant
            }
        }
        return list;
    }

    private void LeaveVoiceIfInServer(int serverId)
    {
        if (_voice.ChannelId == null || _detail == null || _selectedServerId != serverId) return;
        if (_detail.Channels.Any(c => c.Id == _voice.ChannelId)) _voice.Leave();
    }

    private static int Int(JsonElement e, string name)
        => e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var i) ? i : 0;

    private static bool Bool(JsonElement e, string name)
        => e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.True;

    private async Task HandleEventAsync(JsonElement ev)
    {
        var type = Str(ev, "type");
        switch (type)
        {
            case "ready":
            {
                _online.Clear();
                if (ev.TryGetProperty("onlineUserIds", out var ids) && ids.ValueKind == JsonValueKind.Array)
                {
                    foreach (var id in ids.EnumerateArray())
                    {
                        if (id.ValueKind == JsonValueKind.Number && id.TryGetInt32(out var n)) _online.Add(n);
                    }
                }
                SyncPresence();
                break;
            }
            case "presence":
            {
                var userId = Int(ev, "userId");
                if (Bool(ev, "online")) _online.Add(userId);
                else _online.Remove(userId);
                SyncPresence();
                break;
            }
            case "friends:refresh":
            {
                await ReloadStateAsync();
                break;
            }
            case "user:update":
            {
                if (ev.TryGetProperty("user", out var u) && u.ValueKind == JsonValueKind.Object)
                {
                    var user = u.Deserialize<User>(JsonDefaults.Options);
                    if (user != null) ApplyUserUpdate(user);
                }
                break;
            }
            case "server:refresh":
            {
                var serverId = Int(ev, "serverId");
                await ReloadStateAsync();
                if (serverId != 0 && _selectedServerId == serverId && _mode == "server")
                {
                    var keepChannel = _activeChannelId;
                    if (await LoadDetailAsync(serverId))
                    {
                        if (_activeChannelId != null && _detail!.Channels.All(c => c.Id != _activeChannelId) && _mode == "server")
                        {
                            var first = _detail.Channels.Where(c => c.Type == "text").OrderBy(c => c.Position).FirstOrDefault();
                            _activeChannelId = first?.Id;
                            if (first != null) await LoadMessagesAsync(false, first.Id);
                        }
                        else if (_mode == "server" && keepChannel != null)
                        {
                            // keep current conversation
                        }
                        RebuildRail();
                        RebuildSidebar();
                        if (_mode == "server") { UpdateChatHeader(); RebuildMembers(); }
                        UpdateVoiceStage(false);
                    }
                }
                break;
            }
            case "server:removed":
            {
                var serverId = Int(ev, "serverId");
                LeaveVoiceIfInServer(serverId);
                if (_selectedServerId == serverId)
                {
                    OpenFriends();
                    ShowToast(Loc.T("Sunucudan ayrıldın veya sunucu kaldırıldı.", "You left the server or it was removed."));
                }
                await ReloadStateAsync();
                break;
            }
            case "channel:removed":
            {
                var serverId = Int(ev, "serverId");
                var channelId = Int(ev, "channelId");
                if (_voice.ChannelId == channelId) _voice.Leave(notifyServer: false);
                if (_selectedServerId == serverId && _detail != null)
                {
                    if (await LoadDetailAsync(serverId))
                    {
                        if (_activeChannelId == channelId)
                        {
                            var first = _detail!.Channels.Where(c => c.Type == "text").OrderBy(c => c.Position).FirstOrDefault();
                            _activeChannelId = first?.Id;
                            _mode = first != null ? "server" : "empty";
                            if (first != null)
                            {
                                ShowMainPanel(ChatPanel);
                                await LoadMessagesAsync(false, first.Id);
                            }
                            else
                            {
                                ShowMainPanel(EmptyPanel);
                            }
                        }
                        RebuildSidebar();
                        RebuildRail();
                        if (_mode == "server") { UpdateChatHeader(); RebuildMembers(); }
                        UpdateVoiceStage(false);
                    }
                }
                break;
            }
            case "voice:room:snapshot":
            {
                _voiceRooms.Clear();
                if (ev.TryGetProperty("rooms", out var rooms) && rooms.ValueKind == JsonValueKind.Array)
                {
                    foreach (var r in rooms.EnumerateArray())
                    {
                        var cid = Int(r, "channelId");
                        if (cid != 0) _voiceRooms[cid] = ParseVoiceParticipants(r);
                    }
                }
                OnVoiceRoomsChanged();
                break;
            }
            case "voice:room:update":
            {
                var cid = Int(ev, "channelId");
                var parts = ParseVoiceParticipants(ev);
                if (cid != 0)
                {
                    if (parts.Count == 0) _voiceRooms.Remove(cid);
                    else _voiceRooms[cid] = parts;
                }
                OnVoiceRoomsChanged();
                break;
            }
            case "voice:room:joined":
            {
                OnVoiceRoomsChanged();
                break;
            }
            case "voice:room:closed":
            {
                var cid = Int(ev, "channelId");
                if (_voice.ChannelId == cid)
                {
                    _voice.Leave(notifyServer: false);
                    _camFrames.Clear();
                    _screenFrames.Clear();
                    VideoStrip_Clear();
                    _voiceRooms.Remove(cid);
                    OnVoiceRoomsChanged();
                    ShowToast(Loc.T("Sesli oda kapandı.", "The voice room was closed."));
                }
                break;
            }
            case "message:new":
            {
                if (!ev.TryGetProperty("message", out var mEl) || mEl.ValueKind != JsonValueKind.Object) break;
                var message = mEl.Deserialize<Message>(JsonDefaults.Options);
                if (message == null) break;
                var scope = Str(ev, "scope");
                var targetId = Int(ev, "targetId");
                var isDm = scope == "dm";

                if (isDm)
                {
                    UpdateDmPreview(targetId, message);
                    if (_state.Dms.All(d => d.Id != targetId)) await ReloadStateAsync();
                    else RebuildSidebar();

                    if (message.Author.Id != _me.Id)
                    {
                        UiSounds.Play(UiSound.Notification);
                        var body = message.Content.Replace('\n', ' ');
                        _notify(message.Author.DisplayName, body.Length > 140 ? body[..140] : body);
                    }
                }
                else if (message.Author.Id != _me.Id)
                {
                    UiSounds.Play(UiSound.Notification);
                    var body = message.Content.Replace('\n', ' ');
                    _notify(message.Author.DisplayName, body.Length > 140 ? body[..140] : body);
                }

                if ((isDm && _mode == "dm" && _messageTargetIsDm && _messageTargetId == targetId) ||
                    (!isDm && _mode == "server" && !_messageTargetIsDm && _messageTargetId == targetId))
                {
                    AddOrUpdateMessage(message);
                    ScrollToBottom();
                }
                break;
            }
            case "message:update":
            {
                if (!ev.TryGetProperty("message", out var mEl) || mEl.ValueKind != JsonValueKind.Object) break;
                var message = mEl.Deserialize<Message>(JsonDefaults.Options);
                if (message == null) break;
                var scope = Str(ev, "scope");
                var targetId = Int(ev, "targetId");
                var isDm = scope == "dm";
                if ((isDm && _mode == "dm" && _messageTargetIsDm && _messageTargetId == targetId) ||
                    (!isDm && _mode == "server" && !_messageTargetIsDm && _messageTargetId == targetId))
                {
                    AddOrUpdateMessage(message);
                }
                break;
            }
            case "message:delete":
            {
                var scope = Str(ev, "scope");
                var targetId = Int(ev, "targetId");
                var messageId = Int(ev, "messageId");
                var isDm = scope == "dm";
                if ((isDm && _mode == "dm" && _messageTargetIsDm && _messageTargetId == targetId) ||
                    (!isDm && _mode == "server" && !_messageTargetIsDm && _messageTargetId == targetId))
                {
                    RemoveMessage(messageId);
                }
                break;
            }
        }
    }

    private void SyncPresence()
    {
        foreach (var f in _state.Friends) f.Online = _online.Contains(f.Id);
        foreach (var d in _state.Dms)
        {
            d.User.Online = _online.Contains(d.User.Id);
            if (d.User.Online) _online.Add(d.User.Id);
        }
        if (_detail != null)
        {
            foreach (var m in _detail.Members) m.User.Online = _online.Contains(m.User.Id);
        }
        RebuildSidebar();
        if (_mode == "friends") RebuildFriends();
        else if (_mode == "server") RebuildMembers();
        else if (_mode == "dm") UpdateChatHeader();
    }

    private async Task ReloadStateAsync()
    {
        AppState fresh;
        try
        {
            fresh = await Api.GetAsync<AppState>("/api/state");
        }
        catch (ApiException ex)
        {
            ShowToast(ex.Message, true);
            return;
        }
        _state = fresh;
        MergeUser(_me, _state.User);
        _state.User = _me;
        foreach (var f in _state.Friends) f.Online = _online.Contains(f.Id);
        foreach (var d in _state.Dms)
        {
            d.User.Online = _online.Contains(d.User.Id);
            if (d.User.Online) _online.Add(d.User.Id);
        }

        if (_mode == "server" && _selectedServerId != null)
        {
            if (_state.Servers.All(s => s.Id != _selectedServerId))
            {
                LeaveVoiceIfInServer(_selectedServerId.Value);
                OpenFriends();
                return;
            }
            if (!await LoadDetailAsync(_selectedServerId.Value))
            {
                OpenFriends();
                return;
            }
        }
        RebuildAll();
        if (_mode == "dm")
        {
            var dm = _state.Dms.FirstOrDefault(d => d.Id == _activeDmId);
            if (dm == null)
            {
                OpenFriends();
                return;
            }
            UpdateChatHeader();
        }
    }
}
