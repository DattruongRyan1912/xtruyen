import Link from "next/link";
import { getAudioStories } from "@/lib/api";
import { TH_COPY } from "@/lib/copy.th";
import { routes } from "@/lib/routes";
import { absoluteUrl, buildBreadcrumbJsonLd, buildPageMetadata, serializeJsonLd } from "@/lib/seo";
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

  return (
    <div className="shell page-space">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }} />
      <nav className="breadcrumb" aria-label="เส้นทางนำทาง">
        <Link href={routes.home()}>{TH_COPY.nav.home}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{TH_COPY.audio.title}</span>
      </nav>
      <div className="page-heading">
        <p className="eyebrow">{TH_COPY.audio.eyebrow}</p>
        <h1>{TH_COPY.audio.title}</h1>
        <p className="muted">{TH_COPY.audio.subtitle}</p>
      </div>
      <VoicePreview />
      <StoryList stories={result.items} />
      <p className="back-link">
        <Link href={routes.tag("audio")}>{TH_COPY.audio.moreLink}</Link>
      </p>
    </div>
  );
}
