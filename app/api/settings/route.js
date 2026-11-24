import fs from "fs";
import os from "os";
import { api, body, badRequest } from "@/lib/api";
import { getSettings, setSetting, getDb } from "@/lib/db";
import { startScheduler, sdkStatus, BRIDGES } from "@/lib/devices";

export const dynamic = "force-dynamic";

function lanAddresses() {
  return Object.values(os.networkInterfaces()).flat()
    .filter((i) => i && i.family === "IPv4" && !i.internal).map((i) => i.address);
}

export const GET = api(async () => {
  const s = getSettings();
  const sdk = await sdkStatus();
  const sdkOk = sdk.biomax.ok;
  const bridgeOk = fs.existsSync(BRIDGES.biomax.exe) && fs.existsSync(BRIDGES.zkteco.exe);
  const history = getDb().prepare(`SELECT h.*, d.name AS device_name FROM sync_history h LEFT JOIN devices d ON d.id=h.device_id
    ORDER BY h.id DESC LIMIT 50`).all();
  return {
    ok: true, settings: s, sdk, sdkOk, bridgeOk, lan: lanAddresses(),
    port: Number(process.env.PORT) || 5000,
    pushPort: process.env.DEVICE_PUSH_PORT === undefined ? 82 : Number(process.env.DEVICE_PUSH_PORT),
    history,
  };
});

const ALLOWED = ["sync_interval_minutes", "weekly_off", "sdk_dir", "company_name", "default_shift_id", "auto_push_employees"];

export const PUT = api(async (req) => {
  const b = await body(req);
  for (const k of ALLOWED) {
    if (b[k] === undefined) continue;
    if (k === "sync_interval_minutes" && !(Number(b[k]) >= 1)) throw badRequest("Sync interval must be at least 1 minute");
    setSetting(k, b[k]);
  }
  if (b.sync_interval_minutes !== undefined) startScheduler();
  return { ok: true };
});
