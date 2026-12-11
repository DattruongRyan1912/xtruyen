import type { Metadata, MetadataRoute } from "next";
import type { StoryDetail, StoryPage, StorySummary, Taxonomy } from "./types";

export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:6300").replace(/\/+$/, "");
export const SITE_NAME = "NovellaThai";
export const SITE_LOCALE = "th_TH";
export const SITE_LANG = "th-TH";
export const SITE_IN_LANGUAGE = "th-TH";

export function absoluteUrl(path: string, base: string = SITE_URL): string {
  const normalizedBase = base.replace(/\/+$/, "");
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${normalizedBase}${normalizedPath}`;
}

export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function buildWebsiteJsonLd(base: string = SITE_URL) {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url: `${base.replace(/\/+$/, "")}/`,
    inLanguage: SITE_IN_LANGUAGE,
    potentialAction: {
      "@type": "SearchAction",
      target: `${base.replace(/\/+$/, "")}/?s={search_term_string}&post_type=wp-manga`,
      "query-input": "required name=search_term_string",
    },
  };
}

export function buildBookJsonLd(
  story: {
    slug: string;
    title: string;
    description: string;
    coverUrl?: string;
    author?: { name?: string };
    genres?: Array<{ name: string }>;
    updatedAt?: string;
    rating?: number;
    ratingCount?: number;
  },
  base: string = SITE_URL
) {
  const url = absoluteUrl(`/truyen/${encodeURIComponent(story.slug)}/`, base);
  const coverUrl = story.coverUrl?.trim();
  const hasRating =
    typeof story.rating === "number" &&
    Number.isFinite(story.rating) &&
    story.rating > 0 &&
    story.ratingCount !== 0;

  return {
    "@context": "https://schema.org",
    "@type": "Book",
    name: story.title,
    description: story.description,
    url,
    ...(coverUrl ? { image: absoluteUrl(coverUrl, base) } : {}),
    author: {
      "@type": "Person",
      name: story.author?.name || "ไม่ระบุผู้แต่ง",
    },
    genre: (story.genres ?? []).map((genre) => genre.name),
    inLanguage: SITE_IN_LANGUAGE,
    ...(hasRating
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: Number((story.rating as number).toFixed(1)),
            bestRating: 5,
            worstRating: 1,
            ratingCount:
              typeof story.ratingCount === "number" && story.ratingCount > 0 ? story.ratingCount : 1,
          },
        }
      : {}),
    ...(story.updatedAt ? { dateModified: story.updatedAt } : {}),
  };
}

export function buildChapterJsonLd(
  story: { slug: string; title: string },
  chapter: { slug: string; number: number; wordCount?: number; publishedAt?: string },
  chapterTitle: string,
  base: string = SITE_URL
) {
  const storyUrl = absoluteUrl(`/truyen/${encodeURIComponent(story.slug)}/`, base);
  const chapterUrl = absoluteUrl(
    `/truyen/${encodeURIComponent(story.slug)}/${encodeURIComponent(chapter.slug)}/`,
    base
  );
  return {
    "@context": "https://schema.org",
    "@type": "Chapter",
    name: chapterTitle,
    headline: chapterTitle,
    position: chapter.number,
    url: chapterUrl,
    isPartOf: {
      "@type": "Book",
      name: story.title,
      url: storyUrl,
    },
    inLanguage: SITE_IN_LANGUAGE,
    ...(typeof chapter.wordCount === "number" && chapter.wordCount > 0
      ? { wordCount: chapter.wordCount }
      : {}),
    ...(chapter.publishedAt ? { datePublished: chapter.publishedAt } : {}),
  };
}

export type BreadcrumbItem = {
  name: string;
  url: string;
};

export function buildBreadcrumbJsonLd(items: BreadcrumbItem[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

export function buildCollectionPageJsonLd(
  {
    name,
    description,
    path,
    items,
  }: {
    name: string;
    description: string;
    path: string;
    items: Array<{ name: string; url: string }>;
  },
  base: string = SITE_URL
) {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name,
    description,
    url: absoluteUrl(path, base),
    inLanguage: SITE_IN_LANGUAGE,
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: items.length,
      itemListElement: items.map((item, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: item.name,
        url: absoluteUrl(item.url, base),
      })),
    },
  };
}

export function buildWebPageJsonLd(
  {
    name,
    description,
    path,
  }: {
    name: string;
    description: string;
    path: string;
  },
  base: string = SITE_URL
) {
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name,
    description,
    url: absoluteUrl(path, base),
    inLanguage: SITE_IN_LANGUAGE,
    isPartOf: {
      "@type": "WebSite",
      name: SITE_NAME,
      url: `${base.replace(/\/+$/, "")}/`,
    },
  };
}

export function buildPageMetadata({
  title,
  description,
  path,
  type = "website",
  noIndex = false,
  robots,
  image,
  absoluteTitle = false,
}: {
  title: string;
  description: string;
  path: string;
  type?: "website" | "book" | "article";
  noIndex?: boolean;
  robots?: Metadata["robots"];
  image?: string;
  absoluteTitle?: boolean;
}): Metadata {
  const canonical = path.startsWith("/") ? path : `/${path}`;
  const resolvedImage = image?.trim() ? absoluteUrl(image.trim()) : undefined;
  const resolvedRobots = robots ?? (noIndex ? { index: false, follow: false } : undefined);

  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    alternates: { canonical },
    openGraph: {
      type,
      locale: SITE_LOCALE,
      siteName: SITE_NAME,
      title,
      description,
      url: canonical,
      ...(resolvedImage ? { images: [{ url: resolvedImage }] } : {}),
    },
    twitter: {
      card: resolvedImage ? "summary_large_image" : "summary",
      title,
      description,
      ...(resolvedImage ? { images: [resolvedImage] } : {}),
    },
    ...(resolvedRobots ? { robots: resolvedRobots } : {}),
  };
}

export type SitemapBuilderOptions = {
  base?: string;
  fetchStoriesPage: (page: number) => Promise<StoryPage>;
  fetchStoryDetail?: (slug: string) => Promise<StoryDetail | null>;
  fetchGenres?: () => Promise<Taxonomy[]>;
  onError?: (error: Error, context: string) => void;
};

export async function buildSitemapEntries({
  base = SITE_URL,
  fetchStoriesPage,
  fetchStoryDetail,
  fetchGenres,
  onError,
}: SitemapBuilderOptions): Promise<MetadataRoute.Sitemap> {
  const normalizedBase = base.replace(/\/+$/, "");
  const report = (err: unknown, context: string) => {
    const error = err instanceof Error ? err : new Error(String(err));
    if (onError) onError(error, context);
    else console.warn(`[sitemap] ${context}:`, error.message);
  };

  const entries: MetadataRoute.Sitemap = [
    { url: `${normalizedBase}/`, changeFrequency: "daily", priority: 1 },
    { url: `${normalizedBase}/truyen/`, changeFrequency: "daily", priority: 0.9 },
    { url: `${normalizedBase}/audio/`, changeFrequency: "daily", priority: 0.7 },
    { url: `${normalizedBase}/feedback/`, changeFrequency: "monthly", priority: 0.4 },
  ];

  const seenUrls = new Set(entries.map((e) => e.url));
  const pushUnique = (entry: MetadataRoute.Sitemap[number]) => {
    if (seenUrls.has(entry.url)) return;
    seenUrls.add(entry.url);
    entries.push(entry);
  };

  if (fetchGenres) {
    try {
      const genres = await fetchGenres();
      for (const genre of genres) {
        if (!genre?.slug) continue;
        pushUnique({
          url: `${normalizedBase}/theloai/${encodeURIComponent(genre.slug)}/`,
          changeFrequency: "weekly",
          priority: 0.7,
        });
      }
    } catch (error) {
      report(error, "genres");
      throw error;
    }
  }

  const collectedStories: StorySummary[] = [];
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages) {
    try {
      const result = await fetchStoriesPage(page);
      const items = Array.isArray(result.items) ? result.items : [];
      for (const story of items) {
        if (!story?.slug) continue;
        collectedStories.push(story);
        pushUnique({
          url: `${normalizedBase}/truyen/${encodeURIComponent(story.slug)}/`,
          lastModified: story.updatedAt,
          changeFrequency: "weekly",
          priority: 0.7,
        });
      }
      const nextTotalPages = Number(result.pagination?.totalPages ?? 1);
      if (!Number.isFinite(nextTotalPages) || nextTotalPages < page || items.length === 0) {
        break;
      }
      totalPages = nextTotalPages;
      page += 1;
    } catch (error) {
      report(error, `stories-page-${page}`);
      throw error;
    }
  }

  if (fetchStoryDetail && collectedStories.length > 0) {
    const batchSize = 5;
    for (let i = 0; i < collectedStories.length; i += batchSize) {
      const batch = collectedStories.slice(i, i + batchSize);
      await Promise.all(
        batch.map(async (story) => {
          try {
            const detail = await fetchStoryDetail(story.slug);
            for (const chapter of detail?.chapters ?? []) {
              if (!chapter?.slug) continue;
              pushUnique({
                url: `${normalizedBase}/truyen/${encodeURIComponent(story.slug)}/${encodeURIComponent(chapter.slug)}/`,
                lastModified: chapter.publishedAt || story.updatedAt,
                changeFrequency: "monthly",
                priority: 0.6,
              });
            }
          } catch (error) {
            report(error, `story-detail-${story.slug}`);
            throw error;
          }
        })
      );
    }
  }

  return entries;
}
