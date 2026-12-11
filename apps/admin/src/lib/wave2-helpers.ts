export const COVER_MAX_BYTES = 5 * 1024 * 1024;
export const AUDIO_MAX_BYTES = 50 * 1024 * 1024;

export const COVER_ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
export const COVER_ALLOWED_EXT = new Set([".jpg", ".jpeg", ".png", ".webp"]);

export const AUDIO_ALLOWED_MIME = new Set([
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/vnd.wave",
]);
export const AUDIO_ALLOWED_EXT = new Set([".mp3", ".wav"]);

export type FileValidationResult = {
  valid: boolean;
  error?: string;
};

export type FileLike = {
  name?: string;
  type?: string;
  size?: number;
};

function extractExtension(filename?: string): string {
  if (!filename) return "";
  const trimmed = filename.trim().toLowerCase();
  const lastDot = trimmed.lastIndexOf(".");
  if (lastDot < 0) return "";
  return trimmed.slice(lastDot);
}

/**
 * Validate a cover image file (JPEG/PNG/WebP, 1 byte .. 5 MB).
 */
export function validateCoverFile(file: FileLike | null | undefined): FileValidationResult {
  if (!file) {
    return { valid: false, error: "Vui lòng chọn tệp ảnh bìa." };
  }
  if (typeof file.size !== "number" || file.size <= 0) {
    return { valid: false, error: "Tệp ảnh bìa rỗng hoặc không hợp lệ." };
  }
  if (file.size > COVER_MAX_BYTES) {
    return { valid: false, error: "Ảnh bìa vượt quá dung lượng tối đa 5 MB." };
  }

  const mime = (file.type ?? "").trim().toLowerCase();
  const ext = extractExtension(file.name);

  if (ext && !COVER_ALLOWED_EXT.has(ext)) {
    return {
      valid: false,
      error: "Chỉ chấp nhận ảnh bìa định dạng JPEG, PNG hoặc WebP.",
    };
  }

  if (mime && !COVER_ALLOWED_MIME.has(mime)) {
    return {
      valid: false,
      error: "Định dạng MIME không hợp lệ (chỉ hỗ trợ image/jpeg, image/png, image/webp).",
    };
  }

  if (!mime && !ext) {
    return {
      valid: false,
      error: "Không xác định được định dạng ảnh bìa (JPEG/PNG/WebP).",
    };
  }

  return { valid: true };
}

/**
 * Validate a cover URL: accepts local `/v1/media/covers/<file>` or `http(s)://...`.
 */
export function isValidCoverUrl(url?: string | null): boolean {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (/[\u0000-\u001f\u007f\s\\]/.test(trimmed)) return false;

  if (trimmed.startsWith("/")) {
    if (trimmed.startsWith("//") || trimmed.includes("..")) return false;
    return /^\/v1\/media\/covers\/[a-zA-Z0-9._-]+$/.test(trimmed);
  }

  try {
    const parsed = new URL(trimmed);
    return (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      Boolean(parsed.hostname)
    );
  } catch {
    return false;
  }
}

/**
 * Validate an audio file (MP3/WAV, 1 byte .. 50 MB).
 */
export function validateAudioFile(file: FileLike | null | undefined): FileValidationResult {
  if (!file) {
    return { valid: false, error: "Vui lòng chọn tệp âm thanh." };
  }
  if (typeof file.size !== "number" || file.size <= 0) {
    return { valid: false, error: "Tệp âm thanh rỗng hoặc không hợp lệ." };
  }
  if (file.size > AUDIO_MAX_BYTES) {
    return { valid: false, error: "Tệp âm thanh vượt quá dung lượng tối đa 50 MB." };
  }

  const mime = (file.type ?? "").trim().toLowerCase();
  const ext = extractExtension(file.name);

  if (ext && !AUDIO_ALLOWED_EXT.has(ext)) {
    return { valid: false, error: "Chỉ chấp nhận tệp âm thanh MP3 hoặc WAV." };
  }

  if (mime && !AUDIO_ALLOWED_MIME.has(mime)) {
    return { valid: false, error: "Định dạng MIME âm thanh không hợp lệ (chỉ hỗ trợ MP3/WAV)." };
  }

  if (!mime && !ext) {
    return { valid: false, error: "Không xác định được định dạng âm thanh (MP3/WAV)." };
  }

  return { valid: true };
}

/**
 * Convert a `<input type="datetime-local">` value to RFC3339 UTC ISO string (`...Z`).
 */
export function toUtcIsoFromLocalInput(val?: string | null): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

/**
 * Convert a UTC ISO timestamp to local `YYYY-MM-DDTHH:mm` for `<input type="datetime-local">`.
 */
export function fromUtcIsoToLocalInput(val?: string | null): string {
  if (typeof val !== "string" || !val.trim()) return "";
  const parsed = new Date(val);
  if (Number.isNaN(parsed.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}T${pad(
    parsed.getHours()
  )}:${pad(parsed.getMinutes())}`;
}

/**
 * Verify that an ISO timestamp represents a moment strictly in the future.
 */
export function isFutureSchedule(iso?: string | null, nowMs = Date.now()): boolean {
  if (typeof iso !== "string" || !iso.trim()) return false;
  const ts = Date.parse(iso);
  return !Number.isNaN(ts) && ts > nowMs;
}

/**
 * Format an ISO timestamp concisely as `DD/MM HH:mm` in local time for chapter schedule badges.
 */
export function formatScheduledShort(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function slugifyVietnamese(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}

export function formatDuration(seconds?: number | null): string {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) {
    return "00:00";
  }
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatByteSize(bytes?: number | null): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
