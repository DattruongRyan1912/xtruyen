import Link from "next/link";

export const metadata = { title: "Quản trị", robots: { index: false, follow: false } };

export default function AdminPage() {
  return <div className="shell page-space narrow-page"><section className="admin-panel"><p className="eyebrow">Content operations</p><h1>Admin shell</h1><p className="muted">API đã có các điểm tạo story, publish visibility và duyệt bình luận theo role. Màn hình quản trị đầy đủ cần tài khoản moderator/editor/admin và được giữ ngoài public sitemap.</p><div className="admin-grid"><div><strong>Editorial</strong><span>Tạo story/chapter synthetic và chuyển draft/public/hidden.</span></div><div><strong>Moderation</strong><span>Comment mặc định pending, chỉ approved mới hiển thị.</span></div><div><strong>Audit</strong><span>Production integration cần nối actor log và workflow review.</span></div></div><Link className="button button-primary" href="/account/">Đăng nhập để tiếp tục</Link></section></div>;
}
