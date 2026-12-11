import type { Metadata } from "next";
import Link from "next/link";
import { getStories } from "@/lib/api";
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
import { Pagination } from "@/components/pagination";
import { StoryList } from "@/components/story-card";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function valueOf(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

const FILTER_KEYS = ["sort", "status", "genre", "tag", "audio"] as const;

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const params = await searchParams;
  const page = Number(valueOf(params.page) ?? "1") || 1;
  const hasFilter = FILTER_KEYS.some((key) => Boolean(valueOf(params[key])?.trim()));
  const isFilteredOrPaginated = page > 1 || hasFilter;

  return buildPageMetadata({
    title: TH_COPY.catalog.title,
    description: TH_COPY.catalog.subtitle,
    path: routes.catalog(),
    robots: isFilteredOrPaginated ? { index: false, follow: true } : undefined,
  });
}

export default async function CatalogPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const page = Number(valueOf(params.page) ?? "1") || 1;
  const query = new URLSearchParams();
  query.set("page", String(page));
  for (const key of FILTER_KEYS) {
    const value = valueOf(params[key]);
    if (value) query.set(key, value);
  }

  const result = await getStories(`?${query.toString()}`);
  const makeHref = (nextPage: number) => {
    const next = new URLSearchParams(query);
    next.set("page", String(nextPage));
    return `${routes.catalog()}?${next.toString()}`;
  };

  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: TH_COPY.nav.home, url: absoluteUrl(routes.home()) },
    { name: TH_COPY.catalog.title, url: absoluteUrl(routes.catalog()) },
  ]);

  const collectionJsonLd = buildCollectionPageJsonLd({
    name: TH_COPY.catalog.title,
    description: TH_COPY.catalog.subtitle,
    path: routes.catalog(),
    items: result.items.map((story) => ({
      name: story.title,
      url: routes.story(story.slug),
    })),
  });

  const activeSort = valueOf(params.sort) ?? "latest";
  const activeStatus = valueOf(params.status) ?? "";
  const quickLinks = [
    { label: "อัปเดตล่าสุด", href: `${routes.catalog()}?sort=latest`, active: activeSort === "latest" && !activeStatus },
    { label: "ยอดนิยม", href: `${routes.catalog()}?sort=views`, active: activeSort === "views" && !activeStatus },
    { label: "จบแล้ว", href: `${routes.catalog()}?status=completed&sort=latest`, active: activeStatus === "completed" },
    { label: "นิยายเสียง", href: routes.audio(), active: false },
  ];

  return (
    <div className="shell page-space portal-secondary-page">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(collectionJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }} />

      <nav className="breadcrumb" aria-label="เส้นทางนำทาง">
        <Link href={routes.home()}>{TH_COPY.nav.home}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{TH_COPY.catalog.title}</span>
      </nav>

      <section className="editorial-header-band">
        <div className="editorial-header-copy">
          <p className="eyebrow">{TH_COPY.catalog.eyebrow}</p>
          <h1>{TH_COPY.catalog.title}</h1>
          <p className="muted">{TH_COPY.catalog.subtitle}</p>
        </div>
        <div className="editorial-header-meta">
          <div className="editorial-stat-chip">
            <strong>{formatThaiNumber(result.pagination.total)}</strong>
            <span>เรื่องทั้งหมด</span>
          </div>
          {result.pagination.totalPages > 1 ? (
            <div className="editorial-stat-chip">
              <strong>
                {formatThaiNumber(result.pagination.page)} / {formatThaiNumber(result.pagination.totalPages)}
              </strong>
              <span>หน้าปัจจุบัน</span>
            </div>
          ) : null}
        </div>
      </section>

      <nav className="portal-discovery-strip" aria-label="ตัวกรองด่วนในคลังนิยาย">
        <span className="discovery-strip-label">
          <Icon name="sliders" size={15} />
          <span>คัดกรองด่วน</span>
        </span>
        <div className="discovery-strip-pills">
          {quickLinks.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`discovery-pill${item.active ? " discovery-pill-active" : ""}`}
            >
              {item.label}
            </Link>
          ))}
        </div>
      </nav>

      <form className="filter-bar" method="get">
        <label>
          {TH_COPY.catalog.sortLabel}
          <select name="sort" defaultValue={activeSort}>
            <option value="latest">{TH_COPY.catalog.sortOptions.latest}</option>
            <option value="hot">{TH_COPY.catalog.sortOptions.hot}</option>
            <option value="views">{TH_COPY.catalog.sortOptions.views}</option>
            <option value="chapters">{TH_COPY.catalog.sortOptions.chapters}</option>
          </select>
        </label>
        <label>
          {TH_COPY.catalog.statusLabel}
          <select name="status" defaultValue={activeStatus}>
            <option value="">{TH_COPY.catalog.statusOptions.all}</option>
            <option value="ongoing">{TH_COPY.catalog.statusOptions.ongoing}</option>
            <option value="completed">{TH_COPY.catalog.statusOptions.completed}</option>
            <option value="paused">{TH_COPY.catalog.statusOptions.paused}</option>
          </select>
        </label>
        <button className="button button-primary" type="submit">
          {TH_COPY.catalog.filterSubmit}
        </button>
      </form>

      <StoryList stories={result.items} />
      <Pagination page={result.pagination.page} totalPages={result.pagination.totalPages} makeHref={makeHref} />
    </div>
  );
}
