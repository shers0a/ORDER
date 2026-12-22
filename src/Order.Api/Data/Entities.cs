namespace Order.Api.Data;

/// <summary>Rows that belong to one user. AppDb filters them to the signed-in user and fills UserId on insert.</summary>
public interface IUserOwned
{
    Guid UserId { get; set; }
}

public class User
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public required string Username { get; set; }
    public required string DisplayName { get; set; }
    public string PasswordHash { get; set; } = "";
    public bool IsAdmin { get; set; }
    public string Language { get; set; } = "en";
    public string TimeZone { get; set; } = "Europe/Bucharest";

    /// <summary>Changes when the password or role changes; every session cookie carries it, so old sessions stop working.</summary>
    public string SecurityStamp { get; set; } = NewStamp();

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public static string NewStamp() => Guid.NewGuid().ToString("N");
}

public class ActivityEvent : IUserOwned
{
    public long Id { get; set; }
    public Guid UserId { get; set; }
    public required string Module { get; set; }
    public required string Action { get; set; }

    /// <summary>The user's local date when it happened: what the heatmap groups by.</summary>
    public DateOnly Day { get; set; }

    public DateTime OccurredAt { get; set; } = DateTime.UtcNow;
}

public enum TodoStatus { Todo, Doing, Done }

public enum RepeatFrequency { None, Daily, Weekly, Monthly, Yearly }

public class TodoList : IUserOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public required string Name { get; set; }
    public string? Color { get; set; }
    public int SortOrder { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class TodoItem : IUserOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public Guid? ListId { get; set; }

    /// <summary>Set on subtasks. Subtasks are one level deep.</summary>
    public Guid? ParentId { get; set; }

    public required string Title { get; set; }
    public string? Notes { get; set; }
    public DateOnly? DueDate { get; set; }

    /// <summary>0 none, 1 low, 2 medium, 3 high.</summary>
    public int Priority { get; set; }

    public TodoStatus Status { get; set; }
    public List<string> Tags { get; set; } = [];
    public RepeatFrequency Repeat { get; set; }
    public int RepeatInterval { get; set; } = 1;
    public int SortOrder { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? CompletedAt { get; set; }
}

/// <summary>
/// A calendar event. Start and End are wall-clock times in the owner's time zone (DateTimeKind.Unspecified),
/// so a weekly 09:00 meeting stays at 09:00 across daylight-saving changes.
/// All-day events use midnight, and End is the last day (inclusive).
/// </summary>
public class CalendarEvent : IUserOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public required string Title { get; set; }
    public string? Description { get; set; }
    public string? Location { get; set; }
    public DateTime Start { get; set; }
    public DateTime End { get; set; }
    public bool AllDay { get; set; }
    public string? Color { get; set; }
    public RepeatFrequency Repeat { get; set; }
    public int RepeatInterval { get; set; } = 1;

    /// <summary>Last day an occurrence may start on; null repeats forever.</summary>
    public DateOnly? RepeatUntil { get; set; }

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public enum MoneyKind { Expense, Income }

public class FinanceCategory : IUserOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public required string Name { get; set; }
    public MoneyKind Kind { get; set; }
    public string? Color { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>
/// Money in or out. Amounts are whole cents (1/100 of the currency), so sums are exact and SQLite can do them.
/// The RON value and its rate are fixed when the entry is saved: old months don't move with the exchange rate.
/// </summary>
public class FinanceEntry : IUserOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public MoneyKind Kind { get; set; }
    public long AmountCents { get; set; }
    public required string Currency { get; set; }

    /// <summary>RON for one unit of the currency; 1 for RON.</summary>
    public decimal Rate { get; set; } = 1;

    /// <summary>The day of the central bank rate used; null for RON or a rate the user typed.</summary>
    public DateOnly? RateDay { get; set; }

    public long RonCents { get; set; }
    public DateOnly Day { get; set; }
    public string? Note { get; set; }
    public Guid? CategoryId { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>A reference rate of the National Bank of Romania: RON for one unit. Shared by all users.</summary>
public class ExchangeRate
{
    public required string Currency { get; set; }
    public DateOnly Day { get; set; }
    public decimal Rate { get; set; }
}

public class Note : IUserOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public string Title { get; set; } = "";
    public string Body { get; set; } = "";
    public List<string> Tags { get; set; } = [];
    public bool Pinned { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

    /// <summary>Changes on every save: an edit that started from an older one is refused, so devices can't overwrite each other.</summary>
    public Guid Version { get; set; } = Guid.NewGuid();
}

/// <summary>One page of the journal: at most one per user and day.</summary>
public class JournalEntry : IUserOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public DateOnly Day { get; set; }
    public string Body { get; set; } = "";

    /// <summary>1 (awful) to 5 (great); null when not set.</summary>
    public int? Mood { get; set; }

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

    /// <summary>As in Note.</summary>
    public Guid Version { get; set; } = Guid.NewGuid();
}
