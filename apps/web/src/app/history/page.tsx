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
    <div className="shell page-space">
      <HistoryPanel />
    </div>
  );
}
