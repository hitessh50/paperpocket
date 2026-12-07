"use client";
import { db } from "../db/local";
import { uuid } from "../db/ids";
import type { Highlight, HighlightColor, NormRect } from "../types";
import { baseRow, putRow, softDelete } from "./write";

export async function createHighlight(input: {
  paper_id: string;
  page_number: number;
  selected_text: string;
  rects: NormRect[];
  color?: HighlightColor;
  annotation?: string | null;
}): Promise<Highlight> {
  const h: Highlight = {
    ...baseRow(),
    id: uuid(),
    paper_id: input.paper_id,
    page_number: input.page_number,
    selected_text: input.selected_text.replace(/\s+/g, " ").trim(),
    rects: input.rects,
    color: input.color ?? "yellow",
    annotation: input.annotation?.trim() || null,
  };
  return putRow("highlights", h);
}

export async function updateHighlight(id: string, patch: Partial<Pick<Highlight, "annotation" | "color">>) {
  const cur = await db().highlights.get(id);
  if (!cur) return;
  return putRow("highlights", {
    ...cur,
    ...patch,
    annotation: patch.annotation !== undefined ? patch.annotation?.trim() || null : cur.annotation,
  });
}

export async function deleteHighlight(id: string) {
  const cur = await db().highlights.get(id);
  if (cur) await softDelete("highlights", cur);
}
