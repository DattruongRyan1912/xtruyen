import type { MetadataRoute } from "next";
import { getStories } from "@/lib/api";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const urls: MetadataRoute.Sitemap = [
    { url: `${base}/`, changeFrequency: "daily", priority: 1 },
    { url: `${base}/truyen/`, changeFrequency: "daily", priority: 0.9 },
    { url: `${base}/audio/`, changeFrequency: "daily", priority: 0.7 },
  ];
  try {
    const stories = await getStories("?pageSize=50");
    for (const story of stories.items) urls.push({ url: `${base}/truyen/${story.slug}/`, lastModified: story.updatedAt, changeFrequency: "weekly", priority: 0.7 });
  } catch { /* A sitemap can still expose stable shell routes while the API is unavailable. */ }
  return urls;
}
