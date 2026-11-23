import { api, body } from "@/lib/api";
import { getDb } from "@/lib/db";
import { listDevices, autoSyncAll, deviceMeta, saveDeviceMeta } from "@/lib/devices";
import { deviceFields } from "@/lib/validate";

export const dynamic = "force-dynamic";

export const GET = api(async () => ({ ok: true, devices: listDevices() }));

export const POST = api(async (req) => {
  const b = await body(req);
  if (b.action === "sync-all") {
    autoSyncAll();
    return { ok: true, message: "Sync started for all pull devices" };
  }
  const f = deviceFields(b);
  const meta = deviceMeta(b); // validate everything before inserting
  const r = getDb().prepare(`INSERT INTO devices (brand,name,mode,ip,port,machine_no,comm_password,protocol,device_sn,location,enabled,auto_sync)
    VALUES (@brand,@name,@mode,@ip,@port,@machine_no,@comm_password,@protocol,@device_sn,@location,@enabled,@auto_sync)`).run(f);
  saveDeviceMeta(r.lastInsertRowid, meta);
  return { ok: true, id: r.lastInsertRowid };
});
