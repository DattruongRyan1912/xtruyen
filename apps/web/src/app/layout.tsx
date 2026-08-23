import type { Metadata } from "next";
import { Header } from "@/components/header";
import { ServiceWorkerRegister } from "@/components/service-worker-register";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: {
    default: "XTruyen — Đọc truyện synthetic",
    template: "%s | XTruyen",
  },
  description: "Nền tảng đọc truyện chữ và audio với dữ liệu synthetic phục vụ phát triển.",
  applicationName: "XTruyen",
  openGraph: { type: "website", locale: "vi_VN", siteName: "XTruyen", title: "XTruyen — Đọc truyện synthetic", description: "Khám phá truyện chữ và audio synthetic." },
  twitter: { card: "summary" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi" data-theme="light" suppressHydrationWarning>
      <body>
        <Header />
        <main>{children}</main>
        <footer className="site-footer"><div className="shell">XTruyen prototype · synthetic dataset · 2026 · <a href="/feedback/">Gửi phản hồi</a></div></footer>
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
