using System.Globalization;
using System.Text.RegularExpressions;

namespace Order.Api.Common;

/// <summary>
/// Search in the user's own writing. Case and diacritics don't matter ("masina" finds "Mașină"), which SQLite can't do,
/// so callers read the text and search it here: quick enough for what one person writes.
/// </summary>
public static partial class TextSearch
{
    public const int MaxQuery = 200;
    private const int ExcerptLength = 160;
    private const CompareOptions Loose = CompareOptions.IgnoreCase | CompareOptions.IgnoreNonSpace;

    /// <summary>The words of a query, all of which must appear. Tags may be typed as they are shown: "#home".</summary>
    public static string[] Words(string? q) =>
        [.. (q ?? "").Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).Select(w => w.TrimStart('#')).Where(w => w.Length > 0)];

    public static bool Matches(string[] words, params string[] texts) =>
        words.All(w => texts.Any(t => Find(t, w) >= 0));

    /// <summary>One line from the text: around the first word found, or else its beginning.</summary>
    public static string Excerpt(string text, string[] words)
    {
        var at = words.Select(w => Find(text, w)).Where(i => i >= 0).DefaultIfEmpty(0).Min();
        var start = at <= 40 ? 0 : at - 40;
        if (start > 0 && text.IndexOf(' ', start, at - start) is var space and >= 0) start = space + 1;
        if (start > 0 && char.IsLowSurrogate(text[start])) start--;
        var end = Math.Min(text.Length, start + ExcerptLength);
        if (end < text.Length && char.IsLowSurrogate(text[end])) end--;
        return (start > 0 ? "…" : "") + Whitespace().Replace(text[start..end], " ").Trim() + (end < text.Length ? "…" : "");
    }

    private static int Find(string text, string word) => CultureInfo.InvariantCulture.CompareInfo.IndexOf(text, word, Loose);

    [GeneratedRegex(@"\s+")]
    private static partial Regex Whitespace();
}
