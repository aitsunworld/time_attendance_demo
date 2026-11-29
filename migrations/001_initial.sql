-- 001_initial: baseline marker.
-- The original tables (devices, shifts, employees, attendance_logs, holidays, settings, sync_history, admins,
-- sessions) are created by lib/db.js init() and the feature modules create their own tables on first use.
-- This migration only records that the database existed before versioned migrations were introduced.
SELECT 1;
