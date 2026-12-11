import type { Metadata } from "next";
import { Suspense } from "react";
import { IBM_Plex_Sans_Thai, Noto_Serif_Thai } from "next/font/google";
import Script from "next/script";
import { AmbientBackdrop } from "@/components/ambient-backdrop";
import { Header } from "@/components/header";
import { Footer } from "@/components/footer";
import { NavigationProgress } from "@/components/navigation-progress";
import { ServiceWorkerRegister } from "@/components/service-worker-register";
import { TH_COPY } from "@/lib/copy.th";
import { buildWebsiteJsonLd, serializeJsonLd, SITE_LOCALE, SITE_NAME, SITE_URL } from "@/lib/seo";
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
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${SITE_NAME} — ${TH_COPY.brand.tagline}`,
    template: `%s | ${SITE_NAME}`,
  },
  description: TH_COPY.brand.description,
  applicationName: SITE_NAME,
  openGraph: {
    type: "website",
    locale: SITE_LOCALE,
    siteName: SITE_NAME,
    title: `${SITE_NAME} — ${TH_COPY.brand.tagline}`,
    description: TH_COPY.brand.description,
  },
  twitter: { card: "summary" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const websiteJsonLd = buildWebsiteJsonLd(SITE_URL);
  return (
    <html lang="th-TH" data-backdrop-tone="crimson" className={`${thaiSans.variable} ${thaiSerif.variable}`} suppressHydrationWarning>
      <body>
        <Script
          id="novellathai-theme-init"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var k='xtruyen-theme';var s=localStorage.getItem(k);var p=window.matchMedia('(prefers-color-scheme: dark)').matches;var d=s==='dark'||(s===null&&p);var t=d?'dark':'light';var r=document.documentElement;r.setAttribute('data-theme',t);r.style.colorScheme=t;}catch(e){}})();`,
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(websiteJsonLd) }}
        />
        <Suspense fallback={null}>
          <NavigationProgress />
        </Suspense>
        <AmbientBackdrop />
        <Header />
        <main>{children}</main>
        <Footer />
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
