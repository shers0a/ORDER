using System.Net;
using System.Net.Http.Json;
using Order.Api.Activity;
using Order.Api.Auth;
using Order.Api.Common;
using Order.Api.Journal;
using Order.Api.Notes;

namespace Order.Api.Tests;

/// <summary>Notes and journal.</summary>
public class WritingTests
{
    private static readonly DateOnly Today = Clock.Today(Clock.Zone("Europe/Bucharest"));

    private static Task<HttpResponseMessage> Save(HttpClient c, Guid id, string title, string body = "", Guid? version = null,
        string[]? tags = null, bool pinned = false) =>
        c.PutAsJsonAsync($"/api/notes/{id}", new { title, body, tags, pinned, version });

    private static Task<HttpResponseMessage> Write(HttpClient c, DateOnly day, string body, int? mood = null, Guid? version = null) =>
        c.PutAsJsonAsync($"/api/journal/{day:yyyy-MM-dd}", new { body, mood, version });

    private static async Task<NotesDto> Notes(HttpClient c, string query = "") => await (await c.GetAsync("/api/notes" + query)).Read<NotesDto>();

    private static async Task<int> Actions(HttpClient c, string module) =>
        (await (await c.GetAsync($"/api/activity/heatmap?module={module}")).Read<HeatmapDto>()).Total;

    [Fact]
    public async Task Note_AnOutdatedEdit_IsRefused()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();
        var id = Guid.NewGuid();
        var first = await (await Save(c, id, "Plan", "one")).Read<NoteDto>();
        var second = await (await Save(c, id, "Plan", "two", first.Version)).Read<NoteDto>();

        Assert.Equal(HttpStatusCode.Conflict, (await Save(c, id, "Plan", "from an old tab", first.Version)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await Save(c, id, "Plan", "created twice")).StatusCode);
        Assert.Equal("two", (await (await c.GetAsync($"/api/notes/{id}")).Read<NoteDto>()).Body);

        // Saving the same thing again changes nothing, the version included.
        Assert.Equal(second.Version, (await (await Save(c, id, "Plan", "two", second.Version)).Read<NoteDto>()).Version);
        Assert.Equal(1, await Actions(c, "notes")); // all of it is one action today

