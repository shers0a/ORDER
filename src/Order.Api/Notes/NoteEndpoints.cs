using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using Order.Api.Activity;
using Order.Api.Common;
using Order.Api.Data;

namespace Order.Api.Notes;

public record NoteDto(Guid Id, string Title, string Body, List<string> Tags, bool Pinned, DateTime UpdatedAt, Guid Version)
{
    public static NoteDto From(Note n) =>
        new(n.Id, n.Title, n.Body, n.Tags, n.Pinned, DateTime.SpecifyKind(n.UpdatedAt, DateTimeKind.Utc), n.Version);
}

public record NoteSummary(Guid Id, string Title, string Excerpt, List<string> Tags, bool Pinned, DateTime UpdatedAt);
public record TagCount(string Name, int Count);
public record NotesDto(List<NoteSummary> Notes, List<TagCount> Tags);

/// <summary>Version: the one this edit started from; none for a new note.</summary>
public record NoteInput(string? Title, string? Body, List<string>? Tags, bool Pinned, Guid? Version);

public static class NoteEndpoints
{
    public const int MaxBody = 100_000;

    public static void MapNotes(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/notes").RequireAuthorization();
        g.MapGet("/", List);
        g.MapGet("/{id:guid}", Get);
        g.MapPut("/{id:guid}", Save);
        g.MapDelete("/{id:guid}", Delete);
    }

    /// <summary>Pinned first, then the latest edited. The tags are those of all notes, whatever the filter.</summary>
    private static async Task<Results<Ok<NotesDto>, ValidationProblem>> List(AppDb db, string? q, string? tag)
    {
        if (q?.Length > TextSearch.MaxQuery) return Errors.Single("q", "too_long");
        var words = TextSearch.Words(q);
        var wanted = tag?.Trim().ToLowerInvariant();

        var notes = new List<NoteSummary>();
        var tags = new Dictionary<string, int>();
        await foreach (var n in db.Notes.AsNoTracking().OrderByDescending(n => n.Pinned).ThenByDescending(n => n.UpdatedAt).AsAsyncEnumerable())
        {
            foreach (var t in n.Tags) tags[t] = tags.GetValueOrDefault(t) + 1;
            if (!string.IsNullOrEmpty(wanted) && !n.Tags.Contains(wanted)) continue;
            if (!TextSearch.Matches(words, [n.Title, n.Body, .. n.Tags])) continue;
            notes.Add(new NoteSummary(n.Id, n.Title, TextSearch.Excerpt(n.Body, words), n.Tags, n.Pinned,
                DateTime.SpecifyKind(n.UpdatedAt, DateTimeKind.Utc)));
        }
        return TypedResults.Ok(new NotesDto(notes, [.. tags.OrderBy(t => t.Key).Select(t => new TagCount(t.Key, t.Value))]));
    }

    private static async Task<Results<Ok<NoteDto>, NotFound>> Get(Guid id, AppDb db) =>
        await db.Notes.AsNoTracking().SingleOrDefaultAsync(n => n.Id == id) is { } note
            ? TypedResults.Ok(NoteDto.From(note)) : TypedResults.NotFound();

    /// <summary>
    /// Creates (no version; the client picks the id, so a retry can't make a second note) or updates. 409 when the note
    /// has moved on since the version the edit started from: another device saved it, and must not be overwritten unseen.
    /// </summary>
    private static async Task<Results<Ok<NoteDto>, NotFound, Conflict, ValidationProblem>> Save(
        Guid id, NoteInput input, AppDb db, ActivityLog activity)
    {
        string title = input.Title ?? "", body = input.Body ?? "";
        if (input.Tags?.Contains(null!) == true) return Errors.Single("tags", "invalid");
        var tags = (input.Tags ?? []).Select(t => t.Trim().TrimStart('#').ToLowerInvariant()).Where(t => t.Length > 0).Distinct().ToList();
        var errors = new Errors()
            .When(title.Length > 200, "title", "too_long")
            .When(body.Length > MaxBody, "body", "text_too_long")
            .When(tags.Count > 20 || tags.Any(t => t.Length > 40), "tags", "invalid");
        if (errors.Any) return errors.Problem();

        var note = await db.Notes.SingleOrDefaultAsync(n => n.Id == id);
        if (note is null && input.Version is not null) return TypedResults.NotFound();
        if (note?.Version != input.Version) return TypedResults.Conflict();

        var isNew = note is null;
        if (note is null) db.Notes.Add(note = new Note { Id = id });
        var written = isNew || note.Title != title || note.Body != body || !note.Tags.SequenceEqual(tags);
        if (!written && note.Pinned == input.Pinned) return TypedResults.Ok(NoteDto.From(note));

        if (written) await activity.RecordOnceAsync(Modules.Notes, $"write {id}");
        (note.Title, note.Body, note.Tags, note.Pinned, note.Version) = (title, body, tags, input.Pinned, Guid.NewGuid());
        if (written) note.UpdatedAt = DateTime.UtcNow; // pinning alone doesn't make it "edited"
        try
        {
            await db.SaveChangesAsync();
        }
        catch (DbUpdateException) // another save got in between the read and the write
        {
            return TypedResults.Conflict();
        }
        return TypedResults.Ok(NoteDto.From(note));
    }

    private static async Task<Results<NoContent, NotFound>> Delete(Guid id, AppDb db) =>
        await db.Notes.Where(n => n.Id == id).ExecuteDeleteAsync() == 0 ? TypedResults.NotFound() : TypedResults.NoContent();
}
