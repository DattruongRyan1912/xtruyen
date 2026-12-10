import { getStories } from "@/lib/api";
import { routes } from "@/lib/routes";
import { Pagination } from "@/components/pagination";
import { StoryList } from "@/components/story-card";

export const dynamic = "force-dynamic";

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

  return <div className="shell page-space"><div className="page-heading"><p className="eyebrow">Khám phá</p><h1>Danh sách truyện</h1><p className="muted">Chọn một trạng thái hoặc cách sắp xếp để tìm câu chuyện phù hợp.</p></div><form className="filter-bar" method="get"><label>Sắp xếp<select name="sort" defaultValue={valueOf(params.sort) ?? "latest"}><option value="latest">Mới cập nhật</option><option value="hot">Nổi bật</option><option value="views">Lượt xem</option><option value="chapters">Số chương</option></select></label><label>Trạng thái<select name="status" defaultValue={valueOf(params.status) ?? ""}><option value="">Tất cả</option><option value="ongoing">Đang ra</option><option value="completed">Hoàn thành</option><option value="paused">Tạm dừng</option></select></label><button className="button button-primary" type="submit">Lọc danh sách</button></form><StoryList stories={result.items} /><Pagination page={result.pagination.page} totalPages={result.pagination.totalPages} makeHref={makeHref} /></div>;
}
