using Microsoft.EntityFrameworkCore;
using Order.Api.Auth;

namespace Order.Api.Data;

public class AppDb(DbContextOptions<AppDb> options, ICurrentUser currentUser) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();
    public DbSet<ActivityEvent> ActivityEvents => Set<ActivityEvent>();
    public DbSet<TodoList> TodoLists => Set<TodoList>();
    public DbSet<TodoItem> TodoItems => Set<TodoItem>();
    public DbSet<CalendarEvent> CalendarEvents => Set<CalendarEvent>();
    public DbSet<FinanceCategory> FinanceCategories => Set<FinanceCategory>();
    public DbSet<FinanceEntry> FinanceEntries => Set<FinanceEntry>();
    public DbSet<ExchangeRate> ExchangeRates => Set<ExchangeRate>();
    public DbSet<Note> Notes => Set<Note>();
    public DbSet<JournalEntry> JournalEntries => Set<JournalEntry>();

    // Read by the query filters on every query: a user only ever sees their own rows.
    private Guid? CurrentUserId => currentUser.UserId;

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<User>(e =>
        {
            e.HasIndex(u => u.Username).IsUnique();
            e.Property(u => u.Username).HasMaxLength(32);
            e.Property(u => u.DisplayName).HasMaxLength(64);
        });

        Owned<ActivityEvent>(b).HasIndex(a => new { a.UserId, a.Day });

        Owned<TodoList>(b).Property(l => l.Name).HasMaxLength(100);

        var item = Owned<TodoItem>(b);
        item.Property(i => i.Title).HasMaxLength(500);
        item.HasOne<TodoList>().WithMany().HasForeignKey(i => i.ListId).OnDelete(DeleteBehavior.SetNull);
        item.HasOne<TodoItem>().WithMany().HasForeignKey(i => i.ParentId).OnDelete(DeleteBehavior.Cascade);
        item.HasIndex(i => new { i.UserId, i.Status, i.DueDate });

        var ev = Owned<CalendarEvent>(b);
        ev.Property(e => e.Title).HasMaxLength(200);
        ev.Property(e => e.Location).HasMaxLength(200);
        ev.HasIndex(e => new { e.UserId, e.Start });

        Owned<FinanceCategory>(b).Property(c => c.Name).HasMaxLength(50);

        var entry = Owned<FinanceEntry>(b);
        entry.Property(e => e.Currency).HasMaxLength(3);
        entry.Property(e => e.Note).HasMaxLength(500);
        entry.HasOne<FinanceCategory>().WithMany().HasForeignKey(e => e.CategoryId).OnDelete(DeleteBehavior.SetNull);
        entry.HasIndex(e => new { e.UserId, e.Day });

        var note = Owned<Note>(b);
        note.Property(n => n.Title).HasMaxLength(200);
        note.Property(n => n.Version).IsConcurrencyToken();

        var page = Owned<JournalEntry>(b);
        page.Property(e => e.Version).IsConcurrencyToken();
        page.HasIndex(e => new { e.UserId, e.Day }).IsUnique();

        b.Entity<ExchangeRate>(e =>
        {
            e.HasKey(r => new { r.Day, r.Currency });
            e.Property(r => r.Currency).HasMaxLength(3);
        });
    }

    /// <summary>Per-user filter, plus delete-with-user, for a user-owned entity.</summary>
    private Microsoft.EntityFrameworkCore.Metadata.Builders.EntityTypeBuilder<T> Owned<T>(ModelBuilder b) where T : class, IUserOwned
    {
        var e = b.Entity<T>();
        e.HasQueryFilter(x => x.UserId == CurrentUserId);
        e.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        return e;
    }

    public override Task<int> SaveChangesAsync(CancellationToken ct = default)
    {
        foreach (var entry in ChangeTracker.Entries<IUserOwned>())
        {
            if (entry.State == EntityState.Added && entry.Entity.UserId == Guid.Empty)
            {
                entry.Entity.UserId = currentUser.UserId
                    ?? throw new InvalidOperationException("Saving user data with nobody signed in.");
            }
        }
        return base.SaveChangesAsync(ct);
    }
}
