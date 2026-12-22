using System.Net;
using System.Net.Http.Json;
using System.Text;
using Microsoft.Extensions.DependencyInjection;
using Order.Api.Data;
using Order.Api.Finance;

namespace Order.Api.Tests;

public class FinanceTests
{
    private const string Feed = """
        <?xml version="1.0" encoding="utf-8"?>
        <DataSet xmlns="https://www.bnr.ro/xsd"><Body><OrigCurrency>RON</OrigCurrency>
        <Cube date="2026-12-21"><Rate currency="EUR">5.3493</Rate><Rate currency="HUF" multiplier="100">1.4614</Rate>
        <Rate currency="XAU">585.3475</Rate></Cube></Body></DataSet>
        """;

    private static List<ExchangeRate> Parse(string xml) => BnrFeed.Parse(new MemoryStream(Encoding.UTF8.GetBytes(xml)));

    private static async Task SaveRates(TestApp app, string xml = Feed)
    {
        using var scope = app.Services.CreateScope();
        await RateStore.SaveAsync(scope.ServiceProvider.GetRequiredService<AppDb>(), Parse(xml));
    }

    private static object Entry(decimal amount, string currency = "RON", string day = "2026-12-20", string kind = "expense",
        Guid? categoryId = null, decimal? rate = null) => new { kind, amount, currency, day, categoryId, rate };

    private static async Task<MonthDto> Month(HttpClient c, string month) =>
        await (await c.GetAsync($"/api/finance/month?month={month}")).Read<MonthDto>();

    [Fact]
    public void Feed_IsPerUnit_AndLeavesOutGold()
    {
        var rates = Parse(Feed).ToDictionary(r => r.Currency, r => r.Rate);
        Assert.Equal(new() { ["EUR"] = 5.3493m, ["HUF"] = 0.014614m }, rates);
    }

    [Fact]
    public async Task ForeignEntries_AreConverted_AndKeepTheirRate()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();
        await SaveRates(app);
        var e = await (await c.PostAsJsonAsync("/api/finance/entries", Entry(10.55m, "eur"))).Read<EntryDto>();
        Assert.Equal((56.44m, 5.3493m, new DateOnly(2026, 12, 21)), (e.Ron, e.Rate, e.RateDay));

        await SaveRates(app, Feed.Replace("5.3493", "6.0000").Replace("12-21", "12-22"));

        // Editing something else keeps the old rate; a new entry gets the new one; a typed rate wins.
        Assert.Equal(107m, Math.Round((await (await c.PutAsJsonAsync($"/api/finance/entries/{e.Id}", Entry(20, "EUR"))).Read<EntryDto>()).Ron));
        Assert.Equal(60m, (await (await c.PostAsJsonAsync("/api/finance/entries", Entry(10, "EUR"))).Read<EntryDto>()).Ron);
        var own = await (await c.PostAsJsonAsync("/api/finance/entries", Entry(10, "EUR", rate: 5.5m))).Read<EntryDto>();
        Assert.Equal((55m, (DateOnly?)null), (own.Ron, own.RateDay));

