"use client";
const ALLOWED = new Set([
  "P", "BR", "H1", "H2", "H3", "STRONG", "B", "EM", "I", "U", "S", "UL", "OL", "LI",
  "BLOCKQUOTE", "CODE", "PRE", "HR", "A", "SPAN",
]);

/** Allow-list sanitiser for note HTML before rendering it outside the editor. */
export function sanitizeHtml(html: string): string {
  if (typeof DOMParser === "undefined" || !html) return "";
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const walk = (el: Element) => {
    for (const child of [...el.children]) {
      if (["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "TEMPLATE"].includes(child.tagName)) {
        child.remove();
        continue;
      }
      walk(child); // sanitise descendants first, so unwrapping can't leak them
      if (!ALLOWED.has(child.tagName)) {
        child.replaceWith(...child.childNodes);
        continue;
      }
      for (const attr of [...child.attributes]) {
        const ok = child.tagName === "A" && attr.name === "href" && /^(https?:|mailto:)/i.test(attr.value.trim());
        if (!ok) child.removeAttribute(attr.name);
      }
      if (child.tagName === "A") child.setAttribute("rel", "noopener noreferrer");
    }
  };
  const root = doc.body.firstElementChild!;
  walk(root);
  return root.innerHTML;
}
