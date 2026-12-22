using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Order.Api.Common;
using Order.Api.Data;

namespace Order.Api.Auth;

public record NewUserInput(string Username, string DisplayName, string Password, bool IsAdmin);
public record ResetPasswordInput(string Password);

/// <summary>There is no public sign-up: the admin creates the other accounts.</summary>
public static class AdminEndpoints
{
    public static void MapAdmin(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/admin/users").RequireAuthorization("admin");

        g.MapGet("/", async (AppDb db) =>
            (await db.Users.OrderBy(u => u.CreatedAt).ToListAsync()).Select(UserDto.From));

        g.MapPost("/", Create);
        g.MapPost("/{id:guid}/password", ResetPassword);
        g.MapDelete("/{id:guid}", Delete);
    }

    private static async Task<Results<Ok<UserDto>, ValidationProblem>> Create(
        NewUserInput input, AppDb db, IPasswordHasher<User> hasher)
    {
        var username = AuthEndpoints.NormalizeUsername(input.Username);
        var errors = AuthEndpoints.ValidateNewUser(username, input.DisplayName, input.Password);
        if (!errors.Any && await db.Users.AnyAsync(u => u.Username == username))
            errors.Add("username", "taken");
        if (errors.Any) return errors.Problem();

        var user = new User { Username = username, DisplayName = input.DisplayName.Trim(), IsAdmin = input.IsAdmin };
        user.PasswordHash = hasher.HashPassword(user, input.Password);
        db.Users.Add(user);
        await db.SaveChangesAsync();
        return TypedResults.Ok(UserDto.From(user));
    }

    private static async Task<Results<NoContent, NotFound, ValidationProblem>> ResetPassword(
        Guid id, ResetPasswordInput input, AppDb db, IPasswordHasher<User> hasher, Live.LiveFeed feed)
    {
        if (!AuthEndpoints.IsPasswordOk(input.Password)) return Errors.Single("password", "too_short");
        var user = await db.Users.FindAsync(id);
        if (user is null) return TypedResults.NotFound();

        user.PasswordHash = hasher.HashPassword(user, input.Password);
        user.SecurityStamp = User.NewStamp();
        await db.SaveChangesAsync();
        feed.Publish(id, "me"); // their open tabs re-check the session, and land on the sign-in page
        return TypedResults.NoContent();
    }

    /// <summary>Deletes the account and, through cascading foreign keys, all of its data.</summary>
    private static async Task<Results<NoContent, NotFound, ValidationProblem>> Delete(Guid id, AppDb db, ICurrentUser current, Live.LiveFeed feed)
    {
        if (id == current.UserId) return Errors.Single("id", "cannot_delete_self");
        var deleted = await db.Users.Where(u => u.Id == id).ExecuteDeleteAsync();
        if (deleted > 0) feed.Publish(id, "me");
        return deleted == 0 ? TypedResults.NotFound() : TypedResults.NoContent();
    }
}
