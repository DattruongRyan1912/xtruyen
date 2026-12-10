import Link from "next/link";
import { TH_COPY } from "@/lib/copy.th";

export function Pagination({
  page,
  totalPages,
  makeHref,
}: {
  page: number;
  totalPages: number;
  makeHref: (page: number) => string;
}) {
  if (totalPages <= 1) return null;
  return (
    <nav className="pagination" aria-label={TH_COPY.pagination.ariaLabel}>
      {page > 1 ? (
        <Link href={makeHref(page - 1)}>{TH_COPY.pagination.prev}</Link>
      ) : (
        <span className="disabled">{TH_COPY.pagination.prev}</span>
      )}
      <span aria-current="page">{TH_COPY.pagination.pageOf(page, totalPages)}</span>
      {page < totalPages ? (
        <Link href={makeHref(page + 1)}>{TH_COPY.pagination.next}</Link>
      ) : (
        <span className="disabled">{TH_COPY.pagination.next}</span>
      )}
    </nav>
  );
}
