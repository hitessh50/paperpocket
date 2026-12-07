"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { PaperDetail } from "@/components/paper/PaperDetail";
import { Spinner } from "@/components/ui/misc";

function Inner() {
  const id = useSearchParams().get("id");
  if (!id) return <p className="p-8 text-ink-2">No paper selected.</p>;
  return <PaperDetail key={id} id={id} />;
}

export default function PaperPage() {
  return (
    <Suspense fallback={<div className="grid h-60 place-items-center"><Spinner /></div>}>
      <Inner />
    </Suspense>
  );
}
