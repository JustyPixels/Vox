export type SafeSegment =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "link"; href: string; label: string };

const SAFE_URL_RE = /(?:https?:\/\/|mailto:)[^\s<>"'`]+/gi;

function stripTrailingPunctuation(raw: string): { url: string; trailing: string } {
  let url = raw;
  let trailing = "";
  while (url.length > 0 && /[.,!?;:)\]]$/.test(url)) {
    const last = url[url.length - 1];
    if (last === ")" && (url.match(/\(/g)?.length ?? 0) >= (url.match(/\)/g)?.length ?? 0)) {
      break;
    }
    trailing = last + trailing;
    url = url.slice(0, -1);
  }
  return { url, trailing };
}

function isAllowedHref(candidate: string): boolean {
  try {
    const parsed = new URL(candidate);
    return (
      parsed.protocol === "https:" || parsed.protocol === "http:" || parsed.protocol === "mailto:"
    );
  } catch {
    return false;
  }
}

function parseUrlsInText(text: string): SafeSegment[] {
  const out: SafeSegment[] = [];
  let lastIndex = 0;
  SAFE_URL_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = SAFE_URL_RE.exec(text)) !== null) {
    const start = match.index;
    if (start > lastIndex) {
      out.push({ type: "text", text: text.slice(lastIndex, start) });
    }
    const { url, trailing } = stripTrailingPunctuation(match[0]);
    if (url && isAllowedHref(url)) {
      out.push({ type: "link", href: url, label: url });
      if (trailing) {
        out.push({ type: "text", text: trailing });
      }
    } else {
      out.push({ type: "text", text: match[0] });
    }
    lastIndex = start + match[0].length;
  }

  if (lastIndex < text.length) {
    out.push({ type: "text", text: text.slice(lastIndex) });
  }
  return out;
}

/**
 * Parses message text into safe inline code spans and allowlisted `https:` / `http:` / `mailto:` links.
 * Never emits raw HTML or `javascript:` / `data:` / `vbscript:` / `file:` links.
 */
export function parseSafeMessageSegments(text: string): SafeSegment[] {
  if (!text) return [];
  const out: SafeSegment[] = [];
  let idx = 0;

  while (idx < text.length) {
    const open = text.indexOf("`", idx);
    if (open === -1) {
      out.push(...parseUrlsInText(text.slice(idx)));
      break;
    }
    const close = text.indexOf("`", open + 1);
    if (close === -1) {
      out.push(...parseUrlsInText(text.slice(idx)));
      break;
    }
    if (open > idx) {
      out.push(...parseUrlsInText(text.slice(idx, open)));
    }
    const codeText = text.slice(open + 1, close);
    if (codeText.length > 0) {
      out.push({ type: "code", text: codeText });
    } else {
      out.push({ type: "text", text: "``" });
    }
    idx = close + 1;
  }

  return mergeAdjacentText(out);
}

function mergeAdjacentText(segments: SafeSegment[]): SafeSegment[] {
  const merged: SafeSegment[] = [];
  for (const seg of segments) {
    const prev = merged[merged.length - 1];
    if (seg.type === "text" && prev?.type === "text") {
      prev.text += seg.text;
    } else {
      merged.push(seg);
    }
  }
  return merged;
}
