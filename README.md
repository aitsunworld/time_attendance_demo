# Biomax Attendance

Multi-device time & attendance software for Biomax (FK series) terminals, built with Next.js.
Runs on **http://localhost:5000**.

## Quick start

```bash
npm install
npm run build:bridge     # compiles bridge/BiomaxBridge.exe (x86) against the SDK in C:\biomax
npm run build
npm start                # http://localhost:5000
```

Default login: `admin` / `admin123` — change it under **Settings → Change admin password**.

## Device brands

When adding a device you choose its brand first; each brand uses its own SDK through its own bridge:

| Brand | SDK | Bridge | Default port |
|-------|-----|--------|--------------|
| Biomax | `FK623Attend.dll` in `C:\biomax` (set under Settings) | `bridge/BiomaxBridge.exe` | 5005 |
| ZKTeco | **ZKTeco Standalone SDK** (`zkemkeeper.dll`, registered COM) | `bridge/ZKBridge.exe` | 4370 |

ZKTeco: install the *Standalone SDK* and run its register script as Administrator. The
"Fingerprint Reader Standard Driver" / ZKFinger package is for USB scanners and does not work with terminals.
Settings → Device connectivity shows whether each SDK is detected. ZKTeco devices have no "new logs only"
marker, so each sync reads all logs and duplicates are skipped.

## How devices connect

Two connection modes are supported for Biomax, and you can mix any number of devices:

| Mode | How it works | Setup |
|------|--------------|-------|
| **Pull (SDK)** | The server connects to the terminal over TCP/IP (port 5005) via the Biomax SDK (`FK623Attend.dll`) and downloads new punches on a schedule. | Devices → Add device → Pull, enter IP / port / machine no. |
| **Push** | The terminal posts each punch to this server in real time (`realtime_glog`). | On the terminal set the server address to this PC's IP, port **5000** (or **82**). It appears under Devices automatically. |

Push devices remember the IP they connect from, so SDK actions (Test, Import users, Set time,
Sync logs, Re-download all logs) work for them too.

## Features

- **Insights** (`/insights`): attendance rate, punctuality, working hours, arrival time, absences and overtime with
  change vs the previous period; daily trend, breakdown by branch / department / location / category, arrival-time
  histogram, weekday × hour punch heatmap, verification-method mix, device activity, and people lists (most late,
  most absent, absence streaks, overtime, perfect record). Filters are kept in the URL so a view can be shared.
- **Employee directory**: filter by code, name, branch, department, category, location and status; sortable,
  paginated; profile side panel (this month at a glance, team, recent punches); bulk assign branch / department /
  category / location / shift / reporting manager; CSV import (same columns as the export) and export.
- Light and dark theme, quick employee search (Ctrl K), works on phone screens.

- Dashboard: present / absent / late today, live punch feed, device status, 7-day trend
- Devices: add / edit / remove, test connection, sync logs, re-download all logs, import users,
  sync clock, clear device logs, per-device activity history, clock-drift warning, scheduled auto-sync
- Employees: CRUD, departments, shifts, CSV export; upload name / enable / disable / delete user on devices
- Attendance logs: filter by date / device / employee, manual punches, delete, CSV export
- Reports: daily (in, out, hours, late, early-out, overtime, status), monthly summary, muster roll, CSV & print
- Shifts (grace, early-out allowance, half-day threshold), holidays, weekly offs

## Database migrations & tests

- Schema changes are versioned in `migrations/`. Pending migrations run automatically on startup; to run them by hand, use `npm run migrate`.
- `npm test` runs the automated tests (currently Layer 1: identity, organisation, credentials, topology, roles and audit) against a temporary database. It never touches `data/attendance.db`.
- See `docs/DATABASE_SCHEMA.md` for the tables.

## Demo data

`npm run seed:demo` fills an **empty** database with 84 employees in 3 branches, 3 devices and ~60 days of punches,
so the UI can be tried without terminals. It refuses to run on a database that already has employees.

## Configuration

| Env var | Default | Purpose |
|---------|---------|---------|
| `PORT` | `5000` | Web app + device push port |
| `DEVICE_PUSH_PORT` | `82` | Extra port for push devices (`0` disables) |

The SDK folder (default `C:\biomax`) and sync interval are set under **Settings**.
Data is stored in `data/attendance.db` (SQLite) — back this file up.

## Notes

- The SDK DLLs are 32-bit, so device access goes through `bridge/BiomaxBridge.exe` (compiled with the
  .NET Framework 4 x86 compiler that ships with Windows). Each call connects, runs one command and disconnects;
  calls to the same device are queued, different devices run in parallel.
- Overnight shifts (end time earlier than start time) are not split across days in reports.
- Fingerprint / face enrollment is done on the terminal using the employee's enroll number.
