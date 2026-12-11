import Link from "next/link";
import { FeedbackForm } from "@/components/feedback-form";
import { TH_COPY } from "@/lib/copy.th";
import { routes } from "@/lib/routes";
import {
  absoluteUrl,
  buildBreadcrumbJsonLd,
  buildPageMetadata,
  buildWebPageJsonLd,
  serializeJsonLd,
} from "@/lib/seo";

export const metadata = buildPageMetadata({
  title: TH_COPY.feedback.metaTitle,
  description: TH_COPY.feedback.metaDescription,
  path: routes.feedback(),
});

export default function FeedbackPage() {
  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: TH_COPY.nav.home, url: absoluteUrl(routes.home()) },
    { name: TH_COPY.feedback.title, url: absoluteUrl(routes.feedback()) },
  ]);

  const webPageJsonLd = buildWebPageJsonLd({
    name: TH_COPY.feedback.metaTitle,
    description: TH_COPY.feedback.metaDescription,
    path: routes.feedback(),
  });

  return (
    <div className="shell page-space narrow-page portal-secondary-page">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(webPageJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }} />

      <nav className="breadcrumb" aria-label="เส้นทางนำทาง">
        <Link href={routes.home()}>{TH_COPY.nav.home}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{TH_COPY.feedback.title}</span>
      </nav>

      <FeedbackForm />
    </div>
  );
}
