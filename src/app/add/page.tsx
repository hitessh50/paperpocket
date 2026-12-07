"use client";
import { Suspense } from "react";
import { AddPaper } from "@/components/library/AddPaper";
import { Spinner } from "@/components/ui/misc";

export default function AddPage() {
  return (
    <Suspense fallback={<div className="grid h-60 place-items-center"><Spinner /></div>}>
      <AddPaper />
    </Suspense>
  );
}
