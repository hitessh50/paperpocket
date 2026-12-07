/**
 * Citations built only from the metadata you have; missing fields are left
 * out rather than guessed.
 */
export interface CiteInput {
  title: string;
  authors: string[];
  publication: string | null;
  publication_date: string | null;
  doi: string | null;
  arxiv_id: string | null;
  source_url: string | null;
}

/** "Ashish Vaswani" → { last: "Vaswani", given: ["Ashish"] }; "Vaswani, Ashish" works too. */
export function splitName(name: string): { last: string; given: string[] } {
  const n = name.trim().replace(/\s+/g, " ");
  if (n.includes(",")) {
    const [last, rest] = n.split(",", 2);
    return { last: last.trim(), given: rest.trim().split(" ").filter(Boolean) };
  }
  const parts = n.split(" ");
  // Keep lowercase particles with the surname: "Ludwig van Beethoven" → "van Beethoven".
  let i = parts.length - 1;
  while (i > 1 && /^(van|von|der|de|da|di|del|la|le|du|bin|al)$/i.test(parts[i - 1])) i--;
  return { last: parts.slice(i).join(" "), given: parts.slice(0, i) };
}

const initials = (given: string[]) =>
  given
    .map((g) =>
      g
        .split("-")
        .map((p) => (p ? `${p[0].toUpperCase()}.` : ""))
        .join("-"),
    )
    .join(" ");

function apaAuthor(name: string) {
  const { last, given } = splitName(name);
  return given.length ? `${last}, ${initials(given)}` : last;
}

const yearOf = (d: string | null) => d?.match(/^\d{4}/)?.[0] ?? null;

function link(p: CiteInput) {
  if (p.doi) return `https://doi.org/${p.doi}`;
  if (p.arxiv_id) return `https://arxiv.org/abs/${p.arxiv_id}`;
  return p.source_url;
}

export function apa(p: CiteInput): string {
  const a = p.authors.filter(Boolean).map(apaAuthor);
  let authors = "";
  if (a.length === 1) authors = a[0];
  else if (a.length === 2) authors = `${a[0]}, & ${a[1]}`;
  else if (a.length > 2 && a.length <= 20) authors = `${a.slice(0, -1).join(", ")}, & ${a[a.length - 1]}`;
  else if (a.length > 20) authors = `${a.slice(0, 19).join(", ")}, … ${a[a.length - 1]}`;
  const year = yearOf(p.publication_date);
  const title = p.title.trim().replace(/[.?!]$/, "");
  const venue = p.publication ?? (p.arxiv_id ? "arXiv" : null);
  const when = `(${year ?? "n.d."}).`;
  // APA puts the title first when there are no authors.
  const head = authors ? [`${authors}${authors.endsWith(".") ? "" : "."}`, when, `${title}.`] : [`${title}.`, when];
  const parts = [...head, venue ? `${venue}.` : null, link(p)].filter(Boolean);
  return parts.join(" ");
}

const bibEscape = (s: string) => s.replace(/([&%$#_])/g, "\\$1");

export function bibtexKey(p: CiteInput): string {
  const last = p.authors[0] ? splitName(p.authors[0]).last : "anon";
  const word = p.title.toLowerCase().match(/[a-z0-9]{4,}/)?.[0] ?? "paper";
  const ascii = (s: string) => s.normalize("NFKD").replace(/[^A-Za-z0-9]/g, "").toLowerCase();
  return `${ascii(last) || "anon"}${yearOf(p.publication_date) ?? ""}${word}`;
}

export function bibtex(p: CiteInput): string {
  const isArxivOnly = !!p.arxiv_id && !p.publication;
  const type = isArxivOnly ? "misc" : p.publication ? "article" : "misc";
  const fields: [string, string | null][] = [
    ["title", `{${bibEscape(p.title.trim())}}`],
    ["author", p.authors.length ? bibEscape(p.authors.map((n) => {
      const { last, given } = splitName(n);
      return given.length ? `${last}, ${given.join(" ")}` : last;
    }).join(" and ")) : null],
    ["journal", type === "article" ? bibEscape(p.publication!) : null],
    ["year", yearOf(p.publication_date)],
    ["doi", p.doi],
    ["eprint", isArxivOnly ? p.arxiv_id : null],
    ["archivePrefix", isArxivOnly ? "arXiv" : null],
    ["url", link(p)],
  ];
  const body = fields
    .filter(([, v]) => v)
    .map(([k, v]) => `  ${k} = {${v}}`)
    .join(",\n");
  return `@${type}{${bibtexKey(p)},\n${body}\n}`;
}
