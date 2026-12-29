import { renderContent } from "./content";

// Elements whose boundary reads as a break between words when the body is
// flattened to one line.
const BREAKS = new Set([
  "P",
  "DIV",
  "BR",
  "BLOCKQUOTE",
  "PRE",
  "LI",
  "UL",
  "OL",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
]);

const collectText = (node: Node, parts: string[]): void => {
  if (node.nodeType === Node.TEXT_NODE) {
    parts.push(node.textContent ?? "");
    return;
  }
  const breaks = node instanceof Element && BREAKS.has(node.tagName);
  if (breaks) parts.push(" ");
  for (const child of node.childNodes) collectText(child, parts);
  if (breaks) parts.push(" ");
};

/**
 * A status body as one line of plain text, for a short excerpt under a
 * notification: paragraphs, line breaks and runs of whitespace collapse to
 * single spaces, links and quotes keep only their text.
 *
 * The body goes through `renderContent` first, so sanitizing
 * (docs/architecture/html-sanitizing.md), the failed-parse fallback and the
 * quote-inline strip stay in that one place. No emoji list is passed, so
 * `:shortcode:` survives as text for the caller's EmojiText to turn into
 * images.
 */
export const plainExcerpt = (html: string): string => {
  const parts: string[] = [];
  collectText(renderContent(html, { emojis: [], hasQuoteCard: true }), parts);
  return parts.join("").replace(/\s+/g, " ").trim();
};
