"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Bold, Brackets, Hash, Heading2, Italic, List, ListChecks, Quote } from "lucide-react";
import { openLinkQuery, titleKey } from "@/lib/vault/links";
import type { Paper, VaultNote } from "@/lib/types";
import { cn } from "@/components/ui/cn";

const TOOLS = [
  { label: "Link", icon: Brackets },
  { label: "Heading", icon: Heading2 },
  { label: "Bold", icon: Bold },
  { label: "Italic", icon: Italic },
  { label: "List", icon: List },
  { label: "Task", icon: ListChecks },
  { label: "Quote", icon: Quote },
  { label: "Tag", icon: Hash },
] as const;
type ToolName = (typeof TOOLS)[number]["label"];

interface Suggestion {
  title: string;
  kind: "note" | "paper" | "new";
}

/**
 * Markdown source editor (Obsidian's "source mode"): a plain, fast textarea with
 * a formatting bar and [[link]] suggestions as you type.
 */
export function MarkdownEditor({
  value,
  onChange,
  notes,
  papers,
  selfId,
}: {
  value: string;
  onChange: (v: string) => void;
  notes: VaultNote[];
  papers: Paper[];
  selfId: string;
}) {
  const ta = useRef<HTMLTextAreaElement>(null);
  const [query, setQuery] = useState<string | null>(null);

  // Grow with the content so the page (not the textarea) scrolls.
  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(el.scrollHeight, 320)}px`;
  }, [value]);

  useEffect(() => {
    // Start at the end of the note, ready to write.
    const el = ta.current;
    if (el && !value) el.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateQuery = () => {
    const el = ta.current;
    if (!el || el.selectionStart !== el.selectionEnd) return setQuery(null);
    setQuery(openLinkQuery(el.value.slice(0, el.selectionStart)));
  };

  const suggestions = useMemo<Suggestion[]>(() => {
    if (query === null) return [];
    const q = titleKey(query);
    const pool: Suggestion[] = [
      ...notes.filter((n) => n.id !== selfId).map((n) => ({ title: n.title, kind: "note" as const })),
      ...papers.map((p) => ({ title: p.title, kind: "paper" as const })),
    ];
    const score = (t: string) => {
      const k = titleKey(t);
      if (!q) return 1;
      if (k.startsWith(q)) return 0;
      if (k.includes(q)) return 1;
      return q.split(" ").every((w) => k.includes(w)) ? 2 : 9;
    };
    const list = pool
      .map((s) => ({ s, r: score(s.title) }))
      .filter((x) => x.r < 9)
      .sort((a, b) => a.r - b.r || a.s.title.length - b.s.title.length)
      .slice(0, 7)
      .map((x) => x.s);
    if (query.trim() && !pool.some((s) => titleKey(s.title) === q)) list.push({ title: query.trim(), kind: "new" });
    return list;
  }, [query, notes, papers, selfId]);

  /** Replace the selection (or insert at the caret), then place the caret. */
  const edit = (fn: (sel: string, before: string, after: string) => { text: string; caret: number; from?: number }) => {
    const el = ta.current;
    if (!el) return;
    const { selectionStart: s, selectionEnd: e, value: v } = el;
    const r = fn(v.slice(s, e), v.slice(0, s), v.slice(e));
    const from = r.from ?? s;
    const next = v.slice(0, from) + r.text + v.slice(e);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(from + r.caret, from + r.caret);
      updateQuery();
    });
  };

  const wrap = (mark: string) =>
    edit((sel) => ({ text: `${mark}${sel}${mark}`, caret: sel ? sel.length + mark.length * 2 : mark.length }));

  /** Prefix the current line (toggle if it's already there). */
  const linePrefix = (prefix: string) => {
    const el = ta.current;
    if (!el) return;
    const v = el.value;
    const lineStart = v.lastIndexOf("\n", el.selectionStart - 1) + 1;
    const has = v.startsWith(prefix, lineStart);
    const next = has ? v.slice(0, lineStart) + v.slice(lineStart + prefix.length) : v.slice(0, lineStart) + prefix + v.slice(lineStart);
    const caret = el.selectionStart + (has ? -prefix.length : prefix.length);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  };

  const pick = (s: Suggestion) => {
    const el = ta.current;
    if (!el) return;
    const before = el.value.slice(0, el.selectionStart);
    const open = before.lastIndexOf("[[");
    // Consume an auto-typed "]]" right after the caret, if any.
    const afterHasClose = el.value.slice(el.selectionStart).startsWith("]]");
    const v = el.value;
    const text = `[[${s.title}]]`;
    const next = v.slice(0, open) + text + v.slice(el.selectionStart + (afterHasClose ? 2 : 0));
    onChange(next);
    setQuery(null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(open + text.length, open + text.length);
    });
  };

  // Continue lists on Enter, like Obsidian.
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (suggestions.length && e.key === "Enter") {
      e.preventDefault();
      pick(suggestions[0]);
      return;
    }
    if (e.key === "Escape") setQuery(null);
    if (e.key !== "Enter" || e.shiftKey) return;
    const el = e.currentTarget;
    const lineStart = el.value.lastIndexOf("\n", el.selectionStart - 1) + 1;
    const line = el.value.slice(lineStart, el.selectionStart);
    const m = /^(\s*)([-*+]|\d+[.)])( \[[ xX]\])? (.*)$/.exec(line);
    if (!m) return;
    e.preventDefault();
    if (!m[4].trim()) {
      // Empty item: end the list.
      edit(() => ({ text: "\n", caret: 1, from: lineStart }));
      return;
    }
    const num = /^\d+/.exec(m[2]);
    const bullet = num ? `${Number(num[0]) + 1}${m[2].slice(num[0].length)}` : m[2];
    const insert = `\n${m[1]}${bullet}${m[3] ? " [ ]" : ""} `;
    edit(() => ({ text: insert, caret: insert.length }));
  };

  const runTool = (name: ToolName) => {
    switch (name) {
      case "Link":
        return edit((sel) => ({ text: `[[${sel}`, caret: sel.length + 2 }));
      case "Heading":
        return linePrefix("## ");
      case "Bold":
        return wrap("**");
      case "Italic":
        return wrap("*");
      case "List":
        return linePrefix("- ");
      case "Task":
        return linePrefix("- [ ] ");
      case "Quote":
        return linePrefix("> ");
      case "Tag":
        return edit((sel, before) => {
          const gap = /\S$/.test(before) ? " " : "";
          return { text: `${gap}#${sel}`, caret: gap.length + 1 + sel.length };
        });
    }
  };

  return (
    <div>
      <div className="sticky top-0 z-10 -mx-1 mb-2 flex gap-0.5 overflow-x-auto bg-bg/90 px-1 py-1.5 backdrop-blur no-scrollbar">
        {TOOLS.map(({ label, icon: Icon }) => (
          <button
            key={label}
            type="button"
            aria-label={label}
            title={label}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runTool(label)}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-ink-2 hover:bg-surface-2 hover:text-ink"
          >
            <Icon size={17} />
          </button>
        ))}
      </div>
      {suggestions.length > 0 && (
        <ul
          className="sticky top-12 z-10 mb-2 max-h-64 overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-pop"
          data-testid="link-suggest"
        >
          {suggestions.map((s, i) => (
            <li key={`${s.kind}:${s.title}`}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(s)}
                className={cn("flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-surface-2", i === 0 && "bg-surface-2/70")}
              >
                <span className="w-12 shrink-0 text-[10.5px] font-medium tracking-wide text-ink-3 uppercase">
                  {s.kind === "new" ? "New" : s.kind}
                </span>
                <span className="line-clamp-1 text-[14px] text-ink">{s.kind === "new" ? `Create “${s.title}”` : s.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <textarea
        ref={ta}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          requestAnimationFrame(updateQuery);
        }}
        onKeyDown={onKeyDown}
        onKeyUp={updateQuery}
        onClick={updateQuery}
        spellCheck
        placeholder={"Write anything. Link ideas with [[double brackets]], tag with #tags.\n\n- [ ] tasks work too"}
        className="vault-source block w-full resize-none bg-transparent text-ink outline-none placeholder:text-ink-3"
        data-testid="vault-editor"
      />
    </div>
  );
}
