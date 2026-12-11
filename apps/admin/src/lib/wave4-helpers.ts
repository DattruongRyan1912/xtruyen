export const IMPORT_MAX_BYTES = 10 * 1024 * 1024;
export const LOCAL_AUDIO_MAX_BYTES = 50 * 1024 * 1024;

export const IMPORT_ALLOWED_EXT = new Set([".txt", ".json", ".epub"]);
export const IMPORT_ALLOWED_MIME_BY_EXT: Record<string, ReadonlySet<string>> = {
  ".txt": new Set(["text/plain", "application/octet-stream"]),
  ".json": new Set(["application/json", "text/json", "text/plain", "application/octet-stream"]),
  ".epub": new Set([
    "application/epub+zip",
    "application/zip",
    "application/x-epub+zip",
    "application/octet-stream",
  ]),
};
export const IMPORT_ALLOWED_MIME_NO_EXT = new Set([
  "text/plain",
  "application/json",
  "text/json",
  "application/epub+zip",
]);

export const LOCAL_AUDIO_ALLOWED_EXT = new Set([".mp3", ".wav"]);
export const LOCAL_AUDIO_ALLOWED_MIME = new Set([
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/vnd.wave",
]);

export type FileValidationResult = {
  valid: boolean;
  error?: string;
};

export type FileLike = {
  name?: string;
  type?: string;
  size?: number;
};

export type ImportBatchLike = {
  status?: string | null;
  totalChapters?: number | null;
  readyCount?: number | null;
  conflictCount?: number | null;
  chapters?: ReadonlyArray<{ status?: string | null }> | null;
};

export type TranslationLike = {
  translatedTitle?: string | null;
  translatedContent?: string | null;
  status?: string | null;
};

export type ApiErrorLike = {
  status?: number;
  code?: string;
  message?: string;
  details?: Record<string, unknown>;
};

function extractExtension(filename?: string): string {
  if (!filename) return "";
  const trimmed = filename.trim().toLowerCase();
  const lastDot = trimmed.lastIndexOf(".");
  if (lastDot < 0) return "";
  return trimmed.slice(lastDot);
}

/**
 * Validate an import batch file (.txt, .json, .epub, 1 byte .. 10 MB).
 */
export function validateImportFile(file: FileLike | null | undefined): FileValidationResult {
  if (!file) {
    return { valid: false, error: "Vui lòng chọn tệp truyện cần nhập (.txt, .json, .epub)." };
  }
  if (typeof file.size !== "number" || file.size <= 0) {
    return { valid: false, error: "Tệp nhập liệu rỗng hoặc không hợp lệ." };
  }
  if (file.size > IMPORT_MAX_BYTES) {
    return { valid: false, error: "Tệp nhập liệu vượt quá giới hạn tối đa 10 MB." };
  }

  const mime = (file.type ?? "").trim().toLowerCase();
  const ext = extractExtension(file.name);

  if (ext && !IMPORT_ALLOWED_EXT.has(ext)) {
    return {
      valid: false,
      error: "Chỉ chấp nhận tệp định dạng .txt, .json hoặc .epub.",
    };
  }

  if (ext) {
    const allowedMimes = IMPORT_ALLOWED_MIME_BY_EXT[ext];
    if (mime && allowedMimes && !allowedMimes.has(mime)) {
      return {
        valid: false,
        error: `Định dạng MIME "${mime}" không khớp với phần mở rộng ${ext}.`,
      };
    }
    return { valid: true };
  }

  if (!mime || !IMPORT_ALLOWED_MIME_NO_EXT.has(mime)) {
    return {
      valid: false,
      error: "Không xác định được định dạng tệp hợp lệ (.txt, .json, .epub).",
    };
  }

  return { valid: true };
}

/**
 * Guard whether an import batch can be committed under the selected conflict mode.
 */
export function canCommitImportBatch(
  batch: ImportBatchLike | null | undefined,
  mode: string
): boolean {
  if (!batch) return false;
  if (batch.status === "committed" || batch.status === "failed" || batch.status === "canceled") {
    return false;
  }
  if (mode !== "fail_on_conflict" && mode !== "skip_conflicts") {
    return false;
  }

  const chapters = Array.isArray(batch.chapters) ? batch.chapters : [];
  const conflictCount =
    typeof batch.conflictCount === "number"
      ? batch.conflictCount
      : chapters.filter((item) => item?.status === "conflict").length;

  const readyCount =
    typeof batch.readyCount === "number"
      ? batch.readyCount
      : chapters.length > 0
        ? chapters.filter((item) => item?.status === "ready").length
        : typeof batch.totalChapters === "number"
          ? Math.max(0, batch.totalChapters - conflictCount)
          : 0;

  if (readyCount <= 0) {
    return false;
  }

  if (mode === "fail_on_conflict" && conflictCount > 0) {
    return false;
  }

  return true;
}

/**
 * Only super_admin and admin can approve non-empty translations in needs_review status.
 */
