import Link from "next/link";
import { getStories } from "@/lib/api";
import { TH_COPY } from "@/lib/copy.th";
import { routes } from "@/lib/routes";
import { absoluteUrl, buildBreadcrumbJsonLd, buildPageMetadata, serializeJsonLd } from "@/lib/seo";
import { Pagination } from "@/components/pagination";
import { StoryList } from "@/components/story-card";

export const dynamic = "force-dynamic";

export const metadata = buildPageMetadata({
  title: TH_COPY.catalog.title,
  description: TH_COPY.catalog.subtitle,
  path: routes.catalog(),
});

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function valueOf(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function CatalogPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const page = Number(valueOf(params.page) ?? "1") || 1;
  const query = new URLSearchParams();
  query.set("page", String(page));
  for (const key of ["sort", "status", "genre", "tag", "audio"]) {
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

  return (
    <div className="shell page-space">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }} />
      <nav className="breadcrumb" aria-label="เส้นทางนำทาง">
        <Link href={routes.home()}>{TH_COPY.nav.home}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{TH_COPY.catalog.title}</span>
      </nav>
      <div className="page-heading">
        <p className="eyebrow">{TH_COPY.catalog.eyebrow}</p>
        <h1>{TH_COPY.catalog.title}</h1>
        <p className="muted">{TH_COPY.catalog.subtitle}</p>
      </div>
      <form className="filter-bar" method="get">
        <label>
          {TH_COPY.catalog.sortLabel}
          <select name="sort" defaultValue={valueOf(params.sort) ?? "latest"}>
            <option value="latest">{TH_COPY.catalog.sortOptions.latest}</option>
            <option value="hot">{TH_COPY.catalog.sortOptions.hot}</option>
            <option value="views">{TH_COPY.catalog.sortOptions.views}</option>
            <option value="chapters">{TH_COPY.catalog.sortOptions.chapters}</option>
          </select>
        </label>
        <label>
          {TH_COPY.catalog.statusLabel}
          <select name="status" defaultValue={valueOf(params.status) ?? ""}>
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
