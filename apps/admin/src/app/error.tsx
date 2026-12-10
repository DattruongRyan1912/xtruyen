"use client";

import Link from "next/link";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="auth-screen">
      <div className="auth-card">
        <p className="badge badge-rejected" style={{ marginBottom: "0.75rem" }}>Lỗi hệ thống</p>
        <h1 className="auth-title">Đã xảy ra sự cố không mong muốn</h1>
        <p className="auth-subtitle">
          {error.message || "Không thể hiển thị giao diện quản trị vào lúc này."}
        </p>
        <div style={{ display: "flex", gap: "0.6rem" }}>
          <button type="button" onClick={reset} className="btn btn-primary" style={{ flex: 1 }}>
            Thử lại
          </button>
          <Link href="/admin" className="btn btn-secondary" style={{ flex: 1 }}>
            Về Tổng quan
          </Link>
        </div>
      </div>
    </div>
  );
}
