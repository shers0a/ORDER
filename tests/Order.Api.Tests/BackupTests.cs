using System.Net;
using System.Net.Http.Json;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using Order.Api.Backups;
using Order.Api.Data;

namespace Order.Api.Tests;

public class BackupTests
{
    private const string Url = "/api/admin/backups";

    [Fact]
    public async Task ServerBacksUpByItself_WithoutLeavingOtherFiles()
    {
        using var app = new TestApp();
        app.CreateClient();
        var store = app.Services.GetRequiredService<BackupStore>();
        for (var i = 0; i < 100 && store.List().Count == 0; i++) await Task.Delay(50);

        var backup = Assert.Single(store.List());
        Assert.True(backup.Size > 0);
        Assert.Equal([backup.Path], Directory.GetFiles(store.Folder));
        if (!OperatingSystem.IsWindows())
        {
            Assert.Equal(UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute, File.GetUnixFileMode(store.Folder));
            Assert.Equal(UnixFileMode.UserRead | UnixFileMode.UserWrite, File.GetUnixFileMode(backup.Path));
        }
    }

    [Fact]
    public async Task ABackupFromTheFuture_DoesNotStopTheDailyOnes_NorCountAsTheLast()
    {
        var folder = Directory.CreateTempSubdirectory("order-backups-").FullName;
        try
        {
            var future = $"order-{DateTime.UtcNow.AddYears(1):yyyy-MM-dd}-000000.db";
            await File.WriteAllTextAsync(Path.Combine(folder, future), "");
            using var app = new TestApp(backupDir: folder);
            var admin = await app.SetupAdminAsync();
            await app.Services.GetRequiredService<BackupStore>().EnsureTodayAsync();

            var status = await (await admin.GetAsync(Url)).Read<BackupStatus>();
            Assert.InRange(status.LastAt!.Value, DateTime.UtcNow.AddMinutes(-5), DateTime.UtcNow);
            Assert.True(File.Exists(Path.Combine(folder, future)));
        }
        finally
        {
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public async Task AFolderTheServerCannotRead_ShowsAsFailed()
    {
        if (OperatingSystem.IsWindows() || Environment.IsPrivilegedProcess) return; // root can read everything
        var folder = Directory.CreateTempSubdirectory("order-backups-").FullName;
        try
        {
            File.SetUnixFileMode(folder, UnixFileMode.None);
            using var app = new TestApp(backupDir: folder);
            var admin = await app.SetupAdminAsync();
            Assert.True((await (await admin.GetAsync(Url)).Read<BackupStatus>()).Failed);
            await Assert.ThrowsAnyAsync<Exception>(() => app.Services.GetRequiredService<BackupStore>().EnsureTodayAsync());
            Assert.True(app.Services.GetRequiredService<BackupStore>().Failed);
        }
        finally
        {
            File.SetUnixFileMode(folder, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
            Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public async Task ABackup_PutInPlaceOfTheDatabase_BringsTheDataBack()
    {
        using var app = new TestApp();
        var admin = await app.SetupAdminAsync();
        await app.CreateUserAsync(admin, "ana");
        var status = await (await admin.PostAsync(Url, null)).Read<BackupStatus>();
        Assert.NotNull(status.LastAt);
        Assert.False(status.Failed);

        using var restored = new TestApp();
        File.Copy(app.Services.GetRequiredService<BackupStore>().List()[0].Path, restored.Database);
        var res = await restored.CreateClient().PostAsJsonAsync("/api/auth/login", new { username = "ana", password = "user-password" });
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
    }

    [Fact]
    public async Task AnUpdate_BacksUpTheOldDatabaseFirst()
    {
        using var app = new TestApp();
        // The database as an older version of the app left it.
        await using (var db = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite($"Data Source={app.Database}").Options, new Nobody()))
            await db.GetService<IMigrator>().MigrateAsync("Calendar");

        app.CreateClient();
        var oldest = app.Services.GetRequiredService<BackupStore>().List()[^1];
        await using var backup = new SqliteConnection($"Data Source={oldest.Path};Pooling=False");
        await backup.OpenAsync();
        var command = backup.CreateCommand();
        command.CommandText = "SELECT COUNT(*) FROM __EFMigrationsHistory";
        Assert.Equal(2L, await command.ExecuteScalarAsync());
    }

    [Fact]
    public async Task OnlyTheAdmin_SeesOrMakesBackups()
    {
        using var app = new TestApp();
        var ana = await app.CreateUserAsync(await app.SetupAdminAsync(), "ana");
        Assert.Equal(HttpStatusCode.Forbidden, (await ana.GetAsync(Url)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await ana.PostAsync(Url, null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await app.CreateClient().GetAsync(Url)).StatusCode);
    }

    [Fact]
    public async Task AFailedBackup_IsReported_AndTheAppKeepsRunning()
    {
        var notAFolder = Path.GetTempFileName();
        try
        {
            using var app = new TestApp(backupDir: notAFolder);
            var admin = await app.SetupAdminAsync();
            var res = await admin.PostAsync(Url, null);
            Assert.Equal(HttpStatusCode.InternalServerError, res.StatusCode);
            Assert.Contains("backup_failed", await res.Content.ReadAsStringAsync());

            var status = await (await admin.GetAsync(Url)).Read<BackupStatus>();
            Assert.True(status.Failed);
            Assert.Null(status.LastAt);
        }
        finally
        {
            File.Delete(notAFolder);
        }
    }

    [Fact]
    public void OldBackups_ThinOutToOnePerMonth_ThenGo()
    {
        var now = new DateTime(2026, 12, 26, 2, 0, 0, DateTimeKind.Utc);
        var daily = Enumerable.Range(0, 500).Select(i => new Backup($"{i}", now.AddDays(-i), 1)).ToList();
        var kept = daily.Except(BackupStore.Expired(daily, now)).Select(b => DateOnly.FromDateTime(b.At)).ToList();

        Assert.Equal(15, kept.Count(d => d >= new DateOnly(2026, 12, 12))); // 14 days and today
        Assert.Equal(
            [new(2026, 12, 11), new(2026, 11, 30), new(2026, 10, 31), new(2026, 9, 30), new(2026, 8, 31), new(2026, 7, 31), new(2026, 6, 30),
                new(2026, 5, 31), new(2026, 4, 30), new(2026, 3, 31), new(2026, 2, 28), new(2026, 1, 31), new DateOnly(2025, 12, 31)],
            kept.Where(d => d < new DateOnly(2026, 12, 12)));
    }

    private class Nobody : Order.Api.Auth.ICurrentUser
    {
        public Guid? UserId => null;
    }
}
