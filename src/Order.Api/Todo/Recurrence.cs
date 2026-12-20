using Order.Api.Data;

namespace Order.Api.Todo;

public static class Recurrence
{
    public static DateOnly Step(DateOnly from, RepeatFrequency frequency, int interval) => frequency switch
    {
        RepeatFrequency.Daily => from.AddDays(interval),
        RepeatFrequency.Weekly => from.AddDays(7 * interval),
        RepeatFrequency.Monthly => from.AddMonths(interval),
        RepeatFrequency.Yearly => from.AddYears(interval),
        _ => throw new ArgumentOutOfRangeException(nameof(frequency), frequency, "Task does not repeat."),
    };

    /// <summary>
    /// The due date of the next occurrence: one step after the current due date (or after today, if it had none),
    /// skipping occurrences already in the past, so finishing an overdue daily task schedules it for tomorrow,
    /// not for another day that is already overdue.
    /// </summary>
    public static DateOnly NextDue(DateOnly? due, RepeatFrequency frequency, int interval, DateOnly today)
    {
        var next = Step(due ?? today, frequency, interval);
        while (next <= today) next = Step(next, frequency, interval);
        return next;
    }
}
