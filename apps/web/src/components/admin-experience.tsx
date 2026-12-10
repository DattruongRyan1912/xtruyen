"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { createChapter, createStory, enableStoryTTS, getMe, getStory, getStories, setChapterVisibility, setStoryVisibility } from "@/lib/api";
import type { StoryDetail, StorySummary, User } from "@/lib/types";

type AdminTab = "overview" | "library" | "create";
type StoryStatus = "ongoing" | "completed" | "paused" | "dropped";

const manageableRoles = new Set(["admin", "editor", "moderator"]);
const numberFormat = new Intl.NumberFormat("vi-VN");
const statusLabels: Record<StoryStatus, string> = {
  ongoing: "Đang ra",
  completed: "Hoàn thành",
  paused: "Tạm dừng",
  dropped: "Đã ngừng",
};

function canManageRole(role: string) {
  return manageableRoles.has(role);
}

function statusLabel(status: string) {
  return statusLabels[status as StoryStatus] ?? status;
}

function formatCount(value: number) {
  return numberFormat.format(value || 0);
}

function formatDate(value: string) {
  if (!value) return "Chưa cập nhật";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Chưa cập nhật" : new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium" }).format(date);
}

function slugify(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

type StoryDraft = {
  title: string;
  slug: string;
  authorName: string;
  description: string;
  status: StoryStatus;
  publish: boolean;
};

type ChapterDraft = {
  storySlug: string;
  number: string;
  slug: string;
  title: string;
  content: string;
};

const initialStoryDraft: StoryDraft = { title: "", slug: "", authorName: "", description: "", status: "ongoing", publish: true };
const initialChapterDraft: ChapterDraft = { storySlug: "", number: "1", slug: "chuong-1", title: "Chương 1", content: "" };

function normalizeCreatedStory(story: StorySummary, draft: StoryDraft): StorySummary {
  const now = new Date().toISOString();
  return {
    ...story,
    title: story.title || draft.title,
    slug: story.slug || draft.slug,
    description: story.description || draft.description,
    author: story.author?.name ? story.author : { id: "", name: draft.authorName, slug: slugify(draft.authorName) },
    status: story.status || draft.status,
    hasAudio: Boolean(story.hasAudio),
    totalChapters: story.totalChapters ?? 0,
    rating: story.rating ?? 0,
    views: story.views ?? 0,
    publishedAt: story.publishedAt || now,
    updatedAt: story.updatedAt || now,
  };
}

export function AdminExperience() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [stories, setStories] = useState<StorySummary[]>([]);
  const [selectedSlug, setSelectedSlug] = useState("");
  const [selectedStory, setSelectedStory] = useState<StoryDetail | null>(null);
  const [storyQuery, setStoryQuery] = useState("");
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
  const [storyLoading, setStoryLoading] = useState(false);
  const [busyAction, setBusyAction] = useState("");
  const [message, setMessage] = useState("Đang kiểm tra quyền quản trị…");

  const refreshStories = useCallback(async (announce = true) => {
    setBusyAction("refresh");
    try {
      const page = await getStories("?pageSize=50&sort=latest");
      setStories(page.items);
      if (announce) setMessage(`Đã đồng bộ ${formatCount(page.items.length)} truyện public.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không tải được kho truyện.");
    } finally {
      setBusyAction("");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      try {
        const current = await getMe();
        if (cancelled) return;
        setUser(current);
        if (!current) {
          setMessage("Bạn chưa đăng nhập.");
          return;
        }
        if (!canManageRole(current.role)) {
          setMessage(`${current.email} chưa có quyền quản trị nội dung.`);
          return;
        }
        const page = await getStories("?pageSize=50&sort=latest");
        if (cancelled) return;
        setStories(page.items);
        setSelectedSlug(page.items[0]?.slug ?? "");
        setMessage(`Sẵn sàng · ${formatCount(page.items.length)} truyện trong kho public.`);
      } catch (error) {
        if (!cancelled) setMessage(error instanceof Error ? error.message : "Không kiểm tra được phiên đăng nhập.");
      } finally {
        if (!cancelled) setChecking(false);
      }
    }
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedSlug || !user || !canManageRole(user.role)) {
      setSelectedStory(null);
      return;
    }
    let cancelled = false;
    setStoryLoading(true);
    getStory(selectedSlug)
      .then((story) => {
        if (!cancelled) setSelectedStory(story);
      })
      .catch(() => {
        if (!cancelled) setSelectedStory(null);
      })
      .finally(() => {
        if (!cancelled) setStoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedSlug, user]);

  async function enableTTS(slug: string) {
    setBusyAction(`tts:${slug}`);
    try {
      const result = await enableStoryTTS(slug);
      setStories((items) => items.map((story) => story.slug === slug ? { ...story, hasAudio: true } : story));
      if (selectedSlug === slug) {
        const detail = await getStory(slug);
        setSelectedStory(detail);
      }
      setMessage(`Đã bật audio cho ${result.slug}: ${formatCount(result.tracks)} track mới. TTS sẽ render khi người nghe mở chương.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không bật được TTS.");
    } finally {
      setBusyAction("");
    }
  }

  async function onStoryCreated(story: StorySummary, published: boolean) {
    if (!published) {
      setMessage(`Đã tạo bản nháp “${story.title}”. Hãy xuất bản trước khi mở trên catalog public.`);
      return;
    }
    await refreshStories(false);
    setSelectedSlug(story.slug);
    setActiveTab("library");
    setMessage(`Đã tạo và xuất bản “${story.title}”.`);
  }

  async function onChapterCreated(storySlug: string) {
    setBusyAction("refresh");
    try {
      const [page, detail] = await Promise.all([getStories("?pageSize=50&sort=latest"), getStory(storySlug)]);
      setStories(page.items);
      setSelectedSlug(storySlug);
      setSelectedStory(detail);
      setMessage(`Đã cập nhật chương cho ${storySlug}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Đã tạo chương nhưng không tải lại được dữ liệu.");
    } finally {
      setBusyAction("");
    }
  }

  const canManage = Boolean(user && canManageRole(user.role));
  const filteredStories = useMemo(() => {
    const normalized = storyQuery.trim().toLocaleLowerCase("vi");
    if (!normalized) return stories;
    return stories.filter((story) => `${story.title} ${story.slug} ${story.author.name}`.toLocaleLowerCase("vi").includes(normalized));
  }, [stories, storyQuery]);
  const stats = useMemo(() => ({
    total: stories.length,
    audio: stories.filter((story) => story.hasAudio).length,
    ongoing: stories.filter((story) => story.status === "ongoing").length,
    chapters: stories.reduce((total, story) => total + (story.totalChapters || 0), 0),
  }), [stories]);

  function openStory(slug: string) {
    setSelectedSlug(slug);
    setActiveTab("library");
  }

  if (checking) {
    return <section className="admin-panel admin-dashboard"><p className="eyebrow">XTruyen Studio</p><h1>Đang mở trung tâm vận hành…</h1><p className="muted">Kiểm tra phiên đăng nhập và tải kho truyện.</p></section>;
  }

  if (!user) {
    return <section className="admin-panel admin-dashboard"><p className="eyebrow">Quản trị nội dung</p><h1>Khu vực biên tập</h1><p className="muted">Đăng nhập bằng tài khoản có quyền admin, editor hoặc moderator để quản lý nội dung.</p><p className="form-message" role="status">{message}</p><Link className="button button-primary" href="/account/">Đăng nhập để tiếp tục</Link></section>;
  }

  if (!canManage) {
    return <section className="admin-panel admin-dashboard"><p className="eyebrow">Quản trị nội dung</p><h1>Không đủ quyền</h1><p className="muted">{user.email} đang có vai trò {user.role}. Cần role admin, editor hoặc moderator.</p><p className="form-message" role="status">{message}</p><Link className="button button-secondary" href="/account/">Về tài khoản</Link></section>;
  }

  return <section className="admin-panel admin-dashboard">
    <div className="admin-dashboard-header section-heading">
      <div><p className="eyebrow">XTruyen Studio</p><h1>Trung tâm vận hành</h1><p className="muted">Quản lý kho truyện, xuất bản chương và chuẩn bị audio trong một luồng.</p></div>
      <div className="admin-user-meta"><span>Đang đăng nhập</span><strong>{user.email}</strong><small>role · {user.role}</small></div>
    </div>

    <nav className="admin-tabs" aria-label="Khu vực quản trị">
      <AdminTabButton active={activeTab === "overview"} onClick={() => setActiveTab("overview")}>Tổng quan</AdminTabButton>
      <AdminTabButton active={activeTab === "library"} onClick={() => setActiveTab("library")}>Kho truyện</AdminTabButton>
      <AdminTabButton active={activeTab === "create"} onClick={() => setActiveTab("create")}>Tạo nội dung</AdminTabButton>
    </nav>

    <p className="form-message admin-message" role="status">{message}</p>

    {activeTab === "overview" ? <AdminOverview stats={stats} stories={stories} busy={busyAction === "refresh"} onRefresh={() => void refreshStories()} onOpenLibrary={() => setActiveTab("library")} onOpenCreate={() => setActiveTab("create")} onOpenStory={openStory} /> : null}
    {activeTab === "library" ? <AdminLibrary stories={filteredStories} totalStories={stories.length} query={storyQuery} selectedSlug={selectedSlug} selectedStory={selectedStory} storyLoading={storyLoading} busyAction={busyAction} onQueryChange={setStoryQuery} onSelectStory={setSelectedSlug} onEnableTTS={(slug) => void enableTTS(slug)} onOpenCreate={() => setActiveTab("create")} /> : null}
    {activeTab === "create" ? <AdminCreateContent stories={stories} selectedSlug={selectedSlug} onSelectStory={setSelectedSlug} onStoryCreated={onStoryCreated} onChapterCreated={onChapterCreated} /> : null}
  </section>;
}

function AdminTabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
  return <button className={active ? "admin-tab admin-tab-active" : "admin-tab"} type="button" aria-current={active ? "page" : undefined} onClick={onClick}>{children}</button>;
}

function AdminOverview({ stats, stories, busy, onRefresh, onOpenLibrary, onOpenCreate, onOpenStory }: {
  stats: { total: number; audio: number; ongoing: number; chapters: number };
  stories: StorySummary[];
  busy: boolean;
  onRefresh: () => void;
  onOpenLibrary: () => void;
  onOpenCreate: () => void;
  onOpenStory: (slug: string) => void;
}) {
  return <div className="admin-overview">
    <div className="admin-stat-grid">
      <AdminStat label="Truyện public" value={stats.total} note="Đang hiển thị trên catalog" tone="accent" />
      <AdminStat label="Có audio" value={stats.audio} note="Đã tạo track theo chương" tone="success" />
      <AdminStat label="Đang ra" value={stats.ongoing} note="Cần theo dõi cập nhật" tone="warning" />
      <AdminStat label="Tổng chương" value={stats.chapters} note="Theo dữ liệu public" tone="ink" />
    </div>
    <div className="admin-dashboard-grid">
      <section className="admin-section">
        <div className="admin-section-heading"><div><p className="eyebrow">Kho gần đây</p><h2>Truyện mới cập nhật</h2></div><button className="text-button" type="button" onClick={onRefresh} disabled={busy}>{busy ? "Đang tải…" : "Đồng bộ"}</button></div>
        <div className="admin-story-list">{stories.slice(0, 8).map((story) => <AdminStoryRow key={story.slug} story={story} selected={false} onClick={() => onOpenStory(story.slug)} />)}</div>
        {!stories.length ? <p className="empty-state">Chưa có truyện public.</p> : null}
      </section>
      <section className="admin-section admin-quick-actions">
        <div><p className="eyebrow">Thao tác nhanh</p><h2>Đưa nội dung lên hệ thống</h2><p className="muted">Tạo truyện, thêm chương rồi xuất bản public. Audio có thể bật ngay sau đó.</p></div>
        <button className="button button-primary" type="button" onClick={onOpenCreate}>Tạo truyện / chương</button>
        <button className="button button-secondary" type="button" onClick={onOpenLibrary}>Mở kho truyện</button>
        <div className="admin-quick-note"><strong>Luồng đề xuất</strong><span>Tạo truyện → xuất bản → thêm chương → bật TTS.</span></div>
      </section>
    </div>
  </div>;
}

function AdminStat({ label, value, note, tone }: { label: string; value: number; note: string; tone: "accent" | "success" | "warning" | "ink" }) {
  return <div className={`admin-stat admin-stat-${tone}`}><span>{label}</span><strong>{formatCount(value)}</strong><small>{note}</small></div>;
}

function AdminStoryRow({ story, selected, onClick }: { story: StorySummary; selected: boolean; onClick: () => void }) {
  return <button className={selected ? "admin-story-row admin-story-row-selected" : "admin-story-row"} type="button" onClick={onClick}>
    <span className="admin-story-row-main"><strong>{story.title}</strong><span>{story.slug} · {story.author.name || "Chưa có tác giả"}</span></span>
    <span className="admin-story-row-side"><span className={`status-badge status-${story.status}`}>{statusLabel(story.status)}</span><small>{formatCount(story.totalChapters)} chương{story.hasAudio ? " · audio" : ""}</small></span>
  </button>;
}

function AdminLibrary({ stories, totalStories, query, selectedSlug, selectedStory, storyLoading, busyAction, onQueryChange, onSelectStory, onEnableTTS, onOpenCreate }: {
  stories: StorySummary[];
  totalStories: number;
  query: string;
  selectedSlug: string;
  selectedStory: StoryDetail | null;
  storyLoading: boolean;
  busyAction: string;
  onQueryChange: (value: string) => void;
  onSelectStory: (slug: string) => void;
  onEnableTTS: (slug: string) => void;
  onOpenCreate: () => void;
}) {
  const selectedSummary = stories.find((story) => story.slug === selectedSlug);
  return <div className="admin-library-layout">
    <section className="admin-section admin-library-list">
      <div className="admin-section-heading"><div><p className="eyebrow">Nội dung</p><h2>Kho truyện</h2></div><span className="admin-count-label">{formatCount(stories.length)} / {formatCount(totalStories)}</span></div>
      <label className="admin-search"><span className="sr-only">Tìm trong kho truyện</span><input value={query} onChange={(event) => onQueryChange(event.target.value)} placeholder="Tìm theo tên, slug, tác giả…" /></label>
      <div className="admin-story-list">{stories.map((story) => <AdminStoryRow key={story.slug} story={story} selected={story.slug === selectedSlug} onClick={() => onSelectStory(story.slug)} />)}</div>
      {!stories.length ? <div className="empty-state">Không tìm thấy truyện phù hợp.</div> : null}
    </section>
    <section className="admin-section admin-inspector">
      {storyLoading ? <p className="muted">Đang tải chi tiết truyện…</p> : selectedStory ? <AdminStoryInspector story={selectedStory} busyAction={busyAction} onEnableTTS={onEnableTTS} /> : selectedSummary ? <div className="admin-empty-inspector"><h2>{selectedSummary.title}</h2><p className="muted">Chưa tải được chi tiết. Thử chọn lại truyện hoặc mở trang public.</p><Link className="button button-secondary" href={`/truyen/${selectedSummary.slug}/`}>Mở trang truyện</Link></div> : <div className="admin-empty-inspector"><p className="eyebrow">Chưa chọn nội dung</p><h2>Chọn một truyện để thao tác</h2><p className="muted">Bạn có thể xem chương, bật TTS hoặc chuyển sang luồng tạo nội dung.</p><button className="button button-primary" type="button" onClick={onOpenCreate}>Tạo nội dung mới</button></div>}
    </section>
  </div>;
}

function AdminStoryInspector({ story, busyAction, onEnableTTS }: { story: StoryDetail; busyAction: string; onEnableTTS: (slug: string) => void }) {
  return <div className="admin-story-inspector">
    <div className="admin-inspector-heading"><div><p className="eyebrow">Đang chọn</p><h2>{story.title}</h2><p className="muted">{story.slug}</p></div><Link className="section-link" href={`/truyen/${story.slug}/`}>Mở public →</Link></div>
    <div className="admin-detail-facts"><span><strong>{statusLabel(story.status)}</strong> · trạng thái</span><span>{formatCount(story.totalChapters)} chương</span><span>{formatCount(story.views)} lượt xem</span><span>cập nhật {formatDate(story.updatedAt)}</span></div>
    <p className="admin-description">{story.description || "Chưa có mô tả."}</p>
    <div className="admin-action-strip"><button className="button button-primary" type="button" onClick={() => onEnableTTS(story.slug)} disabled={busyAction === `tts:${story.slug}`}>{busyAction === `tts:${story.slug}` ? "Đang bật TTS…" : story.hasAudio ? "Đồng bộ TTS" : "Bật TTS cho truyện"}</button><span>{story.hasAudio ? "Audio đã sẵn sàng theo track; file voice render khi nghe." : "Chưa có track audio."}</span></div>
    <div className="admin-chapter-block"><div className="admin-section-heading"><div><p className="eyebrow">Mục lục</p><h3>Chương public</h3></div><span className="admin-count-label">{formatCount(story.chapters.length)}</span></div><div className="admin-chapter-list">{story.chapters.slice(-10).reverse().map((chapter) => <Link key={chapter.slug} href={`/truyen/${story.slug}/${chapter.slug}`}><span>Chương {chapter.number}</span><strong>{chapter.title}</strong><small>{formatCount(chapter.wordCount)} chữ</small></Link>)}</div>{!story.chapters.length ? <p className="muted">Chưa có chương public.</p> : null}</div>
  </div>;
}

function AdminCreateContent({ stories, selectedSlug, onSelectStory, onStoryCreated, onChapterCreated }: {
  stories: StorySummary[];
  selectedSlug: string;
  onSelectStory: (slug: string) => void;
  onStoryCreated: (story: StorySummary, published: boolean) => Promise<void>;
  onChapterCreated: (storySlug: string) => Promise<void>;
}) {
  const [storyDraft, setStoryDraft] = useState<StoryDraft>(initialStoryDraft);
  const [chapterDraft, setChapterDraft] = useState<ChapterDraft>({ ...initialChapterDraft, storySlug: selectedSlug });
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("Tạo truyện sẽ bắt đầu ở trạng thái draft; bật xuất bản để đưa lên catalog public ngay.");

  useEffect(() => {
    if (!selectedSlug) return;
    const story = stories.find((item) => item.slug === selectedSlug);
    const nextNumber = (story?.totalChapters ?? 0) + 1;
    setChapterDraft((current) => ({ ...current, storySlug: selectedSlug, number: String(nextNumber), slug: `chuong-${nextNumber}`, title: `Chương ${nextNumber}` }));
  }, [selectedSlug, stories]);

  async function submitStory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!storyDraft.title.trim() || !storyDraft.slug.trim() || !storyDraft.authorName.trim()) {
      setMessage("Cần nhập tên truyện, slug và tác giả.");
      return;
    }
    setBusy("story");
    try {
      const created = await createStory({ slug: storyDraft.slug.trim(), title: storyDraft.title.trim(), description: storyDraft.description.trim(), author: { name: storyDraft.authorName.trim(), slug: slugify(storyDraft.authorName) }, status: storyDraft.status, publishedAt: new Date().toISOString() });
      const normalized = normalizeCreatedStory(created, storyDraft);
      if (storyDraft.publish) {
        try {
          await setStoryVisibility(normalized.slug, "public");
          await onStoryCreated(normalized, true);
          setMessage(`Đã tạo và xuất bản “${normalized.title}”.`);
        } catch (error) {
          await onStoryCreated(normalized, false);
          setMessage(error instanceof Error ? `Đã tạo draft nhưng chưa xuất bản: ${error.message}` : "Đã tạo draft nhưng chưa xuất bản được.");
        }
      } else {
        await onStoryCreated(normalized, false);
        setMessage(`Đã tạo draft “${normalized.title}”.`);
      }
      setStoryDraft(initialStoryDraft);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không tạo được truyện.");
    } finally {
      setBusy("");
    }
  }

  async function submitChapter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const storySlug = chapterDraft.storySlug.trim();
    const number = Number(chapterDraft.number);
    if (!storySlug || !Number.isInteger(number) || number < 1 || !chapterDraft.slug.trim() || !chapterDraft.title.trim() || !chapterDraft.content.trim()) {
      setMessage("Cần chọn truyện và nhập đủ số chương, slug, tiêu đề, nội dung.");
      return;
    }
    setBusy("chapter");
    try {
      const chapter = await createChapter(storySlug, { number, slug: chapterDraft.slug.trim(), title: chapterDraft.title.trim(), content: chapterDraft.content.trim() });
      await setChapterVisibility(storySlug, chapter.slug, "public");
      await onChapterCreated(storySlug);
      const nextNumber = number + 1;
      setChapterDraft((current) => ({ ...current, number: String(nextNumber), slug: `chuong-${nextNumber}`, title: `Chương ${nextNumber}`, content: "" }));
      setMessage(`Đã tạo và xuất bản ${chapter.title}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không tạo được chương.");
    } finally {
      setBusy("");
    }
  }

  return <div className="admin-create-grid">
    <form className="admin-section admin-form" onSubmit={submitStory}><div className="admin-section-heading"><div><p className="eyebrow">Bộ sưu tập</p><h2>Tạo truyện mới</h2></div><span className="admin-form-index">01</span></div><label>Tên truyện<input value={storyDraft.title} onChange={(event) => setStoryDraft({ ...storyDraft, title: event.target.value })} placeholder="Ví dụ: Đường Vào Mộng Huyễn" required /></label><label>Slug<input value={storyDraft.slug} onChange={(event) => setStoryDraft({ ...storyDraft, slug: event.target.value })} placeholder="duong-vao-mong-huyen" pattern="[a-z0-9-]+" required /></label><label>Tác giả<input value={storyDraft.authorName} onChange={(event) => setStoryDraft({ ...storyDraft, authorName: event.target.value })} placeholder="Tên tác giả" required /></label><label>Trạng thái<select value={storyDraft.status} onChange={(event) => setStoryDraft({ ...storyDraft, status: event.target.value as StoryStatus })}><option value="ongoing">Đang ra</option><option value="completed">Hoàn thành</option><option value="paused">Tạm dừng</option><option value="dropped">Đã ngừng</option></select></label><label>Mô tả<textarea value={storyDraft.description} onChange={(event) => setStoryDraft({ ...storyDraft, description: event.target.value })} placeholder="Mô tả ngắn cho trang truyện…" /></label><label className="checkbox-label"><input type="checkbox" checked={storyDraft.publish} onChange={(event) => setStoryDraft({ ...storyDraft, publish: event.target.checked })} /> Xuất bản lên catalog sau khi tạo</label><button className="button button-primary" type="submit" disabled={busy === "story"}>{busy === "story" ? "Đang tạo…" : "Tạo truyện"}</button></form>
    <form className="admin-section admin-form" onSubmit={submitChapter}><div className="admin-section-heading"><div><p className="eyebrow">Xuất bản</p><h2>Thêm chương</h2></div><span className="admin-form-index">02</span></div><label>Truyện<select value={chapterDraft.storySlug} onChange={(event) => { onSelectStory(event.target.value); setChapterDraft({ ...chapterDraft, storySlug: event.target.value }); }} required><option value="">Chọn truyện public</option>{stories.map((story) => <option key={story.slug} value={story.slug}>{story.title}</option>)}</select></label><div className="admin-form-row"><label>Số chương<input type="number" min="1" step="1" value={chapterDraft.number} onChange={(event) => setChapterDraft({ ...chapterDraft, number: event.target.value })} required /></label><label>Slug chương<input value={chapterDraft.slug} onChange={(event) => setChapterDraft({ ...chapterDraft, slug: event.target.value })} pattern="[a-z0-9-]+" required /></label></div><label>Tiêu đề<input value={chapterDraft.title} onChange={(event) => setChapterDraft({ ...chapterDraft, title: event.target.value })} required /></label><label>Nội dung<textarea className="admin-content-input" value={chapterDraft.content} onChange={(event) => setChapterDraft({ ...chapterDraft, content: event.target.value })} placeholder="Dán nội dung chương tại đây…" required /></label><button className="button button-primary" type="submit" disabled={busy === "chapter" || !stories.length}>{busy === "chapter" ? "Đang xuất bản…" : "Tạo và xuất bản chương"}</button></form>
    <p className="form-message admin-form-message" role="status">{message}</p>
  </div>;
}
