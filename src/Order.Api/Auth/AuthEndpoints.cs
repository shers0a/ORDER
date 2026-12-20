using System.Security.Claims;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Order.Api.Common;
using Order.Api.Data;

namespace Order.Api.Auth;

public record UserDto(Guid Id, string Username, string DisplayName, bool IsAdmin, string Language, string TimeZone)
{
    public static UserDto From(User u) => new(u.Id, u.Username, u.DisplayName, u.IsAdmin, u.Language, u.TimeZone);
}

public record StatusDto(bool NeedsSetup, UserDto? User);
public record SetupInput(string Username, string DisplayName, string Password, string? Language, string? TimeZone);
public record LoginInput(string Username, string Password);
public record ProfileInput(string DisplayName, string Language, string TimeZone);
public record PasswordInput(string CurrentPassword, string NewPassword);

public static partial class AuthEndpoints
{
    public static readonly string[] Languages = ["en", "ro"];
    private static readonly SemaphoreSlim SetupLock = new(1, 1);

    [GeneratedRegex("^[a-z0-9_.-]{3,32}$")]
    private static partial Regex UsernamePattern();

    public static void MapAuth(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/auth");

        g.MapGet("/status", Status);
        g.MapPost("/setup", Setup).RequireRateLimiting("login");
        g.MapPost("/login", Login).RequireRateLimiting("login");
        g.MapPost("/logout", (Delegate)Logout); // the cast stops it from binding as a RequestDelegate
        g.MapPut("/me", UpdateProfile).RequireAuthorization();
        g.MapPut("/password", ChangePassword).RequireAuthorization().RequireRateLimiting("login");
    }

    private static async Task<StatusDto> Status(AppDb db, ICurrentUser current)
    {
        var needsSetup = !await db.Users.AnyAsync();
        var user = current.UserId is { } id ? await db.Users.FindAsync(id) : null;
        return new StatusDto(needsSetup, user is null ? null : UserDto.From(user));
    }

    /// <summary>First run only: the first account becomes the admin. After that, only the admin creates accounts.</summary>
    private static async Task<Results<Ok<UserDto>, ValidationProblem, Conflict>> Setup(
        SetupInput input, AppDb db, IPasswordHasher<User> hasher, HttpContext http)
    {
        await SetupLock.WaitAsync();
        try
        {
            if (await db.Users.AnyAsync()) return TypedResults.Conflict();

            var username = NormalizeUsername(input.Username);
            var errors = ValidateNewUser(username, input.DisplayName, input.Password)
                .When(input.Language is not null && !Languages.Contains(input.Language), "language", "invalid")
                .When(input.TimeZone is not null && !IsTimeZone(input.TimeZone), "timeZone", "invalid");
            if (errors.Any) return errors.Problem();

            var user = new User
            {
                Username = username,
                DisplayName = input.DisplayName.Trim(),
                IsAdmin = true,
                Language = input.Language ?? "en",
                TimeZone = input.TimeZone ?? "Europe/Bucharest",
            };
            user.PasswordHash = hasher.HashPassword(user, input.Password);
            db.Users.Add(user);
            await db.SaveChangesAsync();

            await SignInAsync(http, user);
            return TypedResults.Ok(UserDto.From(user));
        }
        finally
        {
            SetupLock.Release();
        }
    }

    private static async Task<Results<Ok<UserDto>, ValidationProblem>> Login(
        LoginInput input, AppDb db, IPasswordHasher<User> hasher, HttpContext http)
    {
        var username = NormalizeUsername(input.Username);
        var user = await db.Users.SingleOrDefaultAsync(u => u.Username == username);
        var result = user is null
            ? PasswordVerificationResult.Failed
            : hasher.VerifyHashedPassword(user, user.PasswordHash, input.Password ?? "");

        if (user is null || result == PasswordVerificationResult.Failed)
            return Errors.Single("password", "wrong_credentials");

        if (result == PasswordVerificationResult.SuccessRehashNeeded)
        {
            user.PasswordHash = hasher.HashPassword(user, input.Password!);
            await db.SaveChangesAsync();
        }

        await SignInAsync(http, user);
        return TypedResults.Ok(UserDto.From(user));
    }

