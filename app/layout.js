import "./globals.css";
import { APP_NAME } from "@/components/brand";

export const metadata = {
  title: `${APP_NAME} – Attendance`,
  description: "Multi-device biometric time & attendance",
};

// Applies the saved light/dark choice before paint so the page doesn't flash.
const themeScript = `try{var t=localStorage.getItem("theme");if(t)document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>{children}</body>
    </html>
  );
}
