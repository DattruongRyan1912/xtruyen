"use client";

import Link from "next/link";
import { TH_COPY } from "@/lib/copy.th";
import { routes } from "@/lib/routes";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="shell page-space">
      <div className="error-panel" role="alert">
        <p className="eyebrow">NovellaThai</p>
        <h1>{TH_COPY.errors.genericTitle}</h1>
        <p className="muted">{TH_COPY.errors.genericBody}</p>
        <div className="button-row" style={{ justifyContent: "center" }}>
          <button className="button button-primary" type="button" onClick={reset}>
            {TH_COPY.errors.retry}
          </button>
          <Link className="button button-secondary" href={routes.home()}>
            {TH_COPY.errors.backHome}
          </Link>
        </div>
      </div>
    </div>
  );
}