        (await c.DeleteAsync($"/api/notes/{id}")).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.NotFound, (await Save(c, id, "Plan", "late", second.Version)).StatusCode);
    }

    [Fact]
    public async Task Note_SavesAtTheSameTime_OnlyOneWins()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();
        var id = Guid.NewGuid();
        var v = (await (await Save(c, id, "x")).Read<NoteDto>()).Version;
        var codes = (await Task.WhenAll(Enumerable.Range(0, 6).Select(i => Save(c, id, $"edit {i}", version: v)))).Select(r => r.StatusCode).ToList();
        Assert.Single(codes, HttpStatusCode.OK);
        Assert.Equal(5, codes.Count(s => s == HttpStatusCode.Conflict));
    }

    [Fact]
    public async Task Notes_AreFoundWithoutDiacritics_AndByTag_PinnedFirst()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();
        await Save(c, Guid.NewGuid(), "Pinned", tags: ["home"], pinned: true);
        await Save(c, Guid.NewGuid(), "Service auto", "Mașina merge la revizie în martie", tags: [" #Auto ", "auto", "home"]);

        var all = await Notes(c);
        Assert.Equal(["Pinned", "Service auto"], all.Notes.Select(n => n.Title));
        Assert.Equal([new TagCount("auto", 1), new TagCount("home", 2)], all.Tags);
        Assert.Equal("Service auto", Assert.Single((await Notes(c, "?q=REVIZIE%20masina")).Notes).Title);
        Assert.Empty((await Notes(c, "?q=masina%20avion")).Notes);
        Assert.Equal("Service auto", Assert.Single((await Notes(c, "?tag=auto")).Notes).Title);
        Assert.Equal("Service auto", Assert.Single((await Notes(c, "?q=%23auto")).Notes).Title);
    }

    [Fact]
    public async Task Writing_IsPrivate()
    {
        using var app = new TestApp();
        var admin = await app.SetupAdminAsync();
        var ana = await app.CreateUserAsync(admin, "ana");
        var id = Guid.NewGuid();
        var note = await (await Save(admin, id, "Secret")).Read<NoteDto>();
        await Write(admin, Today, "Dear diary");

        Assert.Equal(HttpStatusCode.NotFound, (await ana.GetAsync($"/api/notes/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Save(ana, id, "Mine now", version: note.Version)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await Save(ana, id, "Mine now")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await ana.DeleteAsync($"/api/notes/{id}")).StatusCode);
        Assert.Empty((await Notes(ana, "?q=secret")).Notes);
        Assert.Empty(await (await ana.GetAsync("/api/journal/search?q=diary")).Read<List<JournalSummary>>());
        Assert.Null((await (await ana.GetAsync($"/api/journal/{Today:yyyy-MM-dd}")).Read<JournalDto>()).Version);
        (await Write(ana, Today, "My own page")).EnsureSuccessStatusCode(); // the same day, for both
        Assert.Equal(HttpStatusCode.Unauthorized, (await app.CreateClient().GetAsync("/api/notes")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await app.CreateClient().GetAsync("/api/journal/search?q=a")).StatusCode);
    }

    [Fact]
    public async Task RequestMeantForAnotherUser_IsRefused()
    {
        using var app = new TestApp();
        var admin = await app.SetupAdminAsync();
        var ana = await app.CreateUserAsync(admin, "ana");
        var adminId = (await (await admin.GetAsync("/api/auth/status")).Read<StatusDto>()).User!.Id;

        // A tab still showing the admin, in a browser where Ana has signed in since.
        ana.DefaultRequestHeaders.Add("X-User", adminId.ToString());
        Assert.Equal(HttpStatusCode.Unauthorized, (await Write(ana, Today, "the admin's words")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await ana.PostAsJsonAsync("/api/todo/items", new { title = "x" })).StatusCode);
        Assert.Equal("ana", (await (await ana.GetAsync("/api/auth/status")).Read<StatusDto>()).User!.Username);
        ana.DefaultRequestHeaders.Remove("X-User");
        Assert.Equal(HttpStatusCode.Unauthorized, (await ana.GetAsync($"/api/live?user={adminId}")).StatusCode);
        Assert.Null((await (await ana.GetAsync($"/api/journal/{Today:yyyy-MM-dd}")).Read<JournalDto>()).Version);

        admin.DefaultRequestHeaders.Add("X-User", adminId.ToString());
        (await Write(admin, Today, "the admin's words")).EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task Journal_OnePagePerDay_AndAnEmptiedOneGoesAway()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();
        var page = await (await Write(c, Today, "Good day", 4)).Read<JournalDto>();
        Assert.Equal(HttpStatusCode.Conflict, (await Write(c, Today, "a second page")).StatusCode);
        var moodOnly = await (await Write(c, Today, "", 5, page.Version)).Read<JournalDto>();
        Assert.Equal(1, await Actions(c, "journal"));

        var cleared = await (await Write(c, Today, "  ", null, moodOnly.Version)).Read<JournalDto>();
        Assert.Null(cleared.Version);
        Assert.Equal(1, await Actions(c, "journal"));
        Assert.Empty(await (await c.GetAsync($"/api/journal?from={Today:yyyy-MM-dd}&to={Today:yyyy-MM-dd}")).Read<List<JournalSummary>>());
        // A device that still had the old page must not bring it back over the empty one unseen.
        Assert.Equal(HttpStatusCode.Conflict, (await Write(c, Today, "old", null, moodOnly.Version)).StatusCode);
        (await Write(c, Today, "", 3)).EnsureSuccessStatusCode();
        Assert.Equal(1, await Actions(c, "journal")); // picking and clearing a mood is still one page, one day
    }

    [Fact]
    public async Task Journal_ShowsTheSameDateInEarlierYears()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();
        await Write(c, new(2023, 5, 4), "three");
        await Write(c, new(2024, 5, 4), "four", 2);
        await Write(c, new(2024, 5, 5), "the day after");
        await Write(c, new(2025, 5, 4), "later");
        var earlier = await (await c.GetAsync("/api/journal/2025-05-04/earlier")).Read<List<JournalSummary>>();
        Assert.Equal([new(new(2024, 5, 4), 2, "four"), new(new(2023, 5, 4), null, "three")], earlier);
    }

    [Fact]
    public async Task BadInput_Is400()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();
        Assert.Equal(HttpStatusCode.BadRequest, (await Write(c, Today.AddDays(2), "from the future")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Write(c, Today, "x", 6)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await c.GetAsync("/api/journal/2026-02-30")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await c.GetAsync("/api/journal?from=2026-01-01")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Save(c, Guid.NewGuid(), new string('x', 201))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Save(c, Guid.NewGuid(), "", new string('x', NoteEndpoints.MaxBody + 1))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Save(c, Guid.NewGuid(), "x", tags: [null!])).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await c.PostAsJsonAsync("/api/todo/items", new { title = "x", tags = new string?[] { null } })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await c.GetAsync("/api/notes?q=" + new string('x', 201))).StatusCode);
    }

    [Fact]
    public void Excerpt_ShowsTheMatch_OnOneLine()
    {
        var text = "Start.\n" + string.Join(' ', Enumerable.Repeat("umplutură", 40)) + " găsit aici\n\nfinal";
        var excerpt = TextSearch.Excerpt(text, ["gasit"]);
        Assert.StartsWith("…umplutură", excerpt);
        Assert.EndsWith("găsit aici final", excerpt);
        Assert.Equal("a b", TextSearch.Excerpt("a\n\n b", []));
    }
}
