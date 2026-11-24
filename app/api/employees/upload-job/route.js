import { api } from "@/lib/api";
import { getUploadJob } from "@/lib/devices";

export const dynamic = "force-dynamic";

// Progress of the current/last background upload to devices
export const GET = api(async () => ({ ok: true, job: getUploadJob() }));
