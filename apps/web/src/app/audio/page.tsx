import Link from "next/link";
import { getAudioStories } from "@/lib/api";
import { routes } from "@/lib/routes";
import { StoryList } from "@/components/story-card";
import { VoicePreview } from "@/components/voice-preview";

export const dynamic = "force-dynamic";

export default async function AudioPage() {
  const result = await getAudioStories();
  return (
    <div className="shell page-space">
      <div className="page-heading">
        <p className="eyebrow">Nghe truyện</p>
        <h1>Audio</h1>
        <p className="muted">Chọn một truyện để nghe các chương audio theo nhịp của riêng bạn.</p>
      </div>
      <VoicePreview />
      <StoryList stories={result.items} />
      <p className="back-link">
        <Link href={routes.tag("audio")}>Xem thêm truyện có audio →</Link>
      </p>
    </div>
  );
}
