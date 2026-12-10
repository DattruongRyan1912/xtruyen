"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Icon, type IconName } from "@/components/icons";
import { ThemeToggle } from "@/components/theme-toggle";
import { BookCover } from "@/components/book-cover";
import { routes } from "@/lib/routes";
import { getGenres, searchStories } from "@/lib/api";
import type { StorySummary, Taxonomy } from "@/lib/types";

const mobileLinks: Array<{ href: string; label: string; icon: IconName }> = [
  { href: routes.home(), label: "หน้าแรก", icon: "home" },
  { href: routes.catalog(), label: "สำรวจ", icon: "compass" },
  { href: routes.audio(), label: "เสียง", icon: "audio" },
  { href: routes.history(), label: "ชั้นหนังสือ", icon: "history" },
  { href: routes.account(), label: "บัญชี", icon: "user" },
];

function isCurrent(pathname: string, href: string) {
  if (href.includes("#")) return false;
  const path = href.split(/[?#]/, 1)[0] || routes.home();
  if (path === routes.home()) return pathname === path;
  return pathname === path || pathname.startsWith(path);
}

function SearchForm({
  className = "",
  idPrefix = "desktop",
  onNavigate,
}: {
  className?: string;
  idPrefix?: string;
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<StorySummary[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [searchStatus, setSearchStatus] = useState<"idle" | "loading" | "success" | "empty" | "error">("idle");
  const [activeIndex, setActiveIndex] = useState(-1);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const activeReqId = useRef(0);

  const submitSearch = useCallback(
    (customQuery?: string) => {
      const val = (customQuery ?? query).trim();
      if (val.length >= 2) {
        setIsOpen(false);
        setActiveIndex(-1);
        onNavigate?.();
        router.push(routes.search(val));
      }
    },
    [query, onNavigate, router]
  );

  const triggerSearch = useCallback((searchTerm: string) => {
    const trimmed = searchTerm.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setSearchStatus("idle");
      setActiveIndex(-1);
      return;
    }

    setSearchStatus("loading");
    const reqId = ++activeReqId.current;
    searchStories(trimmed)
      .then((res) => {
        if (reqId !== activeReqId.current) return;
        const items = res.items.slice(0, 5);
        setSuggestions(items);
        setSearchStatus(items.length > 0 ? "success" : "empty");
        setActiveIndex(-1);
        setIsOpen(true);
      })
      .catch(() => {
        if (reqId !== activeReqId.current) return;
        setSuggestions([]);
        setSearchStatus("error");
        setActiveIndex(-1);
        setIsOpen(true);
      });
  }, []);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isOpen && activeIndex >= 0 && suggestions[activeIndex]) {
      const target = suggestions[activeIndex];
      setIsOpen(false);
      onNavigate?.();
      router.push(routes.story(target.slug));
    } else {
      submitSearch();
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      triggerSearch(query);
    }, 280);
    return () => clearTimeout(timer);
  }, [query, triggerSearch]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setActiveIndex(-1);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <div className={`search-combobox-wrapper ${className}`.trim()} ref={wrapperRef}>
      <form className="search-form" onSubmit={handleSubmit} role="search">
        <Icon name="search" size={17} />
        <label className="sr-only" htmlFor={`global-search-${idPrefix}`}>
          ค้นหานิยาย
        </label>
        <input
          id={`global-search-${idPrefix}`}
          name="s"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!isOpen && e.target.value.trim().length >= 2) setIsOpen(true);
          }}
          onFocus={() => {
            if (suggestions.length > 0 || query.trim().length >= 2) setIsOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setIsOpen(false);
              setActiveIndex(-1);
            } else if (e.key === "ArrowDown") {
              if (!isOpen && suggestions.length > 0) {
                setIsOpen(true);
              } else if (isOpen && suggestions.length > 0) {
                e.preventDefault();
                setActiveIndex((prev) => (prev < suggestions.length - 1 ? prev + 1 : 0));
              }
            } else if (e.key === "ArrowUp") {
              if (isOpen && suggestions.length > 0) {
                e.preventDefault();
                setActiveIndex((prev) => (prev > 0 ? prev - 1 : suggestions.length - 1));
              }
            } else if (e.key === "Enter") {
              if (isOpen && activeIndex >= 0 && suggestions[activeIndex]) {
                e.preventDefault();
                const target = suggestions[activeIndex];
                setIsOpen(false);
                onNavigate?.();
                router.push(routes.story(target.slug));
              }
            }
          }}
          placeholder="ค้นหานิยาย, นักเขียน…"
          minLength={2}
          autoComplete="off"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-controls={`search-suggest-${idPrefix}`}
          aria-activedescendant={activeIndex >= 0 ? `search-item-${idPrefix}-${activeIndex}` : undefined}
        />
        <input type="hidden" name="post_type" value="wp-manga" />
        {searchStatus === "loading" && <span className="search-spinner" aria-hidden="true" />}
      </form>

      {isOpen && query.trim().length >= 2 && (
        <div className="search-suggest-panel" id={`search-suggest-${idPrefix}`} role="listbox">
          {searchStatus === "loading" && suggestions.length === 0 ? (
            <div className="search-suggest-status">กำลังค้นหา…</div>
          ) : searchStatus === "error" ? (
            <div className="search-suggest-status error">
              <span>โหลดคำแนะนำการค้นหาไม่สำเร็จ</span>
              <button
                type="button"
                className="search-suggest-retry"
                onClick={() => triggerSearch(query)}
              >
                ลองใหม่
              </button>
            </div>
          ) : suggestions.length > 0 ? (
            <>
              <div className="search-suggest-list">
                {suggestions.map((story, index) => {
                  const isActive = index === activeIndex;
                  return (
                    <Link
                      key={story.id}
                      id={`search-item-${idPrefix}-${index}`}
                      href={routes.story(story.slug)}
                      className={`search-suggest-item ${isActive ? "active" : ""}`}
                      role="option"
                      aria-selected={isActive}
                      onClick={() => {
                        setIsOpen(false);
                        setActiveIndex(-1);
                        onNavigate?.();
                      }}
                      onMouseEnter={() => setActiveIndex(index)}
                    >
                      <BookCover story={story} size="compact" />
                      <div className="search-suggest-info">
                        <strong className="search-suggest-title">{story.title}</strong>
                        <div className="search-suggest-meta">
                          <span>{story.author?.name || "ไม่ระบุผู้แต่ง"}</span>
                          <span>·</span>
                          <span>{story.totalChapters.toLocaleString("th-TH")} ตอน</span>
                          {story.hasAudio && <span className="badge-audio">นิยายเสียง</span>}
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
              <button
                type="button"
                className="search-suggest-more"
                onClick={() => submitSearch()}
              >
                <span>ดูผลลัพธ์ทั้งหมดสำหรับ “{query.trim()}”</span>
                <Icon name="arrow-right" size={14} />
              </button>
            </>
          ) : (
            <div className="search-suggest-status">
              ไม่พบนิยายที่ตรงกัน กด Enter เพื่อค้นหาแบบละเอียด
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function Header() {
  const pathname = usePathname();
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [genreMenuOpen, setGenreMenuOpen] = useState(false);
  const [genres, setGenres] = useState<Taxonomy[]>([]);
  const [genresLoading, setGenresLoading] = useState(false);
  const [genresError, setGenresError] = useState(false);
  const megaMenuRef = useRef<HTMLDivElement>(null);
  const megaTriggerRef = useRef<HTMLButtonElement>(null);

  const loadGenres = useCallback(() => {
    setGenresLoading(true);
    setGenresError(false);
    getGenres()
      .then((items) => {
        setGenres(items);
      })
      .catch(() => {
        setGenres([]);
        setGenresError(true);
      })
      .finally(() => {
        setGenresLoading(false);
      });
  }, []);

  useEffect(() => {
    loadGenres();
  }, [loadGenres]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && genreMenuOpen) {
        setGenreMenuOpen(false);
        megaTriggerRef.current?.focus();
      }
    }
    function handleClickOutside(e: MouseEvent) {
      if (
        genreMenuOpen &&
        megaMenuRef.current &&
        !megaMenuRef.current.contains(e.target as Node) &&
        !megaTriggerRef.current?.contains(e.target as Node)
      ) {
        setGenreMenuOpen(false);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [genreMenuOpen]);

  if (pathname?.startsWith("/admin")) return null;

  return (
    <>
      <header className="site-header">
        <div className="shell header-inner">
          <Link className="brand" href={routes.home()} aria-label="NovellaThai หน้าแรก">
            <span className="brand-mark" aria-hidden="true">
              N
            </span>
            <span className="brand-name">NovellaThai</span>
          </Link>

          <nav className="main-nav" aria-label="เมนูหลัก">
            <Link
              className={pathname === routes.home() ? "nav-link nav-link-active" : "nav-link"}
              href={routes.home()}
            >
              หน้าแรก
            </Link>

            <div className="nav-item-dropdown">
              <button
                ref={megaTriggerRef}
                type="button"
                className={`nav-link nav-dropdown-trigger ${genreMenuOpen ? "nav-link-active" : ""}`}
                aria-expanded={genreMenuOpen}
                aria-haspopup="true"
                aria-controls="mega-genre-menu"
                onClick={() => setGenreMenuOpen((prev) => !prev)}
              >
                <span>หมวดหมู่</span>
                <span className={`dropdown-caret ${genreMenuOpen ? "open" : ""}`} aria-hidden="true">
                  ▾
                </span>
              </button>

              {genreMenuOpen && (
                <div
                  ref={megaMenuRef}
                  id="mega-genre-menu"
                  className="mega-genre-panel"
                  role="region"
                  aria-label="เมนูหมวดหมู่และตัวกรองด่วน"
                >
                  <div className="mega-genre-header">
                    <span className="mega-genre-title">หมวดหมู่ทั้งหมด</span>
                    <Link
                      href={`${routes.home()}#genres`}
                      className="mega-genre-all-link"
                      onClick={() => setGenreMenuOpen(false)}
                    >
                      ดูหมวดหมู่แนะนำ <Icon name="arrow-right" size={13} />
                    </Link>
                  </div>

                  {genresLoading && genres.length === 0 ? (
                    <div className="mega-genre-loading">กำลังโหลดรายชื่อหมวดหมู่…</div>
                  ) : genresError ? (
                    <div className="mega-genre-loading error">
                      <span>โหลดหมวดหมู่ไม่สำเร็จ </span>
                      <button type="button" className="quick-filter-chip" onClick={loadGenres}>
                        ลองใหม่
                      </button>
                      <Link
                        href={routes.catalog()}
                        className="mega-genre-all-link"
                        style={{ marginLeft: "0.5rem" }}
                        onClick={() => setGenreMenuOpen(false)}
                      >
                        เปิดคลังรวม
                      </Link>
                    </div>
                  ) : genres.length > 0 ? (
                    <div className="mega-genre-columns">
                      {genres.map((genre) => (
                        <Link
                          key={genre.id}
                          href={routes.genre(genre.slug)}
                          className="mega-genre-item"
                          onClick={() => setGenreMenuOpen(false)}
                        >
                          <span className="mega-genre-name">{genre.name}</span>
                        </Link>
                      ))}
                    </div>
                  ) : (
                    <div className="mega-genre-loading">
                      เลือกดูจากตัวกรองด่วนด้านล่าง หรือ{" "}
                      <Link href={routes.catalog()} onClick={() => setGenreMenuOpen(false)}>
                        เปิดคลังนิยายทั้งหมด
                      </Link>
                    </div>
                  )}

                  <div className="mega-genre-quick-filters">
                    <span className="quick-filter-label">คัดกรองด่วน:</span>
                    <Link
                      href={`${routes.catalog()}?sort=latest`}
                      className="quick-filter-chip"
                      onClick={() => setGenreMenuOpen(false)}
                    >
                      อัปเดตล่าสุด
                    </Link>
                    <Link
                      href={`${routes.catalog()}?sort=views`}
                      className="quick-filter-chip"
                      onClick={() => setGenreMenuOpen(false)}
                    >
                      ยอดนิยม
                    </Link>
                    <Link
                      href={`${routes.catalog()}?status=completed&sort=latest`}
                      className="quick-filter-chip"
                      onClick={() => setGenreMenuOpen(false)}
                    >
                      จบแล้ว
                    </Link>
                    <Link
                      href={`${routes.audio()}?sort=latest`}
                      className="quick-filter-chip"
                      onClick={() => setGenreMenuOpen(false)}
                    >
                      นิยายเสียง
                    </Link>
                  </div>
                </div>
              )}
            </div>

            <Link
              className={isCurrent(pathname, routes.catalog()) ? "nav-link nav-link-active" : "nav-link"}
              href={routes.catalog()}
            >
              สำรวจ
            </Link>

            <Link
              className="nav-link"
              href={`${routes.catalog()}?sort=views`}
            >
              อันดับ
            </Link>

            <Link
              className={isCurrent(pathname, routes.audio()) ? "nav-link nav-link-active" : "nav-link"}
              href={routes.audio()}
            >
              นิยายเสียง
            </Link>

            <Link
              className={isCurrent(pathname, routes.history()) ? "nav-link nav-link-active" : "nav-link"}
              href={routes.history()}
            >
              ชั้นหนังสือ
            </Link>
          </nav>

          <div className="header-actions">
            <SearchForm className="desktop-search" idPrefix="desktop" />
            <button
              className="icon-button mobile-search-trigger"
              type="button"
              onClick={() => setMobileSearchOpen((value) => !value)}
              aria-expanded={mobileSearchOpen}
              aria-controls="mobile-search"
              aria-label={mobileSearchOpen ? "ปิดช่องค้นหา" : "เปิดช่องค้นหา"}
            >
              <Icon name={mobileSearchOpen ? "x" : "search"} size={18} />
            </button>
            <ThemeToggle />
            <Link className="icon-button account-trigger" href={routes.account()} aria-label="บัญชีผู้ใช้">
              <Icon name="user" size={18} />
            </Link>
          </div>
        </div>

        {mobileSearchOpen && (
          <div className="shell mobile-search" id="mobile-search">
            <SearchForm
              className="mobile-search-form"
              idPrefix="mobile"
              onNavigate={() => setMobileSearchOpen(false)}
            />
          </div>
        )}
      </header>

      <nav className="mobile-nav" aria-label="เมนูนำทางบนมือถือ">
        {mobileLinks.map((item) => (
          <Link
            className={
              isCurrent(pathname, item.href) ? "mobile-nav-link mobile-nav-link-active" : "mobile-nav-link"
            }
            href={item.href}
            key={item.href}
            aria-current={isCurrent(pathname, item.href) ? "page" : undefined}
          >
            <Icon name={item.icon} size={19} />
            <span>{item.label}</span>
          </Link>
        ))}
      </nav>
    </>
  );
}
