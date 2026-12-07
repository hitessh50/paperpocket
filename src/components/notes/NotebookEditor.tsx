"use client";
import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Placeholder } from "@tiptap/extension-placeholder";
import { Bold, Heading2, Italic, List, ListOrdered, Quote } from "lucide-react";
import { getPaperNotebook, savePaperNotebook } from "@/lib/data/notes";
import { Spinner } from "@/components/ui/misc";
import { cn } from "@/components/ui/cn";

/**
 * A paper's free-flowing writing space. No templates: just write.
 * Markdown-style shortcuts work: "# " heading, "- " bullets, "> " quote.
 * Every keystroke is saved locally (debounced); sync happens in the background.
 */
export function NotebookEditor({ paperId, compact = false }: { paperId: string; compact?: boolean }) {
  const [initial, setInitial] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void getPaperNotebook(paperId).then((n) => alive && setInitial(n?.content ?? ""));
    return () => {
      alive = false;
    };
  }, [paperId]);
  if (initial === null) {
    return (
      <div className="grid h-40 place-items-center">
        <Spinner />
      </div>
    );
  }
  return <Editor key={paperId} paperId={paperId} initial={initial} compact={compact} />;
}

function Editor({ paperId, initial, compact }: { paperId: string; initial: string; compact: boolean }) {
  const [state, setState] = useState<"idle" | "pending" | "saved" | "error">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<string | null>(null);

  const flush = useRef(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const html = pending.current;
    if (html === null) return;
    pending.current = null;
    try {
      await savePaperNotebook(paperId, html);
      setState("saved");
    } catch {
      setState("error");
    }
  });

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false, autolink: true } }),
      Placeholder.configure({
        placeholder: "Write anything: a question, a hunch, how this connects to something you read…",
      }),
    ],
    content: initial,
    editorProps: { attributes: { class: cn("prose-note min-h-[40vh] pb-24", compact && "min-h-[50vh]") } },
    onUpdate: ({ editor }) => {
      pending.current = editor.isEmpty ? "" : editor.getHTML();
      setState("pending");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush.current(), 600);
    },
  });

  useEffect(() => {
    const f = flush.current;
    const onHide = () => document.visibilityState === "hidden" && void f();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
      void f();
    };
  }, []);

  const active = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            h: e.isActive("heading", { level: 2 }),
            b: e.isActive("bold"),
            i: e.isActive("italic"),
            ul: e.isActive("bulletList"),
            ol: e.isActive("orderedList"),
            q: e.isActive("blockquote"),
          }
        : null,
  });

  if (!editor) return null;
  const tools = [
    { key: "h", icon: Heading2, label: "Heading", run: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
    { key: "b", icon: Bold, label: "Bold", run: () => editor.chain().focus().toggleBold().run() },
    { key: "i", icon: Italic, label: "Italic", run: () => editor.chain().focus().toggleItalic().run() },
    { key: "ul", icon: List, label: "Bullet list", run: () => editor.chain().focus().toggleBulletList().run() },
    { key: "ol", icon: ListOrdered, label: "Numbered list", run: () => editor.chain().focus().toggleOrderedList().run() },
    { key: "q", icon: Quote, label: "Quote", run: () => editor.chain().focus().toggleBlockquote().run() },
  ] as const;

  return (
    <div>
      <div className="sticky top-0 z-10 -mx-1 mb-3 flex items-center gap-0.5 border-b border-line bg-inherit px-1 py-1.5">
        {tools.map((t) => (
          <button
            key={t.key}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={t.run}
            aria-label={t.label}
            title={t.label}
            aria-pressed={active?.[t.key] ?? false}
            className={cn(
              "grid h-8 w-8 place-items-center rounded-lg transition-colors",
              active?.[t.key] ? "bg-accent-soft text-accent" : "text-ink-3 hover:bg-surface-2 hover:text-ink",
            )}
          >
            <t.icon size={16} />
          </button>
        ))}
        <span className="ml-auto pr-1 text-[11px] text-ink-3" aria-live="polite">
          {state === "pending" ? "Saving…" : state === "saved" ? "Saved" : state === "error" ? "Couldn't save" : ""}
        </span>
      </div>
      <EditorContent editor={editor} />
    </div>
  );
}
