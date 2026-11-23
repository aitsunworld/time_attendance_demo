import { api } from "@/lib/api";
import { db } from "@/lib/requests";

export const dynamic = "force-dynamic";

// Pending counts for the sidebar badges
export const GET = api(async () => {
  const d = db();
  return {
    ok: true,
    leave: d.prepare("SELECT COUNT(*) c FROM leave_requests WHERE status='pending'").get().c,
    regularization: d.prepare("SELECT COUNT(*) c FROM regularization_requests WHERE status='pending'").get().c,
  };
});
