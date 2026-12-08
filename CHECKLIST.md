# Implementation checklist

Legend: ✅ implemented and tested · 🟡 implemented, tested only partially (see note) · ⬜ not yet

"Tested" means covered by the unit tests (`npm test`), the headless-Chrome e2e
scripts (`scripts/e2e*.mjs`), or the SQL/RLS test run against PostgreSQL (PGlite).

## Phase 1 — Foundation
- ✅ Next.js 16 + TypeScript + Tailwind v4 project, modular structure
- ✅ Design system: warm neutral tokens, Newsreader serif + Inter, light & dark themes, sheets, chips, toasts
- ✅ Database schema with constraints, indexes, triggers (`supabase/migrations/0001_init.sql`)
- ✅ Row Level Security on every table + private storage bucket (26 isolation/constraint checks pass)
- 🟡 Supabase Auth (email+password, magic link): code complete; not exercised against a live project (no credentials yet)
- ✅ Navigation: bottom tab bar on phones, sidebar on desktop
- ✅ Home: continue reading, currently reading, queue, recently added, finished, my notes, add-paper action

## Phase 2 — Research library
- ✅ Add by arXiv link / arXiv id
- ✅ Add by DOI (doi.org content negotiation: Crossref, DataCite…)
- ✅ Add by publisher page URL (citation meta tags + DOI enrichment)
- ✅ Add by direct PDF URL (server download, metadata from DOI/arXiv id found inside the PDF)
- ✅ PDF upload (file picker + drag & drop), metadata from DOI/arXiv id in the file, PDF properties
- ✅ Manual entry; every field editable later
- ✅ No fabricated metadata: missing fields are left empty and flagged
- ✅ Duplicate warning by DOI, arXiv id, file hash (SHA-256), and title
- ✅ Paper details page: status, favourite, tags, collections, abstract, delete, attach PDF, offline download
- ✅ Reading queue / statuses / favourites / library filters and sorting
- ✅ Tags (many per paper), collections (also used as topics/categories)
- ✅ Global search: titles, authors, abstracts, keywords, tags, full extracted text, notes, highlights

## Phase 3 — Reading
- ✅ PDF.js rendering, vertical scroll, only near-viewport pages rendered
- ✅ Zoom: pinch, double-tap, Ctrl/⌘+wheel, buttons; keeps the point under your fingers (tested with real touch events: scripts/e2e-zoom.mjs). 🟡 not yet tried on a physical phone
- ✅ Page navigation (page jump sheet), table of contents from the PDF outline
- ✅ Exact last-read page + offset saved automatically and restored
- ✅ Bookmarks
- ✅ Text selection → highlight (4 colours) → optional annotation
- ✅ Search within paper with on-page hit marking
- ✅ Dark & sepia reading modes
- ✅ Reflowed text mode with page markers; highlights and search shown there too; position kept when switching

## Phase 4 — Note-taking
- ✅ Free-flowing notebook per paper (rich text, headings, lists, quotes; markdown shortcuts), continuous autosave
- ✅ Contextual notes on highlights (paper, page, selected text, annotation, timestamp) with jump back to passage
- ✅ Quick notes from the reader (optionally attached to the current page) without leaving the PDF
- ✅ Free-standing thoughts not tied to a paper
- ✅ Global notes library: chronological, search, filter by paper / tag / kind, edit in place
- ✅ Export notes as Markdown, full JSON backup
- ⬜ Voice notes (future enhancement)

## Phase 5 — Mobile / PWA
- ✅ Web app manifest, icons (incl. maskable), installable
- ✅ Service worker: offline app shell (even for never-visited pages), static asset caching
- ✅ Offline reading of downloaded PDFs, offline note creation
- ✅ Android share target: shared links/text and shared PDF files
- ✅ Sync engine: outbox, push/pull, tombstones, offline catch-up, local-edit protection (tested against a fake backend)
- 🟡 Sync against a real Supabase project: needs your credentials. Schema/RLS verified separately in PostgreSQL
- 🟡 Android install + share sheet on a physical phone: implemented per spec, needs HTTPS deployment to try

