import Link from "next/link";
import { getAudioStories } from "@/lib/api";
import { formatThaiNumber, TH_COPY } from "@/lib/copy.th";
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
import { VoicePreview } from "@/components/voice-preview";

export const dynamic = "force-dynamic";

export const metadata = buildPageMetadata({
  title: TH_COPY.audio.title,
  description: TH_COPY.audio.subtitle,
  path: routes.audio(),
});

export default async function AudioPage() {
  const result = await getAudioStories();

  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: TH_COPY.nav.home, url: absoluteUrl(routes.home()) },
    { name: TH_COPY.audio.title, url: absoluteUrl(routes.audio()) },
  ]);

  const collectionJsonLd = buildCollectionPageJsonLd({
    name: TH_COPY.audio.title,
    description: TH_COPY.audio.subtitle,
    path: routes.audio(),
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
        <span aria-current="page">{TH_COPY.audio.title}</span>
      </nav>

      <section className="editorial-header-band">
        <div className="editorial-header-copy">
          <p className="eyebrow">{TH_COPY.audio.eyebrow}</p>
          <h1>{TH_COPY.audio.title}</h1>
          <p className="muted">{TH_COPY.audio.subtitle}</p>
        </div>
        <div className="editorial-header-meta">
          <div className="editorial-stat-chip">
            <strong>{formatThaiNumber(result.pagination.total || result.items.length)}</strong>
            <span>เรื่องเสียงอ่าน</span>
          </div>
          <Link className="section-link" href={routes.tag("audio")}>
            {TH_COPY.audio.title}ทั้งหมด <Icon name="arrow-right" size={15} />
          </Link>
        </div>
      </section>

      <VoicePreview />
      <StoryList stories={result.items} />
      <p className="back-link">
        <Link href={routes.tag("audio")}>{TH_COPY.audio.moreLink}</Link>
      </p>
    </div>
  );
}
