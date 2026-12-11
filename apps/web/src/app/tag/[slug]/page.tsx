import type { Metadata } from "next";
import Link from "next/link";
import { getTaxonomyStories } from "@/lib/api";
import { formatTaxonomySlugLabel, TH_COPY } from "@/lib/copy.th";
import { routes } from "@/lib/routes";
import { absoluteUrl, buildBreadcrumbJsonLd, buildPageMetadata, serializeJsonLd } from "@/lib/seo";
import { StoryList } from "@/components/story-card";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const heading = slug === "audio" ? TH_COPY.audio.title : formatTaxonomySlugLabel(slug);
  return buildPageMetadata({
    title: heading,
    description: TH_COPY.taxonomy.tagSubtitle,
    path: routes.tag(slug),
  });
}

export default async function TagPage({ params }: Props) {
  const { slug } = await params;
  const result = await getTaxonomyStories("tags", slug, slug === "audio" ? "?audio=true" : "");
  const heading = slug === "audio" ? TH_COPY.audio.title : formatTaxonomySlugLabel(slug);

  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: TH_COPY.nav.home, url: absoluteUrl(routes.home()) },
    { name: TH_COPY.catalog.title, url: absoluteUrl(routes.catalog()) },
    { name: heading, url: absoluteUrl(routes.tag(slug)) },
  ]);

  return (
    <div className="shell page-space">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }} />
      <nav className="breadcrumb" aria-label="เส้นทางนำทาง">
        <Link href={routes.home()}>{TH_COPY.nav.home}</Link>
        <span aria-hidden="true">/</span>
        <Link href={routes.catalog()}>{TH_COPY.catalog.title}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{heading}</span>
      </nav>
      <div className="page-heading">
        <p className="eyebrow">{TH_COPY.taxonomy.tagEyebrow}</p>
        <h1>{heading}</h1>
        <p className="muted">{TH_COPY.taxonomy.tagSubtitle}</p>
      </div>
      <StoryList stories={result.items} />
      <p className="back-link">
        <Link href={routes.catalog()}>{TH_COPY.taxonomy.backToCatalog}</Link>
      </p>
    </div>
  );
}
