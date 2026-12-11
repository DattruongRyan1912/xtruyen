import Link from "next/link";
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
    <div className="shell page-space narrow-page portal-secondary-page">
      <nav className="breadcrumb" aria-label="เส้นทางนำทาง">
        <Link href={routes.home()}>{TH_COPY.nav.home}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{TH_COPY.nav.account}</span>
      </nav>
      <AccountExperience />
    </div>
  );
}
