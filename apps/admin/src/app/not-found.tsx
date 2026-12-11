import Link from "next/link";

export default function NotFound() {
  return (
    <div className="auth-screen">
      <div className="auth-card" style={{ textAlign: "center" }}>
        <p className="badge badge-accent" style={{ marginBottom: "0.75rem" }}>404</p>
        <h1 className="auth-title">Không tìm thấy trang quản trị</h1>
        <p className="auth-subtitle">
          Đường dẫn bạn truy cập không tồn tại hoặc đã bị thay đổi trong NovellaThai Studio.
        </p>
        <Link href="/admin" className="btn btn-primary" style={{ width: "100%" }}>
          Về Bảng điều khiển
        </Link>
      </div>
    </div>
  );
}
