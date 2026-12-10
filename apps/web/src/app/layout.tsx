import type { Metadata } from "next";
import { IBM_Plex_Sans_Thai, Noto_Serif_Thai } from "next/font/google";
import { AmbientBackdrop } from "@/components/ambient-backdrop";
import { Header } from "@/components/header";
import { Footer } from "@/components/footer";
import { ServiceWorkerRegister } from "@/components/service-worker-register";
import "./globals.css";

const thaiSans = IBM_Plex_Sans_Thai({
  subsets: ["thai", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-thai-sans",
  display: "swap",
});

const thaiSerif = Noto_Serif_Thai({
  subsets: ["thai", "latin"],
  weight: ["500", "600", "700"],
  variable: "--font-thai-serif",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:6300"),
  title: {
    default: "NovellaThai — คลังนิยายออนไลน์และนิยายเสียง",
    template: "%s | NovellaThai",
  },
  description: "สำรวจนิยายแปล นิยายแต่ง ติดตามตอนใหม่ล่าสุด และรับฟังนิยายเสียงบน NovellaThai",
  applicationName: "NovellaThai",
  openGraph: {
    type: "website",
    locale: "th_TH",
    siteName: "NovellaThai",
    title: "NovellaThai — คลังนิยายออนไลน์และนิยายเสียง",
    description: "สำรวจนิยายแปล นิยายแต่ง ติดตามตอนใหม่ล่าสุด และรับฟังนิยายเสียงบน NovellaThai",
  },
  twitter: { card: "summary" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="th" data-backdrop-tone="crimson" className={`${thaiSans.variable} ${thaiSerif.variable}`} suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var k='xtruyen-theme';var s=localStorage.getItem(k);var p=window.matchMedia('(prefers-color-scheme: dark)').matches;var d=s==='dark'||(s===null&&p);var t=d?'dark':'light';var r=document.documentElement;r.setAttribute('data-theme',t);r.style.colorScheme=t;}catch(e){}})();`,
          }}
        />
      </head>
      <body>
        <AmbientBackdrop />
        <Header />
        <main>{children}</main>
        <Footer />
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