export function canApproveTranslation(
  role?: string | null,
  translation?: TranslationLike | null
): boolean {
  if (role !== "super_admin" && role !== "admin") {
    return false;
  }
  if (!translation || translation.status !== "needs_review") {
    return false;
  }
  return (
    typeof translation.translatedContent === "string" &&
    translation.translatedContent.trim().length > 0
  );
}

/**
 * Detect optimistic lock conflict errors (HTTP 409 / VERSION_CONFLICT).
 */
export function isTranslationVersionConflict(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const candidate = err as ApiErrorLike;
  return (
    candidate.status === 409 ||
    candidate.code === "VERSION_CONFLICT" ||
    candidate.code === "version_conflict"
  );
}

/**
 * Format a clear Vietnamese recovery notice when optimistic locking rejects a stale version.
 */
export function formatTranslationConflictError(err: unknown): string {
  if (isTranslationVersionConflict(err)) {
    const details = (err as ApiErrorLike).details;
    const rawVersion =
      details?.currentVersion ?? details?.latestVersion ?? details?.expectedVersion;
    const currentVersion =
      typeof rawVersion === "number" && Number.isFinite(rawVersion) ? rawVersion : null;

    if (currentVersion !== null) {
      return `Xung đột phiên bản (409 VERSION_CONFLICT): Bản dịch trên máy chủ đã được cập nhật lên v${currentVersion}. Vui lòng nhấn "Tải lại bản mới nhất" để đối chiếu trước khi lưu hoặc phê duyệt.`;
    }
    return 'Xung đột phiên bản (409 VERSION_CONFLICT): Dữ liệu bản dịch đã thay đổi bởi tác nhân khác. Vui lòng nhấn "Tải lại bản mới nhất" trước khi thao tác lại.';
  }

  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  if (err && typeof err === "object" && typeof (err as ApiErrorLike).message === "string") {
    const msg = ((err as ApiErrorLike).message ?? "").trim();
    if (msg) return msg;
  }
  return "Không thể xử lý bản dịch. Vui lòng thử lại.";
}

function hasTTSQueueRole(role?: string | null): boolean {
  return role === "super_admin" || role === "admin" || role === "editor";
}

/**
 * Allow retrying only failed or canceled TTS jobs by authorized staff roles.
 */
export function canRetryTTSJob(role?: string | null, status?: string | null): boolean {
  if (!hasTTSQueueRole(role)) return false;
  return status === "failed" || status === "canceled";
}

/**
 * Allow canceling only queued or running TTS jobs by authorized staff roles.
 */
export function canCancelTTSJob(role?: string | null, status?: string | null): boolean {
  if (!hasTTSQueueRole(role)) return false;
  return status === "queued" || status === "running";
}

/**
 * Validate a local TTS audio push file (MP3/WAV, 1 byte .. 50 MB).
 */
export function validateLocalAudioPushFile(file: FileLike | null | undefined): FileValidationResult {
  if (!file) {
    return { valid: false, error: "Vui lòng chọn tệp âm thanh MP3 hoặc WAV." };
  }
  if (typeof file.size !== "number" || file.size <= 0) {
    return { valid: false, error: "Tệp âm thanh rỗng hoặc không hợp lệ." };
  }
  if (file.size > LOCAL_AUDIO_MAX_BYTES) {
    return { valid: false, error: "Tệp âm thanh vượt quá giới hạn tối đa 50 MB." };
  }

  const mime = (file.type ?? "").trim().toLowerCase();
  const ext = extractExtension(file.name);

  if (ext && !LOCAL_AUDIO_ALLOWED_EXT.has(ext)) {
    return { valid: false, error: "Chỉ chấp nhận tệp âm thanh MP3 hoặc WAV." };
  }
  if (mime && !LOCAL_AUDIO_ALLOWED_MIME.has(mime)) {
    return { valid: false, error: "Định dạng MIME âm thanh không hợp lệ (chỉ hỗ trợ MP3/WAV)." };
  }
  if (!mime && !ext) {
    return { valid: false, error: "Không xác định được định dạng tệp âm thanh (MP3/WAV)." };
  }

  return { valid: true };
}

/**
 * Parse comma/whitespace/newline separated chapter slugs into a deduplicated list.
 */
export function parseChapterSlugsInput(raw?: string | null): string[] {
  if (typeof raw !== "string") return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const token of raw.split(/[\s,;]+/)) {
    const slug = token.trim();
    if (slug && !seen.has(slug)) {
      seen.add(slug);
      out.push(slug);
    }
  }
  return out;
}

export function buildLocalAudioStreamUrl(storySlug: string, chapterSlug: string): string {
  return `/v1/audio/${encodeURIComponent(storySlug)}/${encodeURIComponent(chapterSlug)}/stream`;
}

export function formatSha256Short(sha256?: string | null): string {
  if (!sha256) return "—";
  const trimmed = sha256.trim();
  if (trimmed.length <= 16) return trimmed;
  return `${trimmed.slice(0, 12)}…${trimmed.slice(-4)}`;
}
