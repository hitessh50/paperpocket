"use client";
import { useEffect, useState, type ReactNode } from "react";
import { Cloud, FileText, HardDrive, LogOut, RefreshCw, Upload } from "lucide-react";
import { APP_NAME, CLOUD_ENABLED } from "@/lib/config";
import { cachedFilesSummary, clearCachedPdfs } from "@/lib/data/files";
import { exportMarkdown } from "@/lib/data/export";
import { ObsidianExportButtons } from "@/components/vault/ObsidianExportButtons";
import { BackupControls } from "@/components/settings/BackupControls";
import { importLocalLibrary, localLibrarySize } from "@/lib/data/migrate";
import { usePendingOutbox } from "@/lib/data/hooks";
import { formatBytes, relativeDate } from "@/lib/format";
import { syncNow } from "@/lib/sync/engine";
import { useSyncState } from "@/lib/sync/status";
import { setThemePref, useThemePref, type ThemePref } from "@/lib/theme";
import { useApp } from "@/components/providers/AppProvider";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/misc";
import { toast } from "@/components/ui/Toast";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-5">
      <h2 className="mb-4 text-[12px] font-medium tracking-[0.08em] text-ink-3 uppercase">{title}</h2>
      {children}
    </section>
  );
}

export default function SettingsPage() {
  const { mode, email, signOut } = useApp();
  const theme = useThemePref();
  const sync = useSyncState();
  const pending = usePendingOutbox();
  const [storage, setStorage] = useState<{ count: number; bytes: number } | null>(null);
  const [quota, setQuota] = useState<{ usage: number; quota: number; persisted: boolean } | null>(null);
  const [localCount, setLocalCount] = useState(0);

  const refresh = () => {
    void cachedFilesSummary().then(setStorage);
    void (async () => {
      const est = await navigator.storage?.estimate?.();
      const persisted = (await navigator.storage?.persisted?.()) ?? false;
      if (est) setQuota({ usage: est.usage ?? 0, quota: est.quota ?? 0, persisted });
    })();
  };
  useEffect(() => {
    refresh();
    void localLibrarySize().then(setLocalCount);
  }, []);

  return (
    <div className="mx-auto max-w-2xl space-y-5 px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-12 sm:px-8 sm:pt-10">
      <h1 className="mb-2 font-serif text-[2rem] leading-tight font-medium tracking-tight">Settings</h1>

      <Section title="Appearance">
        <div className="flex gap-2">
          {(["system", "light", "dark"] as ThemePref[]).map((t) => (
            <Chip key={t} active={theme === t} onClick={() => setThemePref(t)}>
              {t === "system" ? "Match device" : t === "light" ? "Light" : "Dark"}
            </Chip>
          ))}
        </div>
      </Section>

      <Section title="Account & sync">
        {mode === "local" ? (
          <div className="flex gap-3">
            <HardDrive size={20} className="mt-0.5 shrink-0 text-ink-3" />
            <div className="text-sm leading-relaxed text-ink-2">
              <p className="font-medium text-ink">On-device library</p>
              <p className="mt-1">
                Everything you save is stored privately in this browser and works offline. To sync between your phone
                and computer, connect a Supabase project (see the README: add <code className="text-[12px]">NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
                <code className="text-[12px]">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>). Your device library can then be imported into your account.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex gap-3">
              <Cloud size={20} className="mt-0.5 shrink-0 text-ink-3" />
              <div className="min-w-0 flex-1 text-sm">
                <p className="truncate font-medium text-ink">{email}</p>
                <p className="mt-0.5 text-ink-2">
                  {sync.phase === "syncing"
                    ? "Syncing…"
                    : sync.phase === "offline"
                      ? "Offline: changes are saved on this device and will sync later."
                      : sync.phase === "error"
                        ? sync.error
                        : sync.lastSyncedAt
                          ? `Last synced ${relativeDate(sync.lastSyncedAt).toLowerCase()}`
                          : "Ready"}
                  {!!pending && ` · ${pending} change${pending === 1 ? "" : "s"} waiting`}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => void syncNow()}>
                <RefreshCw size={14} /> Sync now
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void signOut()}>
                <LogOut size={14} /> Sign out
              </Button>
            </div>
            {localCount > 0 && (
              <div className="rounded-xl bg-accent-soft/60 p-4 text-sm">
                <p className="text-ink">
                  This device has {localCount} paper{localCount === 1 ? "" : "s"} saved before you signed in.
                </p>
                <Button
                  size="sm"
                  variant="primary"
                  className="mt-3"
                  onClick={async () => {
                    const n = await importLocalLibrary();
                    setLocalCount(0);
                    toast(`Imported ${n} papers. Uploading in the background.`);
                  }}
                >
                  <Upload size={14} /> Import into my account
                </Button>
              </div>
            )}
          </div>
        )}
      </Section>

      <Section title="Offline & storage">
        <div className="space-y-2 text-sm text-ink-2">
          <p>
            {storage ? `${storage.count} PDF${storage.count === 1 ? "" : "s"} on this device (${formatBytes(storage.bytes)})` : "…"}
          </p>
          {quota && (
            <p className="text-[13px] text-ink-3">
              Using {formatBytes(quota.usage)} of {formatBytes(quota.quota)} available ·{" "}
              {quota.persisted ? "protected from automatic clean-up" : "the browser may clear data if space runs low"}
            </p>
          )}
          <p className="text-[13px] text-ink-3">
            Papers you open are kept for offline reading. Notes and highlights always work offline.
          </p>
        </div>
        {CLOUD_ENABLED && (
          <Button
            size="sm"
            variant="danger"
            className="mt-4"
            onClick={async () => {
              await clearCachedPdfs();
              refresh();
              toast("Downloaded PDFs removed from this device");
            }}
          >
            Remove downloaded PDFs
          </Button>
        )}
      </Section>

      <Section title="Backup">
        <BackupControls />
      </Section>

      <Section title="Export">
        <p className="mb-4 text-sm text-ink-2">All your notes, thoughts, highlights and AI answers as one readable file.</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => void exportMarkdown()}>
            <FileText size={14} /> Notes as Markdown
          </Button>
          <ObsidianExportButtons />
        </div>
        <p className="mt-3 text-[12.5px] text-ink-3">
          The Obsidian vault is a .zip: unzip it and choose &ldquo;Open folder as vault&rdquo; in Obsidian. Your vault notes,
          daily notes and one note per paper (details, notebook, highlights, AI answers) keep their [[links]].
        </p>
      </Section>

      <p className="pt-4 text-center text-[12px] text-ink-3">
        {APP_NAME} · {mode === "local" ? "on-device mode" : "cloud sync"}
      </p>
    </div>
  );
}
