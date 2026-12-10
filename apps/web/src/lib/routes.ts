const segment = (value: string) => encodeURIComponent(value);

export const routes = {
  home: () => "/",
  catalog: () => "/truyen/",
  audio: () => "/audio/",
  account: () => "/account/",
  history: () => "/history/",
  feedback: () => "/feedback/",
  demo: () => "/demo/",
  search: (query: string) => `/?s=${encodeURIComponent(query)}&post_type=wp-manga`,
  genre: (slug: string) => `/theloai/${segment(slug)}/`,
  tag: (slug: string) => `/tag/${segment(slug)}/`,
  story: (slug: string) => `/truyen/${segment(slug)}/`,
  chapter: (storySlug: string, chapterSlug: string) =>
    `/truyen/${segment(storySlug)}/${segment(chapterSlug)}/`,
};
