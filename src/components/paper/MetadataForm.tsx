"use client";
import { Field, Input, Textarea } from "@/components/ui/Input";

export interface MetadataDraft {
  title: string;
  authors: string;
  publication: string;
  publication_date: string;
  doi: string;
  abstract: string;
  keywords: string;
  source_url: string;
}

export const emptyDraft = (): MetadataDraft => ({
  title: "",
  authors: "",
  publication: "",
  publication_date: "",
  doi: "",
  abstract: "",
  keywords: "",
  source_url: "",
});

export function splitAuthors(s: string) {
  return s
    .split(/\n|;/)
    .map((a) => a.trim())
    .filter(Boolean);
}

export function splitKeywords(s: string) {
  return s
    .split(/[,;\n]/)
    .map((a) => a.trim())
    .filter(Boolean);
}

export function MetadataForm({
  value,
  onChange,
  missing = [],
}: {
  value: MetadataDraft;
  onChange: (v: MetadataDraft) => void;
  /** Field names that couldn't be retrieved, shown with a gentle hint. */
  missing?: (keyof MetadataDraft)[];
}) {
  const set = (k: keyof MetadataDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    onChange({ ...value, [k]: e.target.value });
  const hint = (k: keyof MetadataDraft) => (missing.includes(k) ? "Not found. Add it if you know it." : undefined);
  return (
    <div className="space-y-4">
      <Field label="Title" hint={hint("title")}>
        <Textarea rows={2} required value={value.title} onChange={set("title")} className="font-serif text-[17px]" />
      </Field>
      <Field label="Authors" hint={hint("authors") ?? "One per line"}>
        <Textarea rows={Math.min(5, Math.max(2, value.authors.split("\n").length))} value={value.authors} onChange={set("authors")} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
        <Field label="Publication / venue" hint={hint("publication")}>
          <Input value={value.publication} onChange={set("publication")} />
        </Field>
        <Field label="Date" hint={hint("publication_date") ?? "YYYY or YYYY-MM-DD"}>
          <Input value={value.publication_date} onChange={set("publication_date")} placeholder="2024" inputMode="numeric" />
        </Field>
      </div>
      <Field label="DOI" hint={hint("doi")}>
        <Input value={value.doi} onChange={set("doi")} placeholder="10.xxxx/…" autoCapitalize="off" spellCheck={false} />
      </Field>
      <Field label="Abstract" hint={hint("abstract")}>
        <Textarea rows={5} value={value.abstract} onChange={set("abstract")} />
      </Field>
      <Field label="Keywords" hint="Comma separated">
        <Input value={value.keywords} onChange={set("keywords")} />
      </Field>
      <Field label="Source link">
        <Input value={value.source_url} onChange={set("source_url")} inputMode="url" autoCapitalize="off" spellCheck={false} />
      </Field>
    </div>
  );
}
