"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { routes } from "@/lib/routes";

export function Footer() {
  const pathname = usePathname();
  if (pathname?.startsWith("/admin")) {
    return null;
  }

  return (
    <footer className="site-footer">
      <div className="shell footer-grid">
        <div className="footer-brand-col">
          <Link className="brand footer-brand" href={routes.home()}>
            <span className="brand-mark" aria-hidden="true">
              N
            </span>
            <span className="brand-name">NovellaThai</span>
          </Link>
          <p className="footer-tagline">
            คลังนิยายออนไลน์และนิยายเสียงสำหรับนักอ่าน อัปเดตตอนใหม่ต่อเนื่อง อ่านสบายตาทั้งกลางวันและกลางคืน
          </p>
        </div>

        <nav className="footer-links-group" aria-label="สำรวจคลังนิยาย">
          <p className="footer-group-title">สำรวจ</p>
          <Link href={routes.catalog()}>คลังนิยายทั้งหมด</Link>
          <Link href={`${routes.catalog()}?sort=views`}>อันดับยอดนิยม</Link>
          <Link href={`${routes.catalog()}?status=completed&sort=latest`}>นิยายจบแล้ว</Link>
          <Link href={routes.audio()}>นิยายเสียง</Link>
        </nav>

        <nav className="footer-links-group" aria-label="เครื่องมือนักอ่าน">
          <p className="footer-group-title">นักอ่าน</p>
          <Link href={routes.history()}>ประวัติการอ่าน</Link>
          <Link href={routes.account()}>บัญชีและชั้นหนังสือ</Link>
          <Link href="/feedback/">แจ้งปัญหา / ข้อเสนอแนะ</Link>
        </nav>
      </div>

      <div className="shell footer-inner">
        <span>© 2026 NovellaThai</span>
        <Link href="/feedback/">แจ้งปัญหา / ข้อเสนอแนะ</Link>
      </div>
    </footer>
  );
}
