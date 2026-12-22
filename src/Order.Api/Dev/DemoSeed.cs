using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Order.Api.Auth;
using Order.Api.Data;

namespace Order.Api.Dev;

/// <summary>
/// Demo accounts with sample data, for trying the app by hand. Runs only in Development, only when
/// Order:SeedDemo is true (the "demo" launch profile), and only into an empty database: delete
/// src/Order.Api/app-data-demo to start again. Dates are relative to today, so the data always looks current.
/// </summary>
public static class DemoSeed
{
    /// <summary>Every demo account uses this password. Demo data only: never on the real server.</summary>
    public const string Password = "demo-pass";

    public static readonly (string Username, string DisplayName, bool IsAdmin, string Language)[] Accounts =
    [
        ("admin", "Alex", true, "en"),  // admin, full data set
        ("ana", "Ana", false, "ro"),    // regular user, Romanian, some data
        ("mihai", "Mihai", false, "en"), // regular user, nearly empty: for empty states
    ];

    public static async Task SeedAsync(AppDb db, IPasswordHasher<User> hasher, ILogger logger)
    {
        if (!await db.Users.AnyAsync()) await SeedAccountsAsync(db, hasher, logger);
        await SeedFinanceAsync(db);
        await SeedWritingAsync(db);
    }

    /// <summary>On its own, so demo databases from before the finance module get its data too.</summary>
    private static async Task SeedFinanceAsync(AppDb db)
    {
        if (await db.FinanceEntries.IgnoreQueryFilters().AnyAsync() || await db.FinanceCategories.IgnoreQueryFilters().AnyAsync()) return;
        var today = Clock.Today(Clock.Zone("Europe/Bucharest"));
        // Plausible rates for a demo without internet; the real ones replace them as soon as they arrive.
        foreach (var (currency, rate) in new[] { ("EUR", 5.10m), ("USD", 4.70m), ("GBP", 6.00m) })
            if (!await db.ExchangeRates.AnyAsync(r => r.Currency == currency))
                db.ExchangeRates.Add(new ExchangeRate { Currency = currency, Day = today.AddDays(-7), Rate = rate });

        foreach (var (username, seed, scale, months) in new[] { ("admin", 3, 1.0, 14), ("ana", 4, 0.35, 5) })
        {
            if (await db.Users.SingleOrDefaultAsync(u => u.Username == username) is not { } user) continue;
            SeedFinance(db, user, today, new Random(seed), scale, months);
        }
        await db.SaveChangesAsync();
    }

    private static void SeedFinance(AppDb db, User user, DateOnly today, Random random, double scale, int months)
    {
        var categories = Finance.DefaultCategories.For(user.Language);
        foreach (var c in categories) c.UserId = user.Id;
        db.FinanceCategories.AddRange(categories);
        var ro = user.Language == "ro";

        void Add(int category, DateOnly day, double amount, string? note, string currency = "RON", decimal rate = 1)
        {
            if (day > today) return;
            var cents = (long)Math.Round(amount * 100);
            db.FinanceEntries.Add(new FinanceEntry
            {
                UserId = user.Id, Kind = categories[category].Kind, CategoryId = categories[category].Id, Day = day, Note = note,
                AmountCents = cents, Currency = currency, Rate = rate, RateDay = currency == "RON" ? null : day,
                RonCents = (long)Math.Round(cents * rate, MidpointRounding.AwayFromZero),
            });
        }

        for (var m = new DateOnly(today.Year, today.Month, 1).AddMonths(1 - months); m <= today; m = m.AddMonths(1))
        {
            Add(7, m.AddDays(9), Math.Round(8200 * scale), ro ? "Bursă" : "Salary");
            if (random.Next(3) == 0) Add(8, m.AddDays(random.Next(28)), 150, ro ? "Meditații" : "Freelance logo", "EUR", 5.09m);
            Add(1, m.AddDays(1), Math.Round(2100 * scale), ro ? "Chirie" : "Rent");
            Add(1, m.AddDays(14), 180 + random.Next(160), ro ? "Curent și gaz" : "Electricity and gas");
            Add(5, m.AddDays(4), 11.99, "Spotify", "EUR", 5.09m);
            for (var i = 0; i < 7; i++) Add(0, m.AddDays(random.Next(28)), (40 + random.Next(260)) * Math.Max(scale, 0.5) + 0.45, i % 2 == 0 ? "Lidl" : null);
            for (var i = 0; i < 3; i++) Add(3, m.AddDays(random.Next(28)), 45 + random.Next(150), i == 0 ? "Café Verona" : null);
            for (var i = 0; i < 2; i++) Add(2, m.AddDays(random.Next(28)), 30 + random.Next(270) * scale, i == 0 ? (ro ? "Abonament metrou" : "Fuel") : null);
            if (random.Next(2) == 0) Add(4, m.AddDays(random.Next(28)), 60 + random.Next(300), ro ? "Farmacie" : "Pharmacy");
        }
    }

