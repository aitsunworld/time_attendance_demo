import { api, body } from "@/lib/api";
import { update, remove, readFile } from "@/lib/documents";

export const dynamic = "force-dynamic";

// Streams the stored file (inline for PDFs/images, ?download=1 to force a download)
export const GET = api(async (req, { id, docId }) => {
  const { doc, data } = readFile(id, docId);
  const download = new URL(req.url).searchParams.get("download") === "1";
  const inline = !download && /^(application\/pdf|image\/)/.test(doc.file_type);
  const name = encodeURIComponent(doc.file_name || "document");
  return new Response(data, {
    headers: {
      "Content-Type": doc.file_type || "application/octet-stream",
      "Content-Length": String(data.length),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${name}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
});

// PUT: metadata only (category, title, reference_no, issue_date, expiry_date, notes)
export const PUT = api(async (req, { id, docId }) => {
  update(id, docId, await body(req));
  return { ok: true };
});

export const DELETE = api(async (req, { id, docId }) => {
  remove(id, docId);
  return { ok: true };
});
