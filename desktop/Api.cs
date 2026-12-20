using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace Voxa;

public class ApiException : Exception
{
    public int Status { get; }
    public ApiException(string message, int status) : base(message) { Status = status; }
}

public static class Api
{
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(20) };
    private static readonly JsonSerializerOptions JsonOpts = new(JsonSerializerDefaults.Web)
    {
        PropertyNameCaseInsensitive = true,
    };

    public static string? Token => string.IsNullOrEmpty(Prefs.Data.Token) ? null : Prefs.Data.Token;

    public static async Task<T> SendAsync<T>(HttpMethod method, string path, object? body = null, bool auth = true)
    {
        using var request = new HttpRequestMessage(method, Prefs.BaseUrl + path);
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        if (auth && Token != null)
        {
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", Token);
        }
        if (body != null)
        {
            var json = JsonSerializer.Serialize(body, JsonOpts);
            request.Content = new StringContent(json, Encoding.UTF8, "application/json");
        }

        HttpResponseMessage response;
        try
        {
            response = await Http.SendAsync(request);
        }
        catch
        {
            throw new ApiException(
                Loc.T("Sunucuya ulaşılamadı. Bağlantını kontrol et.", "Could not reach the server. Check your connection."), 0);
        }

        using (response)
        {
            var text = await response.Content.ReadAsStringAsync();
            JsonElement? root = null;
            try
            {
                using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(text) ? "null" : text);
                root = doc.RootElement.Clone();
            }
            catch
            {
                root = null;
            }

            if (!response.IsSuccessStatusCode)
            {
                string? message = null;
                if (root is { ValueKind: JsonValueKind.Object } obj &&
                    obj.TryGetProperty("error", out var err) && err.ValueKind == JsonValueKind.String)
                {
                    message = err.GetString();
                }
                if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized && !path.StartsWith("/api/auth/"))
                {
                    OnUnauthorized?.Invoke();
                }
                throw new ApiException(
                    string.IsNullOrEmpty(message)
                        ? Loc.T("Bir şeyler ters gitti. Lütfen tekrar dene.", "Something went wrong. Please try again.")
                        : message!,
                    (int)response.StatusCode);
            }

            if (root is { } value && value.ValueKind != JsonValueKind.Null)
            {
                return value.Deserialize<T>(JsonOpts) ?? throw new ApiException("Empty response", 500);
            }
            return default!;
        }
    }

    public static event Action? OnUnauthorized;

    public static Task<T> GetAsync<T>(string path) => SendAsync<T>(HttpMethod.Get, path);
    public static Task<T> PostAsync<T>(string path, object? body = null, bool auth = true) => SendAsync<T>(HttpMethod.Post, path, body, auth);
    public static Task<T> PatchAsync<T>(string path, object? body = null) => SendAsync<T>(HttpMethod.Patch, path, body);
    public static Task<T> DeleteAsync<T>(string path) => SendAsync<T>(HttpMethod.Delete, path);

    public static string MediaUrl(string? path)
    {
        if (string.IsNullOrWhiteSpace(path)) return "";
        if (path.StartsWith("/uploads/")) return Prefs.BaseUrl + path;
        if (path.StartsWith("http://") || path.StartsWith("https://")) return path;
        return "";
    }
}
