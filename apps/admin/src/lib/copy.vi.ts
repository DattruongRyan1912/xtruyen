export const STUDIO_COPY = {
  brandName: "NovellaThai Studio",
  brandTagline: "Cổng quản trị xuất bản & kiểm duyệt",
  roleLabels: {
    super_admin: "Quản trị tối cao",
    admin: "Quản trị viên",
    editor: "Biên tập viên",
    moderator: "Kiểm duyệt viên",
    reader: "Độc giả",
  } as Record<string, string>,
  userStatusLabels: {
    active: "Đang hoạt động",
    banned: "Đã khoá",
  } as Record<string, string>,
  feedbackStatusLabels: {
    new: "Mới",
    open: "Mới",
    triaged: "Đã phân loại",
    in_progress: "Đang xử lý",
    fixed: "Đã xử lý",
    resolved: "Đã xử lý",
    closed: "Đã đóng",
    spam: "Spam",
  } as Record<string, string>,
  feedbackCategoryLabels: {
    bug: "Lỗi hệ thống",
    content: "Nội dung",
    suggestion: "Đề xuất",
    other: "Khác",
  } as Record<string, string>,
  feedbackReportTypeLabels: {
    content_error: "Lỗi nội dung",
    typo: "Lỗi chính tả",
    audio_error: "Lỗi âm thanh",
    dead_link: "Liên kết hỏng",
    other: "Khác",
  } as Record<string, string>,
  feedbackPriorityLabels: {
    low: "Thấp",
    normal: "Bình thường",
    high: "Cao",
    urgent: "Khẩn cấp",
  } as Record<string, string>,
  healthStatusLabels: {
    healthy: "Ổn định",
    degraded: "Suy giảm",
  } as Record<string, string>,
  cacheModeLabels: {
    redis: "Redis Cache",
    direct_db: "Truy vấn trực tiếp DB",
  } as Record<string, string>,
  statusLabels: {
    ongoing: "Đang ra",
    completed: "Hoàn thành",
    paused: "Tạm ngưng",
  } as Record<string, string>,
  visibilityLabels: {
    public: "Công khai",
    draft: "Bản nháp",
    hidden: "Đã ẩn",
    deleted: "Đã xoá",
    scheduled: "Hẹn giờ",
  } as Record<string, string>,
  taxonomyKindLabels: {
    genres: "Thể loại",
    authors: "Tác giả",
    tags: "Thẻ",
  } as Record<string, string>,
  audioSourceLabels: {
    tts: "Giọng đọc TTS",
    upload: "Tải lên",
  } as Record<string, string>,
  commentStatusLabels: {
    pending: "Chờ duyệt",
    approved: "Đã duyệt",
    rejected: "Từ chối",
    spam: "Spam",
    deleted: "Đã xoá",
  } as Record<string, string>,
  importStatusLabels: {
    previewed: "Chờ xác nhận",
    preview: "Chờ xác nhận",
    ready: "Sẵn sàng",
    conflict: "Xung đột",
    committed: "Đã nhập (Nháp)",
    partial: "Nhập một phần",
    imported: "Đã nhập",
    skipped: "Đã bỏ qua",
    failed: "Thất bại",
    canceled: "Đã huỷ",
  } as Record<string, string>,
  translationStatusLabels: {
    pending: "Chờ dịch",
    draft: "Bản nháp",
    needs_review: "Chờ duyệt",
    approved: "Đã phê duyệt",
  } as Record<string, string>,
  translatorSourceLabels: {
    manual: "Biên tập thủ công",
    agy_cli_local: "AGY CLI (Local)",
    agy_cli: "AGY CLI (Local)",
    local_sync: "Đồng bộ cục bộ",
  } as Record<string, string>,
  ttsJobStatusLabels: {
    queued: "Đang chờ",
    running: "Đang xử lý",
    ready: "Sẵn sàng",
    failed: "Thất bại",
    canceled: "Đã huỷ",
  } as Record<string, string>,
  ttsProviderLabels: {
    edge_tts: "Edge TTS",
    fpt_ai: "FPT AI",
    google_cloud_tts: "Google Cloud TTS",
    synthetic: "Synthetic (Local/CI)",
    local_push: "Local Push",
  } as Record<string, string>,
  errors: {
    unauthorized: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
    forbidden: "Tài khoản không có quyền thực hiện thao tác này.",
    network: "Không thể kết nối tới máy chủ API. Vui lòng thử lại.",
  },
} as const;

export function formatRoleLabel(role?: string | null): string {
  if (!role) return "Độc giả";
  return STUDIO_COPY.roleLabels[role] ?? role;
}
