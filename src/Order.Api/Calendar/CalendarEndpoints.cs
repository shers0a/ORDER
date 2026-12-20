using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using Order.Api.Activity;
using Order.Api.Common;
using Order.Api.Data;

namespace Order.Api.Calendar;

public record EventDto(
    Guid Id, string Title, string? Description, string? Location, DateTime Start, DateTime End, bool AllDay,
    string? Color, RepeatFrequency Repeat, int RepeatInterval, DateOnly? RepeatUntil)
{
    public static EventDto From(CalendarEvent e) => new(
        e.Id, e.Title, e.Description, e.Location, e.Start, e.End, e.AllDay, e.Color, e.Repeat, e.RepeatInterval, e.RepeatUntil);
}

/// <summary>One occurrence of an event: for a repeating event, Start and End differ from the event's own.</summary>
public record OccurrenceDto(DateTime Start, DateTime End, EventDto Event);

public record TaskDueDto(Guid Id, string Title, DateOnly DueDate, TodoStatus Status, int Priority, Guid? ListId);

public record CalendarDto(DateOnly From, DateOnly To, List<OccurrenceDto> Events, List<TaskDueDto> Tasks);

/// <summary>Times are local wall-clock times without an offset, e.g. "2026-12-21T09:30".</summary>
public record EventInput(
    string Title, string? Description, string? Location, DateTime Start, DateTime End, bool AllDay, string? Color,
    RepeatFrequency? Repeat, int? RepeatInterval, DateOnly? RepeatUntil);

public static class CalendarEndpoints
{
    public static void MapCalendar(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/calendar").RequireAuthorization();
        g.MapGet("/", Range);
        g.MapGet("/events/{id:guid}", Get);
        g.MapPost("/events", Create);
        g.MapPut("/events/{id:guid}", Update);
        g.MapDelete("/events/{id:guid}", Delete);
    }

    /// <summary>Everything on the calendar between two days (inclusive): event occurrences, and tasks due then.</summary>
    private static async Task<Results<Ok<CalendarDto>, ValidationProblem>> Range(AppDb db, DateOnly from, DateOnly to)
    {
        if (to < from || to.DayNumber - from.DayNumber > 400) return Errors.Single("to", "invalid");

        var rangeEnd = to.AddDays(1).ToDateTime(TimeOnly.MinValue);
        var rangeStart = from.ToDateTime(TimeOnly.MinValue);

        // A rough cut in SQL, Occurrences.Expand does the exact work: events that start before the range ends and
        // either end at most a day before it (all-day ends are inclusive) or repeat into it. An occurrence lasts at
        // most 366 days, so one starting more than 367 days before the range cannot reach it.
        var oneOffEnd = rangeStart.AddDays(-1);
        var lastUsefulUntil = from.AddDays(-367);
        var candidates = await db.CalendarEvents
            .Where(e => e.Start < rangeEnd)
            .Where(e => (e.Repeat == RepeatFrequency.None && e.End >= oneOffEnd)
                || (e.Repeat != RepeatFrequency.None && (e.RepeatUntil == null || e.RepeatUntil >= lastUsefulUntil)))
            .ToListAsync();

        var events = candidates
            .SelectMany(e => Occurrences.Expand(e, from, to).Select(o => new OccurrenceDto(o.Start, o.End, EventDto.From(e))))
            .OrderBy(o => o.Start).ThenByDescending(o => o.Event.AllDay)
            .ToList();

        var tasks = await db.TodoItems
            .Where(i => i.ParentId == null && i.DueDate != null && i.DueDate >= from && i.DueDate <= to)
            .OrderBy(i => i.DueDate).ThenByDescending(i => i.Priority)
            .Select(i => new TaskDueDto(i.Id, i.Title, i.DueDate!.Value, i.Status, i.Priority, i.ListId))
            .ToListAsync();

        return TypedResults.Ok(new CalendarDto(from, to, events, tasks));
    }

