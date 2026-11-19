import { api, body, badRequest } from "@/lib/api";
import { getDb } from "@/lib/db";
import { deviceCommand, uploadEmployee } from "@/lib/devices";
import { employeeFields, devicePin } from "@/lib/validate";

export const dynamic = "force-dynamic";

const getEmp = (id) => {
  const e = getDb().prepare("SELECT * FROM employees WHERE id=?").get(Number(id));
  if (!e) throw badRequest("Employee not found");
  return e;
};

const deviceIdsOf = (b) => (Array.isArray(b.deviceIds) ? b.deviceIds : []).map(Number).filter(Boolean);

// Body may include deviceIds: [..] and device_password to also update the user on those devices.
export const PUT = api(async (req, { id }) => {
  const b = await body(req);
  const f = employeeFields(b);
  const pin = devicePin(b);
  getDb().prepare(`UPDATE employees SET enroll_no=@enroll_no, name=@name, card_no=@card_no, department=@department,
    designation=@designation, phone=@phone, email=@email, shift_id=@shift_id, join_date=@join_date, active=@active
    WHERE id=@id`).run({ ...f, id: Number(id) });
  const ids = deviceIdsOf(b);
  const devices = ids.length ? await uploadEmployee(ids, f, pin) : [];
  return { ok: true, devices };
});

// ?devices=1,2 also removes the user (and their fingerprints/card/PIN) from those devices.
// A device that doesn't have the user counts as done.
export const DELETE = api(async (req, { id }) => {
  const e = getEmp(id);
  const ids = String(new URL(req.url).searchParams.get("devices") || "").split(",").map(Number).filter(Boolean);
  const devices = await Promise.all(ids.map(async (did) => {
    const r = await deviceCommand(did, "deluser", ["--id", e.enroll_no]);
    const d = getDb().prepare("SELECT name FROM devices WHERE id=?").get(did);
    const notThere = !r.ok && r.code === -8;
    return { deviceId: did, device: d?.name, ok: !!r.ok || notThere, error: notThere ? undefined : r.error };
  }));
  const failed = devices.filter((d) => !d.ok);
  // Keep the employee record if a device could not be cleaned, so the delete can be retried.
  if (failed.length) return { ok: false, error: `Could not delete from ${failed.map((f) => f.device).join(", ")}. Employee kept so you can retry.`, devices };
  getDb().prepare("DELETE FROM employees WHERE id=?").run(e.id);
  return { ok: true, devices };
});

// Device actions: {action: upload|enable|disable|delete, deviceIds: [..], device_password?}
export const POST = api(async (req, { id }) => {
  const b = await body(req);
  const e = getEmp(id);
  const ids = deviceIdsOf(b);
  if (!ids.length) throw badRequest("Select at least one device");
  let results;
  if (b.action === "upload") {
    results = await uploadEmployee(ids, e, devicePin(b));
  } else {
    const map = {
      enable: ["enable", ["--id", e.enroll_no, "--flag", "1"]],
      disable: ["enable", ["--id", e.enroll_no, "--flag", "0"]],
      delete: ["deluser", ["--id", e.enroll_no]],
    };
    const cmd = map[b.action];
    if (!cmd) throw badRequest("Unknown action");
    results = await Promise.all(ids.map(async (did) => {
      const r = await deviceCommand(did, cmd[0], cmd[1]);
      const d = getDb().prepare("SELECT name FROM devices WHERE id=?").get(did);
      return { deviceId: did, device: d?.name, ok: !!r.ok, error: r.error };
    }));
  }
  return { ok: results.every((r) => r.ok), results };
});
