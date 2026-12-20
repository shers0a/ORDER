using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using Order.Api.Data;

namespace Order.Api.Auth;

public interface ICurrentUser
{
    Guid? UserId { get; }
}

public class HttpCurrentUser(IHttpContextAccessor http) : ICurrentUser
{
    public Guid? UserId =>
        Guid.TryParse(http.HttpContext?.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;
}

/// <summary>The signed-in user's row and their local clock, loaded once per request.</summary>
public class UserContext(AppDb db, ICurrentUser current)
{
    private User? _user;

    public async Task<User> GetAsync()
    {
        if (_user is not null) return _user;
        var id = current.UserId ?? throw new InvalidOperationException("Nobody is signed in.");
        _user = await db.Users.SingleAsync(u => u.Id == id);
        return _user;
    }

    public async Task<TimeZoneInfo> TimeZoneAsync() => Clock.Zone((await GetAsync()).TimeZone);

    public async Task<DateOnly> TodayAsync() => Clock.Today(await TimeZoneAsync());
}

public static class Clock
{
    public static TimeZoneInfo Zone(string id) =>
        TimeZoneInfo.TryFindSystemTimeZoneById(id, out var tz) ? tz : TimeZoneInfo.Utc;

    public static DateOnly Today(TimeZoneInfo tz) =>
        DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, tz));
}
