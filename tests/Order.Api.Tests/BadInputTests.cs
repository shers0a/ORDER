using System.Net;
using System.Net.Http.Json;
using System.Text;
using Order.Api.Calendar;

namespace Order.Api.Tests;

/// <summary>Whatever a client sends, the answer is a 4xx that says what was wrong, never a 500.</summary>
public class BadInputTests
{
    [Theory]
    [InlineData("from=garbage&to=2026-03-31", "from")]
    [InlineData("to=2026-03-31", "from")]
    [InlineData("from=2026-03-01", "to")]
    [InlineData("from=2026-02-30&to=2026-03-31", "from")]
    [InlineData("from=9999-12-01&to=9999-12-31", "from")]
    [InlineData("from=0001-01-01&to=0001-01-31", "from")]
    [InlineData("from=2026-03-31&to=2026-03-01", "to")]
    public async Task CalendarRange_RejectsBadDays_With400(string query, string field)
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();

        var res = await c.GetAsync($"/api/calendar?{query}");

        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        Assert.Contains($"\"{field}\"", await res.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task MalformedJson_Is400()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();

        var res = await c.PostAsync("/api/calendar/events", new StringContent("{ not json", Encoding.UTF8, "application/json"));

        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Fact]
    public async Task MalformedQueryValue_Is400()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();

        var res = await c.GetAsync("/api/activity/heatmap?from=garbage");
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        Assert.Contains("\"from\"", await res.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.BadRequest, (await c.GetAsync("/api/activity/heatmap?to=0001-01-01")).StatusCode);
    }

    [Fact]
    public async Task RepeatingTask_AtTheEndOfTime_JustEnds()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();
        var item = await (await c.PostAsJsonAsync("/api/todo/items",
            new { title = "x", dueDate = "9000-12-31", repeat = "yearly", repeatInterval = 365 })).Read<Order.Api.Todo.ItemDto>();

        var done = await (await c.PostAsync($"/api/todo/items/{item.Id}/complete", null)).Read<Order.Api.Todo.CompleteResult>();

        Assert.Null(done.Next);
    }

    [Theory]
    [InlineData("lol; anything", false)]
    [InlineData("#12345", false)]
    [InlineData("url(x)", false)]
    [InlineData("blue", true)]
    [InlineData("#E91E63", true)]
    [InlineData(null, true)]
    public async Task EventColor_IsAPresetOrAHexColor(string? color, bool ok)
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();

        var res = await c.PostAsJsonAsync("/api/calendar/events",
            new { title = "x", start = "2026-03-10T14:00", end = "2026-03-10T15:00", color });

        Assert.Equal(ok ? HttpStatusCode.OK : HttpStatusCode.BadRequest, res.StatusCode);
        if (ok) Assert.Equal(color?.ToLowerInvariant(), (await res.Read<EventDto>()).Color);
    }

    [Fact]
    public async Task UnknownRepeatValues_AreRejected()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();

        var ev = await c.PostAsJsonAsync("/api/calendar/events",
            new { title = "x", start = "2026-03-10T14:00", end = "2026-03-10T15:00", repeat = 99 });
        var task = await c.PostAsJsonAsync("/api/todo/items", new { title = "x", repeat = 99 });
        var far = await c.PostAsJsonAsync("/api/todo/items", new { title = "x", dueDate = "9999-12-31", repeat = "daily" });
        var farEvent = await c.PostAsJsonAsync("/api/calendar/events",
            new { title = "x", start = "9999-12-31T22:00", end = "9999-12-31T23:00", repeat = "daily" });

        Assert.Equal(HttpStatusCode.BadRequest, ev.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, task.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, far.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, farEvent.StatusCode);
    }
}
