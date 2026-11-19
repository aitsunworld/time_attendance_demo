import { redirect } from "next/navigation";
import { currentAdmin } from "@/lib/api";
import { getSettings } from "@/lib/db";
import Sidebar from "@/components/Sidebar";
import { ToastProvider } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function MainLayout({ children }) {
  const admin = await currentAdmin();
  if (!admin) redirect("/login");
  const settings = getSettings();
  return (
    <ToastProvider>
      <div className="shell">
        <Sidebar username={admin.username} company={settings.company_name} />
        <main className="main">{children}</main>
      </div>
    </ToastProvider>
  );
}
