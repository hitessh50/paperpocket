"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Reader } from "@/components/reader/Reader";
import { Spinner } from "@/components/ui/misc";

function Inner() {
  const params = useSearchParams();
  const id = params.get("id");
  const page = Number(params.get("page")) || null;
  if (!id) return <p className="p-8 text-ink-2">No paper selected.</p>;
  return <Reader key={`${id}:${page}:${params.get("hl")}`} id={id} startPage={page} highlightId={params.get("hl")} />;
}

export default function ReadPage() {
  return (
    <Suspense fallback={<div className="grid min-h-dvh place-items-center"><Spinner /></div>}>
      <Inner />
    </Suspense>
  );
}
