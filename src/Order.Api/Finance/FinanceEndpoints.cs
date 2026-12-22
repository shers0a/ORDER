using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using Order.Api.Activity;
using Order.Api.Auth;
using Order.Api.Calendar;
using Order.Api.Common;
using Order.Api.Data;

namespace Order.Api.Finance;

public record CategoryDto(Guid Id, string Name, MoneyKind Kind, string? Color)
{
    public static CategoryDto From(FinanceCategory c) => new(c.Id, c.Name, c.Kind, c.Color);
}

public record CategoryInput(string Name, MoneyKind Kind, string? Color);

public record EntryDto(
    Guid Id, MoneyKind Kind, decimal Amount, string Currency, decimal Rate, DateOnly? RateDay, decimal Ron,
    DateOnly Day, string? Note, Guid? CategoryId)
{
    public static EntryDto From(FinanceEntry e) => new(
        e.Id, e.Kind, e.AmountCents / 100m, e.Currency, e.Rate, e.RateDay, e.RonCents / 100m, e.Day, e.Note, e.CategoryId);
}

/// <summary>
/// Rate: leave it out for the central bank's: the newest or, when editing without changing the currency, the one the
/// entry already has. A rate typed earlier is only kept by sending it again.
/// </summary>
public record EntryInput(
    MoneyKind Kind, decimal Amount, string Currency, DateOnly Day, string? Note, Guid? CategoryId, decimal? Rate);

public record MonthTotals(string Month, decimal Income, decimal Expense);

/// <summary>One month's entries, newest first, and the totals of the 12 months up to and including it, all in RON.</summary>
public record MonthDto(string Month, List<EntryDto> Entries, List<MonthTotals> History);

public record RatesDto(DateOnly? Day, Dictionary<string, decimal> Rates);

public static class FinanceEndpoints
{
    private const decimal MaxAmount = 1_000_000_000;
    private const decimal MaxRate = 1_000_000;

    /// <summary>Per entry, in RON: keeps a year's sum far inside what SQLite and JavaScript count exactly.</summary>
    private const decimal MaxRon = 1_000_000_000;

    /// <summary>
    /// One category change at a time, so two devices can't both pass the "name is free" check. The app is a single
    /// process; the check itself needs Romanian casing rules that a SQLite index doesn't have.
    /// </summary>
    private static readonly SemaphoreSlim CategoryGate = new(1, 1);

    public static void MapFinance(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/finance").RequireAuthorization();
        g.MapGet("/month", Month);
        g.MapGet("/rates", Rates);
        g.MapPost("/entries", CreateEntry);
        g.MapPut("/entries/{id:guid}", UpdateEntry);
        g.MapDelete("/entries/{id:guid}", DeleteEntry);
        g.MapGet("/categories", Categories);
        g.MapPost("/categories", CreateCategory);
        g.MapPost("/categories/defaults", CreateDefaults);
        g.MapPut("/categories/{id:guid}", UpdateCategory);
        g.MapDelete("/categories/{id:guid}", DeleteCategory);
    }

    /// <param name="month">"2026-12"; this month if left out.</param>
    private static async Task<Results<Ok<MonthDto>, ValidationProblem>> Month(AppDb db, UserContext me, string? month)
    {
        var first = month is null ? await me.TodayAsync() : Days.Parse($"{month}-01");
        if (first is not { } day || day.Year <= Days.MinYear) return Errors.Single("month", "invalid");
        var start = new DateOnly(day.Year, day.Month, 1);
        var end = start.AddMonths(1);

        var entries = await db.FinanceEntries.Where(e => e.Day >= start && e.Day < end)
            .OrderByDescending(e => e.Day).ThenByDescending(e => e.CreatedAt).ToListAsync();

        var historyStart = start.AddMonths(-11);
        var sums = await db.FinanceEntries.Where(e => e.Day >= historyStart && e.Day < end)
            .GroupBy(e => new { e.Day.Year, e.Day.Month, e.Kind })
            .Select(g => new { g.Key.Year, g.Key.Month, g.Key.Kind, Cents = g.Sum(e => e.RonCents) })
            .ToListAsync();
        var history = Enumerable.Range(0, 12).Select(i => historyStart.AddMonths(i)).Select(m =>
        {
            decimal Sum(MoneyKind kind) => sums.Where(s => s.Year == m.Year && s.Month == m.Month && s.Kind == kind).Sum(s => s.Cents) / 100m;
            return new MonthTotals($"{m:yyyy-MM}", Sum(MoneyKind.Income), Sum(MoneyKind.Expense));
        }).ToList();

        return TypedResults.Ok(new MonthDto($"{start:yyyy-MM}", entries.Select(EntryDto.From).ToList(), history));
    }

