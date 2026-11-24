import { api, body, currentAdmin } from "@/lib/api";
import { decide } from "@/lib/requests";

export const dynamic = "force-dynamic";

// POST {action: approve|reject|cancel, note?}
export const POST = api(async (req, { id }) => {
  const b = await body(req);
  const admin = await currentAdmin();
  return decide("leave_requests", id, b.action, b.note, admin.username);
});
