import Link from "next/link";
import { getHome, searchStories } from "@/lib/api";
import { routes } from "@/lib/routes";
import { StoryCard, StoryList } from "@/components/story-card";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function HomePage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const search = one(params.s)?.trim();
  if (search) {
    const result = await searchStories(search);
    return (
      <div className="shell page-space">
        <div className="page-heading"><p className="eyebrow">Tìm kiếm</p><h1>Kết quả cho “{search}”</h1><p className="muted">URL tương thích: <code>/?s=...&amp;post_type=wp-manga</code></p></div>
        <StoryList stories={result.items} />
      </div>
    );
  }

  const home = await getHome();
  return (
    <div className="shell page-space">
      <section className="hero-panel">
        <div>
          <p className="eyebrow">Đọc chữ · nghe audio · dữ liệu synthetic</p>
          <h1>Đi tìm câu chuyện tiếp theo.</h1>
          <p className="hero-copy">Một vertical slice server-rendered cho trải nghiệm khám phá, đọc truyện và điều hướng chương.</p>
          <div className="button-row"><Link className="button button-primary" href={routes.catalog()}>Mở danh sách truyện</Link><Link className="button button-secondary" href={routes.tag("audio")}>Khám phá audio</Link></div>
        </div>
        <div className="hero-note"><span className="hero-note-icon">✦</span><strong>Prototype foundation</strong><span>Go API · Next.js SSR · route compatibility</span></div>
      </section>

      <section className="content-section">
        <div className="section-heading"><div><p className="eyebrow">Đề xuất</p><h2>Truyện nổi bật</h2></div><Link href={routes.catalog()}>Xem tất cả →</Link></div>
        <div className="story-grid">{home.recommendations.map((story) => <StoryCard key={story.id} story={story} />)}</div>
      </section>

      <div className="home-columns">
        <section className="content-section"><div className="section-heading"><div><p className="eyebrow">Mới nhất</p><h2>Cập nhật gần đây</h2></div></div><StoryList stories={home.latestUpdates} /></section>
        <aside className="sidebar"><div className="sidebar-section"><div className="section-heading"><h2>Thể loại</h2></div><div className="taxonomy-list">{home.genres.map((genre) => <Link key={genre.id} href={routes.genre(genre.slug)}>{genre.name}</Link>)}</div></div><div className="sidebar-section"><h2>Đang đọc</h2><p className="muted">Chưa có lịch sử trên thiết bị này.</p></div></aside>
      </div>
    </div>
  );
}
