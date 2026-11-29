import { api, body, badRequest } from "@/lib/api";
import { getDb } from "@/lib/db";
import { getDevice, testConnection, syncLogs, syncUsers, deviceCommand, deviceMeta, saveDeviceMeta, publicDevice } from "@/lib/devices";
import { deviceFields } from "@/lib/validate";
import { resolveDevice } from "@/lib/topology";

export const dynamic = "force-dynamic";

export const GET = api(async (req, { id }) => {
  const device = getDevice(Number(id));
  if (!device) throw badRequest("Device not found");
  const history = getDb().prepare("SELECT * FROM sync_history WHERE device_id=? ORDER BY id DESC LIMIT 30").all(device.id);
  return { ok: true, device: publicDevice(device), history, topology: resolveDevice(device.id) };
});

export const PUT = api(async (req, { id }) => {
  const b = await body(req);
  const existing = getDevice(Number(id));
  if (!existing) throw badRequest("Device not found");
  // the comm password is never sent to the browser: an empty field means "keep the current one"
  const keep = b.comm_password === undefined || b.comm_password === null || String(b.comm_password).trim() === "";
  const f = deviceFields(keep ? { ...b, comm_password: existing.comm_password } : b);
  const meta = deviceMeta({ branch: existing.branch, timezone: existing.timezone, notes: existing.notes, ...b }); // validate before writing
  getDb().prepare(`UPDATE devices SET brand=@brand, name=@name, mode=@mode, ip=@ip, port=@port, machine_no=@machine_no,
    comm_password=@comm_password, protocol=@protocol, device_sn=@device_sn, location=@location,
    enabled=@enabled, auto_sync=@auto_sync WHERE id=@id`).run({ ...f, id: Number(id) });
  saveDeviceMeta(id, meta);
  return { ok: true };
});

export const DELETE = api(async (req, { id }) => {
  const keepLogs = new URL(req.url).searchParams.get("keepLogs") !== "0";
  const db = getDb();
  if (!keepLogs) db.prepare("DELETE FROM attendance_logs WHERE device_id=?").run(Number(id));
  db.prepare("DELETE FROM devices WHERE id=?").run(Number(id));
  return { ok: true };
});

// Device actions
export const POST = api(async (req, { id }) => {
  const b = await body(req);
  const did = Number(id);
  switch (b.action) {
    case "test": return testConnection(did);
    case "sync": return syncLogs(did);
    case "sync-all": return syncLogs(did, { all: true });
    case "users": return syncUsers(did);
    case "settime": return deviceCommand(did, "settime");
    case "clearlogs": return deviceCommand(did, "clearlogs");
    case "enable": {
      const on = b.value ? 1 : 0;
      getDb().prepare("UPDATE devices SET enabled=? WHERE id=?").run(on, did);
      return { ok: true, message: on ? "Device enabled" : "Device disabled – it is skipped by auto-sync" };
    }
    case "autosync": {
      const on = b.value ? 1 : 0;
      getDb().prepare("UPDATE devices SET auto_sync=? WHERE id=?").run(on, did);
      return { ok: true, message: `Auto-sync turned ${on ? "on" : "off"}` };
    }
    default: throw badRequest("Unknown action");
  }
});
