import { getTaxonomyStories } from "@/lib/api";
import { routes } from "@/lib/routes";
import { StoryList } from "@/components/story-card";

export const dynamic = "force-dynamic";

export default async function TagPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const result = await getTaxonomyStories("tags", slug, slug === "audio" ? "?audio=true" : "");
  const heading = slug === "audio" ? "Audio" : slug.replaceAll("-", " ");
  return <div className="shell page-space"><div className="page-heading"><p className="eyebrow">Thẻ / bộ sưu tập</p><h1>{heading}</h1><p className="muted">Route tương thích: {routes.tag(slug)}</p></div><StoryList stories={result.items} /></div>;
}
