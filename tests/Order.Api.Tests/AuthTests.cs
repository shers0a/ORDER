using System.Net;
using System.Net.Http.Json;
using Order.Api.Auth;

namespace Order.Api.Tests;

public class AuthTests
{
    [Fact]
    public async Task FirstRun_NeedsSetup_ThenFirstAccountIsAdmin()
    {
        using var app = new TestApp();
        var anon = app.CreateClient();

        var before = await (await anon.GetAsync("/api/auth/status")).Read<StatusDto>();
        Assert.True(before.NeedsSetup);
        Assert.Null(before.User);

        var admin = await app.SetupAdminAsync();
        var after = await (await admin.GetAsync("/api/auth/status")).Read<StatusDto>();
        Assert.False(after.NeedsSetup);
        Assert.True(after.User!.IsAdmin);
    }

    [Fact]
    public async Task Setup_CannotRunTwice()
    {
        using var app = new TestApp();
        await app.SetupAdminAsync();

        var res = await app.CreateClient().PostAsJsonAsync("/api/auth/setup",
            new { username = "intruder", displayName = "X", password = "long-enough-password" });
        Assert.Equal(HttpStatusCode.Conflict, res.StatusCode);
    }

    [Fact]
    public async Task Login_WrongPassword_IsRejected_AndApiNeedsSession()
    {
        using var app = new TestApp();
        await app.SetupAdminAsync();
        var anon = app.CreateClient();

        var res = await anon.PostAsJsonAsync("/api/auth/login", new { username = "admin", password = "nope-nope-nope" });
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync("/api/todo/items")).StatusCode);
    }

    [Fact]
    public async Task OnlyAdmin_CanCreateUsers()
    {
        using var app = new TestApp();
        var admin = await app.SetupAdminAsync();
        var user = await app.CreateUserAsync(admin, "ana");

        var res = await user.PostAsJsonAsync("/api/admin/users",
            new { username = "mallory", displayName = "M", password = "long-enough-password", isAdmin = true });
        Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
    }

    [Fact]
    public async Task ChangingPassword_SignsOutOtherSessions()
    {
        using var app = new TestApp();
        var admin = await app.SetupAdminAsync();
        var otherDevice = app.CreateClient();
        (await otherDevice.PostAsJsonAsync("/api/auth/login", new { username = "admin", password = "admin-password" }))
            .EnsureSuccessStatusCode();

        (await admin.PutAsJsonAsync("/api/auth/password",
            new { currentPassword = "admin-password", newPassword = "a-new-password" })).EnsureSuccessStatusCode();

        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync("/api/todo/lists")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await otherDevice.GetAsync("/api/todo/lists")).StatusCode);
    }

    [Fact]
    public async Task DeletedUser_LosesSession()
    {
        using var app = new TestApp();
        var admin = await app.SetupAdminAsync();
        var user = await app.CreateUserAsync(admin, "ana");
        var me = await (await user.GetAsync("/api/auth/status")).Read<StatusDto>();

        (await admin.DeleteAsync($"/api/admin/users/{me.User!.Id}")).EnsureSuccessStatusCode();

        Assert.Equal(HttpStatusCode.Unauthorized, (await user.GetAsync("/api/todo/lists")).StatusCode);
    }
}
