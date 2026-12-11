import type { Metadata } from "next";
import Link from "next/link";
import {
  getAudioStories,
  getHome,
  getStories,
  getStory,
  getTaxonomyStories,
  searchStories,
} from "@/lib/api";
import { formatThaiNumber, TH_COPY } from "@/lib/copy.th";
import { routes } from "@/lib/routes";
import { buildPageMetadata, SITE_NAME } from "@/lib/seo";
import { Icon } from "@/components/icons";
import { SpotlightStage } from "@/components/spotlight-stage";
import { LiveTicker } from "@/components/live-ticker";
import { AudioShowcase } from "@/components/audio-showcase";
import { HomeStoryTabs } from "@/components/home-story-tabs";
import { GenreShowcase, type GenreCollection } from "@/components/genre-showcase";
import {
  StoryCard,
  StoryList,
  RankedStoryList,
  LatestList,
} from "@/components/story-card";
import { HistoryPanel } from "@/components/history-panel";
import { Reveal } from "@/components/animated/reveal";
import { buildCuratedShelves, pickEditorialSpotlight } from "@/lib/presentation";
import type { StorySummary, Taxonomy } from "@/lib/types";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const params = await searchParams;
  const search = one(params.s)?.trim();
  if (search) {
    return buildPageMetadata({
      title: `ค้นหานิยาย: ${search}`,
      description: `ผลลัพธ์การค้นหานิยายสำหรับ “${search}” บน ${SITE_NAME}`,
      path: routes.home(),
      noIndex: true,
    });
  }

  return buildPageMetadata({
    title: `${SITE_NAME} — ${TH_COPY.brand.tagline}`,
    description: TH_COPY.brand.description,
    path: routes.home(),
    absoluteTitle: true,
  });
}

async function loadTabStories(loader: () => Promise<{ items: StorySummary[] }>) {
  try {
    return (await loader()).items;
  } catch {
    return [];
  }
}

async function loadGenreCollection(genre: Taxonomy): Promise<GenreCollection> {
  try {
    const result = await getTaxonomyStories("genres", genre.slug, "?page=1&pageSize=3&sort=views");
    return { genre, stories: result.items.slice(0, 3), total: result.pagination.total };
  } catch {
    return { genre, stories: [], total: 0 };
  }
}

