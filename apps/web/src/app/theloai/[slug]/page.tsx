import type { Metadata } from "next";
import Link from "next/link";
import { getGenres, getTaxonomyStories } from "@/lib/api";
import { formatTaxonomySlugLabel, formatThaiNumber, TH_COPY } from "@/lib/copy.th";
import { routes } from "@/lib/routes";
import {
  absoluteUrl,
  buildBreadcrumbJsonLd,
  buildCollectionPageJsonLd,
  buildPageMetadata,
  serializeJsonLd,
} from "@/lib/seo";
import { Icon } from "@/components/icons";
import { StoryList } from "@/components/story-card";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

async function resolveGenreName(slug: string) {
  try {
    const genres = await getGenres();
    const matched = genres.find((item) => item.slug === slug);
    if (matched?.name) return matched.name;
  } catch {
    // Fallback to readable taxonomy label
  }
  return formatTaxonomySlugLabel(slug);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const genreName = await resolveGenreName(slug);
  return buildPageMetadata({
    title: `${TH_COPY.taxonomy.genreEyebrow}: ${genreName}`,
    description: TH_COPY.taxonomy.genreSubtitle,
    path: routes.genre(slug),
  });
}

export default async function GenrePage({ params }: Props) {
  const { slug } = await params;
  const [result, genreName] = await Promise.all([
    getTaxonomyStories("genres", slug),
    resolveGenreName(slug),
  ]);

  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: TH_COPY.nav.home, url: absoluteUrl(routes.home()) },
    { name: TH_COPY.catalog.title, url: absoluteUrl(routes.catalog()) },
    { name: genreName, url: absoluteUrl(routes.genre(slug)) },
  ]);

  const collectionJsonLd = buildCollectionPageJsonLd({
    name: `${TH_COPY.taxonomy.genreEyebrow}: ${genreName}`,
    description: TH_COPY.taxonomy.genreSubtitle,
    path: routes.genre(slug),
    items: result.items.map((story) => ({
      name: story.title,
      url: routes.story(story.slug),
    })),
  });

  return (
    <div className="shell page-space portal-secondary-page">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(collectionJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }} />

      <nav className="breadcrumb" aria-label="เส้นทางนำทาง">
        <Link href={routes.home()}>{TH_COPY.nav.home}</Link>
        <span aria-hidden="true">/</span>
        <Link href={routes.catalog()}>{TH_COPY.catalog.title}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{genreName}</span>
      </nav>

      <section className="editorial-header-band">
        <div className="editorial-header-copy">
          <p className="eyebrow">{TH_COPY.taxonomy.genreEyebrow}</p>
          <h1>{genreName}</h1>
          <p className="muted">{TH_COPY.taxonomy.genreSubtitle}</p>
        </div>
        <div className="editorial-header-meta">
          <div className="editorial-stat-chip">
            <strong>{formatThaiNumber(result.pagination.total || result.items.length)}</strong>
            <span>เรื่องในหมวดนี้</span>
          </div>
          <Link className="section-link" href={routes.catalog()}>
            {TH_COPY.catalog.title} <Icon name="arrow-right" size={15} />
          </Link>
        </div>
      </section>

      <StoryList stories={result.items} />

      <p className="back-link">
        <Link href={routes.catalog()}>{TH_COPY.taxonomy.backToCatalog}</Link>
      </p>
    </div>
  );
}
