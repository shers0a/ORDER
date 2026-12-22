using System.Net;
using System.Net.Http.Json;
using System.Net.ServerSentEvents;

namespace Order.Api.Tests;

public class LiveTests
{
    /// <summary>Opens the user's live stream; returns its events, after the opening "hello".</summary>
    private static async Task<IAsyncEnumerator<SseItem<string>>> OpenAsync(HttpClient c, CancellationToken ct)
    {
        var res = await c.GetAsync("/api/live", HttpCompletionOption.ResponseHeadersRead, ct);
        res.EnsureSuccessStatusCode();
        Assert.Equal("text/event-stream", res.Content.Headers.ContentType?.MediaType);
        var events = SseParser.Create(await res.Content.ReadAsStreamAsync(ct)).EnumerateAsync(ct).GetAsyncEnumerator(ct);
        Assert.True(await events.MoveNextAsync());
        Assert.Equal("hello", events.Current.EventType);
        return events;
    }

    private static async Task<SseItem<string>> NextChangeAsync(IAsyncEnumerator<SseItem<string>> events)
    {
        while (await events.MoveNextAsync())
            if (events.Current.EventType == "change") return events.Current;
        throw new InvalidOperationException("The stream ended.");
    }

    [Fact]
    public async Task Changes_ReachOnlyTheUsersOwnStreams()
    {
        using var app = new TestApp();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(20));
        var admin = await app.SetupAdminAsync();
        var ana = await app.CreateUserAsync(admin, "ana");
        var adminStream = await OpenAsync(admin, timeout.Token);
        var anaStream = await OpenAsync(ana, timeout.Token);

        var req = new HttpRequestMessage(HttpMethod.Post, "/api/calendar/events")
        {
            Content = JsonContent.Create(new { title = "x", start = "2026-03-10T14:00", end = "2026-03-10T15:00" }),
        };
        req.Headers.Add("X-Client", "tab1");
        (await admin.SendAsync(req)).EnsureSuccessStatusCode();
        (await ana.PostAsJsonAsync("/api/todo/items", new { title = "milk" })).EnsureSuccessStatusCode();

        Assert.Equal("calendar tab1", (await NextChangeAsync(adminStream)).Data);
        // Ana's first change is her own task, not the admin's event.
        Assert.Equal("todo", (await NextChangeAsync(anaStream)).Data);
    }

    [Fact]
    public async Task FailedRequests_AreNotAnnounced()
    {
        using var app = new TestApp();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(20));
        var c = await app.SetupAdminAsync();
        var stream = await OpenAsync(c, timeout.Token);

        Assert.Equal(HttpStatusCode.BadRequest, (await c.PostAsJsonAsync("/api/calendar/events", new { title = "" })).StatusCode);
        (await c.PostAsJsonAsync("/api/todo/items", new { title = "ok" })).EnsureSuccessStatusCode();

        Assert.Equal("todo", (await NextChangeAsync(stream)).Data);
    }

    [Fact]
    public async Task Stream_NeedsSignIn()
    {
        using var app = new TestApp();
        await app.SetupAdminAsync();
        Assert.Equal(HttpStatusCode.Unauthorized, (await app.CreateClient().GetAsync("/api/live")).StatusCode);
    }
}
