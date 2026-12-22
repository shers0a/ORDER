using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using Order.Api.Activity;
using Order.Api.Auth;
using Order.Api.Common;
using Order.Api.Data;

namespace Order.Api.Todo;

public record ListDto(Guid Id, string Name, string? Color, int SortOrder, int OpenCount);
public record ListInput(string Name, string? Color, int? SortOrder);

public record ItemDto(
    Guid Id, Guid? ListId, Guid? ParentId, string Title, string? Notes, DateOnly? DueDate, int Priority,
    TodoStatus Status, List<string> Tags, RepeatFrequency Repeat, int RepeatInterval, int SortOrder,
    DateTime CreatedAt, DateTime? CompletedAt, List<ItemDto> Subtasks);

public record ItemInput(
    string Title, string? Notes, Guid? ListId, Guid? ParentId, DateOnly? DueDate, int? Priority,
    TodoStatus? Status, List<string>? Tags, RepeatFrequency? Repeat, int? RepeatInterval, int? SortOrder);

public record CompleteResult(ItemDto Completed, ItemDto? Next);

public static class TodoEndpoints
{
    public static void MapTodo(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/todo").RequireAuthorization();

        g.MapGet("/lists", GetLists);
        g.MapPost("/lists", CreateList);
        g.MapPut("/lists/{id:guid}", UpdateList);
        g.MapDelete("/lists/{id:guid}", DeleteList);

        g.MapGet("/items", GetItems);
        g.MapGet("/items/{id:guid}", GetItem);
        g.MapPost("/items", CreateItem);
        g.MapPut("/items/{id:guid}", UpdateItem);
        g.MapDelete("/items/{id:guid}", DeleteItem);
        g.MapPost("/items/{id:guid}/complete", Complete);
        g.MapPost("/items/{id:guid}/reopen", Reopen);
    }

    // ---------------- lists ----------------

