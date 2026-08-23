import type { Metadata } from "next";
import { Header } from "@/components/header";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: {
    default: "XTruyen — Đọc truyện synthetic",
    template: "%s | XTruyen",
  },
  description: "Nền tảng đọc truyện chữ và audio với dữ liệu synthetic phục vụ phát triển.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi" data-theme="light">
      <body>
        <Header />
        <main>{children}</main>
        <footer className="site-footer"><div className="shell">XTruyen prototype · synthetic fixtures · 2026</div></footer>
      </body>
    </html>
  );
}
