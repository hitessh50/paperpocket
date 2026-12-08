"use client";
import Link from "next/link";
import { cn } from "@/components/ui/cn";

/** Switch between the vault (your own linked notes) and notes taken on papers. */
export function NotesTabs({ active }: { active: "vault" | "papers" }) {
  const tab = (href: string, label: string, on: boolean) => (
    <Link
      href={href}
      aria-current={on ? "page" : undefined}
      className={cn(
        "flex-1 rounded-lg py-1.5 text-center text-[13.5px] font-medium transition-colors",
        on ? "bg-surface text-ink shadow-sm" : "text-ink-3 hover:text-ink-2",
      )}
    >
      {label}
    </Link>
  );
  return (
    <div className="mb-5 flex rounded-xl bg-surface-2 p-1" role="tablist" aria-label="Notes">
      {tab("/vault", "Vault", active === "vault")}
      {tab("/notes", "From papers", active === "papers")}
    </div>
  );
}
