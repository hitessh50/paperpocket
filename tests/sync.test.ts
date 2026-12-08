/**
 * Sync engine tests against an in-memory stand-in for Supabase
 * (PostgREST upsert/select + Storage), using fake-indexeddb for Dexie.
 */
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";

/* ---------------- fake Supabase ---------------- */
type Row = Record<string, unknown>;
let clock = Date.parse("2026-01-01T00:00:00Z");
const nextTs = () => new Date((clock += 1000)).toISOString();
const server = {
  tables: new Map<string, Map<string, Row>>(),
  files: new Map<string, Blob>(),
  failUpserts: false,
  /** Tables the server doesn't have yet (their SQL hasn't been run). */
  missing: new Set<string>(),
};
const missingError = (t: string) => ({ code: "PGRST205", message: `Could not find the table 'public.${t}' in the schema cache` });
function tableOf(name: string) {
  if (!server.tables.has(name)) server.tables.set(name, new Map());
  return server.tables.get(name)!;
}

const fakeClient = {
  auth: { getSession: async () => ({ data: { session: { user: { id: "u1" }, access_token: "t" } } }) },
  from(table: string) {
    return {
      async upsert(rows: Row[], { onConflict }: { onConflict: string }) {
        if (server.failUpserts) return { error: { message: "Failed to fetch" } };
        if (server.missing.has(table)) return { error: missingError(table) };
        const keys = onConflict.split(",");
        for (const r of rows) {
          // Server stamps updated_at (like the touch_updated_at trigger).
          tableOf(table).set(keys.map((k) => r[k]).join("|"), { ...r, updated_at: nextTs() });
        }
        return { error: null };
      },
      select() {
        let since = "";
        let from = 0;
        let to = 1e9;
        const q = {
          gt(_c: string, v: string) {
            since = v;
            return q;
          },
          order() {
            return q;
          },
          range(a: number, b: number) {
            from = a;
            to = b;
            return q;
          },
          then(resolve: (v: { data: Row[] | null; error: unknown }) => void) {
            if (server.missing.has(table)) return resolve({ data: null, error: missingError(table) });
            const data = [...tableOf(table).values()]
              .filter((r) => (r.updated_at as string) > since)
              .sort((a, b) => (a.updated_at as string).localeCompare(b.updated_at as string))
              .slice(from, to + 1);
            resolve({ data, error: null });
          },
        };
        return q;
      },
    };
  },
  storage: {
    from() {
      return {
        async upload(path: string, blob: Blob) {
          server.files.set(path, blob);
          return { error: null };
        },
        async download(path: string) {
          const b = server.files.get(path);
          return b ? { data: b, error: null } : { data: null, error: { message: "not found" } };
        },
        async remove(paths: string[]) {
          paths.forEach((p) => server.files.delete(p));
          return { error: null };
        },
      };
    },
  },
};

vi.mock("@/lib/config", async (orig) => ({ ...(await orig<object>()), CLOUD_ENABLED: true }));
vi.mock("@/lib/supabase/client", () => ({ supabase: () => fakeClient, authHeader: async () => ({}) }));
vi.stubGlobal("navigator", { onLine: true });

const { openDb, db, dbNameFor } = await import("@/lib/db/local");
const { syncNow } = await import("@/lib/sync/engine");
const { getSyncState } = await import("@/lib/sync/status");
const papers = await import("@/lib/data/papers");
const notes = await import("@/lib/data/notes");
const hl = await import("@/lib/data/highlights");
const tags = await import("@/lib/data/tags");
const files = await import("@/lib/data/files");
const plan = await import("@/lib/data/plan");
const Dexie = (await import("dexie")).default;

/** Simulate opening the app on a brand-new device. */
async function newDevice() {
  db().close();
  await Dexie.delete(dbNameFor("u1"));
  // openDb caches the instance; force a fresh one.
  openDb("other");
  return openDb("u1");
}

