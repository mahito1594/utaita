// Fails when a document or a code comment points at something that is not
// there. The documents describe the current state of the repository, so a
// dead pointer means a file moved or went away without its references.
//
// Checked, over tracked files only:
//   1. Markdown: relative links resolve, and a `#fragment` names a heading
//      of the target file (slugs as GitHub generates them).
//   2. Markdown: a backticked path that starts at a top-level entry of the
//      repository exists. Sections headed "Rejected alternatives" are
//      skipped, because they name paths that were deliberately not created.
//   3. Markdown, and the code and config files matched by CODE_FILE: no
//      retired decision-record number. In code and config, also no `docs/…`
//      path that does not exist. Files of any other kind are not read.
//      `.env.example` is among them: a pattern that matched it would also
//      match the untracked `.env` files, which hold credentials.
//   4. docs/design.md holds no hex color; values live in panda.config.ts.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import GithubSlugger from "github-slugger";

const SKIPPED_SECTION = /^Rejected alternatives$/;
const CODE_FILE = /\.(ts|tsx|mjs|cjs|js|json|grit|ya?ml|toml|css|html)$/;
const GENERATED = new Set([
  "src/api/schema.d.ts",
  "openapi.json",
  "pnpm-lock.yaml",
]);

const tracked = execFileSync("git", ["ls-files"], { encoding: "utf8" })
  .split("\n")
  .filter(Boolean)
  .filter((file) => existsSync(file) && !GENERATED.has(file));
const topLevel = new Set(tracked.map((file) => file.split("/")[0]));

const problems = [];
const report = (file, text, index, kind, detail) => {
  const line = text.slice(0, index).split("\n").length;
  problems.push(`${file}:${line} ${kind}: ${detail}`);
};

// Replaces every character except newlines with a space, so that what is
// blanked cannot match and line numbers stay the same.
const blank = (text) => text.replace(/[^\n]/g, " ");

// A fence may be indented (inside a list item) and may use tildes; it closes
// on a line that repeats its opening run.
const blankFences = (text) =>
  text.replace(/^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]*\1/gm, blank);

// Inline code is not a link, even when it contains `](`.
const blankInlineCode = (text) => text.replace(/`[^`\n]+`/g, blank);

// Blanks each section whose heading matches, through to the next heading of
// the same or a higher level.
const blankSections = (text, heading) => {
  let skipLevel = 0;
  return text
    .split("\n")
    .map((line) => {
      const match = line.match(/^(#{1,6})\s+(.*)$/);
      if (match) {
        const level = match[1].length;
        if (skipLevel && level <= skipLevel) skipLevel = 0;
        if (!skipLevel && heading.test(match[2].trim())) skipLevel = level;
      }
      return skipLevel ? blank(line) : line;
    })
    .join("\n");
};

const anchorCache = new Map();
const anchorsOf = (file) => {
  if (!anchorCache.has(file)) {
    const slugger = new GithubSlugger();
    const text = blankFences(readFileSync(file, "utf8"));
    const anchors = new Set();
    for (const match of text.matchAll(/^#{1,6}\s+(.+?)\s*$/gm)) {
      // The slug is made from the heading's text, without link targets and
      // without the backticks and emphasis marks around its words.
      const title = match[1]
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/[`*]/g, "");
      anchors.add(slugger.slug(title));
    }
    anchorCache.set(file, anchors);
  }
  return anchorCache.get(file);
};

// Inline links `[text](target "title")`, with or without angle brackets
// around the target, and reference definitions `[id]: target`.
const LINK =
  /\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)|^[ \t]*\[[^\]]+\]:\s*<?([^\s>]+)>?/gm;

const checkLinks = (file, source) => {
  const text = blankInlineCode(source);
  for (const match of text.matchAll(LINK)) {
    const destination = match[1] ?? match[2];
    const [target, fragment] = destination.split("#");
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
    // A target that starts with a slash is read from the repository root.
    const path = !target
      ? file
      : target.startsWith("/")
        ? normalize(target.slice(1))
        : normalize(join(dirname(file), target));
    if (!existsSync(path)) {
      report(file, text, match.index, "broken link", destination);
    } else if (
      fragment &&
      path.endsWith(".md") &&
      !anchorsOf(path).has(fragment)
    ) {
      report(file, text, match.index, "broken anchor", destination);
    }
  }
};

const checkBacktickedPaths = (file, text) => {
  const prose = blankSections(text, SKIPPED_SECTION);
  // A trailing slash or a `:line` suffix is not part of the path.
  const path =
    /`([A-Za-z0-9_.@-]+\/[A-Za-z0-9_.@/-]*[A-Za-z0-9_-])\/?(?::\d+)?`/g;
  for (const match of prose.matchAll(path)) {
    if (!topLevel.has(match[1].split("/")[0])) continue;
    if (!existsSync(match[1])) {
      report(file, prose, match.index, "missing path", match[1]);
    }
  }
};

const checkRetiredRecordNumbers = (file, text) => {
  for (const match of text.matchAll(/ADR-\d{4}/g)) {
    report(file, text, match.index, "retired record number", match[0]);
  }
};

// `docs/` inside a URL (…/en-US/docs/Web/CSS/position) is not a repository
// path, so the match must not continue a longer path or host name.
const checkDocsPathsInCode = (file, text) => {
  // A leading `./` is the one prefix that still names the repository's own
  // directory.
  const path =
    /(?:(?<![\w./-])|(?<=(?<![\w.])\.\/))docs\/[A-Za-z0-9_./-]*[A-Za-z0-9]/g;
  for (const match of text.matchAll(path)) {
    if (!existsSync(match[0])) {
      report(file, text, match.index, "missing docs path", match[0]);
    }
  }
};

// Three or four hex digits also read as an issue number (#189), so the short
// forms count only when they contain a letter. A link fragment (`#add-token`,
// `design.md#face`) is not a color: it follows a word character or an opening
// parenthesis, or continues with a hyphen.
const checkNoHexColors = (file, text) => {
  const hex =
    /(?<![\w(])#(?:[0-9a-f]{8}|[0-9a-f]{6}|(?=[0-9a-f]{3,4}\b)[0-9]*[a-f][0-9a-f]*)\b(?!-)/gi;
  for (const match of text.matchAll(hex)) {
    report(file, text, match.index, "hex color", match[0]);
  }
};

for (const file of tracked) {
  if (file.endsWith(".md")) {
    const text = blankFences(readFileSync(file, "utf8"));
    checkLinks(file, text);
    checkBacktickedPaths(file, text);
    checkRetiredRecordNumbers(file, text);
    if (file === "docs/design.md") checkNoHexColors(file, text);
  } else if (CODE_FILE.test(file)) {
    const text = readFileSync(file, "utf8");
    checkRetiredRecordNumbers(file, text);
    checkDocsPathsInCode(file, text);
  }
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  console.error(`\ncheck-docs: ${problems.length} problem(s)`);
  process.exit(1);
}
console.log("check-docs: no dead links, paths, or retired record numbers");