    private static async Task<List<ListDto>> GetLists(AppDb db)
    {
        var lists = await db.TodoLists.OrderBy(l => l.SortOrder).ThenBy(l => l.CreatedAt).ToListAsync();
        var open = await db.TodoItems
            .Where(i => i.ListId != null && i.ParentId == null && i.Status != TodoStatus.Done)
            .GroupBy(i => i.ListId!.Value)
            .Select(g => new { g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.Key, x => x.Count);
        return lists.Select(l => new ListDto(l.Id, l.Name, l.Color, l.SortOrder, open.GetValueOrDefault(l.Id))).ToList();
    }

    private static async Task<Results<Ok<ListDto>, ValidationProblem>> CreateList(ListInput input, AppDb db)
    {
        if (ValidateList(input) is { Any: true } errors) return errors.Problem();
        var list = new TodoList
        {
            Name = input.Name.Trim(),
            Color = input.Color,
            SortOrder = input.SortOrder ?? await db.TodoLists.CountAsync(),
        };
        db.TodoLists.Add(list);
        await db.SaveChangesAsync();
        return TypedResults.Ok(new ListDto(list.Id, list.Name, list.Color, list.SortOrder, 0));
    }

    private static async Task<Results<Ok<ListDto>, NotFound, ValidationProblem>> UpdateList(Guid id, ListInput input, AppDb db)
    {
        if (ValidateList(input) is { Any: true } errors) return errors.Problem();
        var list = await db.TodoLists.SingleOrDefaultAsync(l => l.Id == id);
        if (list is null) return TypedResults.NotFound();

        list.Name = input.Name.Trim();
        list.Color = input.Color;
        list.SortOrder = input.SortOrder ?? list.SortOrder;
        await db.SaveChangesAsync();
        var open = await db.TodoItems.CountAsync(i => i.ListId == id && i.ParentId == null && i.Status != TodoStatus.Done);
        return TypedResults.Ok(new ListDto(list.Id, list.Name, list.Color, list.SortOrder, open));
    }

    /// <summary>Deletes the list; its tasks move to the inbox instead of being deleted.</summary>
    private static async Task<Results<NoContent, NotFound>> DeleteList(Guid id, AppDb db)
    {
        var list = await db.TodoLists.SingleOrDefaultAsync(l => l.Id == id);
        if (list is null) return TypedResults.NotFound();
        await db.TodoItems.Where(i => i.ListId == id).ExecuteUpdateAsync(s => s.SetProperty(i => i.ListId, (Guid?)null));
        db.TodoLists.Remove(list);
        await db.SaveChangesAsync();
        return TypedResults.NoContent();
    }

    private static Errors ValidateList(ListInput input) => new Errors()
        .When(string.IsNullOrWhiteSpace(input.Name) || input.Name.Trim().Length > 100, "name", "invalid")
        .When(input.Color is { Length: > 32 }, "color", "invalid");

    // ---------------- items ----------------

    /// <summary>
    /// Top-level tasks with their subtasks. Views: today (due today or overdue), upcoming, inbox (no list),
    /// all (everything open), done (most recently completed first).
    /// </summary>
    private static async Task<Results<Ok<List<ItemDto>>, ValidationProblem>> GetItems(
        AppDb db, UserContext me, string? view, Guid? listId, string? tag)
    {
        var today = await me.TodayAsync();
        var q = db.TodoItems.Where(i => i.ParentId == null);
        if (listId is not null) q = q.Where(i => i.ListId == listId);
        if (!string.IsNullOrWhiteSpace(tag)) q = q.Where(i => i.Tags.Contains(tag.Trim().ToLowerInvariant()));

        var open = q.Where(i => i.Status != TodoStatus.Done);
        IQueryable<TodoItem>? query = (view ?? "all") switch
        {
            "today" => open.Where(i => i.DueDate != null && i.DueDate <= today)
                .OrderBy(i => i.DueDate).ThenByDescending(i => i.Priority).ThenBy(i => i.SortOrder),
            "upcoming" => open.Where(i => i.DueDate != null && i.DueDate > today)
                .OrderBy(i => i.DueDate).ThenByDescending(i => i.Priority),
            "inbox" => open.Where(i => i.ListId == null)
                .OrderBy(i => i.SortOrder).ThenBy(i => i.CreatedAt),
            "all" => open
                .OrderBy(i => i.DueDate == null).ThenBy(i => i.DueDate).ThenByDescending(i => i.Priority).ThenBy(i => i.CreatedAt),
            "done" => q.Where(i => i.Status == TodoStatus.Done)
                .OrderByDescending(i => i.CompletedAt).Take(200),
            _ => null,
        };
        if (query is null) return Errors.Single("view", "invalid");

        var items = await query.ToListAsync();
        return TypedResults.Ok(await WithSubtasks(db, items));
    }

    private static async Task<Results<Ok<ItemDto>, NotFound>> GetItem(Guid id, AppDb db)
    {
        var item = await db.TodoItems.SingleOrDefaultAsync(i => i.Id == id);
        return item is null ? TypedResults.NotFound() : TypedResults.Ok((await WithSubtasks(db, [item]))[0]);
    }

    private static async Task<Results<Ok<ItemDto>, ValidationProblem>> CreateItem(ItemInput input, AppDb db, ActivityLog activity)
    {
        var errors = await ValidateItem(input, db, itemId: null);
        if (errors.Any) return errors.Problem();
        if (input.Status == TodoStatus.Done) return Errors.Single("status", "use_complete");

        var item = new TodoItem { Title = input.Title.Trim() };
        Apply(item, input);
        if (input.ParentId is { } parentId)
        {
            item.ListId = (await db.TodoItems.SingleAsync(i => i.Id == parentId)).ListId;
            item.Repeat = RepeatFrequency.None; // only top-level tasks repeat
        }
        item.SortOrder = input.SortOrder ?? await db.TodoItems.CountAsync(i => i.ParentId == input.ParentId);

        db.TodoItems.Add(item);
        await activity.RecordAsync(Modules.Todo, "create");
        await db.SaveChangesAsync();
        return TypedResults.Ok(ToDto(item, []));
    }

    /// <summary>Replaces the task's fields. Moving to Done goes through /complete, so repeats are handled in one place.</summary>
    private static async Task<Results<Ok<ItemDto>, NotFound, ValidationProblem>> UpdateItem(Guid id, ItemInput input, AppDb db)
    {
        var item = await db.TodoItems.SingleOrDefaultAsync(i => i.Id == id);
        if (item is null) return TypedResults.NotFound();

        var errors = await ValidateItem(input, db, itemId: id);
        if (input.ParentId != item.ParentId) errors.Add("parentId", "cannot_move");
        if (input.Status == TodoStatus.Done && item.Status != TodoStatus.Done) errors.Add("status", "use_complete");
        if (input.Status is TodoStatus.Todo or TodoStatus.Doing && item.Status == TodoStatus.Done) errors.Add("status", "use_reopen");
        if (errors.Any) return errors.Problem();

        item.Title = input.Title.Trim();
        Apply(item, input);
        if (item.ParentId is not null) item.Repeat = RepeatFrequency.None;
        if (input.SortOrder is { } order) item.SortOrder = order;

        // Subtasks follow their parent between lists.
        if (item.ParentId is null)
            await db.TodoItems.Where(i => i.ParentId == id).ExecuteUpdateAsync(s => s.SetProperty(i => i.ListId, item.ListId));

        await db.SaveChangesAsync();
        return TypedResults.Ok((await WithSubtasks(db, [item]))[0]);
    }

    private static async Task<Results<NoContent, NotFound>> DeleteItem(Guid id, AppDb db)
    {
        var item = await db.TodoItems.SingleOrDefaultAsync(i => i.Id == id);
        if (item is null) return TypedResults.NotFound();
        db.TodoItems.Remove(item); // subtasks go with it (cascade)
        await db.SaveChangesAsync();
        return TypedResults.NoContent();
    }

    /// <summary>Marks the task done. A repeating task also gets its next occurrence, with fresh copies of its subtasks.</summary>
    private static async Task<Results<Ok<CompleteResult>, NotFound>> Complete(
        Guid id, AppDb db, UserContext me, ActivityLog activity)
    {
        var item = await db.TodoItems.SingleOrDefaultAsync(i => i.Id == id);
        if (item is null) return TypedResults.NotFound();
        if (item.Status == TodoStatus.Done)
            return TypedResults.Ok(new CompleteResult((await WithSubtasks(db, [item]))[0], null));

        item.Status = TodoStatus.Done;
        item.CompletedAt = DateTime.UtcNow;

        TodoItem? next = null;
        if (item.Repeat != RepeatFrequency.None && item.ParentId is null
            && Recurrence.NextDue(item.DueDate, item.Repeat, item.RepeatInterval, await me.TodayAsync()) is var nextDue
            && Days.InRange(nextDue)) // past the last year the app accepts, the series simply ends
        {
            next = new TodoItem
            {
                Title = item.Title,
                Notes = item.Notes,
                ListId = item.ListId,
                Priority = item.Priority,
                Tags = [.. item.Tags],
                Repeat = item.Repeat,
                RepeatInterval = item.RepeatInterval,
                SortOrder = item.SortOrder,
                DueDate = nextDue,
            };
            db.TodoItems.Add(next);

            var subtasks = await db.TodoItems.Where(i => i.ParentId == item.Id).OrderBy(i => i.SortOrder).ToListAsync();
            db.TodoItems.AddRange(subtasks.Select(s => new TodoItem
            {
                Title = s.Title,
                Notes = s.Notes,
                ParentId = next.Id,
                ListId = next.ListId,
                Priority = s.Priority,
                Tags = [.. s.Tags],
                SortOrder = s.SortOrder,
            }));
        }

        await activity.RecordAsync(Modules.Todo, "complete");
        await db.SaveChangesAsync();

        var dtos = await WithSubtasks(db, next is null ? [item] : [item, next]);
        return TypedResults.Ok(new CompleteResult(dtos[0], next is null ? null : dtos[1]));
    }

    private static async Task<Results<Ok<ItemDto>, NotFound>> Reopen(Guid id, AppDb db)
    {
        var item = await db.TodoItems.SingleOrDefaultAsync(i => i.Id == id);
        if (item is null) return TypedResults.NotFound();
        item.Status = TodoStatus.Todo;
        item.CompletedAt = null;
        await db.SaveChangesAsync();
        return TypedResults.Ok((await WithSubtasks(db, [item]))[0]);
    }

    // ---------------- helpers ----------------

    private static void Apply(TodoItem item, ItemInput input)
    {
        item.Notes = string.IsNullOrWhiteSpace(input.Notes) ? null : input.Notes;
        item.ListId = input.ListId;
        item.ParentId = input.ParentId;
        item.DueDate = input.DueDate;
        item.Priority = input.Priority ?? 0;
        if (input.Status is { } status and not TodoStatus.Done) item.Status = status;
        item.Tags = NormalizeTags(input.Tags);
        item.Repeat = input.Repeat ?? RepeatFrequency.None;
        item.RepeatInterval = input.RepeatInterval ?? 1;
    }

    private static List<string> NormalizeTags(List<string>? tags) =>
        (tags ?? []).Select(t => t.Trim().ToLowerInvariant().TrimStart('#'))
            .Where(t => t.Length > 0).Distinct().ToList();

    private static async Task<Errors> ValidateItem(ItemInput input, AppDb db, Guid? itemId)
    {
        var errors = new Errors()
            .When(string.IsNullOrWhiteSpace(input.Title) || input.Title.Trim().Length > 500, "title", "invalid")
            .When(input.Notes is { Length: > 20_000 }, "notes", "too_long")
            .When(input.Priority is < 0 or > 3, "priority", "invalid")
            .When(input.RepeatInterval is < 1 or > 365, "repeatInterval", "invalid")
            .When(input.Repeat is { } repeat && !Enum.IsDefined(repeat), "repeat", "invalid")
            .When(input.Status is { } status && !Enum.IsDefined(status), "status", "invalid")
            .When(input.DueDate is { } due && !Days.InRange(due), "dueDate", "invalid")
            .When(input.Tags is { Count: > 20 } || input.Tags?.Any(t => t is null or { Length: > 40 }) == true, "tags", "invalid");

        // The query filters make another user's list or task look like it does not exist.
        if (input.ListId is { } listId && !await db.TodoLists.AnyAsync(l => l.Id == listId))
            errors.Add("listId", "not_found");

        if (input.ParentId is { } parentId)
        {
            var parent = await db.TodoItems.SingleOrDefaultAsync(i => i.Id == parentId);
            if (parent is null) errors.Add("parentId", "not_found");
            else if (parent.ParentId is not null || parentId == itemId) errors.Add("parentId", "too_deep");
        }
        return errors;
    }

    private static async Task<List<ItemDto>> WithSubtasks(AppDb db, List<TodoItem> items)
    {
        var ids = items.Select(i => i.Id).ToList();
        var subtasks = (await db.TodoItems.Where(i => i.ParentId != null && ids.Contains(i.ParentId.Value)).ToListAsync())
            .OrderBy(s => s.SortOrder).ThenBy(s => s.CreatedAt)
            .ToLookup(s => s.ParentId!.Value);
        return items.Select(i => ToDto(i, subtasks[i.Id].Select(s => ToDto(s, [])).ToList())).ToList();
    }

    private static ItemDto ToDto(TodoItem i, List<ItemDto> subtasks) => new(
        i.Id, i.ListId, i.ParentId, i.Title, i.Notes, i.DueDate, i.Priority, i.Status, i.Tags, i.Repeat,
        i.RepeatInterval, i.SortOrder, i.CreatedAt, i.CompletedAt, subtasks);
}
