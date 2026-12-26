# ORDER

A self-hosted life dashboard for a few people on a private server: tasks, calendar, finance, notes, journal, and a
GitHub-style activity chart. Each person has their own account and their data is private to them.

**Status:** accounts (admin + users), English/Romanian, dashboard with activity heatmap, tasks (lists, tags,
subtasks, priorities, repeating tasks), calendar (month/week/day, repeating events, tasks shown on their due date),
finance (income and expenses in any currency, converted to RON), notes (tags, search, pinning), journal (a page and a mood
per day), live sync between devices.

## Stack

| Part | Tech |
|---|---|
| API | ASP.NET Core 10 (minimal APIs), EF Core + SQLite, cookie sessions |
| Web | React 19 + Vite + TypeScript, TanStack Query, react-router, i18next, installable PWA |
| Deploy | One container: the API also serves the built web app |

All data lives in one folder (`app-data/` in development, the `/data` volume in Docker): the SQLite database and the
cookie-signing keys, and the daily backups.

**Exchange rates** come from the National Bank of Romania's public daily feed, the only thing the server fetches from the
internet. Without internet, the last rates are used, or you type one. Set `Order__RatesUrl=` (empty) to turn it off. Each
entry keeps the rate it was saved with, so past months never change.

**Writing is never lost:** notes and journal pages save themselves. Until the server has the text, it is also kept in the
browser, and sent when the connection (or the session) is back. If two devices change the same text, the app asks which
one to keep.

## Develop

Needs the .NET 10 SDK and Node (LTS).

```bash
# API on http://127.0.0.1:5080
dotnet run --project src/Order.Api

# Web on http://localhost:5173, with hot reload; /api is proxied to the API
cd web && npm install && npm run dev
```

The first visit shows the setup page: the account created there is the admin, who then creates the other accounts
under **Admin**. There is no public sign-up.

```bash
dotnet test                                   # API integration tests
cd web && npm run build                       # typecheck + build into src/Order.Api/wwwroot
dotnet tool run dotnet-ef migrations add Name -p src/Order.Api -o Data/Migrations   # after changing entities
```

Migrations run automatically when the API starts.

### Demo accounts (manual testing)

```bash
dotnet run --project src/Order.Api --launch-profile demo     # http://localhost:5080
```

The `demo` profile uses its own data folder (`src/Order.Api/app-data-demo/`), so your own development data is never
touched. On first start it creates three accounts with sample tasks, events and a year of activity, dated relative to
today:

| Username | Role | Language | Data |
|---|---|---|---|
| `admin` | admin | English | everything: lists, overdue/today/upcoming/repeating tasks, subtasks, overlapping and multi-day events, 14 months of finances, notes, two months of journal |
| `ana` | user | Romanian | some tasks, events, finances, notes and journal pages |
| `mihai` | user | English | almost empty, for empty states |

All three use the password `demo-pass` (defined in `src/Order.Api/Dev/DemoSeed.cs`). To start over, stop the app and
delete `src/Order.Api/app-data-demo/`. Seeding only ever runs in Development, into an empty database.

## Deploy on the server

```bash
docker compose up -d --build     # or: docker-compose, on older Docker
```

The app listens on `127.0.0.1:5080` on the server only. It is never exposed to the LAN or the internet.
From each device, open an SSH tunnel and use the app at `http://localhost:5080`:

```bash
ssh -N -L 5080:localhost:5080 you@server
```

On phones, use an SSH app that supports port forwarding (Termux on Android, Termius on iOS/Android), then open
`http://localhost:5080` in the browser and use **Add to Home Screen** to install it as an app.
If you later switch to a VPN (WireGuard/Tailscale), change the published port in `docker-compose.yml` to the VPN address.

### Backups

The server copies the whole database once a day, and before an update changes it, into the `backups` folder next to it.
It keeps every backup from the last 14 days, then the last one of each month for a year. **Admin** shows when the last one was
made, and can make one right away. `Order__BackupDir` picks another folder, for example on a second disk.

A backup holds everyone's data, unencrypted, so the app doesn't offer it for download, and only someone with access to
the server can get at it. A deleted account stays in the older backups until they expire.

Backups on the same disk don't survive that disk. Copy them to another device now and then (here the repository is in
`~/ORDER` on the server):

```bash
ssh you@server 'cd ~/ORDER && docker compose exec -T order tar -C /data -c backups' | tar -x     # makes ./backups
```

To restore one, on the server, in the repository:

```bash
docker compose exec order ls /data/backups          # pick one (times are UTC)
docker compose stop
docker compose run --rm --no-deps --entrypoint sh order -c '
  cd /data && old=replaced-$(date +%F-%H%M%S) && mkdir $old && mv order.db* $old/ &&
  cp backups/order-2026-12-26-021500.db order.db'
docker compose start
```

The data from before the restore is kept in `/data/replaced-<date>`; delete that folder once everything looks right.

## Layout

```
src/Order.Api/
  Auth/        accounts, sessions, admin user management
  Activity/    activity log + heatmap/streaks (every module records into it)
  Todo/        to-do lists and tasks
  Calendar/    events, repeating-event expansion
  Finance/     entries, categories, exchange rates
  Notes/       notes, tags, search
  Journal/     one page per day
  Backups/     daily database backups
  Live/        live sync: tells a user's other tabs what changed
  Dev/         demo accounts (Development only)
  Data/        entities, DbContext (per-user query filters), migrations
tests/Order.Api.Tests/   integration tests against the real app and a temp database
web/src/
  pages/ components/     UI
  drafts.ts              autosave for notes and journal
  locales/en.ts ro.ts    translations (API errors are codes, translated here)
```

**Privacy model:** every user-owned table has a `UserId`. `AppDb` applies a query filter so that every query only sees
the signed-in user's rows, and fills `UserId` on insert. Another user's data looks like it doesn't exist (404).
