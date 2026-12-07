"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Home, Library, NotebookPen, Plus, Search, Settings } from "lucide-react";
import { APP_NAME } from "@/lib/config";
import { routes } from "@/lib/nav";
import { cn } from "@/components/ui/cn";
import { SyncBadge } from "./SyncBadge";
import { Logo } from "./Logo";
import { AiReturnBanner } from "@/components/ai/AiReturnBanner";

const items = [
  { href: routes.home, label: "Home", icon: Home },
  { href: routes.library, label: "Library", icon: Library },
  { href: routes.notes, label: "Notes", icon: NotebookPen },
  { href: routes.search, label: "Search", icon: Search },
];

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  // The reader is a full-screen, distraction-free surface.
  if (path.startsWith("/read"))
    return (
      <>
        {children}
        <AiReturnBanner />
      </>
    );
  const isActive = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));

  return (
    <div className="min-h-dvh md:flex">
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

      <main className="min-w-0 flex-1 pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-0">{children}</main>
      <AiReturnBanner />

      {/* Mobile bottom navigation */}
      <nav
        aria-label="Main"
        className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line/70 bg-bg/85 backdrop-blur-xl backdrop-saturate-150 md:hidden"
      >
        <div className="mx-auto grid h-[4.25rem] max-w-md grid-cols-5 items-center px-2">
          {items.slice(0, 2).map((it) => (
            <NavItem key={it.href} {...it} active={isActive(it.href)} />
          ))}
          <div className="flex justify-center">
            <Link
              href={routes.add}
              aria-label="Add paper"
              className="grid h-[3.25rem] w-[3.25rem] place-items-center rounded-full bg-accent text-accent-ink shadow-[0_6px_20px_-6px_var(--accent)] ring-4 ring-bg transition active:scale-95"
            >
              <Plus size={24} strokeWidth={2.2} />
            </Link>
          </div>
          {items.slice(2).map((it) => (
            <NavItem key={it.href} {...it} active={isActive(it.href)} />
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
}: {
  href: string;
  label: string;
  icon: typeof Home;
  active: boolean;
}) {
  return (
    <Link
      href={href}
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
