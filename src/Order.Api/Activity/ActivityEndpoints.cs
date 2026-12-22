using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using Order.Api.Auth;
using Order.Api.Common;
using Order.Api.Data;

namespace Order.Api.Activity;

public record HeatmapDay(DateOnly Day, int Count);
public record HeatmapDto(DateOnly From, DateOnly To, List<HeatmapDay> Days, int Total, int CurrentStreak, int LongestStreak);

public static class ActivityEndpoints
{
    public static void MapActivity(this IEndpointRouteBuilder app)
    {
        app.MapGroup("/api/activity").RequireAuthorization()
            .MapGet("/heatmap", Heatmap);
    }

    /// <summary>Activity per day, for the GitHub-style chart. Defaults to the last 365 days, all modules.</summary>
    private static async Task<Results<Ok<HeatmapDto>, ValidationProblem>> Heatmap(
        AppDb db, UserContext me, string? from, string? to, string? module)
    {
        if (module is not null && !Modules.All.Contains(module)) return Errors.Single("module", "invalid");

        var today = await me.TodayAsync();
        var errors = new Errors()
            .When(from is not null && Days.Parse(from) is null, "from", "invalid")
            .When(to is not null && Days.Parse(to) is null, "to", "invalid");
        if (errors.Any) return errors.Problem();
        var end = Days.Parse(to) ?? today;
        var start = Days.Parse(from) ?? end.AddDays(-364);
        if (start > end || end.DayNumber - start.DayNumber > 366 * 5) return Errors.Single("from", "invalid");

        var query = db.ActivityEvents.Where(a => a.Day >= start && a.Day <= end);
        if (module is not null) query = query.Where(a => a.Module == module);

        var days = await query
            .GroupBy(a => a.Day)
            .Select(g => new HeatmapDay(g.Key, g.Count()))
            .ToListAsync();
        days.Sort((a, b) => a.Day.CompareTo(b.Day));

        var (current, longest) = Streaks(days.Select(d => d.Day), today);
        return TypedResults.Ok(new HeatmapDto(start, end, days, days.Sum(d => d.Count), current, longest));
    }

    /// <summary>
    /// Longest run of consecutive active days, and the run that is still going:
    /// one that reaches today, or yesterday (today isn't over yet).
    /// </summary>
    public static (int Current, int Longest) Streaks(IEnumerable<DateOnly> activeDays, DateOnly today)
    {
        int longest = 0, run = 0, current = 0;
        DateOnly? previous = null;
        foreach (var day in activeDays.Distinct().Order())
        {
            run = previous is { } p && p.AddDays(1) == day ? run + 1 : 1;
            longest = Math.Max(longest, run);
            previous = day;
        }
        if (previous is { } last && (last == today || last == today.AddDays(-1))) current = run;
        return (current, longest);
    }
}
