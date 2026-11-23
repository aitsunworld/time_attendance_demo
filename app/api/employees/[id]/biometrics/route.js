import { api } from "@/lib/api";
import { biometrics } from "@/lib/biometrics";

export const dynamic = "force-dynamic";

// Enrollment metadata only — never biometric templates.
export const GET = api(async (req, { id }) => ({ ok: true, ...biometrics(id) }));
