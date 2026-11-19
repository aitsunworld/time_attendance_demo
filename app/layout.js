import "./globals.css";

export const metadata = {
  title: "Biomax Attendance",
  description: "Multi-device Biomax time & attendance management",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
