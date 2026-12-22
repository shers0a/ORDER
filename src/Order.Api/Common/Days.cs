using System.Globalization;

namespace Order.Api.Common;

/// <summary>Days the app accepts: far enough for any plan, near enough that date arithmetic never overflows.</summary>
public static class Days
{
    public const int MinYear = 1000, MaxYear = 9000;

    public static bool InRange(DateOnly d) => d.Year is >= MinYear and <= MaxYear;
    public static bool InRange(DateTime t) => t.Year is >= MinYear and <= MaxYear;

    /// <summary>
    /// Reads a "yyyy-MM-dd" query value; null if missing, malformed or out of range. Endpoints read days by hand
    /// instead of binding DateOnly so that a bad one is a 400 that names the field.
    /// </summary>
    public static DateOnly? Parse(string? s) =>
        DateOnly.TryParseExact(s, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) && InRange(d) ? d : null;
}