    /// <summary>Notes and journal, on their own for the same reason as finance.</summary>
    private static async Task SeedWritingAsync(AppDb db)
    {
        if (await db.Notes.IgnoreQueryFilters().AnyAsync() || await db.JournalEntries.IgnoreQueryFilters().AnyAsync()) return;
        var today = Clock.Today(Clock.Zone("Europe/Bucharest"));

        if (await db.Users.SingleOrDefaultAsync(u => u.Username == "admin") is { } alex)
        {
            Note(db, alex.Id, 2, "Wi-Fi and house stuff", "Router: in the hallway cupboard.\nBoiler service: every October, Mr. Ionescu.\nSpare keys: with the neighbours at no. 4.", ["home"], pinned: true);
            Note(db, alex.Id, 0, "Ski trip packing list", "- gloves\n- goggles\n- wool socks (2 pairs)\n- power bank\n- card games\n\nCheck the snow report on Thursday.", ["travel"]);
            Note(db, alex.Id, 5, "Books to read", "Designing Data-Intensive Applications\nThe Pragmatic Programmer\nSolenoid, Mircea Cărtărescu", ["books"]);
            Note(db, alex.Id, 9, "Ciorbă de perișoare", "Rețeta mamei:\n500 g carne tocată, 50 g orez, 1 ou, leuștean.\nBorș la final, nu mai devreme.", ["recipes", "home"]);
            Note(db, alex.Id, 21, "", "Gift idea for mom: the blue scarf from the shop near the park", []);
            string[] texts =
            [
                "Slow morning, good coffee. Got through most of the list and still had time for a walk in the park.",
                "Long day at work. The report is finally taking shape, but I need to stop saying yes to every meeting.",
                "Gym, then dinner at Café Verona with Ana. We planned half of the ski trip on a napkin.",
                "Did not sleep well. Kept it simple: laundry, groceries, a film.",
                "Called mom. She told the story about the goat again, and it gets better every time.",
                "Fixed the kitchen tap myself. It only took three trips to the shop.",
            ];
            var random = new Random(5);
            for (var i = 1; i < 60; i++)
                if (random.Next(10) < 6) Page(db, alex.Id, today.AddDays(-i), texts[random.Next(texts.Length)], random.Next(6) == 0 ? null : 2 + random.Next(4));
            Page(db, alex.Id, today.AddYears(-1), "First snow of the year. We built a very small and very ugly snowman.", 5);
            Page(db, alex.Id, today.AddYears(-2), "Moved the last boxes in. Slept on the floor, happy.", 4);
        }
        if (await db.Users.SingleOrDefaultAsync(u => u.Username == "ana") is { } ana)
        {
            Note(db, ana.Id, 1, "Întrebări pentru examen", "1. Grafuri: Dijkstra vs. Bellman-Ford\n2. Programare dinamică\n3. Ce intră din capitolul 4?", ["facultate"], pinned: true);
            Note(db, ana.Id, 6, "Plăcintă cu mere", "1 kg mere, scorțișoară, foi de plăcintă. 180 °C, 40 de minute.", ["rețete"]);
            Page(db, ana.Id, today.AddDays(-1), "Am învățat toată ziua. Mașina iar n-a pornit, așa că am mers pe jos.", 3);
            Page(db, ana.Id, today.AddDays(-3), "Yoga și ceai cu fetele. O zi bună.", 5);
        }
        await db.SaveChangesAsync();

        void Note(AppDb db, Guid userId, int daysAgo, string title, string body, List<string> tags, bool pinned = false) =>
            db.Notes.Add(new Note
            {
                UserId = userId, Title = title, Body = body, Tags = tags, Pinned = pinned,
                CreatedAt = DateTime.UtcNow.AddDays(-daysAgo), UpdatedAt = DateTime.UtcNow.AddDays(-daysAgo),
            });

        void Page(AppDb db, Guid userId, DateOnly day, string body, int? mood) =>
            db.JournalEntries.Add(new JournalEntry
            {
                UserId = userId, Day = day, Body = body, Mood = mood, UpdatedAt = day.ToDateTime(new TimeOnly(19, 0), DateTimeKind.Utc),
            });
    }

