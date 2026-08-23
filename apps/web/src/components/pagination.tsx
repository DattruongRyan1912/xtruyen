import Link from "next/link";

export function Pagination({ page, totalPages, makeHref }: { page: number; totalPages: number; makeHref: (page: number) => string }) {
  if (totalPages <= 1) return null;
  return (
    <nav className="pagination" aria-label="Phân trang">
      {page > 1 ? <Link href={makeHref(page - 1)}>← Trước</Link> : <span className="disabled">← Trước</span>}
      <span aria-current="page">Trang {page} / {totalPages}</span>
      {page < totalPages ? <Link href={makeHref(page + 1)}>Sau →</Link> : <span className="disabled">Sau →</span>}
    </nav>
  );
}
