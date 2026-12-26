using Microsoft.AspNetCore.Http.HttpResults;

namespace Order.Api.Backups;

public record BackupStatus(DateTime? LastAt, long LastSize, int Count, long TotalSize, string Folder, bool Failed)
{
    public static BackupStatus Of(BackupStore store)
    {
        List<Backup> all;
        try
        {
            all = store.List();
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            return new(null, 0, 0, 0, store.Folder, Failed: true); // a folder we can't read is a failing backup, not a broken page
        }
        // Not one from the future (a clock that was wrong once): it would hide that backups have stopped.
        var last = all.FirstOrDefault(b => b.At <= DateTime.UtcNow);
        return new(last?.At, last?.Size ?? 0, all.Count, all.Sum(b => b.Size), store.Folder, store.Failed);
    }
}

/// <summary>
/// The admin sees that backups work and can make one now, but not download one: a backup holds everyone's private
/// data, which the admin can't see in the app. Reaching the files takes access to the server itself.
/// </summary>
public static class BackupEndpoints
{
    public static void MapBackups(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/admin/backups").RequireAuthorization("admin");
        g.MapGet("/", (BackupStore store) => BackupStatus.Of(store));
        g.MapPost("/", Create);
    }

    private static async Task<Results<Ok<BackupStatus>, ProblemHttpResult>> Create(BackupStore store)
    {
        try
        {
            await store.CreateAsync();
            return TypedResults.Ok(BackupStatus.Of(store));
        }
        catch (Exception)
        {
            // The store has logged why (disk full, folder not writable).
            return TypedResults.Problem(statusCode: StatusCodes.Status500InternalServerError, extensions:
                new Dictionary<string, object?> { ["errors"] = new Dictionary<string, string[]> { ["backup"] = ["backup_failed"] } });
        }
    }
}