    private static async Task SeedAccountsAsync(AppDb db, IPasswordHasher<User> hasher, ILogger logger)
    {
        var users = Accounts.Select(a =>
        {
            var u = new User { Username = a.Username, DisplayName = a.DisplayName, IsAdmin = a.IsAdmin, Language = a.Language };
            u.PasswordHash = hasher.HashPassword(u, Password);
            return u;
        }).ToList();
        db.Users.AddRange(users);

        var today = Clock.Today(Clock.Zone("Europe/Bucharest"));
        SeedAlex(db, users[0].Id, today);
        SeedAna(db, users[1].Id, today);
        SeedMihai(db, users[2].Id, today);
        SeedActivity(db, users[0].Id, today, seed: 1, density: 0.8);
        SeedActivity(db, users[1].Id, today, seed: 2, density: 0.45);

        await db.SaveChangesAsync();
        logger.LogWarning("Seeded demo accounts {Users} (password in Dev/DemoSeed.cs)", string.Join(", ", Accounts.Select(a => a.Username)));
    }

    private static void SeedAlex(AppDb db, Guid userId, DateOnly today)
    {
        var home = List(db, userId, "Home", 0);
        var work = List(db, userId, "Work", 1);
        var groceries = List(db, userId, "Groceries", 2);

        Task(db, userId, "Renew car insurance", due: today.AddDays(-2), priority: 3, tags: ["car"]);
        Task(db, userId, "Call the plumber", home, due: today, priority: 2, notes: "Kitchen sink is leaking again.");
        Task(db, userId, "Review pull requests", work, due: today, status: TodoStatus.Doing);
        Task(db, userId, "Pay rent", home, due: today.AddDays(5), priority: 3, tags: ["home", "money"], repeat: RepeatFrequency.Monthly);
        Task(db, userId, "Water the plants", home, due: today.AddDays(1), repeat: RepeatFrequency.Weekly, tags: ["home"]);
        var report = Task(db, userId, "Prepare quarterly report", work, due: today.AddDays(7), priority: 2, tags: ["work"]);
        Task(db, userId, "Collect the numbers", work, parent: report, status: TodoStatus.Done, completed: today.AddDays(-1));
        Task(db, userId, "Write the summary", work, parent: report);
        Task(db, userId, "Make the slides", work, parent: report);
        foreach (var item in new[] { "Milk", "Eggs", "Coffee beans", "Tomatoes" }) Task(db, userId, item, groceries);
        Task(db, userId, "Read 'Designing Data-Intensive Applications'", tags: ["books"]);
        Task(db, userId, "Book train tickets", due: today.AddDays(12));
        Task(db, userId, "Clean the balcony", home, status: TodoStatus.Done, completed: today.AddDays(-1));
        Task(db, userId, "Send invoice", work, status: TodoStatus.Done, completed: today);

        var monday = today.AddDays(-(((int)today.DayOfWeek + 6) % 7));
        Event(db, userId, "Weekly planning", At(monday, 9, 0), At(monday, 9, 30), repeat: RepeatFrequency.Weekly, color: "blue");
        Event(db, userId, "Gym", At(monday.AddDays(1), 18, 0), At(monday.AddDays(1), 19, 30), repeat: RepeatFrequency.Weekly, color: "green");
        Event(db, userId, "Gym", At(monday.AddDays(3), 18, 0), At(monday.AddDays(3), 19, 30), repeat: RepeatFrequency.Weekly, color: "green");
        Event(db, userId, "Lunch with Ana", At(today, 13, 0), At(today, 14, 0), location: "Café Verona", color: "orange");
        Event(db, userId, "Project sync", At(today, 13, 30), At(today, 15, 0), location: "Room 2", color: "blue"); // overlaps lunch
        Event(db, userId, "Dentist", At(today.AddDays(3), 14, 0), At(today.AddDays(3), 14, 45), location: "Dr. Popescu, Str. Lipscani 12", color: "red");
        Event(db, userId, "Mom's birthday", At(today.AddDays(10), 0, 0), At(today.AddDays(10), 0, 0), allDay: true, repeat: RepeatFrequency.Yearly, color: "pink");
        Event(db, userId, "Ski trip", At(today.AddDays(17), 0, 0), At(today.AddDays(19), 0, 0), allDay: true, location: "Sinaia", color: "purple");
        Event(db, userId, "Pay the bills", At(new DateOnly(today.Year, today.Month, 15), 0, 0), At(new DateOnly(today.Year, today.Month, 15), 0, 0),
            allDay: true, repeat: RepeatFrequency.Monthly, color: "orange");
        Event(db, userId, "Late movie night", At(today.AddDays(2), 22, 0), At(today.AddDays(3), 1, 0), color: "purple"); // past midnight
    }