describe("sync engine", () => {
  beforeEach(async () => {
    server.tables.clear();
    server.files.clear();
    server.failUpserts = false;
    server.missing.clear();
    try {
      db().close();
    } catch {
      /* first run */
    }
    await Dexie.delete(dbNameFor("u1"));
    openDb("other");
    openDb("u1");
  });

  it("pushes local writes and pulls them on another device", async () => {
    const pdf = new Blob(["%PDF-1.4 fake"], { type: "application/pdf" });
    const p = await papers.createPaper({ title: "Sync me", authors: ["A. Author"], doi: "10.1/x" }, { blob: pdf, hash: "h1", pageCount: 3 });
    await notes.createNote({ paper_id: p.id, note_type: "quick", content: "a thought", page_number: 2 });
    await hl.createHighlight({ paper_id: p.id, page_number: 1, selected_text: "important", rects: [] });
    await tags.addTagToPaper(p.id, "ml");
    expect(await db().outbox.count()).toBe(6); // upload + paper + note + highlight + tag + link

    await syncNow();
    expect(await db().outbox.count()).toBe(0);
    expect(tableOf("papers").size).toBe(1);
    expect(tableOf("paper_tags").size).toBe(1);
    expect(server.files.has(`u1/${p.id}.pdf`)).toBe(true);
    expect(getSyncState().phase).toBe("idle");

    await newDevice();
    expect(await db().papers.count()).toBe(0);
    await syncNow();
    const pulled = await db().papers.get(p.id);
    expect(pulled?.title).toBe("Sync me");
    expect(await db().notes.count()).toBe(1);
    expect(await db().highlights.count()).toBe(1);
    expect(await db().paper_tags.count()).toBe(1);
    // PDF is fetched on demand and cached for offline use.
    expect(await files.hasLocalPdf(p.id)).toBe(false);
    const blob = await files.getPdfBlob(pulled!);
    expect(blob.size).toBe(pdf.size);
    expect(await files.hasLocalPdf(p.id)).toBe(true);
  });

  it("propagates edits and deletions (tombstones)", async () => {
    const p = await papers.createPaper({ title: "Edit me" });
    const n = await notes.createNote({ paper_id: p.id, note_type: "quick", content: "v1" });
    await syncNow();
    await notes.updateNoteContent(n.id, "v2", false);
    await notes.deleteNote(n.id);
    await syncNow();
    const remote = tableOf("notes").get(n.id)!;
    expect(remote.content).toBe("v2");
    expect(remote.deleted_at).toBeTruthy();
  });

  it("keeps working offline and catches up when back online", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    await papers.createPaper({ title: "Offline paper" });
    await syncNow();
    expect(getSyncState().phase).toBe("offline");
    expect(await db().outbox.count()).toBe(1);
    expect(tableOf("papers").size).toBe(0);

    vi.stubGlobal("navigator", { onLine: true });
    await syncNow();
    expect(await db().outbox.count()).toBe(0);
    expect(tableOf("papers").size).toBe(1);
  });

  it("keeps queued changes when the network drops mid-sync", async () => {
    await papers.createPaper({ title: "Flaky" });
    server.failUpserts = true;
    await syncNow();
    expect(getSyncState().phase).toBe("offline");
    expect(await db().outbox.count()).toBe(1);
    server.failUpserts = false;
    await syncNow();
    expect(await db().outbox.count()).toBe(0);
  });

  it("never overwrites an unpushed local edit with an older server copy", async () => {
    const p = await papers.createPaper({ title: "Original" });
    await syncNow();
    // Another device renames it on the server…
    const key = p.id;
    tableOf("papers").set(key, { ...tableOf("papers").get(key)!, title: "Server title", updated_at: nextTs() });
    // …while this device has a pending local edit that hasn't been pushed.
    server.failUpserts = true;
    await papers.updatePaper(p.id, { title: "Local title" });
    await syncNow(); // push fails (offline-like), so pull is skipped too
    expect((await db().papers.get(p.id))?.title).toBe("Local title");
    server.failUpserts = false;
    await syncNow();
    expect(tableOf("papers").get(key)!.title).toBe("Local title");
    expect((await db().papers.get(p.id))?.title).toBe("Local title");
  });

  it("detects duplicates by DOI and file hash", async () => {
    await papers.createPaper({ title: "Dup", doi: "10.5/ABC" }, { blob: new Blob(["%PDF"]), hash: "same" });
    expect((await papers.findDuplicates({ doi: "10.5/abc" })).length).toBe(1);
    expect((await papers.findDuplicates({ file_hash: "same" })).length).toBe(1);
    expect((await papers.findDuplicates({ doi: "10.5/other" })).length).toBe(0);
  });
});

describe("reading plan sync", () => {
  beforeEach(async () => {
    server.tables.clear();
    server.files.clear();
    server.failUpserts = false;
    server.missing.clear();
    try {
      db().close();
    } catch {
      /* first run */
    }
    await Dexie.delete(dbNameFor("u1"));
    openDb("other");
    openDb("u1");
  });

  it("syncs plan items to another device", async () => {
    const p = await papers.createPaper({ title: "Attention" });
    await plan.addToPlan({ day: "2026-12-09", paperId: p.id, goal: "Sections 1-3" });
    await plan.addToPlan({ day: "2026-12-09", title: "Skim related work" });
    await syncNow();
    await newDevice();
    await syncNow();
    const rows = (await db().reading_plan.toArray()).filter((r) => !r.deleted_at);
    expect(rows.map((r) => r.goal ?? r.title).sort()).toEqual(["Sections 1-3", "Skim related work"]);
  });

  it("keeps working before the plan table exists on the server, then catches up", async () => {
    server.missing.add("reading_plan");
    const p = await papers.createPaper({ title: "Kept" });
    await plan.addToPlan({ day: "2026-12-09", paperId: p.id });
    await syncNow();
    expect(getSyncState().phase).toBe("idle");
    expect(tableOf("papers").size).toBe(1); // everything else still syncs
    expect(await db().outbox.count()).toBe(1); // the plan item waits
    server.missing.delete("reading_plan");
    await syncNow();
    expect(tableOf("reading_plan").size).toBe(1);
    expect(await db().outbox.count()).toBe(0);
  });

  it("plans a paper once per day and moves it without duplicates", async () => {
    const p = await papers.createPaper({ title: "Once" });
    const a = await plan.addToPlan({ day: "2026-12-09", paperId: p.id });
    const b = await plan.addToPlan({ day: "2026-12-09", paperId: p.id });
    expect(b.existed).toBe(true);
    await plan.addToPlan({ day: "2026-12-10", paperId: p.id });
    await plan.movePlanItem(a.item.id, "2026-12-10");
    const alive = (await db().reading_plan.toArray()).filter((r) => !r.deleted_at);
    expect(alive.map((r) => r.day)).toEqual(["2026-12-10"]);
  });

  it("removes a paper's plan items when the paper is deleted", async () => {
    const p = await papers.createPaper({ title: "Gone" });
    await plan.addToPlan({ day: "2026-12-09", paperId: p.id });
    await papers.deletePaper(p.id);
    expect((await db().reading_plan.toArray()).filter((r) => !r.deleted_at)).toHaveLength(0);
  });
});
