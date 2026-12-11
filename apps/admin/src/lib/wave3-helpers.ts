export type ValidationResult = {
  valid: boolean;
  error?: string;
};

export type DailyViewInput = {
  date?: string;
  views?: number | null;
  uniqueReaders?: number | null;
};

const SENSITIVE_KEY_PATTERN =
  /(password|passphrase|token|secret|api_?key|private_?key|authorization|cookie|credential|hash)/i;

/**
 * Validate ban reason: trimmed non-empty string up to 500 characters.
 */
export function validateBanReason(reason?: string | null): ValidationResult {
  if (typeof reason !== "string") {
    return { valid: false, error: "Vui lòng nhập lý do khoá tài khoản." };
  }
  const trimmed = reason.trim();
  if (!trimmed) {
    return { valid: false, error: "Vui lòng nhập lý do khoá tài khoản." };
  }
  if (trimmed.length > 500) {
    return { valid: false, error: "Lý do khoá không được vượt quá 500 ký tự." };
  }
  return { valid: true };
}

/**
 * Require a non-empty resolution note when closing or marking feedback as fixed.
 */
export function canSubmitFeedbackStatus(
  status?: string | null,
  resolutionNote?: string | null
): boolean {
  if (status === "fixed" || status === "closed") {
    return typeof resolutionNote === "string" && resolutionNote.trim().length > 0;
  }
  return true;
}

/**
 * Compute normalized 0..100 bar heights for daily analytics view counts.
 */
export function buildAnalyticsBarHeights(
  dailyViews?: ReadonlyArray<DailyViewInput> | null
): number[] {
  if (!Array.isArray(dailyViews) || dailyViews.length === 0) {
    return [];
  }
  const values = dailyViews.map((entry) => {
    const raw = entry?.views;
    return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : 0;
  });
  const maxViews = Math.max(...values);
  if (maxViews <= 0) {
    return values.map(() => 0);
  }
  return values.map((v) =>
    Math.min(100, Math.max(0, Number(((v / maxViews) * 100).toFixed(2))))
  );
}

export function redactSensitiveData(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    if (seen.has(value)) return "[CIRCULAR]";
    seen.add(value);
    return value.map((item) => redactSensitiveData(item, seen));
  }
  if (typeof value === "object") {
    if (seen.has(value)) return "[CIRCULAR]";
    seen.add(value);
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = "[REDACTED]";
      } else {
        out[key] = redactSensitiveData(val, seen);
      }
    }
    return out;
  }
  return value;
}

function formatAuditLeaf(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return "—";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function formatObjectEntries(obj: unknown): string[] {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return [];
  const entries = Object.entries(obj as Record<string, unknown>);
  if (entries.length === 0) return [];
  return entries.map(([key, val]) => {
    if (val && typeof val === "object" && !Array.isArray(val)) {
      const rec = val as Record<string, unknown>;
      if ("from" in rec && "to" in rec) {
        return `${key}: ${formatAuditLeaf(rec.from)} -> ${formatAuditLeaf(rec.to)}`;
      }
      if ("old" in rec && "new" in rec) {
        return `${key}: ${formatAuditLeaf(rec.old)} -> ${formatAuditLeaf(rec.new)}`;
      }
      if ("before" in rec && "after" in rec) {
        return `${key}: ${formatAuditLeaf(rec.before)} -> ${formatAuditLeaf(rec.after)}`;
      }
    }
    return `${key}: ${formatAuditLeaf(val)}`;
  });
}

/**
 * Redact sensitive keys recursively and produce a concise readable audit summary.
 */
export function formatAuditChangesSummary(
  changes?: Record<string, unknown> | null,
  metadata?: Record<string, unknown> | null
): string {
  const safeChanges = redactSensitiveData(changes);
  const safeMetadata = redactSensitiveData(metadata);

  const parts = [
    ...formatObjectEntries(safeChanges),
    ...formatObjectEntries(safeMetadata),
  ];

  if (parts.length === 0) {
    return "Không có chi tiết thay đổi";
  }
  return parts.join(" · ");
}

export function formatDateTimeVi(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDateShortVi(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
  });
}
