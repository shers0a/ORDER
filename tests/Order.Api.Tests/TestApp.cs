using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace Order.Api.Tests;

/// <summary>The real app, on its own empty data folder, deleted afterwards.</summary>
public sealed class TestApp(string? backupDir = null) : WebApplicationFactory<Program>
{
    private readonly string _dataDir = Directory.CreateTempSubdirectory("order-tests-").FullName;

    public string Database => Path.Combine(_dataDir, "order.db");

    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
    };

    protected override void ConfigureWebHost(IWebHostBuilder builder) =>
        builder.UseSetting("Order:DataDir", _dataDir).UseSetting("Order:BackupDir", backupDir ?? "").UseSetting("Order:RatesUrl", "")
            .UseEnvironment("Development");

    /// <summary>Runs first-time setup: returns a client signed in as the admin.</summary>
    public async Task<HttpClient> SetupAdminAsync(string username = "admin", string password = "admin-password")
    {
        var client = CreateClient();
        var res = await client.PostAsJsonAsync("/api/auth/setup", new { username, displayName = "Admin", password });
        res.EnsureSuccessStatusCode();
        return client;
    }

    /// <summary>The admin creates an account; returns a client signed in as it.</summary>
    public async Task<HttpClient> CreateUserAsync(HttpClient admin, string username, string password = "user-password")
    {
        (await admin.PostAsJsonAsync("/api/admin/users", new { username, displayName = username, password, isAdmin = false }))
            .EnsureSuccessStatusCode();
        var client = CreateClient();
        (await client.PostAsJsonAsync("/api/auth/login", new { username, password })).EnsureSuccessStatusCode();
        return client;
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        if (Directory.Exists(_dataDir)) Directory.Delete(_dataDir, recursive: true);
    }
}

public static class HttpExtensions
{
    public static async Task<T> Read<T>(this HttpResponseMessage res)
    {
        res.EnsureSuccessStatusCode();
        return (await res.Content.ReadFromJsonAsync<T>(TestApp.Json))!;
    }
}
