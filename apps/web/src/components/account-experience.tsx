"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import {
  getBookmarks,
  getMe,
  getNotifications,
  getPreferences,
  login,
  logout,
  markNotificationRead,
  register,
  savePreferences,
} from "@/lib/api";
import { formatThaiDateTime, TH_COPY } from "@/lib/copy.th";
import { routes } from "@/lib/routes";
import type { BookmarkItem, Notification, Preferences, User } from "@/lib/types";

const defaultPreferences: Preferences = { theme: "system", language: "vi", notificationsEnabled: true };
const themeStorageKey = "xtruyen-theme";

function applyResolvedTheme(themePref: Preferences["theme"]) {
  const resolved =
    themePref === "system"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : themePref;
  document.documentElement.setAttribute("data-theme", resolved);
  document.documentElement.style.colorScheme = resolved;
  if (themePref === "system") {
    window.localStorage.removeItem(themeStorageKey);
  } else {
    window.localStorage.setItem(themeStorageKey, resolved);
    document.cookie = `${themeStorageKey}=${resolved}; path=/; max-age=31536000; SameSite=Lax`;
  }
}

export function AccountExperience() {
  const [user, setUser] = useState<User | null>(null);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("กำลังตรวจสอบสถานะการเข้าสู่ระบบ…");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getMe()
      .then((value) => {
        setUser(value);
        setMessage(value ? "เข้าสู่ระบบอยู่แล้ว" : "คุณยังไม่ได้เข้าสู่ระบบ");
      })
      .catch(() => setMessage("ไม่สามารถตรวจสอบสถานะบัญชีได้ในขณะนี้"));
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const value = mode === "login" ? await login(email, password) : await register(email, password);
      setUser(value);
      setMessage(mode === "login" ? "เข้าสู่ระบบสำเร็จ" : "สร้างบัญชีใหม่เรียบร้อยแล้ว");
      setPassword("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "ไม่สามารถดำเนินการตามคำขอได้");
    } finally {
      setBusy(false);
    }
  }

  if (user) {
    return (
      <AuthenticatedAccount
        user={user}
        onLogout={async () => {
          await logout();
          setUser(null);
          setMessage("ออกจากระบบเรียบร้อยแล้ว");
        }}
      />
    );
  }

  return (
    <section className="account-panel editorial-panel">
      <p className="eyebrow">{TH_COPY.account.eyebrow}</p>
      <h1>{mode === "login" ? TH_COPY.account.loginTitle : TH_COPY.account.registerTitle}</h1>
      <p className="muted">{TH_COPY.account.guestSubtitle}</p>
      <form className="account-form" onSubmit={submit}>
        <label htmlFor="account-email">
          {TH_COPY.account.emailLabel}
          <input
            id="account-email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            required
          />
        </label>
        <label htmlFor="account-password">
          {TH_COPY.account.passwordLabel}
          <input
            id="account-password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            minLength={8}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            required
          />
        </label>
        <button className="button button-primary" type="submit" disabled={busy}>
          {busy
            ? TH_COPY.account.submitting
            : mode === "login"
              ? TH_COPY.account.submitLogin
              : TH_COPY.account.submitRegister}
        </button>
      </form>
      <p className="form-message" role="status">
        {message}
      </p>
      <button
        className="text-button"
        type="button"
        onClick={() => {
          setMode(mode === "login" ? "register" : "login");
          setMessage("");
        }}
      >
        {mode === "login" ? TH_COPY.account.switchToRegister : TH_COPY.account.switchToLogin}
      </button>
    </section>
  );
}

