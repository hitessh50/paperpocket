/** Central place for app routes (query params keep pages cacheable offline). */
export const routes = {
  home: "/",
  library: "/library",
  add: "/add",
  notes: "/notes",
  search: "/search",
  settings: "/settings",
  paper: (id: string) => `/paper?id=${encodeURIComponent(id)}`,
  read: (id: string, opts: { page?: number; hl?: string } = {}) => {
    const q = new URLSearchParams({ id });
    if (opts.page) q.set("page", String(opts.page));
    if (opts.hl) q.set("hl", opts.hl);
    return `/read?${q.toString()}`;
  },
  collection: (id: string) => `/library?collection=${encodeURIComponent(id)}`,
};
