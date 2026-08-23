import Link from "next/link";
import { routes } from "@/lib/routes";

export default function NotFound() {
  return <div className="shell page-space"><div className="error-panel"><p className="eyebrow">404</p><h1>Không tìm thấy nội dung</h1><p className="muted">Truyện hoặc chương này không tồn tại, hoặc đã được ẩn.</p><Link className="button button-primary" href={routes.home()}>Về trang chủ</Link></div></div>;
}