    private static async Task<RatesDto> Rates(AppDb db)
    {
        var rates = await RateStore.LatestAsync(db);
        return new RatesDto(rates.FirstOrDefault()?.Day, rates.ToDictionary(r => r.Currency, r => r.Rate));
    }

    // ---- entries ----

    private static async Task<Results<Ok<EntryDto>, ValidationProblem>> CreateEntry(EntryInput input, AppDb db, ActivityLog activity)
    {
        var entry = new FinanceEntry { Currency = "" };
        var errors = await ApplyAsync(entry, input, db);
        if (errors.Any) return errors.Problem();
        db.FinanceEntries.Add(entry);
        await activity.RecordAsync(Modules.Finance, "create");
        await db.SaveChangesAsync();
        return TypedResults.Ok(EntryDto.From(entry));
    }

    private static async Task<Results<Ok<EntryDto>, NotFound, ValidationProblem>> UpdateEntry(Guid id, EntryInput input, AppDb db)
    {
        var entry = await db.FinanceEntries.SingleOrDefaultAsync(e => e.Id == id);
        if (entry is null) return TypedResults.NotFound();
        var errors = await ApplyAsync(entry, input, db);
        if (errors.Any) return errors.Problem();
        await db.SaveChangesAsync();
        return TypedResults.Ok(EntryDto.From(entry));
    }

    private static async Task<Results<NoContent, NotFound>> DeleteEntry(Guid id, AppDb db) =>
        await db.FinanceEntries.Where(e => e.Id == id).ExecuteDeleteAsync() == 0 ? TypedResults.NotFound() : TypedResults.NoContent();

    /// <summary>Validates the input and, if it is fine, copies it onto the entry and works out its RON value.</summary>
    private static async Task<Errors> ApplyAsync(FinanceEntry entry, EntryInput input, AppDb db)
    {
        var currency = input.Currency?.Trim().ToUpperInvariant() ?? "";
        var isRon = currency == "RON";
        var errors = new Errors()
            .When(!Enum.IsDefined(input.Kind), "kind", "invalid")
            .When(input.Amount is <= 0 or > MaxAmount || decimal.Round(input.Amount, 2) != input.Amount, "amount", "invalid_amount")
            .When(!Days.InRange(input.Day), "day", "invalid")
            .When(input.Note is { Length: > 500 }, "note", "too_long")
            .When(currency.Length != 3 || !currency.All(char.IsAsciiLetterUpper), "currency", "invalid")
            .When(!isRon && input.Rate is <= 0 or > MaxRate, "rate", "invalid");
        if (input.CategoryId is { } categoryId
            && !await db.FinanceCategories.AnyAsync(c => c.Id == categoryId && c.Kind == input.Kind))
            errors.Add("categoryId", "not_found");
        if (errors.Any) return errors;

        var (rate, rateDay) = (1m, (DateOnly?)null);
        if (!isRon)
        {
            if (input.Rate is { } own) (rate, rateDay) = (own, null);
            else if (entry.Currency == currency && entry.RateDay is not null) (rate, rateDay) = (entry.Rate, entry.RateDay);
            else if ((await RateStore.LatestAsync(db)).Find(r => r.Currency == currency) is { } latest) (rate, rateDay) = (latest.Rate, latest.Day);
            else return errors.Add("rate", "no_rate");
        }

        var ron = input.Amount * rate;
        if (ron > MaxRon) return errors.Add("amount", "too_large");

        entry.Kind = input.Kind;
        entry.AmountCents = (long)(input.Amount * 100);
        entry.Currency = currency;
        entry.Rate = rate;
        entry.RateDay = rateDay;
        entry.RonCents = (long)decimal.Round(ron * 100, 0, MidpointRounding.AwayFromZero);
        entry.Day = input.Day;
        entry.Note = string.IsNullOrWhiteSpace(input.Note) ? null : input.Note.Trim();
        entry.CategoryId = input.CategoryId;
        return errors;
    }

    // ---- categories ----

    private static async Task<List<CategoryDto>> Categories(AppDb db) =>
        (await db.FinanceCategories.OrderBy(c => c.CreatedAt).ToListAsync()).Select(CategoryDto.From).ToList();

