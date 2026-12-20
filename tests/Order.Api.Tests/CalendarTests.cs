using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Order.Api.Auth;
using Order.Api.Calendar;
using Order.Api.Data;
using Order.Api.Dev;
using Order.Api.Todo;

namespace Order.Api.Tests;

public class CalendarTests
{
    private static object NewEvent(string title, string start, string end, bool allDay = false, string repeat = "none",
        string? repeatUntil = null) => new { title, start, end, allDay, repeat, repeatUntil };

    private static async Task<CalendarDto> Range(HttpClient c, string from, string to) =>
        await (await c.GetAsync($"/api/calendar?from={from}&to={to}")).Read<CalendarDto>();

    [Fact]
    public async Task Events_ArePrivate()
    {
        using var app = new TestApp();
        var admin = await app.SetupAdminAsync();
        var ana = await app.CreateUserAsync(admin, "ana");
        var e = await (await admin.PostAsJsonAsync("/api/calendar/events",
            NewEvent("Dentist", "2026-03-10T14:00", "2026-03-10T15:00"))).Read<EventDto>();

        Assert.Empty((await Range(ana, "2026-03-01", "2026-03-31")).Events);
        Assert.Equal(HttpStatusCode.NotFound, (await ana.GetAsync($"/api/calendar/events/{e.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await ana.DeleteAsync($"/api/calendar/events/{e.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,
            (await ana.PutAsJsonAsync($"/api/calendar/events/{e.Id}", NewEvent("mine now", "2026-03-10T14:00", "2026-03-10T15:00"))).StatusCode);
        Assert.Single((await Range(admin, "2026-03-01", "2026-03-31")).Events);
    }

    [Fact]
    public async Task Range_ReturnsOverlappingEvents_AndTasksDue()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();
        await c.PostAsJsonAsync("/api/calendar/events", NewEvent("in", "2026-03-10T14:00", "2026-03-10T15:00"));
        await c.PostAsJsonAsync("/api/calendar/events", NewEvent("before", "2026-02-27T14:00", "2026-02-27T15:00"));
        await c.PostAsJsonAsync("/api/calendar/events", NewEvent("overnight into range", "2026-02-28T22:00", "2026-03-01T02:00"));
        await c.PostAsJsonAsync("/api/calendar/events", NewEvent("trip", "2026-02-25", "2026-03-02", allDay: true));
        await c.PostAsJsonAsync("/api/todo/items", new { title = "task due", dueDate = "2026-03-05" });
        await c.PostAsJsonAsync("/api/todo/items", new { title = "task later", dueDate = "2026-04-05" });

        var march = await Range(c, "2026-03-01", "2026-03-31");

        Assert.Equal(["in", "overnight into range", "trip"], march.Events.Select(o => o.Event.Title).Order(StringComparer.Ordinal));
        Assert.Equal("task due", Assert.Single(march.Tasks).Title);
    }

    [Fact]
    public async Task RepeatingEvents_ExpandIntoOccurrences_UntilTheEndDate()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();
        await c.PostAsJsonAsync("/api/calendar/events",
            NewEvent("gym", "2026-03-03T18:00", "2026-03-03T19:30", repeat: "weekly", repeatUntil: "2026-03-24"));

        var march = await Range(c, "2026-03-01", "2026-03-31");
        Assert.Equal(
            [new DateTime(2026, 3, 3, 18, 0, 0), new(2026, 3, 10, 18, 0, 0), new(2026, 3, 17, 18, 0, 0), new(2026, 3, 24, 18, 0, 0)],
            march.Events.Select(o => o.Start));
        Assert.All(march.Events, o => Assert.Equal(TimeSpan.FromMinutes(90), o.End - o.Start));
    }

    [Fact]
    public async Task Validation_RejectsEndBeforeStart_AndTimesWithAnOffset()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();
        Assert.Equal(HttpStatusCode.BadRequest,
            (await c.PostAsJsonAsync("/api/calendar/events", NewEvent("x", "2026-03-03T18:00", "2026-03-03T17:00"))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await c.PostAsJsonAsync("/api/calendar/events", NewEvent("x", "2026-03-03T18:00Z", "2026-03-03T19:00Z"))).StatusCode);
    }

    [Fact]
    public async Task Update_And_Delete()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();
        var e = await (await c.PostAsJsonAsync("/api/calendar/events", NewEvent("a", "2026-03-03T18:00", "2026-03-03T19:00"))).Read<EventDto>();

