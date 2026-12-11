export const STUDIO_COPY = {
  brandName: "NovellaThai Studio",
  brandTagline: "Cổng quản trị xuất bản & kiểm duyệt",
  roleLabels: {
    super_admin: "Quản trị tối cao",
    admin: "Quản trị viên",
    editor: "Biên tập viên",
    moderator: "Kiểm duyệt viên",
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
