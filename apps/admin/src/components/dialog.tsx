"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { IconX } from "@/components/admin-icons";

export type AdminDialogProps = {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "primary" | "danger";
  showReasonInput?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  defaultReason?: string;
  reasonRequired?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void | Promise<void>;
};

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function AdminDialog({
  open,
  title,
  description,
  confirmLabel = "Xác nhận",
  cancelLabel = "Huỷ bỏ",
  tone = "primary",
  showReasonInput = false,
  reasonLabel = "Lý do thực hiện",
  reasonPlaceholder = "Nhập lý do...",
  defaultReason = "",
  reasonRequired = false,
  busy = false,
  onCancel,
  onConfirm,
}: AdminDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const reasonId = useId();

  const panelRef = useRef<HTMLDivElement>(null);
  const reasonInputRef = useRef<HTMLTextAreaElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [reason, setReason] = useState(defaultReason);
  const [validationError, setValidationError] = useState("");

  useEffect(() => {
    if (!open) return;
    setReason(defaultReason);
    setValidationError("");
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (showReasonInput && reasonInputRef.current) {
      reasonInputRef.current.focus();
      reasonInputRef.current.select();
    } else if (cancelBtnRef.current) {
      cancelBtnRef.current.focus();
    } else {
      const first = panelRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      first?.focus();
    }

    return () => {
      if (previousFocusRef.current && document.contains(previousFocusRef.current)) {
        previousFocusRef.current.focus();
      }
    };
  }, [open, defaultReason, showReasonInput]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!busy) {
          onCancel();
        }
        return;
      }

      if (event.key === "Tab" && panelRef.current) {
        const focusables = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        );
        if (focusables.length === 0) return;

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;

        if (event.shiftKey) {
          if (active === first || !panelRef.current.contains(active)) {
            event.preventDefault();
            last.focus();
          }
        } else if (active === last || !panelRef.current.contains(active)) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, busy, onCancel]);

  if (!open) return null;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const trimmed = reason.trim();
    if (showReasonInput && reasonRequired && !trimmed) {
      setValidationError("Vui lòng nhập lý do trước khi xác nhận.");
      reasonInputRef.current?.focus();
      return;
    }
    setValidationError("");
    await onConfirm(trimmed);
  };

  return (
    <div
      className="dialog-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onCancel();
        }
      }}
    >
      <div
        ref={panelRef}
        className="dialog-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
      >
        <div className="dialog-header">
          <div>
            <h2 id={titleId} className="dialog-title">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="dialog-description">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            className="dialog-close-btn"
            onClick={onCancel}
            disabled={busy}
            aria-label="Đóng hộp thoại"
          >
            <IconX size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="auth-form">
          {showReasonInput && (
            <div className="field">
              <label htmlFor={reasonId} className="field-label">
                {reasonLabel}
              </label>
              <textarea
                id={reasonId}
                ref={reasonInputRef}
                className="textarea"
                rows={3}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder={reasonPlaceholder}
                disabled={busy}
              />
              {validationError && (
                <p className="alert-banner alert-error" role="alert" style={{ margin: 0 }}>
                  {validationError}
                </p>
              )}
            </div>
          )}

          <div className="dialog-footer">
            <button
              ref={cancelBtnRef}
              type="button"
              className="btn btn-secondary"
              onClick={onCancel}
              disabled={busy}
            >
              {cancelLabel}
            </button>
            <button
              type="submit"
              className={`btn ${tone === "danger" ? "btn-danger" : "btn-primary"}`}
              disabled={busy}
            >
              {busy ? "Đang xử lý..." : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
