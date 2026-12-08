"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  FileUp,
  Link2,
  PenLine,
  TriangleAlert,
} from "lucide-react";
import { ApiError, downloadFirstPdf, resolveMetadata, type PdfSource } from "@/lib/api";
import { APP_NAME, MAX_PDF_BYTES } from "@/lib/config";
import { createPaper, findDuplicates } from "@/lib/data/papers";
import { sha256Hex } from "@/lib/data/files";
import { addTagToPaper } from "@/lib/data/tags";
import { formatAuthors, formatBytes } from "@/lib/format";
import {
  extractArxivId,
  extractDoi,
  isHttpUrl,
  normalizeDate,
} from "@/lib/metadata/normalize";
import {
  emptyMetadata,
  mergeMetadata,
  type PaperMetadata,
} from "@/lib/metadata/types";
import { routes } from "@/lib/nav";
import { inspectPdf } from "@/lib/pdf/inspect";
import { ensurePaperText } from "@/lib/pdf/indexer";
import type { Paper, ReadingStatus } from "@/lib/types";
import {
  MetadataForm,
  emptyDraft,
  splitAuthors,
  splitKeywords,
  type MetadataDraft,
} from "@/components/paper/MetadataForm";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Input";
import { Chip, Spinner } from "@/components/ui/misc";
import { toast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";
import { FolderTree } from "@/components/folders/FolderTree";
import { setPaperInCollection } from "@/lib/data/collections";
import { useCollections } from "@/lib/data/hooks";
import { Sheet } from "@/components/ui/Sheet";
import { Folder, FolderInput } from "lucide-react";

type Tab = "link" | "upload" | "manual";
interface PdfFile {
  blob: Blob;
  hash: string;
  pageCount: number;
  name: string;
}

function toDraft(m: PaperMetadata): MetadataDraft {
  return {
    title: m.title ?? "",
    authors: m.authors.join("\n"),
    publication: m.publication ?? "",
    publication_date: m.publication_date ?? "",
    doi: m.doi ?? "",
    abstract: m.abstract ?? "",
    keywords: m.keywords.join(", "),
    source_url: m.source_url ?? "",
  };
}

function missingOf(m: PaperMetadata): (keyof MetadataDraft)[] {
  const out: (keyof MetadataDraft)[] = [];
  if (!m.title) out.push("title");
  if (!m.authors.length) out.push("authors");
  if (!m.publication) out.push("publication");
  if (!m.publication_date) out.push("publication_date");
  if (!m.abstract) out.push("abstract");
  return out;
}

/** Pull the useful part out of shared text such as "Great read 👇 https://…". */
export function pickShareInput(text: string): string {
  const url = text.match(/https?:\/\/[^\s<>"]+/)?.[0];
  if (url) return url.replace(/[.,;)]+$/, "");
  const doi = extractDoi(text);
  if (doi) return doi;
  return text.trim();
}

export function AddPaper() {
  const router = useRouter();
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>("link");
  const [folders, setFolders] = useState<Set<string>>(
    () => new Set(params.get("folder") ? [params.get("folder")!] : []),
  );
  const [folderSheet, setFolderSheet] = useState(false);
  const allFolders = useCollections();
  const [phase, setPhase] = useState<"input" | "working" | "review">("input");
  const [working, setWorking] = useState("");
  const sharedText =
    [
      params.get("share_url"),
      params.get("share_text"),
      params.get("share_title"),
    ].find(Boolean) ?? null;
  const [linkInput, setLinkInput] = useState(() =>
    sharedText ? pickShareInput(sharedText) : "",
  );
  const [error, setError] = useState<string | null>(() =>
    params.get("share_error")
      ? "The shared file didn't come through. Try uploading it here instead."
      : null,
  );

  const [draft, setDraft] = useState<MetadataDraft>(emptyDraft());
  const [meta, setMeta] = useState<PaperMetadata>(emptyMetadata());
  const [missing, setMissing] = useState<(keyof MetadataDraft)[]>([]);
  const [source, setSource] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pdf, setPdf] = useState<PdfFile | null>(null);
  const [pdfFrom, setPdfFrom] = useState<string | null>(null);
  const [duplicates, setDuplicates] = useState<Paper[]>([]);
  const [status, setStatus] = useState<ReadingStatus>("queue");
  const [tags, setTags] = useState("");
  const [saving, setSaving] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const handledShare = useRef(false);

  function review(
    m: PaperMetadata,
    src: string | null,
    file: PdfFile | null,
    note: string | null = null,
  ) {
    setMeta(m);
    setDraft(toDraft(m));
    setMissing(missingOf(m));
    setSource(src);
    setPdf(file);
    setNotice(note);
    setPhase("review");
    void findDuplicates({
      doi: m.doi,
      arxiv_id: m.arxiv_id,
      file_hash: file?.hash,
      title: m.title,
    }).then(setDuplicates);
  }

  async function handleFile(
    file: Blob,
    name: string,
    base: Partial<PaperMetadata> = {},
  ) {
    setError(null);
    setPdfFrom(null);
    if (file.size > MAX_PDF_BYTES)
      return setError(
        `That file is too large (max ${formatBytes(MAX_PDF_BYTES)}).`,
      );
    setPhase("working");
    try {
      setWorking("Reading the PDF…");
      const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
      if (String.fromCharCode(...head).slice(0, 4) !== "%PDF")
        throw new Error("That file isn't a PDF.");
      const [hash, info] = await Promise.all([
        sha256Hex(file),
        inspectPdf(file),
      ]);
      const pdfFile: PdfFile = {
        blob: file,
        hash,
        pageCount: info.pageCount,
        name,
      };
      let m = mergeMetadata(emptyMetadata(), {
        ...base,
        doi: base.doi ?? info.doi,
        arxiv_id: info.arxivId,
      });
      let src: string | null = null;
      let note: string | null = null;

      const lookup =
        info.doi ?? (info.arxivId ? `arXiv:${info.arxivId}` : null);
      if (lookup && navigator.onLine) {
        setWorking("Looking up the paper's details…");
        try {
          const r = await resolveMetadata(lookup);
          if (r.ok) {
            m = mergeMetadata({ ...r.metadata, pdf_url: null }, m);
            src = r.source;
          }
        } catch {
          /* fall back to what's in the file */
        }
      }
      if (!src) {
        if (info.infoTitle) {
          m = mergeMetadata(m, {
            title: info.infoTitle,
            authors: info.infoAuthors,
          });
          src = "PDF file properties";
        } else if (info.firstPageTitleGuess) {
          m = mergeMetadata(m, {
            title: info.firstPageTitleGuess,
            authors: info.infoAuthors,
          });
          note = "We read the title from the first page. Please check it.";
        } else {
          m = mergeMetadata(m, {
            title: name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " "),
          });
          note =
            "We couldn't find details in this PDF, so the title comes from the file name.";
        }
        if (!lookup)
          note = (note ? note + " " : "") + "No DOI was found in the file.";
      }
      review(m, src, pdfFile, note);
    } catch (e) {
      setPhase("input");
      setError((e as Error).message || "Couldn't read that PDF.");
    }
  }

  async function fetchPdfFrom(sources: PdfSource[]): Promise<{ file: PdfFile; source: PdfSource } | { error: string }> {
    try {
      const { blob, source } = await downloadFirstPdf(sources, (src, i) =>
        setWorking(
          i === 0
            ? `Downloading the PDF from ${src.via}…`
            : `Trying another copy: ${src.via}…`,
        ),
      );
      if (blob.size > MAX_PDF_BYTES) return { error: `the PDF is too large (max ${formatBytes(MAX_PDF_BYTES)})` };
      setWorking("Reading the PDF…");
      const [hash, info] = await Promise.all([sha256Hex(blob), inspectPdf(blob)]);
      const name = decodeURIComponent(new URL(source.url).pathname.split("/").pop() || "paper.pdf");
      return { file: { blob, hash, pageCount: info.pageCount, name }, source };
    } catch (e) {
      return { error: e instanceof ApiError ? e.message : "the download failed" };
    }
  }

  async function handleLink(raw: string) {
    const input = pickShareInput(raw);
    if (!input) return;
    setError(null);
    setPhase("working");
    setWorking("Looking up the paper…");
    try {
      const r = await resolveMetadata(input);
      const sources = r.pdf_candidates ?? (r.metadata.pdf_url ? [{ url: r.metadata.pdf_url, via: "the paper's page" }] : []);
      if (r.isPdf && r.metadata.pdf_url) {
        setWorking("Downloading the PDF…");
        const got = await fetchPdfFrom(sources);
        if ("error" in got) throw new ApiError(got.error);
        return handleFile(got.file.blob, got.file.name, {
          source_url: r.metadata.source_url,
          pdf_url: r.metadata.pdf_url,
        });
      }
      let note = r.ok ? null : (r.message ?? null);
      if (sources.length) {
        const got = await fetchPdfFrom(sources);
        if ("file" in got) {
          setPdfFrom(got.source.via);
          return review({ ...r.metadata, pdf_url: got.source.url }, r.source, got.file, note);
        }
        note = [note, `Found the paper, but couldn't download a PDF: ${got.error} You can attach one later.`]
          .filter(Boolean)
          .join(" ");
      } else if (r.ok) {
        note = "No free PDF was found for this paper. You can attach one later.";
      }
      setPdfFrom(null);
      review({ ...r.metadata, pdf_url: null }, r.source, null, note);
    } catch (e) {
      setPhase("input");
      const msg = e instanceof ApiError ? e.message : "Something went wrong.";
      setError(msg);
    }
  }

  // Android share sheet / deep links.
  useEffect(() => {
    if (handledShare.current) return;
    handledShare.current = true;
    if (sharedText) {
      // One-time hand-off of an Android share intent; this is the event we sync with.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void handleLink(sharedText);
      return;
    }
    if (params.get("share") === "1" && "caches" in window) {
      void (async () => {
        const cache = await caches.open("pp-share");
        const [fileRes, metaRes] = await Promise.all([
          cache.match("/__share/file"),
          cache.match("/__share/meta"),
        ]);
        await Promise.all([
          cache.delete("/__share/file"),
          cache.delete("/__share/meta"),
        ]);
        const m = metaRes
          ? ((await metaRes.json()) as {
              url?: string;
              text?: string;
              title?: string;
            })
          : {};
        if (fileRes) {
          setTab("upload");
          const name = decodeURIComponent(
            fileRes.headers.get("X-File-Name") ?? "shared.pdf",
          );
          await handleFile(await fileRes.blob(), name, {
            source_url: m.url ?? null,
          });
        } else {
          const text = m.url || m.text || m.title;
          if (text) {
            setLinkInput(pickShareInput(text));
            await handleLink(text);
          }
        }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function startManual() {
    setTab("manual");
    review(
      mergeMetadata(emptyMetadata(), {
        source_url: isHttpUrl(linkInput) ? linkInput.trim() : null,
      }),
      null,
      null,
    );
    setMissing([]);
  }

  async function save() {
    if (!draft.title.trim()) {
      toast("Give the paper a title first.", { tone: "error" });
      return;
    }
    const date = draft.publication_date.trim()
      ? normalizeDate(draft.publication_date)
      : null;
    if (draft.publication_date.trim() && !date) {
      toast("Use a date like 2024 or 2024-05-14.", { tone: "error" });
      return;
    }
    setSaving(true);
    try {
      const doi = extractDoi(draft.doi) ?? null;
      const file = pdf;
      const paper = await createPaper(
        {
          title: draft.title,
          authors: splitAuthors(draft.authors),
          abstract: draft.abstract,
          publication: draft.publication,
          publication_date: date,
          doi,
          arxiv_id: meta.arxiv_id ?? extractArxivId(draft.source_url),
          keywords: splitKeywords(draft.keywords),
          source_url: draft.source_url || null,
          pdf_url: meta.pdf_url,
          metadata_source: source,
          reading_status: status,
        },
        file
          ? { blob: file.blob, hash: file.hash, pageCount: file.pageCount }
          : undefined,
      );
      for (const t of splitKeywords(tags)) await addTagToPaper(paper.id, t);
      for (const fid of folders)
        await setPaperInCollection(fid, paper.id, true);
      if (file) void ensurePaperText(paper.id, file.blob);
      toast("Added to your library");
      router.push(routes.paper(paper.id));
    } catch (e) {
      toast((e as Error).message, { tone: "error" });
      setSaving(false);
    }
  }

  const tabs: { id: Tab; label: string; icon: typeof Link2 }[] = [
    { id: "link", label: "Link or DOI", icon: Link2 },
    { id: "upload", label: "Upload PDF", icon: FileUp },
    { id: "manual", label: "Manual", icon: PenLine },
  ];

  return (
    <div className="mx-auto max-w-2xl px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-16 sm:px-8 sm:pt-10">
      <div className="mb-6 flex items-center gap-2">
        {phase === "review" && (
          <button
            onClick={() => setPhase("input")}
            className="-ml-2 grid h-9 w-9 place-items-center rounded-full text-ink-2 hover:bg-surface-2"
            aria-label="Back"
          >
            <ArrowLeft size={19} />
          </button>
        )}
        <h1 className="font-serif text-[2rem] leading-tight font-medium tracking-tight">
          {phase === "review" ? "Check the details" : "Add a paper"}
        </h1>
      </div>

      {phase === "working" && (
        <div className="flex flex-col items-center gap-4 py-20 text-ink-2">
          <Spinner size={26} />
          <p>{working}</p>
        </div>
      )}

      {phase === "input" && (
        <>
          <div className="mb-6 flex gap-2" role="tablist">
            {tabs.map(({ id, label, icon: Icon }) => (
              <Chip
                key={id}
                active={tab === id}
                onClick={() => (id === "manual" ? startManual() : setTab(id))}
              >
                <Icon size={14} /> {label}
              </Chip>
            ))}
          </div>

          {error && (
            <div
              className="mb-5 flex gap-3 rounded-xl border border-danger/30 bg-danger/5 p-3.5 text-sm text-ink"
              role="alert"
            >
              <TriangleAlert
                size={17}
                className="mt-0.5 shrink-0 text-danger"
              />
              <div>
                <p>{error}</p>
                <button
                  onClick={startManual}
                  className="mt-1 text-accent underline-offset-2 hover:underline"
                >
                  Enter the details manually
                </button>
              </div>
            </div>
          )}

          {tab === "link" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleLink(linkInput);
              }}
              className="space-y-4"
            >
              <Field
                label="Paste a link"
                hint="Any link to a paper: arXiv, a DOI, a journal or conference page, OpenReview, a PDF, or an X post that links to one. We find a free PDF and download it for you."
              >
                <Input
                  autoFocus
                  value={linkInput}
                  onChange={(e) => setLinkInput(e.target.value)}
                  placeholder="https://arxiv.org/abs/1706.03762 or 10.1038/…"
                  inputMode="url"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                />
              </Field>
              <Button
                type="submit"
                variant="primary"
                size="lg"
                className="w-full sm:w-auto"
                disabled={!linkInput.trim()}
              >
                Find paper
              </Button>
              <p className="pt-4 text-[13px] leading-relaxed text-ink-3">
                Tip: once the app is installed on Android, use{" "}
                <em>Share → {APP_NAME}</em> from X, Chrome or any app to save a
                paper straight away.
              </p>
            </form>
          )}

          {tab === "upload" && (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files[0];
                if (f) void handleFile(f, f.name);
              }}
              className="rounded-3xl border-2 border-dashed border-line-strong bg-surface/60 px-6 py-14 text-center"
            >
              <FileUp size={30} className="mx-auto text-ink-3" />
              <p className="mt-4 font-serif text-lg">
                Choose a PDF from your phone
              </p>
              <p className="mt-1 text-sm text-ink-3">
                or drop it here · up to {formatBytes(MAX_PDF_BYTES)}
              </p>
              <Button
                variant="primary"
                size="lg"
                className="mt-6"
                onClick={() => fileInput.current?.click()}
              >
                Select PDF
              </Button>
              <input
                ref={fileInput}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFile(f, f.name);
                  e.target.value = "";
                }}
              />
            </div>
          )}
        </>
      )}

      {phase === "review" && (
        <div className="animate-fade-up space-y-6">
          <div className="flex flex-wrap gap-2 text-[13px]">
            {source && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1 text-accent">
                <Check size={13} /> Details from {source}
              </span>
            )}
            {pdf ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1 text-accent" data-testid="pdf-ready">
                <Check size={13} /> PDF ready · {pdf.pageCount} pages · {formatBytes(pdf.blob.size)}
                {pdfFrom ? ` · from ${pdfFrom}` : ""}
              </span>
            ) : (
              <span className="rounded-full bg-surface-2 px-3 py-1 text-ink-3">
                No PDF (you can attach one later)
              </span>
            )}
          </div>

          {notice && (
            <p className="rounded-xl bg-surface-2 px-4 py-3 text-sm text-ink-2">
              {notice}
            </p>
          )}

          {duplicates.length > 0 && (
            <div
              className="rounded-xl border border-accent/30 bg-accent-soft/60 p-4 text-sm"
              role="alert"
            >
              <p className="font-medium text-ink">
                This looks like it&apos;s already in your library:
              </p>
              {duplicates.map((d) => (
                <Link
                  key={d.id}
                  href={routes.paper(d.id)}
                  className="mt-2 block text-accent hover:underline"
                >
                  {d.title} · {formatAuthors(d.authors, 1)}
                </Link>
              ))}
              <p className="mt-2 text-ink-2">
                You can still save it as a separate copy.
              </p>
            </div>
          )}

          <MetadataForm value={draft} onChange={setDraft} missing={missing} />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tags" hint="Comma separated, e.g. ml, causality">
              <Input
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="Optional"
              />
            </Field>
            <div>
              <span className="mb-1.5 block text-[13px] font-medium text-ink-2">
                Shelf
              </span>
              <div className="flex gap-2">
                {(["queue", "reading"] as ReadingStatus[]).map((s) => (
                  <Chip
                    key={s}
                    active={status === s}
                    onClick={() => setStatus(s)}
                  >
                    {s === "queue" ? "Read later" : "Reading now"}
                  </Chip>
                ))}
              </div>
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-[13px] font-medium text-ink-2">
              Folders
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {(allFolders ?? [])
                .filter((f) => folders.has(f.id))
                .map((f) => (
                  <Chip key={f.id} active onClick={() => setFolderSheet(true)}>
                    <Folder size={13} /> {f.name}
                  </Chip>
                ))}
              <Chip
                onClick={() => setFolderSheet(true)}
                className="border-dashed"
              >
                <FolderInput size={13} />{" "}
                {folders.size ? "Change" : "Choose folders"}
              </Chip>
            </div>
          </div>

          <Sheet
            open={folderSheet}
            onClose={() => setFolderSheet(false)}
            title="Save into folders"
            size="sm"
            footer={
              <div className="flex justify-end">
                <Button variant="primary" onClick={() => setFolderSheet(false)}>
                  Done
                </Button>
              </div>
            }
          >
            <FolderTree
              selected={folders}
              onToggle={(id, on) =>
                setFolders((cur) => {
                  const next = new Set(cur);
                  if (on) next.add(id);
                  else next.delete(id);
                  return next;
                })
              }
            />
          </Sheet>

          <div
            className={cn(
              "sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 -mx-5 bg-bg/95 px-5 py-3 backdrop-blur md:bottom-0",
            )}
          >
            <Button
              variant="primary"
              size="lg"
              className="w-full"
              onClick={save}
              disabled={saving}
            >
              {saving ? (
                <>
                  <Spinner className="text-accent-ink" />{" "}
                  {working && working.includes("Download")
                    ? working
                    : "Saving…"}
                </>
              ) : duplicates.length ? (
                "Save anyway"
              ) : (
                "Save to library"
              )}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
