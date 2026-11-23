import { api, body, badRequest, currentAdmin } from "@/lib/api";
import { list, create, CATEGORIES, MAX_BYTES } from "@/lib/documents";

export const dynamic = "force-dynamic";

export const GET = api(async (req, { id }) => ({ ok: true, documents: list(id), categories: CATEGORIES, maxBytes: MAX_BYTES }));

// multipart/form-data: category, title, reference_no, issue_date, expiry_date, notes, file (optional)
// or JSON with the same fields for a record without a file
export const POST = api(async (req, { id }) => {
  const admin = await currentAdmin();
  let fields, file = null;
  if ((req.headers.get("content-type") || "").includes("multipart/form-data")) {
    const form = await req.formData();
    fields = Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string"));
    const f = form.get("file");
    if (f && typeof f === "object" && f.size > 0) {
      if (f.size > MAX_BYTES) throw badRequest("Files must be 10 MB or smaller");
      file = { name: f.name, type: f.type, buffer: Buffer.from(await f.arrayBuffer()) };
    }
  } else {
    fields = await body(req);
  }
  const docId = create(id, fields, file, admin.username);
  return { ok: true, id: docId };
});
