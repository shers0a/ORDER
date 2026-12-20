using System.Net;
using System.Net.Http.Json;
using Order.Api.Activity;
using Order.Api.Auth;
using Order.Api.Data;
using Order.Api.Todo;

namespace Order.Api.Tests;

public class TodoTests
{
    private static DateOnly Today => Clock.Today(Clock.Zone("Europe/Bucharest"));

    [Fact]
    public async Task Users_CannotSeeOrTouch_EachOthersTasks()
    {
        using var app = new TestApp();
        var admin = await app.SetupAdminAsync();
        var ana = await app.CreateUserAsync(admin, "ana");

        var list = await (await admin.PostAsJsonAsync("/api/todo/lists", new { name = "Admin stuff" })).Read<ListDto>();
        var task = await (await admin.PostAsJsonAsync("/api/todo/items", new { title = "secret", listId = list.Id })).Read<ItemDto>();

        Assert.Empty(await (await ana.GetAsync("/api/todo/items")).Read<List<ItemDto>>());
        Assert.Empty(await (await ana.GetAsync("/api/todo/lists")).Read<List<ListDto>>());
        Assert.Equal(HttpStatusCode.NotFound, (await ana.GetAsync($"/api/todo/items/{task.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await ana.DeleteAsync($"/api/todo/items/{task.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await ana.PostAsync($"/api/todo/items/{task.Id}/complete", null)).StatusCode);

        // Nor attach their own task to someone else's list or task.
        Assert.Equal(HttpStatusCode.BadRequest,
            (await ana.PostAsJsonAsync("/api/todo/items", new { title = "x", listId = list.Id })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await ana.PostAsJsonAsync("/api/todo/items", new { title = "x", parentId = task.Id })).StatusCode);

        Assert.Single(await (await admin.GetAsync("/api/todo/items")).Read<List<ItemDto>>());
    }

    [Fact]
    public async Task Views_SplitTodayUpcomingAndDone()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();

        await c.PostAsJsonAsync("/api/todo/items", new { title = "overdue", dueDate = Today.AddDays(-2) });
        await c.PostAsJsonAsync("/api/todo/items", new { title = "today", dueDate = Today });
        await c.PostAsJsonAsync("/api/todo/items", new { title = "later", dueDate = Today.AddDays(3) });
        var done = await (await c.PostAsJsonAsync("/api/todo/items", new { title = "finished", dueDate = Today })).Read<ItemDto>();
        (await c.PostAsync($"/api/todo/items/{done.Id}/complete", null)).EnsureSuccessStatusCode();

        var today = await (await c.GetAsync("/api/todo/items?view=today")).Read<List<ItemDto>>();
        Assert.Equal(["overdue", "today"], today.Select(i => i.Title));
        Assert.Equal(["later"], (await (await c.GetAsync("/api/todo/items?view=upcoming")).Read<List<ItemDto>>()).Select(i => i.Title));
        Assert.Equal(["finished"], (await (await c.GetAsync("/api/todo/items?view=done")).Read<List<ItemDto>>()).Select(i => i.Title));
    }

    [Fact]
    public async Task CompletingRepeatingTask_SchedulesNext_WithFreshSubtasks()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();

        var task = await (await c.PostAsJsonAsync("/api/todo/items",
            new { title = "water plants", dueDate = Today.AddDays(-3), repeat = "daily", tags = new[] { "#Home" } })).Read<ItemDto>();
        await c.PostAsJsonAsync("/api/todo/items", new { title = "balcony", parentId = task.Id });

        var result = await (await c.PostAsync($"/api/todo/items/{task.Id}/complete", null)).Read<CompleteResult>();

        Assert.Equal(TodoStatus.Done, result.Completed.Status);
        Assert.NotNull(result.Next);
        Assert.Equal(Today.AddDays(1), result.Next.DueDate); // overdue occurrences are skipped
        Assert.Equal(["home"], result.Next.Tags);
        var subtask = Assert.Single(result.Next.Subtasks);
        Assert.Equal(TodoStatus.Todo, subtask.Status);
    }

    [Fact]
    public async Task Subtasks_AreOneLevelDeep()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();
        var parent = await (await c.PostAsJsonAsync("/api/todo/items", new { title = "parent" })).Read<ItemDto>();
        var child = await (await c.PostAsJsonAsync("/api/todo/items", new { title = "child", parentId = parent.Id })).Read<ItemDto>();

        var res = await c.PostAsJsonAsync("/api/todo/items", new { title = "grandchild", parentId = child.Id });
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);

        var all = await (await c.GetAsync("/api/todo/items")).Read<List<ItemDto>>();
        Assert.Equal("child", Assert.Single(Assert.Single(all).Subtasks).Title);
    }

    [Fact]
    public async Task DeletingList_MovesTasksToInbox()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();
        var list = await (await c.PostAsJsonAsync("/api/todo/lists", new { name = "Trip" })).Read<ListDto>();
        await c.PostAsJsonAsync("/api/todo/items", new { title = "pack", listId = list.Id });

        (await c.DeleteAsync($"/api/todo/lists/{list.Id}")).EnsureSuccessStatusCode();

        var inbox = await (await c.GetAsync("/api/todo/items?view=inbox")).Read<List<ItemDto>>();
        Assert.Equal("pack", Assert.Single(inbox).Title);
    }

    [Fact]
    public async Task Activity_CountsCreatedAndCompletedTasks()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();
        var task = await (await c.PostAsJsonAsync("/api/todo/items", new { title = "a" })).Read<ItemDto>();
        await c.PostAsync($"/api/todo/items/{task.Id}/complete", null);

        var heatmap = await (await c.GetAsync("/api/activity/heatmap")).Read<HeatmapDto>();
        Assert.Equal(2, heatmap.Total);
        Assert.Equal(1, heatmap.CurrentStreak);
        Assert.Equal(new HeatmapDay(Today, 2), Assert.Single(heatmap.Days));
    }
}

public class UnitTests
{
    [Theory]
    [InlineData("2026-01-31", RepeatFrequency.Monthly, 1, "2026-01-01", "2026-02-28")]
    [InlineData("2026-03-02", RepeatFrequency.Weekly, 2, "2026-03-01", "2026-03-16")]
    [InlineData("2026-03-01", RepeatFrequency.Weekly, 1, "2026-03-20", "2026-03-22")]
    public void NextDue(string due, RepeatFrequency f, int interval, string today, string expected) =>
        Assert.Equal(DateOnly.Parse(expected), Recurrence.NextDue(DateOnly.Parse(due), f, interval, DateOnly.Parse(today)));

    [Fact]
    public void Streaks()
    {
        var today = new DateOnly(2026, 12, 20);
        DateOnly[] days = [new(2026, 12, 1), new(2026, 12, 2), new(2026, 12, 3), new(2026, 12, 18), new(2026, 12, 19)];
        Assert.Equal((2, 3), ActivityEndpoints.Streaks(days, today));
        Assert.Equal((0, 3), ActivityEndpoints.Streaks(days[..3], today));
    }
}
