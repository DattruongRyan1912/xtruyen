import Link from "next/link";
import { getAudioStories } from "@/lib/api";
import { routes } from "@/lib/routes";
import { StoryList } from "@/components/story-card";

export const dynamic = "force-dynamic";

export default async function AudioPage() {
  const result = await getAudioStories();
  return <div className="shell page-space"><div className="page-heading"><p className="eyebrow">Nghe truyện</p><h1>Audio</h1><p className="muted">Các track synthetic có thể phát trực tiếp và hỗ trợ tải theo range.</p></div><StoryList stories={result.items} /><p className="back-link"><Link href={routes.tag("audio")}>Xem route tag/audio tương thích →</Link></p></div>;
}
