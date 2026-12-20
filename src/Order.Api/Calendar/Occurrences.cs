using Order.Api.Data;

namespace Order.Api.Calendar;

/// <summary>Expands an event, repeating or not, into the occurrences that touch a date range.</summary>
public static class Occurrences
{
    private const int MaxOccurrences = 2000;

    /// <param name="from">First day of the range.</param>
    /// <param name="to">Last day of the range (inclusive).</param>
    public static IEnumerable<(DateTime Start, DateTime End)> Expand(CalendarEvent e, DateOnly from, DateOnly to)
    {
        var rangeStart = from.ToDateTime(TimeOnly.MinValue);
        var rangeEnd = to.AddDays(1).ToDateTime(TimeOnly.MinValue); // exclusive
        var duration = e.End - e.Start;

        if (e.Repeat == RepeatFrequency.None)
        {
            if (Overlaps(e.Start, e.End, e.AllDay, rangeStart, rangeEnd)) yield return (e.Start, e.End);
            yield break;
        }

        var interval = Math.Max(1, e.RepeatInterval);
        var until = e.RepeatUntil?.AddDays(1).ToDateTime(TimeOnly.MinValue); // exclusive

        // Daily and weekly have a fixed period: jump straight to the first occurrence that can matter.
        var k = 0;
        if (e.Repeat is RepeatFrequency.Daily or RepeatFrequency.Weekly)
        {
            var periodDays = (e.Repeat == RepeatFrequency.Daily ? 1 : 7) * interval;
            var span = (rangeStart - e.Start - duration).TotalDays - 1;
            k = Math.Max(0, (int)Math.Floor(span / periodDays));
        }

        for (var n = 0; n < MaxOccurrences; n++, k++)
        {
            // Always step from the original start, so the 31st stays the 31st in months that have one.
            var start = e.Repeat switch
            {
                RepeatFrequency.Daily => e.Start.AddDays((double)k * interval),
                RepeatFrequency.Weekly => e.Start.AddDays((double)k * 7 * interval),
                RepeatFrequency.Monthly => e.Start.AddMonths(k * interval),
                _ => e.Start.AddYears(k * interval),
            };
            if (start >= rangeEnd || (until is not null && start >= until)) yield break;

            var end = start + duration;
            if (Overlaps(start, end, e.AllDay, rangeStart, rangeEnd)) yield return (start, end);
        }
    }

    private static bool Overlaps(DateTime start, DateTime end, bool allDay, DateTime rangeStart, DateTime rangeEnd)
    {
        var endExclusive = allDay ? end.Date.AddDays(1) : end;
        return start < rangeEnd && (endExclusive > rangeStart || start >= rangeStart);
    }
}
