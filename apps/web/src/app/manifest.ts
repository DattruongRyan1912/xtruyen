import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return { name: "XTruyen", short_name: "XTruyen", description: "Nền tảng đọc truyện chữ và audio.", start_url: "/", display: "standalone", background_color: "#f7f6f2", theme_color: "#8e2f38", lang: "vi", icons: [] };
}
