"use client";

import React, { useId, useRef, useState } from "react";
import { uploadAdminCover } from "@/lib/api";
import type { AdminCoverUpload } from "@/lib/types";
import { formatByteSize, isValidCoverUrl, validateCoverFile } from "@/lib/wave2-helpers";
import { useToast } from "@/components/toast-region";
import { IconUpload } from "@/components/admin-icons";

type CoverUploaderProps = {
  coverUrl: string;
  coverAlt: string;
  onCoverUrlChange: (value: string) => void;
  onCoverAltChange: (value: string) => void;
  disabled?: boolean;
};

export function CoverUploader({
  coverUrl,
  coverAlt,
  onCoverUrlChange,
  onCoverAltChange,
  disabled = false,
}: CoverUploaderProps) {
  const toast = useToast();
  const fileInputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploadMeta, setUploadMeta] = useState<AdminCoverUpload | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState(false);

  const trimmedUrl = coverUrl.trim();
  const urlValid = !trimmedUrl || isValidCoverUrl(trimmedUrl);
  const canShowPreview = Boolean(trimmedUrl) && isValidCoverUrl(trimmedUrl) && !previewError;

  const handleSelectedFile = async (file: File | undefined) => {
    if (!file || disabled || uploading) return;
    const validation = validateCoverFile(file);
    if (!validation.valid) {
      const msg = validation.error ?? "Tệp ảnh bìa không hợp lệ.";
      setFileError(msg);
      toast.error(msg);
      return;
    }

    try {
      setUploading(true);
      setFileError(null);
      const uploaded = await uploadAdminCover(file);
      setUploadMeta(uploaded);
      setPreviewError(false);
      onCoverUrlChange(uploaded.url);
      toast.success("Đã tải ảnh bìa lên máy chủ thành công.");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Tải ảnh bìa thất bại.";
      setFileError(msg);
      toast.error(msg);
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  return (
    <div className="field form-full">
      <span className="field-label">Ảnh bìa tác phẩm</span>

      <div className="cover-uploader">
        <div className="cover-preview-box">
          {canShowPreview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={trimmedUrl}
              alt={coverAlt.trim() || "Xem trước ảnh bìa"}
              onError={() => setPreviewError(true)}
            />
          ) : (
            <span>{trimmedUrl && !urlValid ? "URL ảnh không hợp lệ" : "Chưa có ảnh bìa"}</span>
          )}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", minWidth: 0 }}>
          <div
            className={`cover-dropzone ${dragging ? "is-dragging" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              if (!disabled && !uploading) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              const file = event.dataTransfer.files?.[0];
              void handleSelectedFile(file);
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: "0.85rem", color: "var(--text)" }}>
                Tải ảnh bìa từ máy tính (JPEG, PNG, WebP ≤ 5 MB)
              </div>
              <div className="field-hint">
                Kéo thả ảnh vào khung này hoặc bấm chọn tệp để lưu trực tiếp trên Studio.
              </div>
            </div>

            <div>
              <input
                ref={fileInputRef}
                id={fileInputId}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={disabled || uploading}
                aria-label="Chọn tệp ảnh bìa từ máy tính"
                style={{
                  position: "absolute",
                  width: "1px",
                  height: "1px",
                  overflow: "hidden",
                  clip: "rect(0, 0, 0, 0)",
                  whiteSpace: "nowrap",
                  border: 0,
                }}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  void handleSelectedFile(file);
                }}
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={disabled || uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                <IconUpload size={15} />
                <span>{uploading ? "Đang tải lên..." : "Chọn ảnh bìa"}</span>
              </button>
            </div>
          </div>

          {fileError && (
            <div className="alert-banner alert-error" role="alert" style={{ padding: "0.55rem 0.75rem" }}>
              {fileError}
            </div>
          )}

          {uploadMeta && (
            <div className="field-hint tabular-nums">
              Đã tải lên: {uploadMeta.width}×{uploadMeta.height}px · {formatByteSize(uploadMeta.byteSize)} (
              {uploadMeta.mimeType})
            </div>
          )}

          <div className="form-grid">
            <div className="field">
              <label htmlFor="coverUrl" className="field-label">
                Đường dẫn ảnh bìa (URL hoặc /v1/media/covers/...)
              </label>
              <input
                id="coverUrl"
                type="text"
                className="input mono"
                disabled={disabled}
                value={coverUrl}
                onChange={(event) => {
                  setPreviewError(false);
                  onCoverUrlChange(event.target.value);
                }}
                placeholder="/v1/media/covers/... hoặc https://example.com/cover.jpg"
              />
              {!urlValid && (
                <p className="field-hint" role="alert" style={{ color: "var(--danger-text)" }}>
                  URL ảnh bìa phải là đường dẫn /v1/media/covers/... hoặc http(s):// hợp lệ.
                </p>
              )}
            </div>

            <div className="field">
              <label htmlFor="coverAlt" className="field-label">
                Mô tả ảnh bìa (Alt text)
              </label>
              <input
                id="coverAlt"
                type="text"
                className="input"
                disabled={disabled}
                value={coverAlt}
                onChange={(event) => onCoverAltChange(event.target.value)}
                placeholder="Mô tả ngắn cho ảnh bìa tác phẩm..."
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
