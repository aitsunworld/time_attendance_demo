import { api } from "@/lib/api";
import { getDb } from "@/lib/db";
import { parsePermissions } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export const GET = api(async () => ({
  ok: true,
  roles: getDb().prepare("SELECT r.*, (SELECT COUNT(*) FROM admins a WHERE a.role_id = r.id) AS users FROM roles r ORDER BY r.id").all()
    .map((r) => ({ ...r, permissions: parsePermissions(r.permissions) })),
}));
