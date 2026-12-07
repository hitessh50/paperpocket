"use client";
import { useState } from "react";
import { createNote, deleteNote, updateNoteContent } from "@/lib/data/notes";
import type { Note } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Input";
import { Sheet } from "@/components/ui/Sheet";
import { toast } from "@/components/ui/Toast";

interface Props {
  open: boolean;
  onClose: () => void;
  /** Edit this note; omit to create. */
  note?: Note | null;
  paperId?: string | null;
  /** Current page, offered for attaching when creating from the reader. */
  page?: number | null;
  title?: string;
}

/**
 * Create or edit a short note: a quick thought, a page note, or a free-standing idea.
 */
export function NoteSheet(props: Props) {
  if (!props.open) return null;
  // Remount per note so the draft always starts from the right content.
  return <NoteSheetBody key={props.note?.id ?? "new"} {...props} />;
}

function NoteSheetBody({ onClose, note, paperId, page, title }: Props) {
  const [text, setText] = useState(note ? note.content_text : "");
  const [attachPage, setAttachPage] = useState(true);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!text.trim()) return onClose();
    setBusy(true);
    try {
      if (note) await updateNoteContent(note.id, text, false);
      else {
        const onPage = page != null && attachPage;
        await createNote({
          paper_id: paperId ?? null,
          note_type: paperId ? (onPage ? "page" : "quick") : "general",
          content: text,
          page_number: onPage ? page : null,
        });
      }
      toast(note ? "Note updated" : "Thought saved");
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={title ?? (note ? "Edit note" : "Quick thought")}
      footer={
        <div className="flex items-center gap-2">
          {note && (
            <Button
              variant="danger"
              onClick={async () => {
                await deleteNote(note.id);
                toast("Note deleted");
                onClose();
              }}
            >
              Delete
            </Button>
          )}
          {!note && page != null && (
            <label className="flex items-center gap-2 text-sm text-ink-2">
              <input
                type="checkbox"
                checked={attachPage}
                onChange={(e) => setAttachPage(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              Page {page}
            </label>
          )}
          <Button variant="primary" className="ml-auto" onClick={save} disabled={busy}>
            Save
          </Button>
        </div>
      }
    >
      <Textarea
        autoFocus
        rows={6}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void save();
        }}
        placeholder="What are you thinking?"
        className="border-0 bg-transparent px-0 font-serif text-[18px] focus:ring-0"
      />
    </Sheet>
  );
}
