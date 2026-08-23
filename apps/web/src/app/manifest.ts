import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return { name: "XTruyen", short_name: "XTruyen", description: "Nền tảng đọc truyện synthetic.", start_url: "/", display: "standalone", background_color: "#f4f4f4", theme_color: "#2f58a4", lang: "vi", icons: [] };
}