## Phase 6 — Testing & polish
- ✅ Unit tests (28), e2e main workflows (18 checks), e2e PWA/offline (9 checks), e2e Ask AI (14 checks), SQL/RLS (31 checks)
- ✅ Typecheck + lint clean, production build passes
- ✅ Security: RLS, private storage paths, SSRF protection on server fetches, auth-gated API routes in cloud mode, note HTML sanitised
- 🟡 Accessibility: labelled controls, focus rings, reduced-motion support. No formal screen-reader audit yet

## Visual polish (Dec 2026)
- ✅ Real covers: each paper's first page rendered as its cover (made on the device, never synced); typographic cover when no PDF
- ✅ Continue-reading card with cover and progress; status segmented control on the paper page
- ✅ Bottom navigation with active pill and round add button; app mark in header and sidebar
- ✅ Verified: unit 28/28, main e2e 18/18, Ask AI 14/14, zoom 8/8, light + dark screenshots

## Folders (Dec 2026)
- ✅ Folders (stored as collections) with folders inside folders; breadcrumb path
- ✅ Library: folder tiles, New folder, Rename, Move to…, Delete (papers kept, subfolders move up)
- ✅ File a paper from the folder button on every library row, from the paper page, or while adding it; "Add papers here" inside a folder
- ✅ A paper can be in several folders; folder names shown on rows
- ✅ Verified: e2e folders 10/10 (scripts/e2e-folders.mjs); main 18/18, Ask AI 14/14, unit 28/28
- 🟡 Cloud sync needs migration 0004 (parent_id) in Supabase if sync is ever turned back on

## Ask AI (hand-off to your own ChatGPT / Claude)
- ✅ Explain a passage, explain a page, summarise the paper, ask a question: prompt with title, link, page, text
- ✅ Opens ChatGPT or Claude pre-filled; "Other app…" via Android share sheet; prompt also copied
- ✅ Return banner → paste answer → saved as a labelled AI answer (source, page, passage), kept apart from your notes
- ✅ Asked-about passage becomes a ✦-marked highlight (PDF + text mode); tapping it shows the saved answer(s), "Ask AI again"
- ✅ Notes link jumps to the exact passage; answers survive reload; ownership enforced in the database (migration 0003)
- ✅ Guard against pasting the prompt instead of the answer; AI answers filter in Notes; Markdown export section
- ✅ Database: `note_type 'ai'` + `source`, constraint that only AI notes carry a source (migration 0002)
- 🟡 Tested with ChatGPT/Claude links intercepted; not yet tried end-to-end with the real ChatGPT/Claude apps on a phone

## Future (architecture prepared, not built)
- ⬜ Built-in AI (explain, summarise, Q&A, compare, connections) via an API, with cited page references
- ⬜ OCR for scanned PDFs
- ⬜ Native Android wrapper (the data layer is framework-independent; Capacitor/TWA are natural next steps)
- ⬜ Realtime sync (currently: on launch/focus/reconnect/edit + every 60 s)

