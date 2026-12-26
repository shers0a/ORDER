using System.Globalization;
using Microsoft.Data.Sqlite;

namespace Order.Api.Backups;

/// <summary>One backup file. The time comes from its name, so copying the files around doesn't change it.</summary>
public record Backup(string Path, DateTime At, long Size);

/// <summary>
/// Copies of the database in one folder, made while the app keeps running. Each is a complete SQLite file:
/// to restore one, stop the app and put it in place of order.db (see the README).
/// </summary>
public sealed class BackupStore(string database, string folder, TimeProvider clock, ILogger<BackupStore> logger)
{
    private const string Prefix = "order-", Extension = ".db", TimeFormat = "yyyy-MM-dd-HHmmss";
    private readonly SemaphoreSlim _one = new(1, 1);

    public string Folder => folder;

    /// <summary>Whether the latest attempt failed: the admin should know before they need a backup.</summary>
    public bool Failed { get; private set; }

    /// <summary>Newest first. Files that aren't ours are ignored, and never deleted.</summary>
    public List<Backup> List() => !Directory.Exists(folder) ? [] :
        [.. new DirectoryInfo(folder).EnumerateFiles(Prefix + "*" + Extension)
            .Select(f => TimeOf(f.Name) is { } at ? new Backup(f.FullName, at, f.Length) : null)
            .OfType<Backup>()
            .OrderByDescending(b => b.At)];

    public Task CreateAsync(CancellationToken ct = default) => RunAsync(Create, ct);

    /// <summary>Makes today's (UTC) backup, unless there is one.</summary>
    public Task EnsureTodayAsync(CancellationToken ct = default) => RunAsync(() =>
    {
        // Exactly today: a file from the future (a clock that was wrong once) must not stop the daily backups.
        if (!List().Any(b => b.At.Date == clock.GetUtcNow().UtcDateTime.Date)) Create();
    }, ct);

    private async Task RunAsync(Action work, CancellationToken ct)
    {
        await _one.WaitAsync(ct);
        try
        {
            await Task.Run(work, ct);
            Failed = false;
        }
        catch (Exception e) when (e is not OperationCanceledException)
        {
            Failed = true;
            logger.LogError(e, "Could not back up the database to {Folder}", folder);
            throw;
        }
        finally
        {
            _one.Release();
        }
    }

    private void Create()
    {
        CreateFolder();
        var at = clock.GetUtcNow().UtcDateTime;
        var path = Path.Combine(folder, Prefix + at.ToString(TimeFormat, CultureInfo.InvariantCulture) + Extension);
        // Under another name until it is complete and checked: a file called order-….db is always a good backup.
        var partial = Path.Combine(folder, "unfinished.tmp");
        File.Delete(partial);
        try
        {
            CreatePrivateFile(partial);
            // A consistent snapshot, including changes still in the write-ahead log; copying order.db would miss those.
            using (var db = Open(database))
            {
                using var copy = db.CreateCommand();
                copy.CommandText = "VACUUM INTO $path";
                copy.Parameters.AddWithValue("$path", partial);
                copy.ExecuteNonQuery();
            }
            using (var db = Open(partial))
            {
                using var check = db.CreateCommand();
                check.CommandText = "PRAGMA integrity_check(1)";
                if (check.ExecuteScalar() as string is not "ok" and var problem)
                    throw new InvalidDataException($"The backup is damaged: {problem}");
            }
            File.Move(partial, path, overwrite: true);
        }
        catch
        {
            File.Delete(partial);
            throw;
        }

        // Only now that there is a new one.
        foreach (var old in Expired(List(), at)) File.Delete(old.Path);
        logger.LogInformation("Backed up the database to {Path} ({Size} bytes)", path, new FileInfo(path).Length);
    }

    /// <summary>What to delete: we keep everything from the last 14 days, then the last backup of each month for a year.</summary>
    public static IEnumerable<Backup> Expired(IEnumerable<Backup> backups, DateTime now) => backups
        .Where(b => b.At < now.AddDays(-14))
        .GroupBy(b => (b.At.Year, b.At.Month))
        .SelectMany(month => month.OrderByDescending(b => b.At).Skip(month.Max(b => b.At) < now.AddYears(-1) ? 0 : 1));

    /// <summary>
    /// Backups hold everyone's journals: only the account running the app may read them. The files are private too,
    /// because the folder may be one that already existed, open to others.
    /// </summary>
    private static void CreatePrivateFile(string path)
    {
        var options = new FileStreamOptions { Mode = FileMode.CreateNew, Access = FileAccess.Write };
        if (!OperatingSystem.IsWindows()) options.UnixCreateMode = UnixFileMode.UserRead | UnixFileMode.UserWrite;
        new FileStream(path, options).Dispose();
    }

    private void CreateFolder()
    {
        if (OperatingSystem.IsWindows()) Directory.CreateDirectory(folder);
        else Directory.CreateDirectory(folder, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
    }

    private static SqliteConnection Open(string path)
    {
        // Not pooled: a pooled connection would keep the file open after we are done.
        var db = new SqliteConnection(new SqliteConnectionStringBuilder
        {
            DataSource = path, Mode = SqliteOpenMode.ReadWrite, Pooling = false,
        }.ToString());
        db.Open();
        return db;
    }

    private static DateTime? TimeOf(string name) =>
        DateTime.TryParseExact(name[Prefix.Length..^Extension.Length], TimeFormat, CultureInfo.InvariantCulture,
            DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var at) ? at : null;
}
