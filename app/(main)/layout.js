import { redirect } from "next/navigation";
import { currentAdmin } from "@/lib/api";
import { getSettings } from "@/lib/db";
import Shell from "@/components/Shell";
import { ToastProvider } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function MainLayout({ children }) {
  const admin = await currentAdmin();
  if (!admin) redirect("/login");
  const settings = getSettings();
  return (
    <ToastProvider>
      <Shell username={admin.username} company={settings.company_name} lastLogin={admin.prev_login}>{children}</Shell>
    </ToastProvider>
  );
}
