import Link from "next/link";
import { BookCover } from "@/components/book-cover";
import { Icon } from "@/components/icons";
import type { CuratedShelf, CuratedShelfTone } from "@/lib/presentation";
import { routes } from "@/lib/routes";
import type { StorySummary, Taxonomy } from "@/lib/types";

export type GenreCollection = {
  genre: Taxonomy;
  stories: StorySummary[];
  total: number;
};

type ShelfItem = {
  key: string;
  kicker: string;
  title: string;
  description: string;
  href: string;
  tone: CuratedShelfTone;
  stories: StorySummary[];
  metricLabel: string;
  coverLabel: string;
};

const genreDescriptions: Record<string, string> = {
  "huyen-huyen": "ต่างโลก พลังปราณ และการผจญภัยเหนือจินตนาการ",
  "khoa-huyen": "โลกอนาคต เทคโนโลยี และปริศนาข้ามจักรวาล",
  "lich-su": "ย้อนยุค อิงประวัติศาสตร์ ชิงไหวชิงพริบในราชสำนัก",
  "ngon-tinh": "ความรัก ความผูกพัน และบททดสอบหัวใจ",
  "phieu-luu": "ออกเดินทางฝ่าอันตราย ค้นหาความลับบทใหม่",
  "tien-hiep": "ฝึกบำเพ็ญเพียร ฝ่าด่านเคราะห์ สู่ความเป็นเซียน",
  "trinh-tham": "สืบสวนไขคดี เงื่อนงำซ่อนลึกชวนติดตามทุกตอน",
  "do-thi": "ชีวิตเมืองใหญ่ โอกาส และเรื่องราวร่วมสมัย",
};

const SHELF_TONES: CuratedShelfTone[] = ["crimson", "amber", "jade", "indigo"];

function formatGenreMetric(total: number) {
  return total > 0 ? `${total.toLocaleString("th-TH")} เรื่อง` : "คลังแนะนำ";
}

export function GenreShowcase({
  collections,
  curatedShelves = [],
}: {
  collections: GenreCollection[];
  curatedShelves?: CuratedShelf[];
}) {
  const hasLiveGenres = collections.length > 0;
  const shelves: ShelfItem[] = hasLiveGenres
    ? collections.slice(0, 4).map(({ genre, stories, total }, index) => ({
        key: genre.id,
        kicker: "หมวดหมู่แนะนำ",
        title: genre.name,
        description: genreDescriptions[genre.slug] ?? "รวมเรื่องเด่นที่คัดสรรไว้ในหมวดหมู่นี้",
        href: routes.genre(genre.slug),
        tone: SHELF_TONES[index % SHELF_TONES.length] ?? "crimson",
        stories: stories.slice(0, 3),
        metricLabel: formatGenreMetric(total),
        coverLabel: genre.name,
      }))
    : curatedShelves.map((shelf) => ({
        key: shelf.slug,
        kicker: shelf.kicker,
        title: shelf.title,
        description: shelf.description,
        href: shelf.href,
        tone: shelf.tone,
        stories: shelf.stories.slice(0, 3),
        metricLabel: shelf.metricLabel,
        coverLabel: shelf.title,
      }));

  return (
    <section id="genres" className="genre-showcase" aria-labelledby="home-genres-title">
      <div className="genre-showcase-heading">
        <div className="genre-showcase-copy">
          <p className="eyebrow">{hasLiveGenres ? "หมวดหมู่แนะนำ" : "ชั้นหนังสือคัดสรร"}</p>
          <h2 id="home-genres-title">
            {hasLiveGenres ? "สำรวจคลังนิยายตามแนวเรื่อง" : "สำรวจคลังนิยายตามอารมณ์การอ่าน"}
          </h2>
          <p>
            {hasLiveGenres
              ? "คัดสรรหมวดหมู่ยอดนิยมพร้อมตัวอย่างปกเรื่องเด่นให้เลือกหยิบอ่านได้ทันที"
              : "จัดชั้นหนังสือจากเรื่องจริงในคลังตามความยาว ความนิยม สถานะจบ และโหมดเสียงอ่าน"}
          </p>
        </div>
        <div className="genre-showcase-tools">
          {shelves.length > 0 ? (
            <span className="genre-showcase-total">
              <strong>{shelves.length.toLocaleString("th-TH")}</strong>
              <span>{hasLiveGenres ? "หมวดหมู่" : "ชั้นแนะนำ"}</span>
            </span>
          ) : null}
          <Link className="section-link" href={routes.catalog()}>
            ดูคลังทั้งหมด <Icon name="arrow-right" size={15} />
          </Link>
        </div>
      </div>

      {shelves.length > 0 ? (
        <div className="genre-shelf-grid">
          {shelves.map((shelf, index) => {
            const fanStories = shelf.stories.slice(0, 3);
            return (
              <Link className="genre-shelf-card" data-tone={shelf.tone} key={shelf.key} href={shelf.href}>
                <div className="book-fan-stack" data-count={fanStories.length} aria-hidden="true">
                  {fanStories.map((story, fanIdx) => (
                    <div className={`book-fan-item book-fan-item-${fanIdx + 1}`} key={story.id}>
                      <BookCover
                        story={story}
                        size="compact"
                        decorative={true}
                        disableTilt={true}
                        genreLabel={shelf.coverLabel}
                      />
                    </div>
                  ))}
                </div>
                <div className="genre-shelf-body">
                  <div className="genre-shelf-meta-row">
                    <span className="genre-shelf-index">{String(index + 1).padStart(2, "0")}</span>
                    <span className="genre-shelf-kicker">{shelf.kicker}</span>
                  </div>
                  <strong className="genre-shelf-title">{shelf.title}</strong>
                  <p className="genre-shelf-desc">{shelf.description}</p>
                  <div className="genre-shelf-footer">
                    <span className="genre-shelf-metric">{shelf.metricLabel}</span>
                    <span className="genre-shelf-cta">
                      เปิดชั้นหนังสือ <Icon name="arrow-right" size={14} />
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      ) : (
        <div className="empty-state">
          กำลังรวบรวมชั้นหนังสือแนะนำสำหรับคลัง NovellaThai
        </div>
      )}
    </section>
  );
}