export default async function HomePage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const search = one(params.s)?.trim();
  if (search) {
    const result = await searchStories(search);
    return (
      <div className="shell page-space portal-secondary-page">
        <nav className="breadcrumb" aria-label="เส้นทางนำทาง">
          <Link href={routes.home()}>{TH_COPY.nav.home}</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">ค้นหานิยาย</span>
        </nav>
        <section className="editorial-header-band">
          <div className="editorial-header-copy">
            <p className="eyebrow">ค้นหานิยาย</p>
            <h1>ผลลัพธ์สำหรับ “{search}”</h1>
            <p className="muted">รายการนิยายที่ตรงกับคำค้นหาของคุณในคลัง NovellaThai</p>
          </div>
          <div className="editorial-header-meta">
            <div className="editorial-stat-chip">
              <strong>{formatThaiNumber(result.items.length)}</strong>
              <span>เรื่องที่พบ</span>
            </div>
            <Link className="section-link" href={routes.catalog()}>
              ดูคลังทั้งหมด <Icon name="arrow-right" size={15} />
            </Link>
          </div>
        </section>
        <StoryList stories={result.items} />
      </div>
    );
  }

  const [home, popularStories, completedStories, audioStories] = await Promise.all([
    getHome(),
    loadTabStories(() => getStories("?page=1&pageSize=10&sort=views")),
    loadTabStories(() => getStories("?page=1&pageSize=10&sort=latest&status=completed")),
    loadTabStories(() => getAudioStories("?page=1&pageSize=10&sort=latest")),
  ]);

  const rawGenreCollections = await Promise.all(home.genres.map(loadGenreCollection));
  const genreCollections = [...rawGenreCollections].sort((a, b) => b.total - a.total);
  const curatedShelves = buildCuratedShelves({
    latest: home.latestUpdates,
    popular: popularStories,
    completed: completedStories,
    audio: audioStories,
  });

  const latestTen = home.latestUpdates.slice(0, 10);
  const genreEntries = await Promise.all(
    latestTen.map(async (story) => {
      try {
        const detail = await getStory(story.slug);
        return [story.id, detail?.genres || []] as const;
      } catch {
        return [story.id, [] as Taxonomy[]] as const;
      }
    })
  );
  const genreByStoryId: Record<string, Taxonomy[]> = Object.fromEntries(genreEntries);

  const { lead, secondary, leaderboard } = pickEditorialSpotlight(
    home.recommendations,
    popularStories,
    home.latestUpdates
  );

  const discoveryPills = [
    { label: "อัปเดตล่าสุด", href: `${routes.catalog()}?sort=latest` },
    { label: "ยอดนิยม", href: `${routes.catalog()}?sort=views` },
    { label: "จบแล้ว", href: `${routes.catalog()}?status=completed&sort=latest` },
    { label: "นิยายเสียง", href: `${routes.audio()}?sort=latest` },
  ];

  return (
    <div className="shell page-space portal-root">
      {/* 1. Editorial Spotlight Hero Stage 3D */}
      <section className="portal-section portal-spotlight-section" aria-labelledby="portal-spotlight-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">คัดสรรประจำวัน</p>
            <h1 id="portal-spotlight-title" className="portal-hero-heading">
              เรื่องเด่นน่าอ่าน
            </h1>
          </div>
          <Link className="section-link" href={routes.catalog()}>
            ดูคลังนิยายทั้งหมด <Icon name="arrow-right" size={15} />
          </Link>
        </div>

        {lead ? (
          <SpotlightStage lead={lead} secondary={secondary} />
        ) : (
          <div className="empty-state">ยังไม่มีนิยายแนะนำในขณะนี้</div>
        )}
      </section>

      {/* 2. Live Library Ticker (immediately after spotlight section) */}
      <LiveTicker stories={latestTen} />

      {/* 3. Quick Discovery Strip */}
      <nav className="portal-discovery-strip" aria-label="ทางลัดสำรวจนิยาย">
        <span className="discovery-strip-label">
          <Icon name="compass" size={15} />
          <span>ค้นหาด่วน</span>
        </span>
        <div className="discovery-strip-pills">
          {discoveryPills.map((pill) => (
            <Link key={pill.href} href={pill.href} className="discovery-pill discovery-pill-primary">
              {pill.label}
            </Link>
          ))}
          {home.genres.slice(0, 6).map((genre) => (
            <Link key={genre.id} href={routes.genre(genre.slug)} className="discovery-pill">
              {genre.name}
            </Link>
          ))}
        </div>
      </nav>

      {/* 4. Main 2-Column Feed & Sidebar */}
      <div className="portal-two-col">
        <div className="portal-main-col">
          {/* Latest Updates */}
          <section className="portal-section" aria-labelledby="portal-latest-title">
            <div className="section-heading">
              <div>
                <p className="eyebrow">อัปเดตรายวัน</p>
                <h2 id="portal-latest-title" className="section-title-with-icon">
                  <Icon name="flame" size={18} />
                  <span>ตอนใหม่ล่าสุด</span>
                </h2>
              </div>
              <Link className="section-link" href={`${routes.catalog()}?sort=latest`}>
                อัปเดตทั้งหมด <Icon name="arrow-right" size={15} />
              </Link>
            </div>
            <LatestList stories={latestTen} genreByStoryId={genreByStoryId} />
          </section>

          {/* Completed Stories */}
          <section className="portal-section" aria-labelledby="portal-completed-title">
            <div className="section-heading">
              <div>
                <p className="eyebrow">อ่านจบครบทุกตอน</p>
                <h2 id="portal-completed-title" className="section-title-with-icon">
                  <Icon name="check" size={18} />
                  <span>นิยายจบแล้วน่าอ่าน</span>
                </h2>
              </div>
              <Link className="section-link" href={`${routes.catalog()}?status=completed&sort=latest`}>
                คลังนิยายจบแล้ว <Icon name="arrow-right" size={15} />
              </Link>
            </div>
            {completedStories.length > 0 ? (
              <Reveal className="story-grid story-grid-portal">
                {completedStories.slice(0, 4).map((story) => (
                  <StoryCard key={story.id} story={story} />
                ))}
              </Reveal>
            ) : (
              <div className="empty-state">
                ยังไม่มีนิยายสถานะจบแล้วในขณะนี้ ลองสำรวจเรื่องที่กำลังอัปเดตได้เลย
              </div>
            )}
          </section>

          {/* Audio Stories Strip with Sonic Ribbon */}
          {audioStories.length > 0 ? (
            <section className="portal-section" aria-labelledby="portal-audio-title">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">โหมดฟังเสียง</p>
                  <h2 id="portal-audio-title" className="section-title-with-icon">
                    <Icon name="audio" size={18} />
                    <span>นิยายเสียงแนะนำ</span>
                  </h2>
                </div>
                <Link className="section-link" href={routes.audio()}>
                  ฟังทั้งหมด <Icon name="arrow-right" size={15} />
                </Link>
              </div>
              <AudioShowcase stories={audioStories} />
            </section>
          ) : null}
        </div>

        <aside className="portal-sidebar-col">
          <HistoryPanel compact={true} />
          <RankedStoryList stories={leaderboard} title="อันดับยอดนิยม" />
        </aside>
      </div>

      {/* 5. Genre Showcase */}
      <GenreShowcase collections={genreCollections} curatedShelves={curatedShelves} />

      {/* 6. Interactive Tabbed Explorer */}
      <section className="portal-section" aria-label="คลังแนะนำตามหมวด">
        <HomeStoryTabs
          latest={home.latestUpdates}
          popular={popularStories}
          completed={completedStories}
          audio={audioStories}
        />
      </section>
    </div>
  );
}
