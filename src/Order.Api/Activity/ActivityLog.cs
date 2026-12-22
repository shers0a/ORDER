using Microsoft.EntityFrameworkCore;
using Order.Api.Auth;
using Order.Api.Data;

namespace Order.Api.Activity;

public static class Modules
{
    public const string Todo = "todo";
    public const string Calendar = "calendar";
    public const string Finance = "finance";
    public const string Notes = "notes";
    public const string Journal = "journal";

    public static readonly string[] All = [Todo, Calendar, Finance, Notes, Journal];
}

/// <summary>
/// Every module records what the user does here; the activity heatmap (and later streaks) read it.
/// The event is saved together with the caller's own changes, by the caller's SaveChangesAsync.
/// </summary>
public class ActivityLog(AppDb db, UserContext me)
{
    public async Task RecordAsync(string module, string action)
    {
        db.ActivityEvents.Add(new ActivityEvent
        {
            Module = module,
            Action = action,
            Day = await me.TodayAsync(),
        });
    }

    /// <summary>For autosave, which runs every few seconds: the same action counts once a day, however often it's saved.</summary>
    public async Task RecordOnceAsync(string module, string action)
    {
        var today = await me.TodayAsync();
        if (!await db.ActivityEvents.AnyAsync(a => a.Day == today && a.Module == module && a.Action == action))
            await RecordAsync(module, action);
    }
}
