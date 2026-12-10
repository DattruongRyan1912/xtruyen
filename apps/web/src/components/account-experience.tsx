"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { getBookmarks, getMe, getNotifications, getPreferences, login, logout, markNotificationRead, register, savePreferences } from "@/lib/api";
import type { BookmarkItem, Notification, Preferences, User } from "@/lib/types";

const defaultPreferences: Preferences = { theme: "system", language: "vi", notificationsEnabled: true };

export function AccountExperience() {
  const [user, setUser] = useState<User | null>(null);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("Đang kiểm tra phiên đăng nhập…");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getMe().then((value) => { setUser(value); setMessage(value ? "Bạn đang đăng nhập." : "Bạn chưa đăng nhập."); }).catch(() => setMessage("Không thể kiểm tra phiên lúc này."));
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const value = mode === "login" ? await login(email, password) : await register(email, password);
      setUser(value); setMessage(mode === "login" ? "Đăng nhập thành công." : "Tạo tài khoản thành công."); setPassword("");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Không thể hoàn thành yêu cầu."); }
    finally { setBusy(false); }
  }

  if (user) return <AuthenticatedAccount user={user} onLogout={async () => { await logout(); setUser(null); setMessage("Đã đăng xuất."); }} />;

  return <section className="account-panel"><p className="eyebrow">Tài khoản</p><h1>{mode === "login" ? "Đăng nhập" : "Tạo tài khoản"}</h1><p className="muted">Tiến độ đọc vẫn được lưu trên thiết bị. Đăng nhập để đồng bộ bookmark, thiết lập và hoạt động của bạn.</p><form className="account-form" onSubmit={submit}><label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required /></label><label>Mật khẩu<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} autoComplete={mode === "login" ? "current-password" : "new-password"} required /></label><button className="button button-primary" type="submit" disabled={busy}>{busy ? "Đang xử lý…" : mode === "login" ? "Đăng nhập" : "Đăng ký"}</button></form><p className="form-message" role="status">{message}</p><button className="text-button" type="button" onClick={() => { setMode(mode === "login" ? "register" : "login"); setMessage(""); }}>{mode === "login" ? "Chưa có tài khoản? Đăng ký" : "Đã có tài khoản? Đăng nhập"}</button></section>;
}

function AuthenticatedAccount({ user, onLogout }: { user: User; onLogout: () => Promise<void> }) {
  const [preferences, setPreferences] = useState<Preferences>(defaultPreferences);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [message, setMessage] = useState("Đang tải thiết lập tài khoản…");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getPreferences(), getBookmarks(), getNotifications()]).then(([nextPreferences, nextBookmarks, nextNotifications]) => {
      if (cancelled) return;
      setPreferences(nextPreferences); setBookmarks(nextBookmarks); setNotifications(nextNotifications); setMessage("Thiết lập tài khoản đã sẵn sàng.");
    }).catch(() => { if (!cancelled) setMessage("Không thể tải đầy đủ thiết lập tài khoản."); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const theme = preferences.theme === "system" ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : preferences.theme;
    document.documentElement.dataset.theme = theme;
  }, [preferences.theme]);

  async function updatePreferences(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true);
    try { setPreferences(await savePreferences(preferences)); setMessage("Đã lưu thiết lập."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Không thể lưu thiết lập."); }
    finally { setBusy(false); }
  }

  async function readNotification(notification: Notification) {
    if (notification.readAt) return;
    try { await markNotificationRead(notification.id); setNotifications((items) => items.map((item) => item.id === notification.id ? { ...item, readAt: new Date().toISOString() } : item)); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Không thể cập nhật thông báo."); }
  }

  const canAdmin = user.role === "admin" || user.role === "editor" || user.role === "moderator";
  return <section className="account-panel account-workspace"><div className="section-heading"><div><p className="eyebrow">Tài khoản</p><h1>Xin chào</h1><p className="muted">{user.email} · vai trò {user.role}</p></div><button className="button button-secondary" type="button" onClick={() => void onLogout()}>Đăng xuất</button></div><div className="account-grid"><form className="account-section account-form" onSubmit={updatePreferences}><h2>Thiết lập</h2><label>Giao diện<select value={preferences.theme} onChange={(event) => setPreferences({ ...preferences, theme: event.target.value as Preferences["theme"] })}><option value="system">Theo hệ thống</option><option value="light">Sáng</option><option value="dark">Tối</option></select></label><label>Ngôn ngữ<select value={preferences.language} onChange={(event) => setPreferences({ ...preferences, language: event.target.value as Preferences["language"] })}><option value="vi">Tiếng Việt</option><option value="en">English</option></select></label><label className="checkbox-label"><input type="checkbox" checked={preferences.notificationsEnabled} onChange={(event) => setPreferences({ ...preferences, notificationsEnabled: event.target.checked })} /> Nhận thông báo cập nhật</label><button className="button button-primary" type="submit" disabled={busy}>{busy ? "Đang lưu…" : "Lưu thiết lập"}</button></form><div className="account-section"><h2>Truyện đã lưu</h2>{bookmarks.length ? <div className="bookmark-list">{bookmarks.map((item) => <Link key={item.storySlug} href={`/truyen/${item.storySlug}/`}><strong>{item.title}</strong><span>{item.storySlug}</span></Link>)}</div> : <p className="muted">Chưa có bookmark.</p>}</div><div className="account-section"><h2>Thông báo</h2>{notifications.length ? <div className="notification-list">{notifications.map((item) => <button className={item.readAt ? "notification read" : "notification"} key={item.id} type="button" onClick={() => void readNotification(item)}><strong>{item.type}</strong><span>{new Date(item.createdAt).toLocaleString("vi-VN")}</span></button>)}</div> : <p className="muted">Chưa có thông báo.</p>}</div></div><div className="button-row">{canAdmin ? <Link className="button button-primary" href="/admin/">Mở trang quản trị TTS</Link> : null}<Link className={canAdmin ? "button button-secondary" : "button button-primary"} href="/history/">Mở lịch sử đọc</Link><Link className="button button-secondary" href="/truyen/">Khám phá truyện</Link></div><p className="form-message" role="status">{message}</p></section>;
}
