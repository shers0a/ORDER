using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Order.Api.Activity;
using Order.Api.Auth;
using Order.Api.Backups;
using Order.Api.Calendar;
using Order.Api.Data;
using Order.Api.Finance;
using Order.Api.Journal;
using Order.Api.Live;
using Order.Api.Notes;
using Order.Api.Todo;

var builder = WebApplication.CreateBuilder(args);

// Everything the app keeps (database, cookie keys) lives in one folder: back it up and you have it all.
var dataDir = Path.GetFullPath(builder.Configuration["Order:DataDir"] ?? "app-data", builder.Environment.ContentRootPath);
Directory.CreateDirectory(dataDir);

var database = Path.Combine(dataDir, "order.db");
builder.Services.AddDbContext<AppDb>(o => o.UseSqlite($"Data Source={database}"));

// Next to the database unless Order:BackupDir names another folder (better: one on another disk).
var backupDir = builder.Configuration["Order:BackupDir"] is { Length: > 0 } dir ? dir : Path.Combine(dataDir, "backups");
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton(s => new BackupStore(database, Path.GetFullPath(backupDir, builder.Environment.ContentRootPath),
    s.GetRequiredService<TimeProvider>(), s.GetRequiredService<ILogger<BackupStore>>()));
builder.Services.AddHostedService<DailyBackup>();

builder.Services.AddDataProtection()
    .SetApplicationName("order")
    .PersistKeysToFileSystem(new DirectoryInfo(Path.Combine(dataDir, "keys")));

builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<ICurrentUser, HttpCurrentUser>();
builder.Services.AddScoped<UserContext>();
builder.Services.AddScoped<ActivityLog>();
builder.Services.AddSingleton<IPasswordHasher<User>, PasswordHasher<User>>();
builder.Services.AddSingleton<LiveFeed>();
builder.Services.AddHttpClient("rates", c =>
{
    c.Timeout = TimeSpan.FromSeconds(20);
    c.MaxResponseContentBufferSize = 1_000_000;
});
builder.Services.AddHostedService<RateUpdater>();

builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(o =>
    {
        o.Cookie.Name = "order.auth";
        o.Cookie.HttpOnly = true;
        o.Cookie.SameSite = SameSiteMode.Strict;
        // Plain http is expected: the app is reached through an SSH tunnel or a VPN, never the open internet.
        o.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
        o.ExpireTimeSpan = TimeSpan.FromDays(30);
        o.SlidingExpiration = true;
        // An API answers 401/403; it does not redirect to a login page.
        o.Events.OnRedirectToLogin = ctx => { ctx.Response.StatusCode = StatusCodes.Status401Unauthorized; return Task.CompletedTask; };
        o.Events.OnRedirectToAccessDenied = ctx => { ctx.Response.StatusCode = StatusCodes.Status403Forbidden; return Task.CompletedTask; };
        o.Events.OnValidatePrincipal = SessionValidator.ValidateAsync;
    });
builder.Services.AddAuthorizationBuilder()
    .AddPolicy("admin", p => p.RequireAuthenticatedUser().RequireClaim(SessionValidator.AdminClaim, "true"));

builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.AddPolicy("login", http => RateLimitPartition.GetFixedWindowLimiter(
        http.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(1) }));
});

builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase)));
builder.Services.AddProblemDetails();
// A request the framework cannot read (broken JSON, a missing or malformed query value) is the client's mistake:
// 400, not 500. In Development minimal APIs throw for these instead of answering 400 themselves.
builder.Services.Configure<ExceptionHandlerOptions>(o =>
    o.StatusCodeSelector = ex => ex is BadHttpRequestException bad ? bad.StatusCode : StatusCodes.Status500InternalServerError);

var app = builder.Build();

using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDb>();
    // An update is about to change the database: keep a copy from before. If that fails, don't start, so nothing is lost.
    if (db.Database.GetAppliedMigrations().Any() && db.Database.GetPendingMigrations().Any())
        await scope.ServiceProvider.GetRequiredService<BackupStore>().CreateAsync();
    db.Database.Migrate();

    // Demo accounts for manual testing: the "demo" launch profile, never in production.
    if (app.Environment.IsDevelopment() && app.Configuration.GetValue<bool>("Order:SeedDemo"))
    {
        await Order.Api.Dev.DemoSeed.SeedAsync(db,
            scope.ServiceProvider.GetRequiredService<IPasswordHasher<User>>(),
            scope.ServiceProvider.GetRequiredService<ILoggerFactory>().CreateLogger("DemoSeed"));
    }
}

app.UseExceptionHandler();
app.UseStatusCodePages();
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseAuthentication();
app.UseExpectedUser();
app.UseAuthorization();
app.UseRateLimiter();
app.UseLiveChanges();

app.MapAuth();
app.MapAdmin();
app.MapBackups();
app.MapActivity();
app.MapTodo();
app.MapCalendar();
app.MapFinance();
app.MapNotes();
app.MapJournal();
app.MapLive();

// Unknown API paths are 404s; every other path is a page of the web app.
app.Map("/api/{**rest}", () => Results.NotFound());
app.MapFallbackToFile("index.html");

app.Run();

public partial class Program;
