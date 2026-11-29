import { api, body, currentAdmin } from "@/lib/api";
import credentials from "@/lib/credentials";

export const dynamic = "force-dynamic";

// POST {status: REVOKED|LOST|EXPIRED}
export const POST = api(async (req, { id }) => {
  const b = await body(req);
  return credentials.setStatus(id, b.status, { actor: await currentAdmin(), req });
}, { perm: "credentials:write" });
