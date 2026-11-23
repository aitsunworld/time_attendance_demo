import { api, body, currentAdmin } from "@/lib/api";
import { listRequests, createRegularization, REG_KINDS } from "@/lib/requests";

export const dynamic = "force-dynamic";

// GET ?status&q&kind&from&to&page
export const GET = api(async (req) => {
  const p = new URL(req.url).searchParams;
  return { ok: true, ...listRequests("regularization_requests", p), kinds: REG_KINDS };
});

export const POST = api(async (req) => {
  const admin = await currentAdmin();
  return { ok: true, ...createRegularization(await body(req), admin.username) };
});
