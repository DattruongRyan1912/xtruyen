import type { MetadataRoute } from "next";
import { getGenres, getStories, getStory } from "@/lib/api";
import { buildSitemapEntries, SITE_URL } from "@/lib/seo";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return buildSitemapEntries({
    base: SITE_URL,
    fetchStoriesPage: (page) => getStories(`?page=${page}&pageSize=50`),
    fetchStoryDetail: getStory,
    fetchGenres: getGenres,
  });
}
