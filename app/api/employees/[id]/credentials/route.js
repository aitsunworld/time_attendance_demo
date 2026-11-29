import { api, body, currentAdmin } from "@/lib/api";
import credentials from "@/lib/credentials";

export const dynamic = "force-dynamic";

// GET: all credentials of one person (PINs masked, no biometric templates exist to return)
export const GET = api(async (req, { id }) => ({ ok: true, credentials: credentials.list(id), types: credentials.TYPES }));

// POST {credential_type, badge_number?, pin?, hardware_slot_id?, format_standard?, enrolled_device_id?, expires_at?}
export const POST = api(async (req, { id }) => {
  const actor = await currentAdmin();
  const credId = credentials.add(id, await body(req), { actor, req });
  return { ok: true, id: credId };
}, { perm: "credentials:write" });
