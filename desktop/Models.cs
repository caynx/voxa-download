namespace Voxa;

public class User
{
    public int Id { get; set; }
    public string Username { get; set; } = "";
    public string Tag { get; set; } = "";
    public string Handle { get; set; } = "";
    public string DisplayName { get; set; } = "";
    public string? AvatarUrl { get; set; }
    public string Bio { get; set; } = "";
    public string Accent { get; set; } = "#ef4444";
    public long CreatedAt { get; set; }
    public bool Online { get; set; }
}

public class AuthResponse
{
    public string Token { get; set; } = "";
    public User User { get; set; } = new();
}

public class FriendRequest
{
    public int Id { get; set; }
    public User User { get; set; } = new();
    public long CreatedAt { get; set; }
}

public class LastMessagePreview
{
    public string Content { get; set; } = "";
    public long CreatedAt { get; set; }
    public int AuthorId { get; set; }
    public string AuthorName { get; set; } = "";
}

public class Dm
{
    public int Id { get; set; }
    public User User { get; set; } = new();
    public long CreatedAt { get; set; }
    public LastMessagePreview? LastMessage { get; set; }
}

public class ServerSummary
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string? IconUrl { get; set; }
    public int OwnerId { get; set; }
    public string InviteCode { get; set; } = "";
    public string Role { get; set; } = "member";
    public int MemberCount { get; set; }
}

public class Channel
{
    public int Id { get; set; }
    public int ServerId { get; set; }
    public string Name { get; set; } = "";
    public string Type { get; set; } = "text";
    public string Topic { get; set; } = "";
    public int Position { get; set; }
}

public class ServerMember
{
    public User User { get; set; } = new();
    public string Role { get; set; } = "member";
    public long JoinedAt { get; set; }
}

public class ServerDetail
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public string? IconUrl { get; set; }
    public int OwnerId { get; set; }
    public string InviteCode { get; set; } = "";
    public long CreatedAt { get; set; }
    public string Role { get; set; } = "member";
    public List<Channel> Channels { get; set; } = new();
    public List<ServerMember> Members { get; set; } = new();
}

public class ReplyPreview
{
    public int Id { get; set; }
    public string Content { get; set; } = "";
    public string AuthorName { get; set; } = "";
}

public class Message
{
    public int Id { get; set; }
    public int? ChannelId { get; set; }
    public int? DmId { get; set; }
    public string Content { get; set; } = "";
    public User Author { get; set; } = new();
    public long CreatedAt { get; set; }
    public long? EditedAt { get; set; }
    public List<Reaction> Reactions { get; set; } = new();
}

public class Reaction
{
    public string Emoji { get; set; } = "";
    public int Count { get; set; }
    public bool Me { get; set; }
}

public class AppState
{
    public User User { get; set; } = new();
    public List<User> Friends { get; set; } = new();
    public List<FriendRequest> Incoming { get; set; } = new();
    public List<FriendRequest> Outgoing { get; set; } = new();
    public List<Dm> Dms { get; set; } = new();
    public List<ServerSummary> Servers { get; set; } = new();
}

public class MessageList
{
    public List<Message> Messages { get; set; } = new();
}

public class UserResponse
{
    public User User { get; set; } = new();
}

public class ServerDetailResponse
{
    public ServerDetail Server { get; set; } = new();
}

public class DmResponse
{
    public int Id { get; set; }
}

public class UploadResponse
{
    public string Url { get; set; } = "";
}

public class SimpleOk
{
    public bool Ok { get; set; }
    public string Status { get; set; } = "";
}

public class VoiceUserInfo
{
    public int Id { get; set; }
    public string DisplayName { get; set; } = "";
    public string? AvatarUrl { get; set; }
    public string Accent { get; set; } = "#ef4444";
}

public class VoiceParticipant
{
    public int UserId { get; set; }
    public VoiceUserInfo User { get; set; } = new();
    public bool Muted { get; set; }
    public bool Deafened { get; set; }
    public bool Speaking { get; set; }
    public bool Camera { get; set; }
    public bool Screen { get; set; }
}
