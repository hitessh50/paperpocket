/**
 * Turns positioned PDF text runs into readable paragraphs.
 * Pure (no PDF.js dependency) so it can be unit tested.
 */
export interface Run {
  str: string;
  x: number;
  /** Baseline y in PDF space (grows upwards). */
  y: number;
  w: number;
  h: number;
  eol: boolean;
}

interface Line {
  text: string;
  x: number;
  y: number;
  h: number;
  right: number;
}

function median(nums: number[]) {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

export function runsToLines(runs: Run[]): Line[] {
  const lines: Line[] = [];
  let cur: Line | null = null;
  for (const r of runs) {
    if (!r.str && !r.eol) continue;
    const sameLine = cur && Math.abs(cur.y - r.y) < Math.max(2, Math.min(cur.h, r.h || cur.h) * 0.5);
    if (!cur || !sameLine) {
      if (cur && cur.text.trim()) lines.push(cur);
      cur = { text: r.str, x: r.x, y: r.y, h: r.h, right: r.x + r.w };
    } else {
      const gap = r.x - cur.right;
      const needsSpace = gap > (r.h || cur.h) * 0.15 && !cur.text.endsWith(" ") && !r.str.startsWith(" ");
      cur.text += (needsSpace ? " " : "") + r.str;
      cur.right = Math.max(cur.right, r.x + r.w);
      cur.h = Math.max(cur.h, r.h);
    }
    if (r.eol && cur) {
      if (cur.text.trim()) lines.push(cur);
      cur = null;
    }
  }
  if (cur && cur.text.trim()) lines.push(cur);
  return lines.map((l) => ({ ...l, text: l.text.replace(/\s+/g, " ").trim() }));
}

function joinLines(a: string, b: string) {
  // De-hyphenate "exam-" + "ple" → "example" (only for lowercase continuation).
  if (/[a-z]-$/.test(a) && /^[a-z]/.test(b)) return a.slice(0, -1) + b;
  return `${a} ${b}`;
}

export function linesToParagraphs(lines: Line[]): string[] {
  if (!lines.length) return [];
  const gaps: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    const g = lines[i - 1].y - lines[i].y;
    if (g > 0) gaps.push(g);
  }
  const typicalGap = median(gaps) || median(lines.map((l) => l.h)) * 1.2 || 12;
  const typicalH = median(lines.map((l) => l.h)) || 10;
  const typicalRight = median(lines.map((l) => l.right));

  const paras: string[] = [];
  let buf = lines[0].text;
  for (let i = 1; i < lines.length; i++) {
    const prev = lines[i - 1];
    const line = lines[i];
    const gap = prev.y - line.y;
    const bigGap = gap > typicalGap * 1.45 || gap < -typicalH * 2; // new block or column jump
    const fontChange = Math.abs(line.h - prev.h) > typicalH * 0.3;
    const prevShortEnd = prev.right < typicalRight * 0.85 && /[.:!?)"”]$/.test(prev.text);
    const indent = line.x - prev.x > typicalH * 0.8 && /[.:!?"”]$/.test(prev.text);
    if (bigGap || fontChange || prevShortEnd || indent) {
      paras.push(buf);
      buf = line.text;
    } else {
      buf = joinLines(buf, line.text);
    }
  }
  paras.push(buf);
  return paras.map((p) => p.trim()).filter((p) => p.length > 0);
}

export function runsToPageText(runs: Run[]): string {
  return linesToParagraphs(runsToLines(runs)).join("\n\n");
}
