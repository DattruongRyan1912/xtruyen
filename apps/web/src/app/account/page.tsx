import { AccountExperience } from "@/components/account-experience";
import { TH_COPY } from "@/lib/copy.th";
import { routes } from "@/lib/routes";
import { buildPageMetadata } from "@/lib/seo";

export const metadata = buildPageMetadata({
  title: TH_COPY.account.metaTitle,
  description: TH_COPY.account.metaDescription,
  path: routes.account(),
  noIndex: true,
});

export default function AccountPage() {
  return (
    <div className="shell page-space narrow-page">
      <AccountExperience />
    </div>
  );
}