        // Leaving the typed rate out goes back to the bank's.
        var back = await (await c.PutAsJsonAsync($"/api/finance/entries/{own.Id}", Entry(10, "EUR"))).Read<EntryDto>();
        Assert.Equal((60m, new DateOnly(2026, 12, 22)), (back.Ron, back.RateDay));
    }

    [Fact]
    public async Task WithoutRates_RonWorks_AndForeignNeedsATypedRate()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();
        Assert.Equal(12.5m, (await (await c.PostAsJsonAsync("/api/finance/entries", Entry(12.5m))).Read<EntryDto>()).Ron);
        var res = await c.PostAsJsonAsync("/api/finance/entries", Entry(10, "EUR"));
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        Assert.Contains("no_rate", await res.Content.ReadAsStringAsync());
        Assert.Equal(50m, (await (await c.PostAsJsonAsync("/api/finance/entries", Entry(10, "EUR", rate: 5))).Read<EntryDto>()).Ron);
    }

    [Fact]
    public async Task Month_HasItsEntries_AndTwelveMonthsOfTotals()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();
        foreach (var e in new[]
        {
            Entry(0.1m), Entry(0.2m), Entry(100, kind: "income"), Entry(7, day: "2026-12-31"),
            Entry(5, day: "2026-11-30"), Entry(9, day: "2027-01-01"), Entry(3, day: "2026-01-01"), Entry(4, day: "2025-12-31"),
        }) (await c.PostAsJsonAsync("/api/finance/entries", e)).EnsureSuccessStatusCode();

        var dec = await Month(c, "2026-12");

        Assert.Equal(4, dec.Entries.Count);
        Assert.Equal(12, dec.History.Count);
        Assert.Equal(new MonthTotals("2026-01", 0, 3), dec.History[0]);
        Assert.Equal(new MonthTotals("2026-11", 0, 5), dec.History[10]);
        Assert.Equal(new MonthTotals("2026-12", 100, 7.3m), dec.History[11]);
    }

    [Fact]
    public async Task Everything_IsPrivate()
    {
        using var app = new TestApp();
        var admin = await app.SetupAdminAsync();
        var ana = await app.CreateUserAsync(admin, "ana");
        var cat = await (await admin.PostAsJsonAsync("/api/finance/categories", new { name = "Food", kind = "expense" })).Read<CategoryDto>();
        var e = await (await admin.PostAsJsonAsync("/api/finance/entries", Entry(5, categoryId: cat.Id))).Read<EntryDto>();

        Assert.Empty((await Month(ana, "2026-12")).Entries);
        Assert.Equal(0, (await Month(ana, "2026-12")).History[11].Expense);
        Assert.Empty(await (await ana.GetAsync("/api/finance/categories")).Read<List<CategoryDto>>());
        Assert.Equal(HttpStatusCode.NotFound, (await ana.PutAsJsonAsync($"/api/finance/entries/{e.Id}", Entry(1))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await ana.DeleteAsync($"/api/finance/entries/{e.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await ana.DeleteAsync($"/api/finance/categories/{cat.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await ana.PostAsJsonAsync("/api/finance/entries", Entry(1, categoryId: cat.Id))).StatusCode);
        Assert.Single((await Month(admin, "2026-12")).Entries);
    }

    [Fact]
    public async Task Categories_DefaultsOnce_UniqueNames_AndDeletingKeepsEntries()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();
        var defaults = await (await c.PostAsync("/api/finance/categories/defaults", null)).Read<List<CategoryDto>>();
        Assert.Equal(defaults, await (await c.PostAsync("/api/finance/categories/defaults", null)).Read<List<CategoryDto>>());
        Assert.Equal("Groceries", defaults[0].Name);

        Assert.Equal(HttpStatusCode.OK, (await c.PostAsJsonAsync("/api/finance/categories", new { name = "Întreținere", kind = "expense" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await c.PostAsJsonAsync("/api/finance/categories", new { name = "întreținere", kind = "expense" })).StatusCode);
        // The same word with old-style cedillas (ţ, U+0163).
        Assert.Equal(HttpStatusCode.BadRequest, (await c.PostAsJsonAsync("/api/finance/categories", new { name = "Între\u0163inere", kind = "expense" })).StatusCode);
        // An income can't go into an expense category.
        Assert.Equal(HttpStatusCode.BadRequest, (await c.PostAsJsonAsync("/api/finance/entries", Entry(5, kind: "income", categoryId: defaults[0].Id))).StatusCode);

        (await c.PostAsJsonAsync("/api/finance/entries", Entry(5, categoryId: defaults[0].Id))).EnsureSuccessStatusCode();
        (await c.DeleteAsync($"/api/finance/categories/{defaults[0].Id}")).EnsureSuccessStatusCode();
        Assert.Null(Assert.Single((await Month(c, "2026-12")).Entries).CategoryId);
    }

    [Fact]
    public async Task BadInput_Is400()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();
        foreach (var bad in new[]
        {
            Entry(0), Entry(-5), Entry(1.234m), Entry(2_000_000_000), Entry(1, "euro"), Entry(1, "E1R"), Entry(1, day: "9999-12-31"),
            Entry(1, "EUR", rate: 0), Entry(1, "EUR", rate: -1), Entry(1, "EUR", rate: 1e9m), Entry(1, categoryId: Guid.NewGuid()),
            new { kind = 7, amount = 1, currency = "RON", day = "2026-12-20" }, new { kind = "expense", amount = 1, day = "2026-12-20" },
        }) Assert.Equal(HttpStatusCode.BadRequest, (await c.PostAsJsonAsync("/api/finance/entries", bad)).StatusCode);
        foreach (var month in new[] { "garbage", "2026-13", "9999-01", "0001-01", "1000-01" })
            Assert.Equal(HttpStatusCode.BadRequest, (await c.GetAsync($"/api/finance/month?month={month}")).StatusCode);
        // A billion RON is the most one entry can be worth.
        (await c.PostAsJsonAsync("/api/finance/entries", Entry(1_000_000_000))).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.BadRequest, (await c.PostAsJsonAsync("/api/finance/entries", Entry(1_000_000_000, "EUR", rate: 1.01m))).StatusCode);
    }

    [Fact]
    public async Task Categories_CreatedAtTheSameTime_AreNotDoubled()
    {
        using var app = new TestApp();
        var c = await app.SetupAdminAsync();
        await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => c.PostAsync("/api/finance/categories/defaults", null)));
        await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => c.PostAsJsonAsync("/api/finance/categories", new { name = "Pets", kind = "expense" })));
        Assert.Equal(10, (await (await c.GetAsync("/api/finance/categories")).Read<List<CategoryDto>>()).Count);
    }
}
