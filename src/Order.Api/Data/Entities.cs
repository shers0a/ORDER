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
