import { FeedbackForm } from "@/components/feedback-form";
import { TH_COPY } from "@/lib/copy.th";
import { routes } from "@/lib/routes";
import { buildPageMetadata } from "@/lib/seo";

export const metadata = buildPageMetadata({
  title: TH_COPY.feedback.metaTitle,
  description: TH_COPY.feedback.metaDescription,
  path: routes.feedback(),
});

export default function FeedbackPage() {
  return (
    <div className="shell page-space narrow-page">
      <FeedbackForm />
    </div>
  );
}
