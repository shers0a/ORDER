namespace Order.Api.Backups;

/// <summary>
/// One backup per day (UTC). Looks every hour instead of at a fixed time, so a server that was off at night
/// catches up when it starts, and a failed backup is tried again an hour later.
/// </summary>
public class DailyBackup(BackupStore store) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try
            {
                await store.EnsureTodayAsync(ct);
            }
            catch (Exception) when (!ct.IsCancellationRequested)
            {
                // Already logged, and shown to the admin: never take the app down over it.
            }
            try { await Task.Delay(TimeSpan.FromHours(1), ct); }
            catch (OperationCanceledException) { return; }
        }
    }
}
