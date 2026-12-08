/**
 * The vault index: resolves [[links]] between notes and papers, and derives
 * backlinks, tags and the graph. Pure (unit-tested); rebuilt from the local
 * database whenever notes or papers change.
 */
import { contextAround, parseLinks, parseTags, titleKey } from "./links";

export type NodeKind = "note" | "paper" | "tag" | "missing";

export interface Target {
  kind: "note" | "paper";
  id: string;
  title: string;
}

export interface NoteLike {
  id: string;
  title: string;
  content: string;
  deleted_at: string | null;
}
export interface PaperLike {
  id: string;
  title: string;
  deleted_at: string | null;
}

export interface Backlink {
  noteId: string;
  /** Context lines, one per link from that note. */
  contexts: string[];
}

export interface GraphNode {
  id: string;
  kind: NodeKind;
  label: string;
  /** Number of connections (drives node size). */
  degree: number;
}
export interface GraphEdge {
  source: string;
  target: string;
}

export interface VaultIndex {
  resolve(title: string): Target | null;
  /** Notes that link to a note or paper id. */
  backlinks(id: string): Backlink[];
  /** Resolved outgoing targets of a note (deduplicated). */
  outgoing(noteId: string): Target[];
  /** Unresolved link titles in a note. */
  missing(noteId: string): string[];
  /** Tag → ids of notes carrying it, sorted by most used. */
  tags: [string, string[]][];
  tagsOf(noteId: string): string[];
  graph(opts?: { papers?: boolean; tags?: boolean; orphans?: boolean; focus?: string | null; depth?: number }): {
    nodes: GraphNode[];
    edges: GraphEdge[];
  };
}

export function buildVaultIndex(notes: NoteLike[], papers: PaperLike[]): VaultIndex {
  const liveNotes = notes.filter((n) => !n.deleted_at);
  const livePapers = papers.filter((p) => !p.deleted_at);
  // Notes win over papers when titles collide (like a note named after a paper).
  const byKey = new Map<string, Target>();
  for (const p of livePapers) byKey.set(titleKey(p.title), { kind: "paper", id: p.id, title: p.title });
  for (const n of liveNotes) byKey.set(titleKey(n.title), { kind: "note", id: n.id, title: n.title });
  const resolve = (title: string) => byKey.get(titleKey(title)) ?? null;

  const out = new Map<string, Target[]>();
  const miss = new Map<string, string[]>();
  const back = new Map<string, Map<string, string[]>>();
  const noteTags = new Map<string, string[]>();
  const tagNotes = new Map<string, string[]>();

  for (const n of liveNotes) {
    const seen = new Set<string>();
    const targets: Target[] = [];
    const missing: string[] = [];
    for (const l of parseLinks(n.content)) {
      const t = resolve(l.target);
      if (!t) {
        if (!missing.some((m) => titleKey(m) === titleKey(l.target))) missing.push(l.target);
        continue;
      }
      if (t.id === n.id) continue; // self links don't count
      if (!seen.has(t.id)) {
        seen.add(t.id);
        targets.push(t);
      }
      const from = back.get(t.id) ?? new Map<string, string[]>();
      const ctx = from.get(n.id) ?? [];
      ctx.push(contextAround(n.content, l.index));
      from.set(n.id, ctx);
      back.set(t.id, from);
    }
    out.set(n.id, targets);
    miss.set(n.id, missing);
    const tags = parseTags(n.content);
    noteTags.set(n.id, tags);
    for (const t of tags) tagNotes.set(t, [...(tagNotes.get(t) ?? []), n.id]);
  }

  const tags = [...tagNotes.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));

  function graph(opts: { papers?: boolean; tags?: boolean; orphans?: boolean; focus?: string | null; depth?: number } = {}) {
    const { papers: withPapers = true, tags: withTags = false, orphans = true, focus = null, depth = 1 } = opts;
    const nodes = new Map<string, GraphNode>();
    const edges: GraphEdge[] = [];
    const edgeKeys = new Set<string>();
    const add = (id: string, kind: NodeKind, label: string) => {
      if (!nodes.has(id)) nodes.set(id, { id, kind, label, degree: 0 });
    };
    const link = (a: string, b: string) => {
      const k = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (a === b || edgeKeys.has(k)) return;
      edgeKeys.add(k);
      edges.push({ source: a, target: b });
    };
    for (const n of liveNotes) add(n.id, "note", n.title);
    for (const n of liveNotes) {
      for (const t of out.get(n.id) ?? []) {
        if (t.kind === "paper" && !withPapers) continue;
        add(t.id, t.kind, t.title);
        link(n.id, t.id);
      }
      for (const m of miss.get(n.id) ?? []) {
        const id = `missing:${titleKey(m)}`;
        add(id, "missing", m);
        link(n.id, id);
      }
      if (withTags) {
        for (const t of noteTags.get(n.id) ?? []) {
          add(`tag:${t}`, "tag", `#${t}`);
          link(n.id, `tag:${t}`);
        }
      }
    }
    if (withPapers && orphans) for (const p of livePapers) add(p.id, "paper", p.title);
    for (const e of edges) {
      nodes.get(e.source)!.degree++;
      nodes.get(e.target)!.degree++;
    }

    let keep: Set<string> | null = null;
    if (focus && nodes.has(focus)) {
      keep = new Set([focus]);
      let frontier = [focus];
      for (let d = 0; d < depth; d++) {
        const next: string[] = [];
        for (const e of edges) {
          for (const [a, b] of [[e.source, e.target], [e.target, e.source]]) {
            if (frontier.includes(a) && !keep.has(b)) {
              keep.add(b);
              next.push(b);
            }
          }
        }
        frontier = next;
      }
    } else if (!orphans) {
      keep = new Set(edges.flatMap((e) => [e.source, e.target]));
    }
    const ns = [...nodes.values()].filter((n) => !keep || keep.has(n.id));
    const es = edges.filter((e) => !keep || (keep.has(e.source) && keep.has(e.target)));
    return { nodes: ns, edges: es };
  }

  return {
    resolve,
    backlinks: (id) =>
      [...(back.get(id)?.entries() ?? [])].map(([noteId, contexts]) => ({ noteId, contexts })),
    outgoing: (id) => out.get(id) ?? [],
    missing: (id) => miss.get(id) ?? [],
    tags,
    tagsOf: (id) => noteTags.get(id) ?? [],
    graph,
  };
}
