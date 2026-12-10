import Link from "next/link";
import { TH_COPY } from "@/lib/copy.th";
import { routes } from "@/lib/routes";

export default function NotFound() {
  return (
    <div className="shell page-space">
      <div className="error-panel">
        <p className="eyebrow">{TH_COPY.errors.notFoundCode}</p>
        <h1>{TH_COPY.errors.notFoundTitle}</h1>
        <p className="muted">{TH_COPY.errors.notFoundBody}</p>
        <div className="button-row" style={{ justifyContent: "center" }}>
          <Link className="button button-primary" href={routes.home()}>
            {TH_COPY.errors.backHome}
          </Link>
          <Link className="button button-secondary" href={routes.catalog()}>
            {TH_COPY.errors.backCatalog}
          </Link>
        </div>
      </div>
    </div>
  );
}
