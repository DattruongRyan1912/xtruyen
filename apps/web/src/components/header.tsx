import Link from "next/link";
import { routes } from "@/lib/routes";
import { ThemeToggle } from "@/components/theme-toggle";

export function Header() {
  return (
    <header className="site-header">
      <div className="shell header-inner">
        <Link className="brand" href={routes.home()} aria-label="XTruyen trang chủ">
          <span className="brand-mark">X</span>
          <span>XTruyen</span>
        </Link>
        <nav className="main-nav" aria-label="Điều hướng chính">
          <Link href={routes.catalog()}>Danh sách</Link>
          <Link href={routes.audio()}>Audio</Link>
          <Link href={routes.genre("tien-hiep")}>Thể loại</Link>
          <Link href={routes.history()}>Lịch sử</Link>
          <Link href={routes.account()}>Tài khoản</Link>
        </nav>
        <div className="header-actions">
          <form className="search-form" action={routes.home()} method="get">
            <label className="sr-only" htmlFor="global-search">Tìm truyện</label>
            <input id="global-search" name="s" placeholder="Tìm truyện..." minLength={2} />
            <input type="hidden" name="post_type" value="wp-manga" />
            <button type="submit">Tìm</button>
          </form>
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