        var updated = await (await c.PutAsJsonAsync($"/api/calendar/events/{e.Id}",
            NewEvent("b", "2026-03-04", "2026-03-05", allDay: true))).Read<EventDto>();
        Assert.Equal("b", updated.Title);
        Assert.True(updated.AllDay);
        Assert.Equal(new DateTime(2026, 3, 5), updated.End);

        (await c.DeleteAsync($"/api/calendar/events/{e.Id}")).EnsureSuccessStatusCode();
        Assert.Empty((await Range(c, "2026-03-01", "2026-03-31")).Events);
    }
}

public class OccurrenceTests
{
    private static CalendarEvent Ev(DateTime start, DateTime end, RepeatFrequency repeat, bool allDay = false, DateOnly? until = null, int interval = 1) =>
        new() { Title = "e", Start = start, End = end, Repeat = repeat, AllDay = allDay, RepeatUntil = until, RepeatInterval = interval };

    [Fact]
    public void Monthly_OnThe31st_ClampsInShortMonths_WithoutDrifting()
    {
        var e = Ev(new(2026, 1, 31, 10, 0, 0), new(2026, 1, 31, 11, 0, 0), RepeatFrequency.Monthly);
        var starts = Occurrences.Expand(e, new(2026, 1, 1), new(2026, 4, 30)).Select(o => o.Start.Date).ToList();
        Assert.Equal([new DateTime(2026, 1, 31), new(2026, 2, 28), new(2026, 3, 31), new(2026, 4, 30)], starts);
    }

    [Fact]
    public void Daily_FarInTheFuture_JumpsStraightToTheRange()
    {
        var e = Ev(new(2020, 1, 1, 8, 0, 0), new(2020, 1, 1, 8, 30, 0), RepeatFrequency.Daily, interval: 2);
        var occ = Occurrences.Expand(e, new(2030, 6, 1), new(2030, 6, 7)).ToList();
        Assert.Equal(4, occ.Count); // every other day over 7 days
        Assert.All(occ, o => Assert.Equal(new TimeSpan(8, 0, 0), o.Start.TimeOfDay));
    }

    [Fact]
    public void MultiDayAllDayEvent_TouchesEveryDayItCovers()
    {
        var e = Ev(new(2026, 3, 1), new(2026, 3, 3), RepeatFrequency.None, allDay: true);
        Assert.Single(Occurrences.Expand(e, new(2026, 3, 3), new(2026, 3, 3)));
        Assert.Empty(Occurrences.Expand(e, new(2026, 3, 4), new(2026, 3, 10)));
    }

    [Fact]
    public void Yearly_StopsAfterUntil()
    {
        var e = Ev(new(2026, 5, 2), new(2026, 5, 2), RepeatFrequency.Yearly, allDay: true, until: new(2028, 1, 1));
        Assert.Equal(2, Occurrences.Expand(e, new(2026, 1, 1), new(2035, 12, 31)).Count());
    }
}

public class DemoSeedTests
{
    private sealed class DemoApp : WebApplicationFactory<Program>
    {
        public readonly string DataDir = Path.Combine(Path.GetTempPath(), "order-demo-" + Guid.NewGuid().ToString("N"));

        protected override void ConfigureWebHost(IWebHostBuilder builder) => builder
            .UseSetting("Order:DataDir", DataDir).UseSetting("Order:SeedDemo", "true").UseEnvironment("Development");

        protected override void Dispose(bool disposing)
        {
            base.Dispose(disposing);
            Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
            if (Directory.Exists(DataDir)) Directory.Delete(DataDir, true);
        }
    }

    [Fact]
    public async Task DemoAccounts_CanSignIn_AndSeeTheirOwnData()
    {
        using var app = new DemoApp();
        foreach (var (username, _, isAdmin, _) in DemoSeed.Accounts)
        {
            var c = app.CreateClient();
            var me = await (await c.PostAsJsonAsync("/api/auth/login", new { username, password = DemoSeed.Password })).Read<UserDto>();
            Assert.Equal(isAdmin, me.IsAdmin);
            Assert.NotEmpty(await (await c.GetAsync("/api/todo/items")).Read<List<ItemDto>>());
        }

        var alex = app.CreateClient();
        await alex.PostAsJsonAsync("/api/auth/login", new { username = "admin", password = DemoSeed.Password });
        var today = Clock.Today(Clock.Zone("Europe/Bucharest"));
        var week = await (await alex.GetAsync($"/api/calendar?from={today:yyyy-MM-dd}&to={today.AddDays(6):yyyy-MM-dd}")).Read<CalendarDto>();
        Assert.Contains(week.Events, o => o.Event.Title == "Lunch with Ana");
    }
}
