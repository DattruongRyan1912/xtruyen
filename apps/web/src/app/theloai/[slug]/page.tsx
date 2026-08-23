import { getTaxonomyStories } from "@/lib/api";
import { routes } from "@/lib/routes";
import { StoryList } from "@/components/story-card";

export const dynamic = "force-dynamic";

export default async function GenrePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const result = await getTaxonomyStories("genres", slug);
  return <div className="shell page-space"><div className="page-heading"><p className="eyebrow">Thể loại</p><h1>{slug.replaceAll("-", " ")}</h1><p className="muted">Danh sách truyện theo taxonomy synthetic.</p></div><StoryList stories={result.items} /><p className="back-link"><a href={routes.catalog()}>← Quay lại danh sách</a></p></div>;
}