    private static async Task<Results<Ok<CategoryDto>, ValidationProblem>> CreateCategory(CategoryInput input, AppDb db)
    {
        await CategoryGate.WaitAsync();
        try
        {
            var errors = await ValidateAsync(input, db, null);
            if (errors.Any) return errors.Problem();
            var category = new FinanceCategory { Name = input.Name.Trim(), Kind = input.Kind, Color = NormalizeColor(input.Color) };
            db.FinanceCategories.Add(category);
            await db.SaveChangesAsync();
            return TypedResults.Ok(CategoryDto.From(category));
        }
        finally { CategoryGate.Release(); }
    }

    /// <summary>A starting set in the user's language, for someone who has no categories yet.</summary>
    private static async Task<List<CategoryDto>> CreateDefaults(AppDb db, UserContext me)
    {
        await CategoryGate.WaitAsync();
        try
        {
            if (!await db.FinanceCategories.AnyAsync())
            {
                db.FinanceCategories.AddRange(DefaultCategories.For((await me.GetAsync()).Language));
                await db.SaveChangesAsync();
            }
            return await Categories(db);
        }
        finally { CategoryGate.Release(); }
    }

    /// <summary>Renames or recolors. The kind stays: entries of the other kind can't move with it.</summary>
    private static async Task<Results<Ok<CategoryDto>, NotFound, ValidationProblem>> UpdateCategory(Guid id, CategoryInput input, AppDb db)
    {
        await CategoryGate.WaitAsync();
        try
        {
            var category = await db.FinanceCategories.SingleOrDefaultAsync(c => c.Id == id);
            if (category is null) return TypedResults.NotFound();
            var errors = await ValidateAsync(input with { Kind = category.Kind }, db, id);
            if (errors.Any) return errors.Problem();
            category.Name = input.Name.Trim();
            category.Color = NormalizeColor(input.Color);
            await db.SaveChangesAsync();
            return TypedResults.Ok(CategoryDto.From(category));
        }
        finally { CategoryGate.Release(); }
    }

    /// <summary>Its entries stay, without a category.</summary>
    private static async Task<Results<NoContent, NotFound>> DeleteCategory(Guid id, AppDb db) =>
        await db.FinanceCategories.Where(c => c.Id == id).ExecuteDeleteAsync() == 0 ? TypedResults.NotFound() : TypedResults.NoContent();

    private static string? NormalizeColor(string? color) => string.IsNullOrWhiteSpace(color) ? null : color.Trim().ToLowerInvariant();

    /// <summary>What a name looks like to a reader: older keyboards type ş and ţ with a cedilla instead of ș and ț.</summary>
    private static string Look(string name) =>
        name.Normalize().Replace('ş', 'ș').Replace('Ş', 'Ș').Replace('ţ', 'ț').Replace('Ţ', 'Ț');

    private static async Task<Errors> ValidateAsync(CategoryInput input, AppDb db, Guid? self)
    {
        var name = input.Name?.Trim() ?? "";
        var errors = new Errors()
            .When(name.Length is 0 or > 50, "name", "invalid")
            .When(!Enum.IsDefined(input.Kind), "kind", "invalid")
            .When(!CalendarEndpoints.IsColor(NormalizeColor(input.Color)), "color", "invalid");
        // Compared here, not in SQL: SQLite only ignores case for ASCII, and "Întreținere" is a category.
        var others = await db.FinanceCategories.Where(c => c.Kind == input.Kind && c.Id != self).Select(c => c.Name).ToListAsync();
        return errors.When(others.Select(Look).Contains(Look(name), StringComparer.InvariantCultureIgnoreCase), "name", "taken");
    }
}

public static class DefaultCategories
{
    private static readonly (string En, string Ro, MoneyKind Kind, string Color)[] All =
    [
        ("Groceries", "Mâncare", MoneyKind.Expense, "green"),
        ("Home & bills", "Casă și facturi", MoneyKind.Expense, "blue"),
        ("Transport", "Transport", MoneyKind.Expense, "orange"),
        ("Eating out", "Restaurante", MoneyKind.Expense, "red"),
        ("Health", "Sănătate", MoneyKind.Expense, "pink"),
        ("Fun", "Distracție", MoneyKind.Expense, "purple"),
        ("Other", "Altele", MoneyKind.Expense, "gray"),
        ("Salary", "Salariu", MoneyKind.Income, "green"),
        ("Other income", "Alte venituri", MoneyKind.Income, "gray"),
    ];

    public static List<FinanceCategory> For(string language)
    {
        var now = DateTime.UtcNow; // a tick apart, so they keep this order
        return All.Select((c, i) => new FinanceCategory
        {
            Name = language == "ro" ? c.Ro : c.En, Kind = c.Kind, Color = c.Color, CreatedAt = now.AddTicks(i),
        }).ToList();
    }
}