    private static void SeedAna(AppDb db, Guid userId, DateOnly today)
    {
        var home = List(db, userId, "Casă", 0);
        var uni = List(db, userId, "Facultate", 1);
        Task(db, userId, "Cumpără pâine", home, due: today, tags: ["cumpărături"]);
        Task(db, userId, "Temă la algoritmi", uni, due: today.AddDays(-1), priority: 3);
        Task(db, userId, "Citește capitolul 4", uni, due: today.AddDays(2));
        Task(db, userId, "Sună-o pe bunica", due: today.AddDays(1), repeat: RepeatFrequency.Weekly);

        var monday = today.AddDays(-(((int)today.DayOfWeek + 6) % 7));
        Event(db, userId, "Curs de yoga", At(monday.AddDays(2), 19, 0), At(monday.AddDays(2), 20, 0), repeat: RepeatFrequency.Weekly, color: "green");
        Event(db, userId, "Programare la doctor", At(today.AddDays(4), 10, 30), At(today.AddDays(4), 11, 0), location: "Clinica Sf. Maria", color: "red");
        Event(db, userId, "Examen", At(today.AddDays(9), 9, 0), At(today.AddDays(9), 12, 0), color: "purple");
    }

    private static void SeedMihai(AppDb db, Guid userId, DateOnly today)
    {
        Task(db, userId, "Set up my account", due: today);
    }

    /// <summary>A believable year of activity for the heatmap: busier on weekdays, with a few quiet stretches.</summary>
    private static void SeedActivity(AppDb db, Guid userId, DateOnly today, int seed, double density)
    {
        var random = new Random(seed);
        string[] modules = ["todo", "todo", "todo", "calendar", "finance", "notes", "journal"];
        for (var d = today.AddDays(-364); d < today; d = d.AddDays(1))
        {
            var weekend = d.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday;
            var quiet = (d.DayNumber / 23) % 7 == 3; // a holiday-ish gap every few months
            if (quiet || random.NextDouble() > (weekend ? density * 0.5 : density)) continue;
            var count = random.Next(1, weekend ? 4 : 9);
            for (var i = 0; i < count; i++)
            {
                db.ActivityEvents.Add(new ActivityEvent
                {
                    UserId = userId,
                    Module = modules[random.Next(modules.Length)],
                    Action = "demo",
                    Day = d,
                    OccurredAt = d.ToDateTime(new TimeOnly(9 + random.Next(12), random.Next(60)), DateTimeKind.Utc),
                });
            }
        }
    }

    // ---- builders ----

    private static DateTime At(DateOnly day, int hour, int minute) => day.ToDateTime(new TimeOnly(hour, minute));

    private static TodoList List(AppDb db, Guid userId, string name, int order)
    {
        var list = new TodoList { UserId = userId, Name = name, SortOrder = order };
        db.TodoLists.Add(list);
        return list;
    }

    private static int _sort;

    private static TodoItem Task(
        AppDb db, Guid userId, string title, TodoList? list = null, DateOnly? due = null, int priority = 0,
        string[]? tags = null, RepeatFrequency repeat = RepeatFrequency.None, TodoStatus status = TodoStatus.Todo,
        TodoItem? parent = null, string? notes = null, DateOnly? completed = null)
    {
        var item = new TodoItem
        {
            UserId = userId,
            Title = title,
            ListId = list?.Id,
            ParentId = parent?.Id,
            DueDate = due,
            Priority = priority,
            Tags = [.. tags ?? []],
            Repeat = repeat,
            Status = status,
            Notes = notes,
            SortOrder = _sort++,
            CompletedAt = completed?.ToDateTime(new TimeOnly(12, 0), DateTimeKind.Utc),
        };
        db.TodoItems.Add(item);
        return item;
    }

    private static void Event(
        AppDb db, Guid userId, string title, DateTime start, DateTime end, bool allDay = false,
        RepeatFrequency repeat = RepeatFrequency.None, string? location = null, string? color = null)
    {
        db.CalendarEvents.Add(new CalendarEvent
        {
            UserId = userId, Title = title, Start = start, End = end, AllDay = allDay, Repeat = repeat, Location = location, Color = color,
        });
    }
}