    private static async Task<Results<Ok<EventDto>, NotFound>> Get(Guid id, AppDb db)
    {
        var e = await db.CalendarEvents.SingleOrDefaultAsync(x => x.Id == id);
        return e is null ? TypedResults.NotFound() : TypedResults.Ok(EventDto.From(e));
    }

    private static async Task<Results<Ok<EventDto>, ValidationProblem>> Create(EventInput input, AppDb db, ActivityLog activity)
    {
        if (Validate(input) is { Any: true } errors) return errors.Problem();
        var e = new CalendarEvent { Title = input.Title.Trim() };
        Apply(e, input);
        db.CalendarEvents.Add(e);
        await activity.RecordAsync(Modules.Calendar, "create");
        await db.SaveChangesAsync();
        return TypedResults.Ok(EventDto.From(e));
    }

    /// <summary>Changes the whole event; for a repeating event, every occurrence.</summary>
    private static async Task<Results<Ok<EventDto>, NotFound, ValidationProblem>> Update(Guid id, EventInput input, AppDb db)
    {
        if (Validate(input) is { Any: true } errors) return errors.Problem();
        var e = await db.CalendarEvents.SingleOrDefaultAsync(x => x.Id == id);
        if (e is null) return TypedResults.NotFound();
        e.Title = input.Title.Trim();
        Apply(e, input);
        await db.SaveChangesAsync();
        return TypedResults.Ok(EventDto.From(e));
    }

    private static async Task<Results<NoContent, NotFound>> Delete(Guid id, AppDb db)
    {
        var deleted = await db.CalendarEvents.Where(x => x.Id == id).ExecuteDeleteAsync();
        return deleted == 0 ? TypedResults.NotFound() : TypedResults.NoContent();
    }

    private static void Apply(CalendarEvent e, EventInput input)
    {
        e.Description = string.IsNullOrWhiteSpace(input.Description) ? null : input.Description.Trim();
        e.Location = string.IsNullOrWhiteSpace(input.Location) ? null : input.Location.Trim();
        e.AllDay = input.AllDay;
        e.Start = Normalize(input.Start, input.AllDay);
        e.End = Normalize(input.End, input.AllDay);
        e.Color = string.IsNullOrWhiteSpace(input.Color) ? null : input.Color;
        e.Repeat = input.Repeat ?? RepeatFrequency.None;
        e.RepeatInterval = input.RepeatInterval ?? 1;
        e.RepeatUntil = e.Repeat == RepeatFrequency.None ? null : input.RepeatUntil;
    }

    /// <summary>Whole minutes; all-day events at midnight.</summary>
    private static DateTime Normalize(DateTime t, bool allDay) =>
        allDay ? t.Date : new DateTime(t.Year, t.Month, t.Day, t.Hour, t.Minute, 0, DateTimeKind.Unspecified);

    private static Errors Validate(EventInput input)
    {
        var start = Normalize(input.Start, input.AllDay);
        var end = Normalize(input.End, input.AllDay);
        return new Errors()
            .When(string.IsNullOrWhiteSpace(input.Title) || input.Title.Trim().Length > 200, "title", "invalid")
            .When(input.Description is { Length: > 10_000 }, "description", "too_long")
            .When(input.Location is { Length: > 200 }, "location", "too_long")
            // Wall-clock times only: a "Z" or an offset would silently shift the event.
            .When(input.Start.Kind != DateTimeKind.Unspecified || input.Start == default, "start", "invalid")
            .When(input.End.Kind != DateTimeKind.Unspecified, "end", "invalid")
            .When(end < start, "end", "before_start")
            .When((end - start).TotalDays > 366, "end", "too_long")
            .When(input.Color is { Length: > 32 }, "color", "invalid")
            .When(input.RepeatInterval is < 1 or > 365, "repeatInterval", "invalid")
            .When(input.RepeatUntil is { } until && until < DateOnly.FromDateTime(start), "repeatUntil", "before_start");
    }
}