function AuthenticatedAccount({ user, onLogout }: { user: User; onLogout: () => Promise<void> }) {
  const [preferences, setPreferences] = useState<Preferences>(defaultPreferences);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [message, setMessage] = useState("กำลังโหลดข้อมูลบัญชี…");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getPreferences(), getBookmarks(), getNotifications()])
      .then(([nextPreferences, nextBookmarks, nextNotifications]) => {
        if (cancelled) return;
        setPreferences(nextPreferences);
        setBookmarks(nextBookmarks);
        setNotifications(nextNotifications);
        if (nextPreferences.theme !== "system") {
          applyResolvedTheme(nextPreferences.theme);
        }
        setMessage("ข้อมูลบัญชีพร้อมใช้งาน");
      })
      .catch(() => {
        if (!cancelled) setMessage("ไม่สามารถโหลดข้อมูลบัญชีทั้งหมดได้");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function updatePreferences(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      const saved = await savePreferences(preferences);
      setPreferences(saved);
      applyResolvedTheme(saved.theme);
      setMessage("บันทึกการตั้งค่าเรียบร้อยแล้ว");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "ไม่สามารถบันทึกการตั้งค่าได้");
    } finally {
      setBusy(false);
    }
  }

  async function readNotification(notification: Notification) {
    if (notification.readAt) return;
    try {
      await markNotificationRead(notification.id);
      setNotifications((items) =>
        items.map((item) => (item.id === notification.id ? { ...item, readAt: new Date().toISOString() } : item))
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "ไม่สามารถอัปเดตสถานะการแจ้งเตือนได้");
    }
  }

  return (
    <section className="account-panel account-workspace editorial-panel">
      <div className="section-heading">
        <div>
          <p className="eyebrow">{TH_COPY.account.eyebrow}</p>
          <h1>{TH_COPY.account.welcomeTitle}</h1>
          <p className="muted">
            {user.email} · {TH_COPY.account.rolePrefix} {user.role}
          </p>
        </div>
        <button className="button button-secondary" type="button" onClick={() => void onLogout()}>
          {TH_COPY.account.logout}
        </button>
      </div>
      <div className="account-grid">
        <form className="account-section account-form" onSubmit={updatePreferences}>
          <h2>{TH_COPY.account.preferencesTitle}</h2>
          <label>
            {TH_COPY.account.themeLabel}
            <select
              value={preferences.theme}
              onChange={(event) => {
                const nextTheme = event.target.value as Preferences["theme"];
                setPreferences({ ...preferences, theme: nextTheme });
                applyResolvedTheme(nextTheme);
              }}
            >
              <option value="system">{TH_COPY.account.themeSystem}</option>
              <option value="light">{TH_COPY.account.themeLight}</option>
              <option value="dark">{TH_COPY.account.themeDark}</option>
            </select>
          </label>
          <label>
            {TH_COPY.account.languageLabel}
            <select
              value={preferences.language}
              onChange={(event) =>
                setPreferences({ ...preferences, language: event.target.value as Preferences["language"] })
              }
            >
              <option value="vi">{TH_COPY.account.languagePrimary}</option>
              <option value="en">{TH_COPY.account.languageEnglish}</option>
            </select>
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={preferences.notificationsEnabled}
              onChange={(event) => setPreferences({ ...preferences, notificationsEnabled: event.target.checked })}
            />{" "}
            {TH_COPY.account.notificationsLabel}
          </label>
          <button className="button button-primary" type="submit" disabled={busy}>
            {busy ? TH_COPY.account.savingPreferences : TH_COPY.account.savePreferences}
          </button>
        </form>
        <div className="account-section">
          <h2>{TH_COPY.account.bookmarksTitle}</h2>
          {bookmarks.length ? (
            <div className="bookmark-list">
              {bookmarks.map((item) => (
                <Link key={item.storySlug} href={routes.story(item.storySlug)}>
                  <strong>{item.title}</strong>
                  <span>{item.storySlug}</span>
                </Link>
              ))}
            </div>
          ) : (
            <p className="muted">{TH_COPY.account.bookmarksEmpty}</p>
          )}
        </div>
        <div className="account-section">
          <h2>{TH_COPY.account.notificationsTitle}</h2>
          {notifications.length ? (
            <div className="notification-list">
              {notifications.map((item) => (
                <button
                  className={item.readAt ? "notification read" : "notification"}
                  key={item.id}
                  type="button"
                  onClick={() => void readNotification(item)}
                >
                  <strong>{item.type}</strong>
                  <span>{formatThaiDateTime(item.createdAt)}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="muted">{TH_COPY.account.notificationsEmpty}</p>
          )}
        </div>
      </div>
      <div className="button-row">
        <Link className="button button-primary" href={routes.history()}>
          {TH_COPY.account.openHistory}
        </Link>
        <Link className="button button-secondary" href={routes.catalog()}>
          {TH_COPY.account.exploreStories}
        </Link>
      </div>
      <p className="form-message" role="status">
        {message}
      </p>
    </section>
  );
}
