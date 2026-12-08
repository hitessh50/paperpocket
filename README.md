# PaperPocket

A private, mobile-first research library. Save papers from anywhere, read them
comfortably on your phone, highlight passages, write freely, and find any idea
again months later.

> The name is configurable: set `NEXT_PUBLIC_APP_NAME` in `.env.local`.

---

## Quick start (on-device mode: no accounts, nothing to configure)

Requirements: Node.js 20.9+ (tested on Node 24), a modern browser.

```bash
cd paperpocket
npm install          # also copies the PDF.js worker into public/pdfjs
npm run dev          # http://localhost:3000
```

With no Supabase credentials the app runs in **on-device mode**: your library,
PDFs, highlights and notes are stored privately in the browser (IndexedDB) and
work fully offline. This is real, persistent storage, not demo data.

To use it on your phone over Wi-Fi: `npm run build && npx next start -H 0.0.0.0`
and open `http://<your-computer-ip>:3000`. Installing as an app, and offline mode,
require HTTPS, so deploy it (see below) to install it on Android.

## Cloud sync with Supabase (phone ↔ computer)

1. Create a free project at <https://supabase.com>.
2. **SQL Editor → New query** → paste all of
   [`supabase/setup.sql`](supabase/setup.sql) → **Run**. It creates the tables,
   indexes, Row Level Security policies and the private `papers` storage bucket,
   and is safe to run again. (It is all the files in `supabase/migrations/`
   combined; on an existing project, run only the migrations you haven't run.)
3. **Project Settings → API** (or **Connect**) → copy the *Project URL* and the
   *anon public* key (newer projects call it the *publishable* key, `sb_publishable_…`;
   either works).
4. Create `.env.local` (see `.env.example`):
   ```
   NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...
   ```
5. **Authentication → URL Configuration**: set *Site URL* to your app's URL
   (e.g. `http://localhost:3000`, later your Vercel URL) and add it to
   *Redirect URLs*. This is needed for email confirmation and magic links.
6. Restart `npm run dev`. You'll see a sign-in screen. Create an account.
   If you used on-device mode before, **Settings → Import into my account**
   copies that library into the cloud.

**Credentials you need:** only the Supabase project URL and anon key. The anon
key is meant to be public: every table is protected by Row Level Security, so
a user can only ever read or write their own rows and their own folder in
storage. **Never** put the `service_role` key in this app. No other API keys
are required: metadata comes from free public services (doi.org / Crossref /
DataCite, arXiv).

## Ask AI (free, using your own ChatGPT or Claude)

The ✨ button (reader toolbar, text-selection bar, paper page) builds a prompt with
the paper title, link, page number and the passage, page text or abstract, and
opens **your own** ChatGPT or Claude with it pre-filled (or any AI app through
Android's share sheet). No API key, no cost. The prompt is also copied to the
clipboard in case the app doesn't pick up the pre-filled text.

ChatGPT and Claude can't send you back automatically, so: copy the answer, return
to PaperPocket (back button / app switcher; your place is kept), tap **Save** on
the *"Back from ChatGPT?"* banner and paste. The answer is saved next to the
paper/page/passage as an **AI answer**: visually distinct, labelled with its source,
filterable in Notes, and exported under its own heading. It is never mixed with your own notes.

When the question was about a selected passage, that passage becomes a highlight
with a small ✦ marker (PDF and text mode). Tap it any time to see the saved
answer(s), ask again, or add your own note. In Notes, the answer's
"Page N →" link jumps to that exact passage.

If you use Supabase on an older setup, also run the later files in `supabase/migrations/` (0002–0005); `supabase/setup.sql` already includes all of them.

## Deploying (Vercel)

1. Push the `paperpocket` folder to a GitHub repository.
2. Import it in Vercel (framework: Next.js, root directory: `paperpocket` if
   the repo contains the parent folder).
3. Add the environment variables from `.env.local`.
4. Add the Vercel URL to Supabase's Site URL / Redirect URLs.
5. On your Android phone open the site in Chrome → menu → **Install app**.
   After installing, **Share → PaperPocket** appears in Android's share sheet
   (for links from X/Twitter or the browser, and PDF files).

## Architecture

```
Next.js 16 (App Router, React 19, TypeScript, Tailwind v4)
│
├── UI (client components) ── reads/writes ──► IndexedDB (Dexie)   ◄── always the source for the UI
│                                                │  outbox of pending changes
│                                                ▼
│                                        Sync engine (src/lib/sync)  ──► Supabase Postgres (RLS)
│                                                                    ──► Supabase Storage (private PDFs)
│
├── /api/metadata   server-side lookup: DOI (doi.org CSL-JSON), arXiv API, page <meta> tags
├── /api/fetch-pdf  server-side PDF download (avoids browser CORS; SSRF-guarded)
├── /share-target   Android share sheet entry (handled by the service worker)
└── public/sw.js    offline app shell + static asset cache + share-target file hand-off
```

**Offline-first.** Every screen reads from the on-device database, so the app
opens instantly and works without a connection. Writes go to IndexedDB first,
plus an *outbox*. When Supabase is configured, the sync engine pushes the
outbox (PDF uploads first, then rows in parent→child order) and pulls rows
changed since its last cursor. Deletions are tombstones (`deleted_at`) so they
reach every device. Conflicts resolve last-write-wins, and an unpushed local edit is
never overwritten by a pull. Sync runs on launch, after edits, on reconnect, when
the app becomes visible and every 60 s.

**PDFs** are never stored in table rows: Supabase Storage at
`papers/<user_id>/<paper_id>.pdf`, cached in IndexedDB for offline reading.

**Reader.** PDF.js renders a canvas + selectable text layer for the pages near
the viewport only (memory-friendly on phones). Highlights are stored as page
number + selected text + rectangles normalised to the page (zoom-independent).
The reflowed text mode uses text extracted once per paper (`paper_texts`). It keeps
page markers, so positions, highlights and search hits line up with the PDF.

**Metadata** is never invented: fields that can't be retrieved stay empty and
are flagged in the form. A title read from the first page of a PDF is labelled
as such.

### Project layout

```
src/
  app/                    routes: / library add paper read notes search settings, api/*
  components/
    reader/               PdfView, ReflowView, Reader, toolbars & panels
    notes/                NotebookEditor (Tiptap), NoteSheet, HighlightSheet, list items
    library/ paper/ home/ layout/ ui/ providers/
  lib/
    db/local.ts           Dexie schema (one database per account)
    data/                 domain operations (papers, notes, highlights, tags, search, export…)
    sync/                 sync engine + status
    metadata/             parsers (pure) + server resolver (SSRF-safe fetch)
    pdf/                  PDF.js loading, text extraction → paragraphs, text matching
supabase/migrations/      SQL schema, RLS, storage policies
tests/                    unit + sync engine tests (vitest)
scripts/                  e2e smoke tests (headless Chrome), icon generator, PDF.js asset copy
```

### Data model

`profiles` (users), `papers`, `paper_texts`, `notes` (types: `paper` notebook,
`quick`, `page`, `general`), `highlights` (with optional annotation = contextual
note), `bookmarks`, `tags` + `paper_tags`, `collections` + `collection_papers`.
Collections also serve as topics/categories. All have `user_id`, timestamps,
`deleted_at`, indexes on `(user_id, updated_at)` for sync and full-text indexes for
future server-side search.

### Ready for AI features later

The extracted per-page text (`paper_texts`, with a Postgres `tsvector`) and
passage-level highlights with page numbers give future AI features what they
need to **cite sources**. A suggested design: an `ai_outputs` table (kind,
paper_ids, prompt, answer, `citations jsonb` of `{paper_id, page, quote}`),
generated by a server route so API keys stay server-side, and always displayed
visually distinct from your own notes.

## Testing

```bash
npm run typecheck
npm run lint
npm test                                   # parsers, text extraction, sync engine, AI prompts (28 tests)
npm run build && npx next start -p 3211   # then, in another terminal:
node scripts/e2e.mjs http://localhost:3211 ./sample.pdf ./e2e-shots          # main workflows
node scripts/e2e-offline.mjs http://localhost:3211 ./sample.pdf ./e2e-shots  # PWA/offline/share
node scripts/e2e-ai.mjs http://localhost:3211 ./e2e-shots                     # Ask AI round trip
```

The e2e scripts drive your installed Chrome (`CHROME_PATH` to override) in a
phone-sized viewport and need internet access (they add an arXiv paper).

## Troubleshooting

- **"That link didn't return a PDF"**: some publishers require a login or block
  automated downloads. Download the PDF on your phone and use *Upload PDF*.
- **Reflowed text is empty**: the PDF is a scan without a text layer (no OCR yet).
- **Changes not syncing**: check *Settings → Account & sync*. Changes made
  offline are kept and sent automatically when you're back online.
- **Service worker in development**: it only registers in production builds
  (`npm run build && npm start`).
