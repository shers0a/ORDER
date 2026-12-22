using System.Security.Claims;

namespace Order.Api.Auth;

/// <summary>
/// The session cookie is shared by every tab of a browser, so a tab still showing one user can suddenly be sending
/// another's cookie. The web app therefore names the user it is showing (X-User, or ?user= on the live stream, which
/// can't send headers), and a request meant for someone else gets 401 instead of touching the wrong account.
/// This protects against mix-ups, not attackers: who is signed in is still decided by the cookie alone.
/// </summary>
public static class ExpectedUser
{
    /// <summary>What a tab calls to find out, or change, who is signed in.</summary>
    private static readonly string[] Exempt = ["/api/auth/status", "/api/auth/login", "/api/auth/logout", "/api/auth/setup"];

    public static void UseExpectedUser(this WebApplication app)
    {
        app.Use(async (http, next) =>
        {
            var expected = http.Request.Headers["X-User"].FirstOrDefault() ?? http.Request.Query["user"].FirstOrDefault();
            var actual = http.User.FindFirstValue(ClaimTypes.NameIdentifier);
            if (expected is not null && actual is not null && http.Request.Path.StartsWithSegments("/api")
                && !Exempt.Contains(http.Request.Path.Value?.TrimEnd('/'), StringComparer.OrdinalIgnoreCase)
                && !string.Equals(expected, actual, StringComparison.OrdinalIgnoreCase))
            {
                http.Response.StatusCode = StatusCodes.Status401Unauthorized;
                return;
            }
            await next();
        });
    }
}
