// @vitest-environment jsdom
// jsdom for the same reason as content.test.ts: DOMPurify silently degrades
// to a no-op under happy-dom.
import { expect, test } from "vitest";
import { plainExcerpt } from "./excerpt";

test("paragraphs join with a single space", () => {
  expect(plainExcerpt("<p>one</p><p>two</p>")).toBe("one two");
});

test("a line break becomes a space", () => {
  expect(plainExcerpt("<p>one<br>two</p>")).toBe("one two");
});

test("quotes and preformatted blocks keep only their text", () => {
  expect(
    plainExcerpt("<blockquote><p>quoted</p></blockquote><pre>a  \n b</pre>"),
  ).toBe("quoted a b");
});

test("a link keeps only its text", () => {
  expect(
    plainExcerpt('<p>see <a href="https://example.test/x">this</a></p>'),
  ).toBe("see this");
});

test("a shortcode survives as text", () => {
  expect(plainExcerpt("<p>hi :blob:</p>")).toBe("hi :blob:");
});

test("the quote-inline span is dropped", () => {
  expect(
    plainExcerpt(
      '<p>body<span class="quote-inline"><br>RE: <a href="https://example.test/q">q</a></span></p>',
    ),
  ).toBe("body");
});

test("an empty body is an empty excerpt", () => {
  expect(plainExcerpt("")).toBe("");
});
