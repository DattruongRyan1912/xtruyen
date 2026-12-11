import Link from "next/link";
import { HistoryPanel } from "@/components/history-panel";
import { TH_COPY } from "@/lib/copy.th";
import { routes } from "@/lib/routes";
import { buildPageMetadata } from "@/lib/seo";

export const metadata = buildPageMetadata({
  title: TH_COPY.history.metaTitle,
  description: TH_COPY.history.metaDescription,
  path: routes.history(),
  noIndex: true,
});

export default function HistoryPage() {
  return (
    <div className="shell page-space portal-secondary-page">
      <nav className="breadcrumb" aria-label="เส้นทางนำทาง">
        <Link href={routes.home()}>{TH_COPY.nav.home}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{TH_COPY.nav.history}</span>
      </nav>
      <HistoryPanel />
    </div>
  );
}
