/** Shared domain types. Mirrors supabase/migrations/0001_init.sql. */

export type ReadingStatus = "queue" | "reading" | "completed";
export const READING_STATUSES: { value: ReadingStatus; label: string }[] = [
  { value: "queue", label: "To read" },
  { value: "reading", label: "Reading" },
  { value: "completed", label: "Finished" },
];

/** Columns every synced row carries. */
export interface SyncedRow {
  user_id: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface Paper extends SyncedRow {
  id: string;
  title: string;
  authors: string[];
  abstract: string | null;
  publication: string | null;
  /** ISO date, possibly partial: "2023", "2023-05" or "2023-05-14". */
  publication_date: string | null;
  doi: string | null;
  arxiv_id: string | null;
  keywords: string[];
  source_url: string | null;
  pdf_url: string | null;
  pdf_storage_path: string | null;
  file_hash: string | null;
  file_size: number | null;
  page_count: number | null;
  metadata_source: string | null;
  reading_status: ReadingStatus;
  last_read_page: number;
  /** Fraction (0..1) of the last-read page that was scrolled past. */
  last_read_offset: number;
  /** 0..1 */
  reading_progress: number;
  last_opened_at: string | null;
  completed_at: string | null;
  is_favorite: boolean;
}

export type NoteType = "paper" | "quick" | "page" | "general" | "ai";
export const NOTE_TYPE_LABEL: Record<NoteType, string> = {
  paper: "Notebook",
  quick: "Quick thought",
  page: "Page note",
  general: "Thought",
  ai: "AI answer",
};

export interface Note extends SyncedRow {
  id: string;
  paper_id: string | null;
  note_type: NoteType;
  /** HTML for rich notes; plain text for quick notes. */
  content: string;
  /** Plain-text projection of content, used for search and previews. */
  content_text: string;
  page_number: number | null;
  selected_text: string | null;
  /** For AI answers: where it came from, e.g. "ChatGPT" or "Claude". Never set on your own notes. */
  source?: string | null;
  /** For AI answers about a passage: the highlight that marks that passage in the PDF. */
  highlight_id?: string | null;
}

/** A rectangle normalised to the page box (0..1). */
export interface NormRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type HighlightColor = "yellow" | "green" | "blue" | "pink";
export const HIGHLIGHT_COLORS: HighlightColor[] = ["yellow", "green", "blue", "pink"];

export interface Highlight extends SyncedRow {
  id: string;
  paper_id: string;
  page_number: number;
  selected_text: string;
  annotation: string | null;
  color: HighlightColor;
  /** Position on the page; empty when created in reflowed-text mode. */
  rects: NormRect[];
}

export interface Bookmark extends SyncedRow {
  id: string;
  paper_id: string;
  page_number: number;
  label: string | null;
}

/** One entry in the day-by-day reading plan: a paper (or a free-text task) for a given day. */
export interface PlanItem extends SyncedRow {
  id: string;
  /** The paper to read, or null for a free-text task. */
  paper_id: string | null;
  /** Free-text task (used when paper_id is null). */
  title: string | null;
  /** Local calendar day, YYYY-MM-DD. */
  day: string;
  /** What to get through, e.g. "Sections 1–3" or "pages 4–10". */
  goal: string | null;
  done_at: string | null;
  position: number;
}

/**
 * A page in the vault (Obsidian-style): a titled Markdown note that can link
 * to other notes and to papers with [[Title]] and carry #tags.
 */
export type InkTool = "pen" | "pencil" | "highlighter";

/** One handwritten stroke on a page of a paper (notebook mode in the reader). */
export interface InkStroke {
  id: string;
  tool: InkTool;
  color: string;
  /** Line width in PDF points. */
  width: number;
  /**
   * Flat [x, y, x, y, …] in PDF points from the page's top-left corner.
   * Points may lie outside the page: that's ink in the notebook margin.
   */
  pts: number[];
}

/** All the ink on one page of one paper. */
export interface InkPage extends SyncedRow {
  id: string;
  paper_id: string;
  page_number: number;
  strokes: InkStroke[];
}

export interface VaultNote extends SyncedRow {
  id: string;
  title: string;
  /** Markdown. */
  content: string;
  /** For daily notes: the local day, YYYY-MM-DD. */
  day: string | null;
  pinned: boolean;
}

export interface Tag extends SyncedRow {
  id: string;
  name: string;
  color: string | null;
}

export interface PaperTag extends SyncedRow {
  paper_id: string;
  tag_id: string;
}

/** A folder ("collection" in the database). Folders can nest via parent_id. */
export interface Collection extends SyncedRow {
  id: string;
  name: string;
  description: string | null;
  parent_id?: string | null;
}

export interface CollectionPaper extends SyncedRow {
  collection_id: string;
  paper_id: string;
}

/** Extracted text of a paper, one string per page (paragraphs split by "\n\n"). */
export interface PaperText extends SyncedRow {
  paper_id: string;
  pages: string[];
  page_count: number;
}

/** Local-only: the PDF binary cached on this device. */
export interface LocalFile {
  paper_id: string;
  blob: Blob;
  size: number;
  cached_at: string;
}

export interface OutboxItem {
  /** `${table}:${key}` for rows, `upload:${paperId}` / `remove:${path}` for files. */
  id: string;
  kind: "row" | "upload" | "remove-file";
  table?: SyncTable;
  key?: string;
  path?: string;
  queued_at: string;
  attempts: number;
  last_error?: string;
}

export type SyncTable =
  | "papers"
  | "tags"
  | "collections"
  | "paper_texts"
  | "notes"
  | "highlights"
  | "bookmarks"
  | "paper_tags"
  | "collection_papers"
  | "reading_plan"
  | "vault_notes"
  | "ink_pages";
