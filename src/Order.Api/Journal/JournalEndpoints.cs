using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using Order.Api.Activity;
using Order.Api.Auth;
using Order.Api.Common;
using Order.Api.Data;
using Order.Api.Notes;

namespace Order.Api.Journal;

/// <summary>A day's page. A day nobody wrote on is an empty page without a version, not a 404.</summary>
public record JournalDto(DateOnly Day, string Body, int? Mood, Guid? Version)
{
    public static JournalDto From(JournalEntry e) => new(e.Day, e.Body, e.Mood, e.Version);
    public static JournalDto Empty(DateOnly day) => new(day, "", null, null);
}

public record JournalSummary(DateOnly Day, int? Mood, string Excerpt);

/// <summary>Version: the one this edit started from; none for a page that was empty.</summary>
public record JournalInput(string? Body, int? Mood, Guid? Version);

public static class JournalEndpoints
{
    public static void MapJournal(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/journal").RequireAuthorization();
        g.MapGet("/", List);
        g.MapGet("/search", Search);
        g.MapGet("/{day}", Get);
        g.MapGet("/{day}/earlier", Earlier);
        g.MapPut("/{day}", Save);
    }

    /// <summary>The written days between two dates, for the month view.</summary>
    private static async Task<Results<Ok<List<JournalSummary>>, ValidationProblem>> List(AppDb db, string? from, string? to)
    {
        var (start, end) = (Days.Parse(from), Days.Parse(to));
        var errors = new Errors().When(start is null, "from", "invalid")
            .When(end is null || end < start || end.Value.DayNumber - start?.DayNumber > 366, "to", "invalid");
        if (errors.Any) return errors.Problem();
        return TypedResults.Ok(await Summaries(db.JournalEntries.Where(e => e.Day >= start && e.Day <= end).OrderBy(e => e.Day)));
    }

    private static async Task<Results<Ok<List<JournalSummary>>, ValidationProblem>> Search(AppDb db, string? q)
    {
        if (q?.Length > TextSearch.MaxQuery) return Errors.Single("q", "too_long");
        var words = TextSearch.Words(q);
        var found = new List<JournalSummary>();
        if (words.Length == 0) return TypedResults.Ok(found);
        await foreach (var e in db.JournalEntries.AsNoTracking().OrderByDescending(e => e.Day).AsAsyncEnumerable())
        {
            if (!TextSearch.Matches(words, e.Body)) continue;
            found.Add(new JournalSummary(e.Day, e.Mood, TextSearch.Excerpt(e.Body, words)));
            if (found.Count == 100) break;
        }
        return TypedResults.Ok(found);
    }

    private static async Task<Results<Ok<JournalDto>, ValidationProblem>> Get(string day, AppDb db)
    {
        if (Days.Parse(day) is not { } d) return Errors.Single("day", "invalid");
        var entry = await db.JournalEntries.AsNoTracking().SingleOrDefaultAsync(e => e.Day == d);
        return TypedResults.Ok(entry is null ? JournalDto.Empty(d) : JournalDto.From(entry));
    }

    /// <summary>The same date in earlier years, newest first.</summary>
    private static async Task<Results<Ok<List<JournalSummary>>, ValidationProblem>> Earlier(string day, AppDb db)
    {
        if (Days.Parse(day) is not { } d) return Errors.Single("day", "invalid");
        return TypedResults.Ok(await Summaries(db.JournalEntries
            .Where(e => e.Day < d && e.Day.Month == d.Month && e.Day.Day == d.Day).OrderByDescending(e => e.Day)));
    }

    /// <summary>Writes the page; an emptied page is removed. 409 when another device changed it meanwhile (see notes).</summary>
    private static async Task<Results<Ok<JournalDto>, Conflict, ValidationProblem>> Save(
        string day, JournalInput input, AppDb db, ActivityLog activity, UserContext me)
    {
        if (Days.Parse(day) is not { } d) return Errors.Single("day", "invalid");
        var body = input.Body ?? "";
        var errors = new Errors()
            .When(d > await me.TodayAsync(), "day", "future")
            .When(body.Length > NoteEndpoints.MaxBody, "body", "text_too_long")
            .When(input.Mood is < 1 or > 5, "mood", "invalid");
        if (errors.Any) return errors.Problem();

        var entry = await db.JournalEntries.SingleOrDefaultAsync(e => e.Day == d);
        if (entry?.Version != input.Version) return TypedResults.Conflict();

        var empty = string.IsNullOrWhiteSpace(body) && input.Mood is null;
        if (entry is null)
        {
            if (empty) return TypedResults.Ok(JournalDto.Empty(d));
            db.JournalEntries.Add(entry = new JournalEntry { Day = d });
        }
        else if (empty)
        {
            db.JournalEntries.Remove(entry);
        }
        else if (entry.Body == body && entry.Mood == input.Mood)
        {
            return TypedResults.Ok(JournalDto.From(entry));
        }

        if (!empty) await activity.RecordOnceAsync(Modules.Journal, $"write {d:yyyy-MM-dd}");
        if (!empty) (entry.Body, entry.Mood, entry.UpdatedAt, entry.Version) = (body, input.Mood, DateTime.UtcNow, Guid.NewGuid());
        try
        {
            await db.SaveChangesAsync();
        }
        catch (DbUpdateException) // another save got in between the read and the write
        {
            return TypedResults.Conflict();
        }
        return TypedResults.Ok(empty ? JournalDto.Empty(d) : JournalDto.From(entry));
    }

    private static async Task<List<JournalSummary>> Summaries(IQueryable<JournalEntry> entries) =>
        (await entries.Select(e => new { e.Day, e.Mood, Start = e.Body.Substring(0, 400) }).ToListAsync())
        .ConvertAll(e => new JournalSummary(e.Day, e.Mood, TextSearch.Excerpt(e.Start, [])));
}
