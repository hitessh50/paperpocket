"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { hasPendingUpdate } from "@/lib/pwa/register";
import { Home, Library, Network, NotebookPen, Plus, Search, Settings } from "lucide-react";
import { APP_NAME } from "@/lib/config";
import { routes } from "@/lib/nav";
import { cn } from "@/components/ui/cn";
import { SyncBadge } from "./SyncBadge";
import { Logo } from "./Logo";
import { AiReturnBanner } from "@/components/ai/AiReturnBanner";
import { PlanButton } from "@/components/plan/PlanButton";
import { QuickSwitcher } from "@/components/vault/QuickSwitcher";

const items = [
  { href: routes.home, label: "Home", icon: Home },
  { href: routes.library, label: "Library", icon: Library },
  { href: routes.vault, label: "Notes", icon: NotebookPen },
  { href: routes.vaultGraph(), label: "Graph", icon: Network },
  { href: routes.search, label: "Search", icon: Search },
];

/** Phone bottom bar: Search lives at the top of Home instead. */
const barItems = items.filter((it) => it.href !== routes.search);

/**
 * Instant feedback for navigation: the tapped tab lights up and a thin bar
 * runs along the top until the new screen arrives. If it hasn't arrived in
 * 6 s (very slow network, or a stale version), fall back to a full page load
 * so a tap is never silently lost.
 */
function useNavFeedback(path: string) {
  const [pending, setPending] = useState<{ href: string; from: string } | null>(null);
  const target = pending && pending.from === path ? pending.href : null;
  useEffect(() => {
    if (!target) return;
    const t = setTimeout(() => location.assign(target), 6000);
    return () => clearTimeout(t);
  }, [target]);
  const onNav = (href: string) => (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    const samePage = href === "/" ? path === "/" : path === href;
    if (samePage) return;
    if (hasPendingUpdate()) {
      // A new version took over: load the next screen fresh rather than mixing versions.
      e.preventDefault();
      location.assign(href);
      return;
    }
    setPending({ href, from: path });
  };
  return { target, onNav };
}

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { target, onNav } = useNavFeedback(path);
  // The reader is a full-screen, distraction-free surface.
  if (path.startsWith("/read"))
    return (
      <>
        {children}
        <AiReturnBanner />
      </>
    );
  const shown = target ?? path;
  const isActive = (href: string) =>
    href === "/" ? shown === "/" : (shown.startsWith(href) && !(href === routes.vault && shown.startsWith(routes.vaultGraph()))) ||
        (href === routes.vault && shown.startsWith(routes.notes));

  return (
    <div className="min-h-dvh md:flex">
      {target && (
        <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-50 h-[3px] overflow-hidden">
          <div className="nav-progress h-full w-1/3 rounded-full bg-accent" />
        </div>
      )}
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-line bg-bg px-4 py-6 md:flex">
        <Link href="/" className="mb-8 flex items-center gap-2.5 px-2">
          <Logo className="h-8 w-8" />
          <span className="font-serif text-xl font-medium tracking-tight">{APP_NAME}</span>
        </Link>
        <Link
          href={routes.add}
          className="mb-6 flex h-10 items-center justify-center gap-2 rounded-xl bg-accent text-sm font-medium text-accent-ink shadow-sm transition hover:brightness-110"
        >
          <Plus size={17} /> Add paper
        </Link>
        <nav className="flex flex-col gap-0.5">
          {items.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              onClick={onNav(href)}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2 text-[14px] transition-colors",
                isActive(href) ? "bg-accent-soft font-medium text-accent" : "text-ink-2 hover:bg-surface-2/70 hover:text-ink",
              )}
            >
              <Icon size={17} strokeWidth={isActive(href) ? 2.2 : 1.8} />
              {label}
            </Link>
          ))}
        </nav>
        <div className="mt-auto flex flex-col gap-2">
          <SyncBadge />
          <Link
            href={routes.settings}
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-[14px]",
              isActive(routes.settings) ? "bg-surface-2 text-ink" : "text-ink-2 hover:text-ink",
            )}
          >
            <Settings size={17} /> Settings
          </Link>
        </div>
      </aside>

      <main className="min-w-0 flex-1 pb-[calc(9rem+env(safe-area-inset-bottom))] md:pb-24">{children}</main>
      {!path.startsWith("/add") && !path.startsWith("/vault/graph") && <PlanButton />}
      <AiReturnBanner />
      <QuickSwitcher />

      {/* Mobile bottom navigation */}
      <nav
        aria-label="Main"
        className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line/70 bg-bg/85 backdrop-blur-xl backdrop-saturate-150 md:hidden"
      >
        <div className="mx-auto grid h-[4.25rem] max-w-md grid-cols-5 items-center px-2">
          {barItems.slice(0, 2).map((it) => (
            <NavItem key={it.href} {...it} active={isActive(it.href)} onClick={onNav(it.href)} />
          ))}
          <div className="flex justify-center">
            <Link
              href={routes.add}
              onClick={onNav(routes.add)}
              aria-label="Add paper"
              className="grid h-[3.25rem] w-[3.25rem] place-items-center rounded-full bg-accent text-accent-ink shadow-[0_6px_20px_-6px_var(--accent)] ring-4 ring-bg transition active:scale-95"
            >
              <Plus size={24} strokeWidth={2.2} />
            </Link>
          </div>
          {barItems.slice(2).map((it) => (
            <NavItem key={it.href} {...it} active={isActive(it.href)} onClick={onNav(it.href)} />
          ))}
        </div>
      </nav>
    </div>
  );
}

function NavItem({
  href,
  label,
  icon: Icon,
  active,
  onClick,
}: {
  href: string;
  label: string;
  icon: typeof Home;
  active: boolean;
  onClick: (e: MouseEvent) => void;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex flex-col items-center gap-1 py-1 text-[10.5px] font-medium tracking-wide transition-colors",
        active ? "text-ink" : "text-ink-3 active:text-ink-2",
      )}
    >
      <span
        className={cn(
          "grid h-8 w-14 place-items-center rounded-full transition-colors duration-200",
          active ? "bg-accent-soft text-accent" : "",
        )}
      >
        <Icon size={20} strokeWidth={active ? 2.1 : 1.7} />
      </span>
      {label}
    </Link>
  );
}
