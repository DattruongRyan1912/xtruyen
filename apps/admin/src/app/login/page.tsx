import { Suspense } from "react";
import type { Metadata } from "next";
import { LoginForm } from "@/components/login-form";

export const metadata: Metadata = {
  title: "Đăng nhập",
};

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="auth-screen">
          <div className="state-card" style={{ maxWidth: "420px", width: "100%" }}>
            <div className="spinner" aria-hidden="true" />
            <h3>Đang tải biểu mẫu đăng nhập</h3>
            <p>Vui lòng chờ trong giây lát...</p>
          </div>
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
