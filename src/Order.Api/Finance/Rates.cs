using System.Globalization;
using System.Xml;
using System.Xml.Linq;
using Microsoft.EntityFrameworkCore;
using Order.Api.Data;

namespace Order.Api.Finance;

/// <summary>The daily reference rates of the National Bank of Romania (BNR).</summary>
public static class BnrFeed
{
    // Gold and IMF drawing rights are in the feed, but nobody pays with them.
    private static readonly string[] NotMoney = ["XAU", "XDR"];

    public static List<ExchangeRate> Parse(Stream xml)
    {
        using var reader = XmlReader.Create(xml); // default settings: no DTDs, no external entities
        var rates = new List<ExchangeRate>();
        // By local name: the bank has changed the XML namespace before.
        foreach (var cube in XDocument.Load(reader).Descendants().Where(e => e.Name.LocalName == "Cube"))
        {
            var day = DateOnly.ParseExact(cube.Attribute("date")!.Value, "yyyy-MM-dd", CultureInfo.InvariantCulture);
            foreach (var r in cube.Elements().Where(e => e.Name.LocalName == "Rate"))
            {
                var currency = r.Attribute("currency")!.Value;
                if (NotMoney.Contains(currency)) continue;
                // Weak currencies are quoted per 100 units: multiplier="100".
                var units = decimal.Parse(r.Attribute("multiplier")?.Value ?? "1", CultureInfo.InvariantCulture);
                var rate = decimal.Parse(r.Value, CultureInfo.InvariantCulture) / units;
                if (rate > 0) rates.Add(new ExchangeRate { Currency = currency, Day = day, Rate = rate });
            }
        }
        return rates;
    }
}

public static class RateStore
{
    /// <summary>The newest rates we have, whatever their day: weekends and offline servers use the last published ones.</summary>
    public static async Task<List<ExchangeRate>> LatestAsync(AppDb db)
    {
        var day = await db.ExchangeRates.MaxAsync(r => (DateOnly?)r.Day);
        return day is null ? [] : await db.ExchangeRates.AsNoTracking().Where(r => r.Day == day).OrderBy(r => r.Currency).ToListAsync();
    }

    public static async Task SaveAsync(AppDb db, List<ExchangeRate> rates, CancellationToken ct = default)
    {
        foreach (var day in rates.GroupBy(r => r.Day))
        {
            var known = await db.ExchangeRates.Where(r => r.Day == day.Key).ToDictionaryAsync(r => r.Currency, ct);
            foreach (var r in day)
            {
                if (known.TryGetValue(r.Currency, out var old)) old.Rate = r.Rate;
                else db.ExchangeRates.Add(r);
            }
        }
        await db.SaveChangesAsync(ct);
    }
}

/// <summary>
/// Fetches the rates at startup and then every hour (the bank publishes once per working day, around 13:00).
/// Without internet the app keeps working with the last rates. An empty Order:RatesUrl turns it off.
/// </summary>
public class RateUpdater(IServiceScopeFactory scopes, IHttpClientFactory http, IConfiguration config, ILogger<RateUpdater> logger)
    : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        var url = config["Order:RatesUrl"];
        if (string.IsNullOrWhiteSpace(url)) return;
        while (!ct.IsCancellationRequested)
        {
            var wait = TimeSpan.FromHours(1);
            try
            {
                var client = http.CreateClient("rates");
                using var body = new MemoryStream(await client.GetByteArrayAsync(url, ct));
                var rates = BnrFeed.Parse(body);
                using var scope = scopes.CreateScope();
                await RateStore.SaveAsync(scope.ServiceProvider.GetRequiredService<AppDb>(), rates, ct);
            }
            catch (Exception e) when (!ct.IsCancellationRequested)
            {
                // Anything at all (offline, a changed format, a busy database): never take the app down over it.
                logger.LogWarning("Could not update exchange rates, using the last ones: {Error}", e.Message);
                wait = TimeSpan.FromMinutes(10);
            }
            try { await Task.Delay(wait, ct); }
            catch (OperationCanceledException) { return; }
        }
    }
}