    private static async Task<NoContent> Logout(HttpContext http)
    {
        await http.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        return TypedResults.NoContent();
    }

    private static async Task<Results<Ok<UserDto>, ValidationProblem>> UpdateProfile(
        ProfileInput input, AppDb db, UserContext me)
    {
        var errors = new Errors()
            .When(string.IsNullOrWhiteSpace(input.DisplayName) || input.DisplayName.Trim().Length > 64, "displayName", "invalid")
            .When(!Languages.Contains(input.Language), "language", "invalid")
            .When(!IsTimeZone(input.TimeZone), "timeZone", "invalid");
        if (errors.Any) return errors.Problem();

        var user = await me.GetAsync();
        user.DisplayName = input.DisplayName.Trim();
        user.Language = input.Language;
        user.TimeZone = input.TimeZone;
        await db.SaveChangesAsync();
        return TypedResults.Ok(UserDto.From(user));
    }

    private static async Task<Results<NoContent, ValidationProblem>> ChangePassword(
        PasswordInput input, AppDb db, UserContext me, IPasswordHasher<User> hasher, HttpContext http)
    {
        var user = await me.GetAsync();
        if (hasher.VerifyHashedPassword(user, user.PasswordHash, input.CurrentPassword ?? "") == PasswordVerificationResult.Failed)
            return Errors.Single("currentPassword", "wrong_password");
        if (!IsPasswordOk(input.NewPassword))
            return Errors.Single("newPassword", "too_short");

        user.PasswordHash = hasher.HashPassword(user, input.NewPassword);
        user.SecurityStamp = User.NewStamp(); // signs out every other session
        await db.SaveChangesAsync();
        await SignInAsync(http, user);        // keeps this one
        return TypedResults.NoContent();
    }

    // ---- shared with AdminEndpoints ----

    public static string NormalizeUsername(string? username) => (username ?? "").Trim().ToLowerInvariant();

    public static bool IsPasswordOk(string? password) => password is { Length: >= 8 and <= 200 };

    public static bool IsTimeZone(string? id) => id is not null && TimeZoneInfo.TryFindSystemTimeZoneById(id, out _);

    public static Errors ValidateNewUser(string normalizedUsername, string? displayName, string? password) => new Errors()
        .When(!UsernamePattern().IsMatch(normalizedUsername), "username", "invalid")
        .When(string.IsNullOrWhiteSpace(displayName) || displayName.Trim().Length > 64, "displayName", "invalid")
        .When(!IsPasswordOk(password), "password", "too_short");

    public static async Task SignInAsync(HttpContext http, User user)
    {
        Claim[] claims =
        [
            new(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new(ClaimTypes.Name, user.Username),
            new(SessionValidator.StampClaim, user.SecurityStamp),
            new(SessionValidator.AdminClaim, user.IsAdmin ? "true" : "false"),
        ];
        var principal = new ClaimsPrincipal(new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme));
        await http.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, principal,
            new AuthenticationProperties { IsPersistent = true });
    }
}

public static class SessionValidator
{
    public const string StampClaim = "stamp";
    public const string AdminClaim = "admin";

    /// <summary>Rejects a session cookie once its user is deleted or its security stamp has changed.</summary>
    public static async Task ValidateAsync(CookieValidatePrincipalContext ctx)
    {
        var id = ctx.Principal?.FindFirstValue(ClaimTypes.NameIdentifier);
        var stamp = ctx.Principal?.FindFirstValue(StampClaim);
        var db = ctx.HttpContext.RequestServices.GetRequiredService<AppDb>();

        var valid = Guid.TryParse(id, out var userId)
            && await db.Users.AnyAsync(u => u.Id == userId && u.SecurityStamp == stamp);

        if (!valid)
        {
            ctx.RejectPrincipal();
            await ctx.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        }
    }
}
