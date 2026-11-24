// Workforce signals computed from dailyReport rows: repeated lateness, extra hours and punctuality.
// Rules (shared by Insights and the Dashboard):
// - Only scheduled working days count for lateness/punctuality: holidays, weekly offs and rostered days off are
//   excluded, and so are full-day approved leave days (they have no punches) and half-day-leave days (arriving
//   late is expected when the first half is on leave).
// - Employees without a shift that day can't be late or on time; those days are counted as "no shift".
// - Extra hours = worked time beyond the day's scheduled shift (shift length minus break, at least its full-day hours) on completed working days,
//   plus all time worked on off days/holidays. Days with a single punch (missing out) have no reliable worked
//   time and are left out of hours maths. Regularized punches are ordinary punches here.
const { fmtHM } = require("./reports");

const hm = (m) => fmtHM(Math.round(m || 0));
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);

function workforceSignals(rows, { top = 8, minDays = 3 } = {}) {
  const people = new Map();
  let noShiftDays = 0;
  for (const r of rows) {
    if (!people.has(r.employee_id)) {
      people.set(r.employee_id, {
        id: r.employee_id, enroll_no: r.enroll_no, name: r.name, department: r.department, branch: r.branch,
        workedDays: 0, onTimeDays: 0, lateDays: 0, lateMinutes: 0, maxLate: 0,
        streak: 0, bestStreak: 0, completedDays: 0, workedMinutes: 0, expectedMinutes: 0,
        extraMinutes: 0, shortMinutes: 0, offDayMinutes: 0, offDays: 0,
      });
    }
    const x = people.get(r.employee_id);
    if (!r.punch_count) continue; // absent / leave / off with no punches: nothing to measure

    const scheduled = r.day_type === "work";
    if (!scheduled) {
      // worked on a holiday / weekly off / rostered day off: all of it is extra time
      if (r.last_out && !r.single_entry) { x.offDayMinutes += r.work_minutes; x.offDays++; }
      continue;
    }
    // punctuality + lateness: needs a shift and a day without half-day leave
    if (r.shift_start && !r.leave) {
      x.workedDays++;
      if (r.late_minutes > 0) {
        x.lateDays++;
        x.lateMinutes += r.late_minutes;
        x.maxLate = Math.max(x.maxLate, r.late_minutes);
        x.streak = 0;
      } else {
        x.onTimeDays++;
        x.streak++;
        x.bestStreak = Math.max(x.bestStreak, x.streak);
      }
    } else if (!r.shift_start) noShiftDays++;
    // hours: completed days only (both in and out)
    if (r.last_out && !r.single_entry && r.expected_minutes) {
      x.completedDays++;
      x.workedMinutes += r.work_minutes;
      // scheduled = the shift's net length (never less than its full-day hours); half-day leave halves it
      const scheduled = Math.max(r.shift_minutes || 0, r.expected_minutes);
      const expected = r.leave ? scheduled / 2 : scheduled;
      x.expectedMinutes += expected;
      const diff = r.work_minutes - expected;
      if (diff > 0) x.extraMinutes += diff; else x.shortMinutes += -diff;
    }
  }

  const all = [...people.values()].map((x) => ({
    ...x,
    onTimeRate: pct(x.onTimeDays, x.workedDays),
    lateRate: pct(x.lateDays, x.workedDays),
    avgLate: x.lateDays ? Math.round(x.lateMinutes / x.lateDays) : 0,
    totalExtra: x.extraMinutes + x.offDayMinutes,
    currentStreak: x.streak,
  }));
  const fmt = (x) => ({
    ...x,
    lateTotal: hm(x.lateMinutes), avgLateHm: hm(x.avgLate), maxLateHm: hm(x.maxLate),
    extra: hm(x.totalExtra), worked: hm(x.workedMinutes), expected: hm(x.expectedMinutes),
    utilisation: pct(x.workedMinutes, x.expectedMinutes),
  });

  // repeatedly late: 2+ late days, most late days first, then most minutes
  const late = all.filter((x) => x.lateDays >= 2)
    .sort((a, b) => b.lateDays - a.lateDays || b.lateMinutes - a.lateMinutes).slice(0, top).map(fmt);
  const extra = all.filter((x) => x.totalExtra >= 30)
    .sort((a, b) => b.totalExtra - a.totalExtra).slice(0, top).map(fmt);
  // punctual: enough worked days to be meaningful, highest on-time rate, then most on-time days, then longest streak
  const punctual = all.filter((x) => x.workedDays >= minDays)
    .sort((a, b) => b.onTimeRate - a.onTimeRate || b.onTimeDays - a.onTimeDays || b.bestStreak - a.bestStreak).slice(0, top).map(fmt);

  const sum = (k) => all.reduce((a, x) => a + x[k], 0);
  const workedDays = sum("workedDays");
  return {
    summary: {
      measuredDays: workedDays,
      onTimeRate: pct(sum("onTimeDays"), workedDays),
      lateDays: sum("lateDays"),
      lateMinutes: sum("lateMinutes"),
      lateTotal: hm(sum("lateMinutes")),
      avgLate: hm(sum("lateDays") ? sum("lateMinutes") / sum("lateDays") : 0),
      repeatLateCount: all.filter((x) => x.lateDays >= 2).length,
      extraMinutes: sum("extraMinutes") + sum("offDayMinutes"),
      extraTotal: hm(sum("extraMinutes") + sum("offDayMinutes")),
      offDayMinutes: sum("offDayMinutes"),
      withExtra: all.filter((x) => x.totalExtra >= 30).length,
      utilisation: pct(sum("workedMinutes"), sum("expectedMinutes")),
      shortTotal: hm(sum("shortMinutes")),
      noShiftDays,
      minDays,
    },
    late, extra, punctual,
  };
}

module.exports = { workforceSignals };
