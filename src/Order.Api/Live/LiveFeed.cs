using System.Collections.Concurrent;
using System.Net.ServerSentEvents;
using System.Runtime.CompilerServices;
using System.Threading.Channels;
using Order.Api.Auth;

namespace Order.Api.Live;

/// <summary>
/// Live sync between a user's devices. Each open tab keeps one Server-Sent Events stream; when a request changes
/// something, the user's streams get the module's name ("todo", "calendar", …) and the tabs refetch it.
/// Only names travel here, never data: the data still comes through the normal, permission-checked endpoints.
/// </summary>
public sealed class LiveFeed
{
    private readonly ConcurrentDictionary<Guid, ConcurrentDictionary<Channel<Change>, byte>> _streams = new();

    /// <summary>What changed, and which tab did it (that tab has already refreshed itself).</summary>
    public record Change(string Module, string? Client);

    public void Publish(Guid userId, string module, string? client = null)
    {
        if (!_streams.TryGetValue(userId, out var streams)) return;
        foreach (var channel in streams.Keys) channel.Writer.TryWrite(new Change(module, client));
    }

    public async IAsyncEnumerable<SseItem<string>> Stream(Guid userId, TimeSpan heartbeat, [EnumeratorCancellation] CancellationToken ct)
    {
        // A tab that stops reading must not grow memory forever: keep the newest changes, it refetches anyway.
        var channel = Channel.CreateBounded<Change>(new BoundedChannelOptions(64) { FullMode = BoundedChannelFullMode.DropOldest });
        _streams.GetOrAdd(userId, _ => new()).TryAdd(channel, 0);
        try
        {
            yield return new SseItem<string>("", "hello");
            Task<bool>? waiting = null;
            while (!ct.IsCancellationRequested)
            {
                waiting ??= channel.Reader.WaitToReadAsync(ct).AsTask();
                var first = await Task.WhenAny(waiting, Task.Delay(heartbeat, ct));
                if (ct.IsCancellationRequested) yield break;
                if (first != waiting)
                {
                    // Keeps idle connections (and SSH tunnels, proxies) from being dropped as dead.
                    yield return new SseItem<string>("", "ping");
                    continue;
                }
                waiting = null;
                while (channel.Reader.TryRead(out var change))
                    yield return new SseItem<string>($"{change.Module} {change.Client}".TrimEnd(), "change");
            }
        }
        finally
        {
            if (_streams.TryGetValue(userId, out var streams)) streams.TryRemove(channel, out _);
        }
    }
}

public static class LiveEndpoints
{
    /// <summary>Which module a changing request belongs to: /api/{module}/… → module.</summary>
    private static readonly Dictionary<string, string> Modules = new(StringComparer.OrdinalIgnoreCase)
    {
        ["todo"] = "todo",
        ["calendar"] = "calendar",
        ["finance"] = "finance",
        ["notes"] = "notes",
        ["journal"] = "journal",
        ["auth"] = "me", // name, language, time zone
    };

    public static void MapLive(this WebApplication app)
    {
        app.MapGet("/api/live", (LiveFeed feed, ICurrentUser me, IHostApplicationLifetime life, HttpContext http) =>
        {
            // End the stream on shutdown too, or stopping the server waits for every open tab.
            var ct = CancellationTokenSource.CreateLinkedTokenSource(http.RequestAborted, life.ApplicationStopping).Token;
            http.Response.Headers.CacheControl = "no-store";
            http.Response.Headers["X-Accel-Buffering"] = "no";
            return TypedResults.ServerSentEvents(feed.Stream(me.UserId!.Value, TimeSpan.FromSeconds(25), ct));
        }).RequireAuthorization();
    }

    /// <summary>After every successful change, tells the user's other tabs what to refetch.</summary>
    public static void UseLiveChanges(this WebApplication app)
    {
        app.Use(async (http, next) =>
        {
            await next();
            if (HttpMethods.IsGet(http.Request.Method) || HttpMethods.IsHead(http.Request.Method)) return;
            if (http.Response.StatusCode >= 400) return;
            var segments = http.Request.Path.Value?.Split('/', StringSplitOptions.RemoveEmptyEntries) ?? [];
            if (segments is not ["api", var area, ..] || !Modules.TryGetValue(area, out var module)) return;
            if (http.RequestServices.GetRequiredService<ICurrentUser>().UserId is not { } userId) return;
            var client = http.Request.Headers["X-Client"].FirstOrDefault();
            http.RequestServices.GetRequiredService<LiveFeed>()
                .Publish(userId, module, client is { Length: <= 40 } && client.All(char.IsAsciiLetterOrDigit) ? client : null);
        });
    }
}
