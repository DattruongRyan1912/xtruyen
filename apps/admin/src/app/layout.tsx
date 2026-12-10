import type { Metadata } from "next";
import { ToastProvider } from "@/components/toast-region";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "NovellaThai Studio — Cổng Quản Trị",
    template: "%s | NovellaThai Studio",
  },
  description: "Hệ thống quản trị biên tập truyện, chương và kiểm duyệt cộng đồng NovellaThai Studio.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi-VN">
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