## Reading activity, backup & citations (Dec 2026)
- ✅ Reading diary: active reading time per day per paper (counts only while the reader is on screen and you've touched/scrolled in the last 2 min; saved every 15 s)
- ✅ GitHub-style "Your reading" calendar on Home (53 weeks, tap a day for minutes, papers and thoughts written); this-week and this-year totals; no streaks
- ✅ Total reading time on each paper's page
- ✅ Cite: APA and BibTeX from the paper's real details, missing fields left out and flagged
- ✅ "From your highlights": one past highlight resurfaced each day on Home
- ✅ Full backup to one `.paperpocket` file (PDFs, notes, highlights, folders, reading history) and restore (merges, never overwrites newer data, safe to repeat)
- ✅ Gentle backup reminder on Home (2 days after first paper, then every 14 days; "Later" = 1 week)
- ✅ Tests: `tests/cite.test.ts`, `tests/days.test.ts`, `scripts/e2e-features.mjs` (22 checks)
- ⏳ Reading diary isn't synced to Supabase (cloud mode off); it is included in backups

## Navigation reliability on phones (Dec 2026)
- ✅ Service worker installs instantly and downloads nothing up front (it used to fetch every page plus the 1.3 MB PDF engine at once, which starved taps on slow connections)
- ✅ Unvisited pages are fetched for offline use one at a time, only after ~20 s idle, and never on data-saver / 2G
- ✅ Worker versioned per deploy (`/sw.js?v=<build>`); old caches deleted on update; phones on the old worker upgrade cleanly
- ✅ A slow page fetch never shows a false "Offline" page; it waits for the network when nothing is saved
- ✅ Tapping a tab lights it up instantly with a loading bar; if the screen hasn't arrived in 6 s, it does a full page load
- ✅ Missing-code errors after an update reload the app once (no loops)
- ✅ Tests: `scripts/e2e-nav.mjs` (10 checks incl. slow network and stuck navigation), `scripts/e2e-offline.mjs` updated for idle warm-up

## Find the PDF from any link (Dec 2026)
- [x] arXiv, DOI, journal/conference pages, ScienceDirect (via Crossref), OpenReview, direct PDFs, X posts (via public embed)
- [x] Sources tried in order: arXiv → the page's own PDF / known site patterns → open-access copies (OpenAlex, Semantic Scholar); each checked to be a real PDF
- [x] PDF downloaded during lookup and shown as "PDF ready · N pages · from …" before saving
- [x] Bot-check pages detected (no junk titles); clear message when a site blocks lookups
- [x] Tested: 22 unit checks (tests/pdflinks.test.ts); live e2e on 4 link types (scripts/e2e-findpdf.mjs)

## Reading plan (Dec 2026)
- [x] Floating plan button on Home, Library, Notes, Search (hidden in the reader and on Add); badge = unfinished items today
- [x] Day strip (14 days + any later date), add papers from the library or free-text tasks, optional goal per item
- [x] Tick off, move to next day, remove; unfinished items from the last 30 days offered under "Not finished earlier"
- [x] "Add to reading plan" from a paper's ⋯ menu (today / tomorrow / any day + goal)
- [x] Syncs via `reading_plan` (migration 0005); before that SQL is run, sync skips the table and keeps changes queued
- [x] Tests: 8 unit/sync tests, 6 RLS checks, 18 browser checks (scripts/e2e-plan.mjs)

## Vault: Obsidian-style notes (Dec 2026)
- [x] Notes tab opens the Vault; "From papers" tab keeps the old feed
- [x] Markdown notes: source mode (toolbar, list continuation) and reading mode (rendered, tickable tasks)
- [x] [[Wiki links]] to notes and papers, with aliases [[x|y]], headings [[x#h]], embeds ![[x]]; [[ autocomplete
- [x] Following a link to a missing note creates it; renaming a note rewrites links everywhere
- [x] Backlinks ("Linked mentions") and unlinked mentions with one-tap Link; paper pages show notes that mention them
- [x] #tags (nested), tag filter; daily notes (YYYY-MM-DD) prefilled with the day's reading plan
- [x] Graph view (force layout, drag, pan, pinch/wheel zoom, papers/tags/unlinked toggles) and local graph
- [x] Quick switcher (Ctrl/Cmd+O or search icon), global search includes vault notes
- [x] Export as an Obsidian vault (.zip), optionally with PDFs; links rewritten to exported file names
- [x] Syncs via `vault_notes` (migration 0006), skipped until that SQL is run
- [x] Tests: 16 unit tests, 5 RLS checks, 24 browser checks (scripts/e2e-vault.mjs)
- [ ] Not built: plugins, Canvas, live-preview editing (source + reading modes instead), note folders
