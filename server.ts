import { spawn } from "node:child_process";
import { existsSync, watch } from "node:fs";
import { cp, mkdir, readdir, rename, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
// GitHub's emoji shortcodes (":tada:" -> 🎉), generated from the gemoji database.
import emojiMap from "./emojis.json";

const EMOJIS: Record<string, string> = emojiMap;

const MD_OPTIONS = { autolinks: true, headings: { ids: true } };

// Live reload is on by default; start with LIVE_RELOAD=0 to turn it off.
const LIVE_RELOAD = process.env.LIVE_RELOAD !== "0";

// What to show is the argument, or MDBUN_OPEN where there is none: that is how `md` names
// it, because Termux's grun, which runs bun there, passes its arguments on unquoted, and a
// path with a space in it arrived as its first word only.
const arg = process.argv[2] ?? process.env.MDBUN_OPEN;
if (!arg || arg === "-h" || arg === "--help") {
  console.error("Usage: bun run server.ts <file.md | folder>   (PORT=3000 by default)");
  process.exit(arg ? 0 : 1);
}

/** "file", "dir", or null if the path doesn't exist. */
async function kindOf(path: string): Promise<"file" | "dir" | null> {
  try {
    return (await stat(path)).isDirectory() ? "dir" : "file";
  } catch {
    return null;
  }
}

/**
 * A Markdown file that doesn't exist yet, in a folder that does, is a new note: `md note.md`
 * shows it as an empty page that opens the editor (see EDIT_HEAD), and the file is made when
 * it is first saved. Until then it is only in this list. Anything else that isn't there stays
 * not found.
 */
const newNotes = new Set<string>();

async function newNote(path: string): Promise<"file" | "dir" | null> {
  const kind = await kindOf(path);
  if (kind || !/\.(md|markdown)$/i.test(path) || (await kindOf(dirname(path))) !== "dir") return kind;
  newNotes.add(path);
  return "file";
}

/** What a page's file holds: nothing for a new note that hasn't been saved yet. */
async function textOf(path: string): Promise<string> {
  if (newNotes.has(path) && !(await Bun.file(path).exists())) return "";
  return Bun.file(path).text();
}

const FILE = resolve(arg);
const FILE_KIND = await newNote(FILE);
if (!FILE_KIND) {
  console.error(`Not found: ${FILE}`);
  process.exit(1);
}

const PORT = Number(process.env.PORT ?? 3000);

const CSS = `
  /* Light or dark follows the system unless the page's toggle set data-theme on <html>. */
  :root { color-scheme: light dark; }
  :root[data-theme="light"] { color-scheme: light; }
  :root[data-theme="dark"] { color-scheme: dark; }
  body { background: Canvas; color: CanvasText; }
  /* (a word longer than a line, such as a web address on a phone, is broken: the page is
     not made wider than the window for it) */
  /* (as wide as the lines of the book's PDF, where pdf2md has measured them: see measureOf)
     The size of the text can be set (--text on <html>, 1 if not: see mdTextSize in
     THEME_HEAD). The prose takes it, and with the prose what is sized by it: its formulas,
     and the width of its lines, so that they break where they did. The buttons and the
     dialogs' own words, sized in rem, stay as they are: smaller text is not to make them
     harder to press. */
  :root { --line: calc(var(--measure, 47.5rem) * var(--text, 1)); }
  body { max-width: var(--line); margin: 2rem auto; padding: 0 1rem;
         font: calc(1rem * var(--text, 1))/1.6 "mdBun Greek", system-ui, sans-serif; overflow-wrap: break-word; }
  /* (paper is not the screen the size was set for) */
  @media print { :root { --text: 1 !important; } }
  /* The types of a book (see FACES), and Greek letters for the system's type: in many a
     sans-serif type ν is v with a curve, not to be told apart at the size of text. */
  @font-face { font-family: "mdBun Greek"; font-style: normal; font-weight: 400 700;
               src: url("/__fonts/STIXTwoText.woff2") format("woff2");
               unicode-range: U+0370-03FF, U+1F00-1FFF; }
  @font-face { font-family: "mdBun Greek"; font-style: italic; font-weight: 400 700;
               src: url("/__fonts/STIXTwoText-Italic.woff2") format("woff2");
               unicode-range: U+0370-03FF, U+1F00-1FFF; }
  @font-face { font-family: "STIX Two Text"; font-style: normal; font-weight: 400 700;
               src: url("/__fonts/STIXTwoText.woff2") format("woff2"); }
  @font-face { font-family: "STIX Two Text"; font-style: italic; font-weight: 400 700;
               src: url("/__fonts/STIXTwoText-Italic.woff2") format("woff2"); }
  @font-face { font-family: "CMU Serif"; font-style: normal; font-weight: 400;
               src: url("/__fonts/cmunrm.woff2") format("woff2"); }
  @font-face { font-family: "CMU Serif"; font-style: italic; font-weight: 400;
               src: url("/__fonts/cmunti.woff2") format("woff2"); }
  @font-face { font-family: "CMU Serif"; font-style: normal; font-weight: 700;
               src: url("/__fonts/cmunbx.woff2") format("woff2"); }
  @font-face { font-family: "CMU Serif"; font-style: italic; font-weight: 700;
               src: url("/__fonts/cmunbi.woff2") format("woff2"); }
  /* (TeX sets small Greek letters in its math italic, and CMU Serif's are no help: its upright
     ν is a v, its italic θ and ρ are ϑ and ϱ. A book in Computer Modern has them from KaTeX's
     math italic, TeX's own, as its formulas have them; capitals stay upright, as TeX's are) */
  @font-face { font-family: "TeX Greek"; font-weight: 400;
               src: url("/__fonts/KaTeX_Math-Italic.woff2") format("woff2");
               unicode-range: U+03B1-03C9, U+03D1, U+03D5, U+03D6, U+03F1, U+03F5; }
  @font-face { font-family: "TeX Greek"; font-weight: 700;
               src: url("/__fonts/KaTeX_Math-BoldItalic.woff2") format("woff2");
               unicode-range: U+03B1-03C9, U+03D1, U+03D5, U+03D6, U+03F1, U+03F5; }
  /* (a book's prose is set at the size where its figures stand as tall as a formula's: KaTeX
     sets formulas at 1.21em of the text, 18px × 1.21 = 21.78px, whose figures are 0.666em tall;
     CMU Serif's are 0.666em too, so its prose is the formulas' size and they are set at 1em;
     STIX Two Text's are 0.644em, so its prose is 22.5px and its formulas 0.644/0.666 = 0.967em
     of it. (In rem, of 16px: 21.78px is 1.36125rem and 22.5px is 1.40625rem.) Formulas keep the size they had, the prose takes theirs: 2 and $2$ look alike) */
  :root[data-face="stix"] body { font-family: "STIX Two Text", serif; font-size: calc(1.40625rem * var(--text, 1)); }
  :root[data-face="cmu"] body { font-family: "TeX Greek", "CMU Serif", serif; font-size: calc(1.36125rem * var(--text, 1)); }
  /* A paragraph the book's PDF sets in (pdf2md's line <!-- pdf2md:indent --> above it): its
     first line set in as far as the book's (book.md's <!-- pdf2md:indent 1.05em -->) */
  p.indent { text-indent: var(--indent, 1.5em); }
  :root[data-face="stix"] .katex { font-size: 0.967em; }
  :root[data-face="cmu"] .katex { font-size: 1em; }
  pre { padding: 1rem; overflow-x: auto; background: #8881; border-radius: 6px; }
  code { background: #8881; padding: 0.1em 0.3em; border-radius: 4px; }
  pre code, pre code.hljs { background: none; padding: 0; }
  .mermaid-diagram { margin: 1rem 0; text-align: center; overflow-x: auto; }
  .mermaid-diagram svg { max-width: 100%; height: auto; }
  /* What Mermaid says is wrong with a diagram: in the colour of the code above it, under a
     red line. Not in red itself: a screen that has only black and white (e-ink) shows red
     letters as grey ones, hard to read on a dark ground. */
  pre .mermaid-error { display: block; margin-top: 0.8rem; padding-top: 0.6rem; border-top: 2px solid var(--a-caution, #cf222e); white-space: pre-wrap; font-family: ui-monospace, monospace; font-size: 0.85em; }
  blockquote { margin-left: 0; padding-left: 1rem; border-left: 4px solid #8885; color: #888; }
  table { border-collapse: collapse; }
  th, td { border: 1px solid #8885; padding: 0.4rem 0.8rem; }
  /* (a cell's text written as a paragraph has no room over or under it: the
     rows are as tall as their text, as a book sets them; paragraphs within
     one cell keep the room between them) */
  :is(th, td) > :first-child { margin-top: 0; }
  :is(th, td) > :last-child { margin-bottom: 0; }
  img { max-width: 100%; }
  a { color: #3b82f6; }
  details { border: 1px solid #8885; border-radius: 6px; padding: 0.5rem 1rem; margin: 1rem 0; }
  summary { cursor: pointer; font-weight: 600; }
  .math.display { display: block; text-align: center; margin: 1em 0; overflow-x: auto; }
  /* A displayed formula with its number: the formula in the middle of the line where there
     is room, clear of the number at the right in any case (the third column is as wide as
     the number at least; the first gives way). Under it (.eq-below), the number has a row
     of its own and the formula the whole width. */
  .math.display.numbered { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(max-content, 1fr);
                           align-items: center; overflow-x: visible; }
  .math.display.numbered > .eq-body { grid-column: 2; }
  .math.display.numbered > .eqno { grid-column: 3; justify-self: end; padding-left: 0.8em; white-space: nowrap; }
  .math.display.numbered.eq-below { grid-template-columns: minmax(0, 1fr); }
  .math.display.numbered.eq-below > .eq-body, .math.display.numbered.eq-below > .eqno { grid-column: 1; }
  .math.display.numbered.eq-below > .eqno { margin-top: -0.6em; padding-bottom: 0.4em; }
  /* (under a page's bar that hangs out of the paragraph above, not squeezed beside it) */
  .math.display { clear: both; }
  .math.display > .eq-body { display: block; min-width: 0; overflow-x: auto; overflow-y: hidden; }
  /* (where formulas are measured: off the page, and sealed from it, so that measuring
     lays out this box alone) */
  .eq-ruler { display: block; position: absolute; left: -9999px; top: 0; width: 6000px; height: 200px;
              contain: strict; visibility: hidden; white-space: nowrap; }
  /* (A formula that fits is not to be scrolled by the pixel or two that the ink of a tall
     bracket leans out of its box. It keeps the space above and under it that it had as a
     box to be scrolled, the same as a numbered one has.) */
  .math.display.eq-ok:not(.numbered) { display: flow-root; }
  .math.display.eq-ok, .math.display.eq-ok > .eq-body { overflow: visible; }
  /* A paragraph that pictures break off in the middle of a sentence (pdf2md writes its two
     parts with the pictures between, in a float as wide as the text): the parts are one run
     of words, so the line the first part ends in is filled with the words that follow. */
  .over-page > p { display: inline; }
  /* A formula in a sentence and what is written right against it are one word: the comma or
     the bracket behind it does not begin the next line, nor does the bracket before it end
     one. (A line may be broken on either side of a formula's pieces, whatever stands there:
     so its last piece is tied to a character that nothing is parted from, and its first
     likewise where something is written right before the formula. See glue in MATH_SCRIPT.) */
  .eq-tail, .eq-head { white-space: nowrap; }
  .eq-tail::after, .eq-head::before { content: "\\2060"; }

  /* Footnotes */
  .footnotes { margin-top: 2.5rem; padding-top: 0.5rem; border-top: 1px solid #8885;
               font-size: 0.9em; }
  .footnotes ol { padding-left: 1.5rem; }
  .footnotes p { margin: 0.3rem 0; }
  .fn-back { text-decoration: none; margin-left: 0.2em; }
  .fnref a { text-decoration: none; padding: 0 0.1em; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden;
             clip: rect(0 0 0 0); white-space: nowrap; }
  li:target, sup a:target { background: #ffd33d44; border-radius: 3px; }
  /* Briefly marks the element that changed after a live reload. */
  @keyframes md-flash { from { background-color: #ffd33d88; } to { background-color: transparent; } }
  .md-flash { animation: md-flash 2.5s ease-out; }

  /* Folder listings */
  .listing { list-style: none; padding: 0; }
  .listing li { padding: 0.3rem 0; border-bottom: 1px solid #8883; }
  .listing .doc-title { color: #888; margin-left: 0.5rem; }
  .listing .empty { color: #888; }

  /* GitHub-style alerts: > [!NOTE] */
  :root { --a-note: #0969da; --a-tip: #1a7f37; --a-important: #8250df;
          --a-warning: #9a6700; --a-caution: #cf222e; }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) { --a-note: #4493f8; --a-tip: #3fb950; --a-important: #ab7df8;
            --a-warning: #d29922; --a-caution: #f85149; }
  }
  :root[data-theme="dark"] { --a-note: #4493f8; --a-tip: #3fb950; --a-important: #ab7df8;
          --a-warning: #d29922; --a-caution: #f85149; }

  /* Light/dark toggle. Its icon comes from CSS so the button's HTML never changes, which
     keeps live reload's comparison of old and new pages from seeing a difference in it. */
  .theme-toggle, .browse-toggle, .edit-toggle, .back-toggle {
                  position: fixed; top: 0.6rem; right: 0.6rem; width: 2.2rem; height: 2.2rem;
                  border: 1px solid #8885; border-radius: 50%; background: Canvas; cursor: pointer;
                  font-size: 1.1rem; line-height: 1; padding: 0; opacity: 0.6; }
  .theme-toggle:hover, .theme-toggle:focus-visible,
  .browse-toggle:hover, .browse-toggle:focus-visible,
  .edit-toggle:hover, .edit-toggle:focus-visible,
  .back-toggle:hover, .back-toggle:focus-visible { opacity: 1; }
  .browse-toggle { right: 3.2rem; }
  .edit-toggle { right: 5.8rem; }
  /* Only there while there is a place to go back to (see PLACE_HEAD). */
  .back-toggle { right: 8.4rem; display: none; }
  :root[data-back] .back-toggle { display: block; }
  .back-toggle::before { content: "↩️"; }
  .edit-toggle::before { content: "✏️"; }
  :root[data-edit] .edit-toggle { opacity: 1; border-color: var(--a-note); box-shadow: 0 0 0 2px var(--a-note); }
  .browse-toggle::before { content: "📂"; }
  .theme-toggle::before { content: "🌙"; }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) .theme-toggle::before { content: "☀️"; }
  }
  :root[data-theme="dark"] .theme-toggle::before { content: "☀️"; }
  @media print { .theme-toggle, .browse-toggle, .edit-toggle, .back-toggle, .edit-bar { display: none !important; } }

  /* Editing (the ✏️ button): a bar of buttons, and a dialog for each kind of change. */
  .edit-bar { display: none; position: fixed; top: 0.6rem; left: 0.6rem; z-index: 1;
              max-width: calc(100vw - 9.8rem); box-sizing: border-box; flex-wrap: wrap;
              align-items: center; gap: 0.3rem 0.4rem; padding: 0.3rem 0.5rem; font-size: 0.9rem;
              background: Canvas; border: 1px solid #8885; border-radius: 8px;
              box-shadow: 0 2px 10px #0003; }
  :root[data-edit] .edit-bar { display: flex; }
  :root[data-back] .edit-bar { max-width: calc(100vw - 12.4rem); }
  .edit-bar button, .edit-dialog button { font: inherit; padding: 0.15rem 0.6rem; cursor: pointer; }
  .edit-msg { color: #888; }
  .edit-msg.bad, .edit-error { color: var(--a-caution); }
  :root[data-edit] .math[data-i], :root[data-edit] span.fix[data-was] { cursor: pointer; }
  :root[data-edit] .math[data-i]:hover { outline: 1px dashed var(--a-note); outline-offset: 2px;
                                         border-radius: 3px; }
  :root[data-edit] span.fix[data-was] { text-decoration: underline dotted var(--a-tip); }
  :root[data-edit] span.fix[data-to="improve"] { text-decoration-color: var(--a-important); }
  /* A changed equation is told from the others while editing, as a fix is: by dots, under it. */
  /* (a displayed one under each of its pieces, which are as wide as the formula together;
     not under its number, which is the book's) */
  :root[data-edit] .math.inline:is(.corrected, .improved),
  :root[data-edit] .math.display:is(.corrected, .improved):not(.numbered) .katex-html > .base,
  :root[data-edit] .math.display:is(.corrected, .improved) > .eq-body .katex-html > .base {
    border-bottom: 1px dotted var(--a-tip); }
  :root[data-edit] .math.inline.improved,
  :root[data-edit] .math.display.improved:not(.numbered) .katex-html > .base,
  :root[data-edit] .math.display.improved > .eq-body .katex-html > .base { border-bottom-color: var(--a-important); }
  /* What was changed to improve on the original, not to match it, has a colour of its own
     (an equation's number is the book's still, and keeps the colour of the text). */
  span.fix[data-to="improve"], .math.inline.improved, .math.display.improved:not(.numbered),
  .math.display.improved > .eq-body, .edit-preview.improved { color: var(--a-important); }
  /* What a change shows to a pointer resting on it, or to a finger that taps it. */
  .was-tip { position: absolute; left: 0; top: 0; z-index: 1; width: max-content;
             max-width: min(24rem, calc(100vw - 1rem)); box-sizing: border-box; padding: 0.3rem 0.6rem;
             font: 0.9rem/1.4 system-ui, sans-serif; white-space: pre-line; overflow-wrap: anywhere;
             background: Canvas; color: CanvasText; border: 1px solid var(--a-important);
             border-radius: 6px; box-shadow: 0 2px 10px #0003; }
  .was-tip.matched { border-color: var(--a-tip); }
  .was-tip .was-shown { margin-top: 0.3rem; padding-top: 0.3rem; border-top: 1px solid #8884;
                        font: calc(1rem * var(--text, 1))/1.6 system-ui, sans-serif; white-space: normal;
                        overflow-wrap: normal; overflow-x: auto; }
  .was-tip .was-shown .math.display { margin: 0.2rem 0; }
  /* (a displayed equation is compared with one as wide as the page's) */
  .was-tip.wide { max-width: min(var(--line), calc(100vw - 1rem)); }
  @media print { .was-tip { display: none; } }
  :root[data-edit] details.mine, :root[data-edit] .alert { cursor: pointer; }
  :root[data-edit] details.mine:hover, :root[data-edit] .alert:hover {
    outline: 1px dashed var(--a-note); outline-offset: 2px; }
  /* (an equation in a note opens the note, so it is not outlined by itself) */
  :root[data-edit] :is(details.mine, .alert) .math[data-i]:hover { outline: none; }
  .edit-delete { color: var(--a-caution); }
  /* A dialog's own words keep their size when the size of the text is set (--text: see
     body), as the buttons do; what it shows as it will look on the page takes the text's. */
  dialog { font-size: calc(1em / var(--text, 1)); }
  .edit-preview, .edit-shown, .edit-table-shown, .edit-help-shown { font-size: calc(1em * var(--text, 1)); }
  .edit-dialog { width: min(42rem, calc(100vw - 2rem)); box-sizing: border-box; padding: 1rem;
                 border: 1px solid #8885; border-radius: 8px; background: Canvas; color: CanvasText; }
  .edit-dialog::backdrop { background: #0006; }
  /* (the dialog's own title, not a heading in what it shows) */
  .edit-dialog > form > h2 { margin: 0 0 0.6rem; font-size: 1.1rem; }
  .edit-dialog textarea, .edit-dialog input[type="text"] {
                 display: block; width: 100%; box-sizing: border-box; font: inherit;
                 padding: 0.3rem 0.5rem; margin: 0.3rem 0 0.6rem; }
  .edit-dialog textarea[name="tex"], .edit-dialog textarea[name="now"], .edit-dialog input[name="style"] {
                 font-family: ui-monospace, monospace; font-size: 0.9rem; }
  .edit-dialog label { display: block; }
  .edit-dialog label[hidden] { display: none; }
  /* A fix in its dialog: the tag it opens with, the Markdown, the tag that closes it. */
  .edit-tag { display: block; font-family: ui-monospace, monospace; font-size: 0.85rem; color: #888;
              white-space: pre-wrap; overflow-wrap: anywhere; }
  .edit-dialog textarea[name="now"] { margin: 0.2rem 0; }
  .edit-tag + .edit-why { margin-top: 0.6rem; }
  .edit-style { margin-top: 0.4rem; }
  .edit-style span { color: #888; }
  .edit-dialog .edit-style input { margin-bottom: 0.4rem; }
  .edit-dialog input[type="checkbox"], .edit-dialog input[type="radio"] { margin-right: 0.4rem; }
  .edit-why { border: 0; padding: 0; margin: 0.2rem 0 0; }
  .edit-why legend { padding: 0; color: #888; }
  .edit-why span { color: #888; }
  .edit-command { margin: 0.4rem 0 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 0.85rem;
                  user-select: all; }
  .edit-was { margin: 0 0 0.4rem; color: #888; overflow-wrap: anywhere; white-space: pre-line; }
  .edit-preview { overflow-x: auto; min-height: 2rem; padding: 0.3rem 0; }
  .edit-error { margin: 0.4rem 0; overflow-wrap: anywhere; }
  .edit-error:empty { display: none; }
  .edit-source { max-height: 60vh; overflow: auto; margin: 0; white-space: pre-wrap;
                 overflow-wrap: anywhere; font-size: 0.85rem; }
  .edit-source mark { background: #ffd33d88; color: inherit; }
  .edit-actions { display: flex; flex-wrap: wrap; gap: 0.4rem; margin-top: 0.8rem; }
  .edit-gap { flex: 1; }
  /* The table being edited: a box per cell, the buttons over a column and before a row. */
  .edit-dialog:has(.edit-grid) { width: min(64rem, calc(100vw - 2rem)); }
  .edit-grid { max-height: 60vh; overflow: auto; margin: 0.2rem 0 0.6rem; }
  .edit-grid table { border-collapse: collapse; }
  .edit-grid td { padding: 0.15rem; vertical-align: top; }
  .edit-grid tr:first-child td, .edit-grid td:first-child { white-space: nowrap; text-align: center; }
  .edit-grid button { padding: 0 0.35rem; font-size: 0.8rem; }
  .edit-dialog .edit-grid textarea { width: 10rem; min-width: 4rem; margin: 0; font-family: ui-monospace, monospace;
                                     font-size: 0.85rem; resize: both; }
  /* A table changed as a whole is told from the others while editing, as a fix is. */
  :root[data-edit] table.changed { outline: 1px dotted var(--a-tip); outline-offset: 3px; }
  :root[data-edit] table.changed.improved { outline-color: var(--a-important); }
  /* TeX in a text box, in colour: an equation's in its dialog, and that of the formulas in a
     note's words or in a fix's (the box is named for the text box in it: tex, body, now). A text box has one colour, so its letters are not drawn, and the same
     words stand over it in colour (.edit-ink, see inked), letter on letter: nothing there
     may change a letter's width. The caret and the selection are the box's own. */
  .edit-code { position: relative; margin: 0.3rem 0 0.6rem; }
  .edit-dialog .edit-code textarea { margin: 0; color: transparent; caret-color: CanvasText; }
  .edit-code textarea::placeholder { color: #888; }
  .edit-code textarea::selection { color: transparent; background: #5b9dff66; }
  .edit-ink { position: absolute; box-sizing: border-box; padding: 0.3rem 0.5rem; overflow: hidden;
              pointer-events: none; white-space: pre-wrap; overflow-wrap: break-word; }
  .edit-code:is(.tex, .now) .edit-ink { font-family: ui-monospace, monospace; font-size: 0.9rem; }
  .edit-code.now { margin: 0.2rem 0; }
  /* a command; a Greek letter; what lays the formula out (an environment's begin and end,
     the & of a column, the end of a row);
     ^ and _; a number; braces, a comment, and the marks around a formula in Markdown */
  .tex-k { color: var(--a-note); }
  .tex-g { color: var(--a-important); }
  .tex-s { color: var(--a-caution); }
  .tex-p { color: var(--a-warning); }
  .tex-n { color: var(--a-tip); }
  .tex-b, .tex-c, .tex-d { color: #888; }
  /* A note in its dialog: under the words, the note as it will look on the page (.edit-shown),
     as wide as the page's text where the window has the room for it. */
  .edit-dialog.noting { width: min(calc(var(--line) + 2rem + 2px), calc(100vw - 2rem)); }
  .edit-shown { max-height: 40vh; overflow: auto; margin-bottom: 0.6rem; }
  /* A table in its dialog: as wide as the page's text where the window has the room, its style
     under "Styling", and under the boxes the table as it will look */
  .edit-dialog.tabling { width: min(calc(var(--line) + 2rem + 2px), calc(100vw - 2rem)); }
  .edit-style textarea { width: 100%; box-sizing: border-box; font: 0.85rem/1.4 ui-monospace, monospace; }
  .edit-hint { margin: 0.4rem 0; font-size: 0.85rem; opacity: 0.8; }
  .edit-table-shown { max-height: 40vh; overflow: auto; margin: 0.6rem 0; padding: 0.3rem 0;
                      border-top: 1px dashed #8886; border-bottom: 1px dashed #8886; }
  .edit-table-shown[data-error]::before { content: attr(data-error); color: var(--a-caution); }
  .edit-shown:empty::before { content: "What you write is shown here as it will look on the page.";
                              color: #888; }
  .edit-shown > :first-child { margin-top: 0; }
  .edit-shown > :last-child { margin-bottom: 0; }
  /* (it is not the note of the page, which a click opens, and has nothing to click) */
  :root[data-edit] .edit-shown :is(details.mine, .alert, .math[data-i]),
  :root[data-edit] .edit-shown :is(details.mine, .alert, .math[data-i]):hover { cursor: auto; outline: none; }
  .edit-shown summary { cursor: auto; }
  /* "Full page": the dialog is the whole window, the words above the note as it will look,
     which share its height. In a wide window they stand side by side, each as high as the
     window, the note as wide as the page's text. */
  .edit-dialog.full { width: 100vw; height: 100vh; height: 100dvh; max-width: none; max-height: none;
                      margin: 0; border: 0; border-radius: 0; }
  .edit-dialog.full form { display: grid; height: 100%; column-gap: 1rem;
                           grid-template: "head" auto "title" auto "body" minmax(5rem, 2fr)
                                          "shown" minmax(5rem, 3fr) "marker" auto "error" auto
                                          "actions" auto / minmax(0, 1fr); }
  .edit-dialog.full > form > h2 { grid-area: head; }
  .edit-dialog.full .edit-title { grid-area: title; }
  .edit-dialog.full .edit-code { grid-area: body; }
  .edit-dialog.full .edit-code textarea { height: 100%; resize: none; }
  .edit-dialog.full .edit-shown { grid-area: shown; max-height: none; width: 100%; max-width: var(--line);
                                  justify-self: center; }
  .edit-dialog.full .edit-marker { grid-area: marker; }
  .edit-dialog.full .edit-error { grid-area: error; }
  .edit-dialog.full .edit-actions { grid-area: actions; }
  @media (min-width: 1200px) {
    .edit-dialog.full form { grid-template: "head head" auto "title shown" auto "body shown" minmax(0, 1fr)
                                            "marker marker" auto "error error" auto
                                            "actions actions" auto / minmax(22rem, 1fr) minmax(0, var(--line)); }
    .edit-dialog.full .edit-shown { margin: 0.3rem 0 0.6rem; }
  }
  /* Help for writing a note: each example as typed beside it as it looks; a click puts it in. */
  .edit-dialog.edit-help { width: min(calc(var(--line) + 12rem), calc(100vw - 2rem));
                           height: calc(100dvh - 4rem); max-height: none; overflow: hidden; box-sizing: border-box; }
  .edit-help form { display: flex; flex-direction: column; height: 100%; }
  .edit-help-list { flex: 1; min-height: 0; overflow: hidden auto; }
  .edit-help-shown { min-width: 0; }
  .edit-help-item { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 0.2rem 1rem;
                    padding: 0.5rem; border-top: 1px solid #8884; cursor: pointer; align-items: start; }
  .edit-help-item:hover, .edit-help-item:focus { background: #8881; outline: 1px dashed var(--a-note); }
  .edit-help-item > .edit-help-say { grid-column: 1 / -1; font-size: 0.85rem; opacity: 0.8; }
  .edit-help-item > pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere;
                          font: 0.85rem/1.4 ui-monospace, monospace; }
  .edit-help-item > .edit-help-shown > :first-child { margin-top: 0; }
  .edit-help-item > .edit-help-shown > :last-child { margin-bottom: 0; }
  @media (max-width: 600px) { .edit-help-item { grid-template-columns: minmax(0, 1fr); } }

  /* Your own notes (<details class="mine">) stand out from the book's text. */
  details.mine { border-color: var(--a-note); }
  details.mine > summary { color: var(--a-note); }
  /* Whose note or box it is, behind its title (which is given the name for that). */
  details.mine > summary[data-by]::after { content: " · " attr(data-by); font-weight: normal; opacity: 0.75; }
  .alert-title[data-by]::after { content: "· " attr(data-by); font-weight: normal; opacity: 0.75; }

  /* Browse and search dialog */
  .browse { width: min(40rem, calc(100vw - 2rem)); max-height: min(40rem, calc(100vh - 2rem));
            padding: 0; border: 1px solid #8885; border-radius: 8px;
            background: Canvas; color: CanvasText; }
  .browse[open] { display: flex; flex-direction: column; }
  .browse::backdrop { background: #0006; }
  .browse-head { display: flex; align-items: center; gap: 0.5rem; padding: 0.6rem 1rem;
                 border-bottom: 1px solid #8883; }
  .browse-where { flex: 1; margin: 0; font-size: 1.05rem; overflow-wrap: anywhere; }
  /* New: a note or a folder (see askNew) */
  .dir-buttons { display: flex; gap: 0.5rem; }
  .browse-new, .new-here, .delete-here, .new-buttons button { font: inherit; padding: 0.3rem 0.8rem; cursor: pointer; }
  .new-dialog { width: min(26rem, calc(100vw - 2rem)); }
  .new-name { display: flex; align-items: center; gap: 0.5rem; padding: 0.8rem 1rem 0; }
  .new-name input { flex: 1; min-width: 0; font: inherit; padding: 0.3rem 0.5rem; }
  .new-hint.bad { color: var(--a-caution); }
  .new-buttons { display: flex; gap: 0.5rem; justify-content: flex-end; padding: 0.8rem 1rem 1rem; }
  .browse-close { border: none; background: none; color: inherit; font-size: 1.1rem;
                  cursor: pointer; padding: 0.2rem 0.4rem; }
  .browse-search { display: flex; gap: 0.5rem; padding: 0.6rem 1rem 0; }
  .browse-search input { flex: 1; min-width: 0; font: inherit; padding: 0.3rem 0.5rem; }
  .browse-search button { font: inherit; padding: 0.3rem 0.8rem; cursor: pointer; }
  .browse-status { margin: 0.6rem 1rem 0; color: #888; }
  .browse-status:empty { display: none; }
  .browse .listing { margin: 0.4rem 0 0; padding: 0 1rem 1rem; overflow-y: auto; }
  .browse .count { margin-left: 0.5rem; font-variant-numeric: tabular-nums; }
  .browse .back { font-style: italic; }
  /* Find bar, opened on the page a search result leads to. */
  .find-bar { position: fixed; bottom: 0.8rem; left: 50%; transform: translateX(-50%);
              display: flex; align-items: center; gap: 0.3rem; padding: 0.4rem 0.5rem;
              width: max-content; max-width: calc(100vw - 2rem); box-sizing: border-box;
              background: Canvas; border: 1px solid #8885; border-radius: 8px;
              box-shadow: 0 2px 10px #0003; }
  .find-bar input { width: 12rem; min-width: 0; flex: 1 1 auto; font: inherit; padding: 0.2rem 0.4rem; }
  .find-bar .find-count { color: #888; white-space: nowrap; font-variant-numeric: tabular-nums;
                          min-width: 4.5em; text-align: center; }
  .find-bar button { border: none; background: none; color: inherit; cursor: pointer;
                     font-size: 1rem; padding: 0.2rem 0.4rem; border-radius: 4px; }
  .find-bar button:hover { background: #8883; }
  @media print { .find-bar { display: none; } }
  ::highlight(md-find) { background-color: #ffd33d88; }
  ::highlight(md-find-current) { background-color: #ff9632; color: #000; }
  .alert { border-left: 4px solid var(--c); padding: 0.1rem 1rem; margin: 1rem 0; }
  .alert > :last-child { margin-bottom: 0.6rem; }
  .alert-note { --c: var(--a-note); }
  .alert-tip { --c: var(--a-tip); }
  .alert-important { --c: var(--a-important); }
  .alert-warning { --c: var(--a-warning); }
  .alert-caution { --c: var(--a-caution); }
  .alert-title { display: flex; align-items: center; gap: 0.5rem; margin: 0.6rem 0 0.4rem;
                 color: var(--c); font-weight: 600; }
  .alert-title svg { fill: currentColor; flex: none; }
`;

// KaTeX typesets math in the browser; only loaded for pages that contain math.
// Only elements the server marked with class "math" are rendered. We deliberately do NOT
// use KaTeX's auto-render, which would re-scan the page and treat text like "$5 and $10" as math.
//
// The CDN versions are pinned exactly: jsDelivr lets browsers cache a pinned file for a year,
// but a version range like "katex@0.16" for only a week, after which it is downloaded again.
const KATEX = "https://cdn.jsdelivr.net/npm/katex@0.16.47/dist";
// The page's math script: it sets every formula, and fits the displayed ones to the width
// they have (see its "Fitting" part). String.raw keeps its backslashes as written; it must
// not use a backtick or a dollar sign before a brace.
//
// It starts with the page where the page has formulas. A page that has none gets the script
// without KaTeX (MATH_LATER): the editing tools fetch KaTeX when a note with a formula is
// first shown in its dialog, and start the script then. What it leaves for them is
// window.mdMath: set(root) sets the formulas that were put into the page under "root" and
// fits them to the width they have there, fit() fits all formulas again.
const MATH_SCRIPT = String.raw`
    function mdMathStart() {
      if (window.mdMath || !window.katex) return; // CDN unreachable: the TeX source stays visible

      // ---- Setting the formulas -------------------------------------------------------------
      // An equation's number stands in an element of its own beside the formula, so that the
      // formula can be kept clear of it (KaTeX's own \tag is laid over the formula's box, and a
      // wide formula runs into it).
      var displays = [];
      function set(el, tex, display) {
        try {
          katex.render(tex, el, { displayMode: display, throwOnError: false });
          even(el);
        } catch (e) {
          console.error(e);
        }
      }
      // Letters set side by side stand evenly apart, as the books print them ("UAU^{-1}").
      // KaTeX, as TeX does, puts room after an italic letter whose top leans out to the right
      // (its italic correction, a margin on the letter), also where a letter follows; and
      // the italic letters' shapes leave some pairs far apart at the foot ("UA"). Between a
      // letter and the letter or digit after it (also one in bold or a script, with an
      // accent, or one that ends a wrapper: bold letters are wrapped) that room goes, and two
      // italic letters, or two bold italic ones, get a kern of their own instead: from where
      // their ink lies (INK), the space between them, half its average over the height they
      // share and half where they come nearest, is brought down to 0.15 em, by at most
      // 0.15 em; and they are never set nearer than 0.03 em (a T before a V keeps some of its
      // room). A letter keeps its room before a subscript or superscript (KaTeX places them
      // by it), and before a bracket, a bar or a sign, where TeX's spacing is right.
      //
      //
      // A script or calligraphic capital before a bracket ("\mathscr{T}(dx')") would stand
      // apart from it by the whole of its italic correction (0.29 em for the script T: these
      // letters lean out only at the top); its margin there is OPEN's instead, made from where
      // the ink of the letter and of "(" or "[" lies (as between an italic x and "("). And no
      // letter or number stands a thin space apart from a bracket of \left: "T\left(" is set
      // as "T(" is, as books print it (TeX's thin space before an inner formula).
      //
      // INK and OPEN are made by tools/ink.py from KaTeX's fonts (see there how): for each
      // letter, in bands 0.05 em high, where its ink begins and ends, in 1/100 em; for each
      // script and calligraphic capital, its margin before "(" and before "[", in 1/100 em.
      var INK = {"italic":{"A":"-ƘƕƒƏƌƊƇƄƁžŻŸŵŮŨ-------œœŔŔŔŕŕŖŖŗŗŘŘŚš------","B":"--ŷŷſžŽżźŹŸŶŵŴűŨ--------ŝŢŤŤţŠŚśŞŞŞŜřœ------","C":"-ƑƂŻŶŲůŬŪũũũŪūŭűŹ------ŨŨŧŦťŤŢįĮŝŝŜřŕŐŇ-----","D":"--ŷŷſžŽŻźŹŸŶŵŴűŧ--------ŖŜşšššššşŝŚŖőŊ------","E":"--ŷŷſžżŻźŹŷŶŵŴűŧ--------ŦŦŦťŤŤŒŐŢšşŝśř------","F":"--ŷŷſžżŻźŹŷŶŵŴűŧ--------ŮŮŮŭŬŬśřŘŗŀľĽň------","G":"-ƑƂŻŶŲůŬŪũũũũūŭűŹ------ššŠşŞŜśĨħŝŝŕŔŒőŁ-----","H":"--ŷŷſžżŻźŹŷŶŵŴűŧ--------ŪũŞŜśŚŘŗŖŕŔŒőŚ------","I":"--ŷŷſžżŻźŹŷŶŵŴűŧ--------ŪŪŞŝśŚřŗŖŕŔœőŚ------","J":"--ƄƄƏƎƍƋƊƉƈƆŬŪŪŪů-------ūūŢšŠŞŝŜśřŘŗŕőŊ-----","K":"--ŷŷſžżŻźŹŷŶŵŴűŧ--------ŨŨŚœŌņŅŇŉŋōŏœř------","L":"--ŷŷſžżŻźŹŷŶŵŴűŧ--------ŔŔņńŃłŁĿŠŠŞŜśř------","M":"--ŸŸſžŽżźŹŸŷŵŴŮŨ--------ŬūŠşŞŜśŚŘŗŖŕœŜ------","N":"--ŷŷſžżŻźŹŷŶŵŴŮŧ--------ŬŬŠşŞŝśŚřŘŖŕŔœ------","O":"-ƐƂŻŶŲůŬŪũũũũŪŭŰŸ------ōŘŝŠšŢŢššşŝŚŗŒŌł-----","P":"--ŷŷſžŽŻźŹŸŶŵŴűŧ--------ŨŭůůůŭũţłŁŀĿĽņ------","Q":"-ƐƂŻŶŲůŬŪũũũũŪŭŰŸƌƌƍ---ŊŕŚŝŞşşŞŞŜŚŘŔŏŖŖŔŒŎ--","R":"--ŷŷſžŽŻźŹŸŶŵŴűŧƚ-------ŚşŢŢŢşŚŒŕŕŕţŤŢŞ-----","S":"-ƋƀŻŸŶŶŶŷźƇůŭŬūŪũ------ŧŧŦťŤŢŐŚŝŞŞŞŜřŕŎ-----","T":"--ŭūũŨŦŦſžŽŻźŹŶŨ--------ŰŰůŮŭŬŐŎōŌŋŉŉŕ------","U":"--ūūųŲŰůŮŭūŪŪŪūŮŴ-------ŬŬŠşŞŜśŚřŗŖŔŐŌń-----","V":"--ũũŲųųŴŵŵŶŶŷŸŸŹŹ-------ŶŶūŧŤšŞśŘŕŒŎŌňŅ-----","W":"--ũũűŲŲŲųųųŴŴŵŵŵŶ-------ŮŮţŠŝŚŘŕŒŏŌŉŇńŁ-----","X":"--ŸŸƃƅƇƉƋƊƅƁżŷŮŧ--------ŦŦŘœŎŉŅŇŉŋōŏŒŚ------","Y":"--ŧŧŲŴŵŷŹŻżŻźŹŶŭ--------ŶŶũŤŠŜŗœŏŌŋŊňő------","Z":"--żŻŹŸŶŶƆƂžŹŵŰŬŪ--------ŨŧţŞŚŕőōŞŞŜśřŗ------","a":"-------ŵůŬũŨŧŧŨŪŰ------------ŜŜśŚŘššŠŞŚ-----","b":"--ūūűŰůŭŬūŪũŨŨũŪŰ-------ŒőŐŎōşŢţţţŢŠŝŘŐ-----","c":"-------ŶŰŬũŨŧŧŨūŲ------------ŢţţšŇņţţşŕ-----","d":"--ƇƇƍƌƊŵůŬũŨŧŧŨŪŰ-------ŤţŢšŠŞŝŜśřŢŢšşś-----","e":"-------ŵůūũŨŨŨũŬŲ------------ŞşşŞŘŃŠŠŜŒ-----","f":"-ƐƈƆƄƃƂŷŷſžžŽżŻźŹŪŪŪů--ŤŪŪũśŚťŤŗŖŕŔŔœŒŐŏōŊń-","g":"-------ŸŲůŬūūūŬŮƁŦťťŬ--------ŤŤţŢšŠŞŝŜśřŘœŉ-","h":"--ŰŰŶŵųŲűŰŮŭŬūŪũŪ-------ňŇņńŃŘŚŚŚřšŢŠŞŘ-----","i":"--źŶŶ--ŬŨŦŦŰŮŬūŬŰ-------ŝŞŞ--řŚŚřŗşŠŞśŖ-----","j":"--ƅƂƂ--ŵűůŮŽżŻŹŸŷŤţţŨ---šţţ--ŞşşşŝŜśŚŘŗŖŔŐņ-","k":"--ŰŰŶŵųŲűŰŮŭŬūŪũŪ-------ōŌŋŊŉŢŢŢşŒšŢŠŞř-----","l":"--ŭŭųŲűůŮŭŬŪũŨŨŨŭ-------šŠşŝŜśŚŘŗŖŞşŞŜŗ-----","m":"-------ūŨŦŦŰŮŭŬūŬ------------ŘŚŚŚřšŢŠŞŘ-----","n":"-------ūŨŦŦŰůŭŬūŬ------------ŘŚŚŚřŢŢŠŞŘ-----","o":"-------ŶŰŬũŨŧŧŨūŲ------------ŞšţţţŢŠŜŘŎ-----","p":"-------ūŨŧŦŰůŭŬūŪŨŤŠ---------şŢţţţŢŠŝřŐŀŀŅ--","q":"-------ŵůŬũŨŧŧŨŪŰŽŸŲ---------ťŤţŢšŠŞŝŜśřŚş--","r":"-------ūŨŦŦŰŮŭŬūŬ------------šŢŢşŌŊŉňŇŅ-----","s":"-------ŶųűűŲŭũũŪŰ------------ŝşşŜŜŜŜśŘŐ-----","t":"---ŷŵŴųŦŦůŮŬūŪŪŪů--------ŚŚřŘšŠŔœőŠŠŞŚŔ-----","u":"-------ŬŨŦŦŰůŮŮŰŵ------------ŜŜśŚřšŢšşŚ-----","v":"-------ŬŨŦŦŰŮŮŮŰŶ------------ŢŢŢšŠŞŝŚŗő-----","w":"-------ŬŨŦŦŰůŮůŰŶ------------šššŠşŞŜŚŗő-----","x":"-------ŰŬŪũŻźŨŨŨŬ------------ŞşşŜŋŝŝŜŘő-----","y":"-------ŬŨŦŦŰůŮŮŰŭũŨũů--------ŤŤţŢšŠŞŝŜśřŖőŇ-","z":"-------ŴűŰſŹŴůūŨŨ------------ŤŢŞŚŕšŢŠŝŖ-----","α":"-------ŶŰŬũŨŧŧŨūŲ------------ŎŠşŝśŘŕŠşś-----","β":"-ƌƂžźŸŶŵŴųűŰůŭŬūŪŨŧŦ---ŚŢŤťŤţŠŞŠššŠŞśŖŌĵĴĲ--","γ":"-------ŮũŧťŦƆƇƇƅƄƂƁƁƁ--------ŦťţŠŞŜŚŘŗŖŕŔŒŐ-","δ":"-ŽŸŸŸŹźŶŰŬũŨŨŨũūŲ------ŞťŤŒŖŚŝşŠŠşŞŝśŗő-----","ε":"------ſŲŭŬŬūŨŧŧŨŭ-----------ŔŠŠŃŔŔŁŚśřœ-----","ζ":"-ƃƂƂżŷųŰŭūŪũŨŨũūŰŽŵŵż--ŚŚŧŧţőōŉŇŅńńņŎśşşşŝŗ-","η":"-------ūŨŦŦŰŮŭŬūŬƄƃƂƂ--------ŢŤŤŤţŢŠşŞŝśŚřŗ-","θ":"-ƃźŵŲůŭūŪũŨŨŨŨũūŰ------řŠŢţţţţŢšŠŞŜřŖőŊ-----","ι":"-------ŲűŰŮŭūũũũŭ------------ŗŗŖŔœŢŢŠŜŔ-----","κ":"-------ŲűŰůŭŬūŪũŪ------------ŝŝŜňœšŢŠŞř-----","λ":"--ŵŹżžƀƁƃƄſŹŴůŪũũ-------ŉŋŌŎŐŒŔŖŗřśŝşšš-----","μ":"-------ŵŴŲűŰůŭŬūŪŨŧŦŧ--------ŜŜśŚŘšŢŠŞŚĵĴĳı-","ν":"-------ŪŪŰŮŭŬūũũŪ------------ŧŧŦŤšŝŘŒŊĻ-----","ξ":"-ƁſžŵűŮŮŮŰŭũŧŦŦŧūŵŴŴŻ--ŗŗŤŤŠŎŌōŞŝŇŃŁŇŔŝŞŞŝŗ-","ο":"-------ŶŰŬũŨŧŧŨūŲ------------ŞšţţţŢŠŜŘŎ-----","π":"-------ůŪŦŦŵųűůŮů------------ŤŤœœŒœŔŖŖŔ-----","ρ":"-------ŽŷŴűŰůŭŬūŪŨŧŦŧ--------ŞŢţţţŢŠŝŘŐľĽĻĺ-","σ":"-------ŷŰŬũŨŧŧŨŪŰ------------ŤŤŖŗŗŖŔőŌŃ-----","τ":"-------ŮŪŦŦŹŷŶŴųŴ------------ŬŬŖŕŔœŒőŐŎ-----","υ":"-------ŬŨŦŦŰůŮůŰŷ------------ŢŢŢšŠşŜŚŖŎ-----","φ":"-------ŰŭūŪũũũūŰŸŶŵŴŴ--------ŝŠŠŠŠŞŜŘŒňĽļĻĺ-","χ":"-------ūũŷŹŻŽžŻŶűŭŨŧƏ--------ššŜŘœŎŊŋŌŎőşŞŘ-","ψ":"--ƐƏƎƍƋŬŨŦŦŰůůůŲŻžżŻŻ---ŔœŒőŏŢŢŢšŠŞŜŘœŊłŀĿľ-","ω":"-------ŮūũŧŦŦŦŦŧŬ------------ŢŢŢšŠşŝŚŗŐ-----","ϑ":"-ƋƃƀſſſūŨŦŦŰůŮŮůŵ------ŕśŝŞşşŞššśŚŗŕőōņ-----","ϕ":"--ƌƋƉƈƇŹűŭŪũŨŨŪŭŶŹŸŷŷ---ŕŔœŒŐśŠŢŢŢšşśŕŊŃŁŀĿ-","ϖ":"-------ůŪŦŦűŰůůŰŴ------------ţţŜŜŜśřŖŒŊ-----","ϱ":"-------ŽŷŴűŰůŭŬŬūūūŮ---------ŞŢţţţŢŠŝŘŐŀŗŗ--","ϵ":"-------ŶůūũŨŨŨũŬŴ------------ššŏŝŝŉŉşşŘ-----","ς":"-------ŴŭũŨŧŧŨŬŵŽŴŶ----------ŨŨŏŋŋőřŠššşŚ---"},"bold":{"A":"-ƝƚƗƓƐƍƊƇƃƀŽźŶũũ-------ŎŎŏŐőŒŒœœŔŕŖŖšš------","B":"--ŸŸƀſžŽŻźŹŸŶŵũŨ--------ŝšţţŢşřśŝŞŝŜŘœ------","C":"-ƘƄżŶŲůŭūŪŪŪŪūŮųŽ------ŧŨŧŦŤţŢīĩŜŝśŘŔŎń-----","D":"--ŸŸƀſžŽŻźŹŸŶŵũŨ--------ŖŜşššššŠşŝŚŗőŊ------","E":"--ŸŸƀſžŽŻźŹŸŶŵũŨ--------ťťťŤŤţŏŎŢšşŝśŘ------","F":"--ŸŸƀſžŽŻźŹŸŶŵũŨ--------ŰŰůůŮŮśŚŘŗŖŁŌŌ------","G":"-ƗƄżŶŲůŬūŪŪŪŪūŮųŽ------ŠŠŠŞŝŜśĤĢŞŞŔœŒőĽ-----","H":"--ŸŸƀſžŽŻźŹŸŶŵũŨ--------ŨŨŜśřŘŗŖŔœŒőřř------","I":"--ŷŷƀžŽżŻŹŸŷŶŴŨŧ--------ŪŪŝŜŚřŘŗŖŔœŒŚŚ------","J":"--ƄƄƐƎƍƌƋƉƈƇŪŨŨũů-------ŪŪŠşŞŝŜŚřŘŖŕœŏņ-----","K":"--ŸŸƀſžŽŻźŹŸŶŵũŨ--------ŧŧŘőŊŃłŅŇŉŌŎřř------","L":"--ŸŸƀſžŽŻźŹŸŶŵũŨ--------ŕŔŅńŃłŀĿşşŝśřŗ------","M":"--ŸŸƁſžŽżźŹŸŶŵũŨ--------ŬūşŞŝśŚřŘŖŕŔŜŜ------","N":"--ŸŸƁſžŽżźŹŸŶŵũŨ--------ŬūşŞŝśŚřŘŖŕŔœő------","O":"-ƔƃŻŶŲůŭūŪũũŪūŭűź------ňŘŝŠšŢŢšŠşŝŚŗŒŋŀ-----","P":"--ŸŸƀſžŽŻźŹŸŶŵũŨ--------ũŮŰŰŰŮŬŦśŀĿľņņ------","Q":"-ƔƃŻŶŲůŭūŪũũŪūŭűźƐƑƒ---ŅŔŚŜŞŞŞŞŝŜŚŗŔŏŕŕœőō--","R":"--ŸŸƀſžŽŻźŹŸŶŵũŨƢ-------řşšššşŚŒŔŕŔťťţŝ-----","S":"-ƏƁżŹŷŶŶŷźƂŰŮŭŬūŪ------ťŦťŤţšŖśŝŞŞŝśŘŔŋ-----","T":"--ŮŬŪŨŧŦƀſžżŻźũũ--------űűŰŰůŮőŐŎōŌŋŗŗ------","U":"--ūŪųŲŰůŮŭūŪŪūŬŰŹ-------ŬūşŞŝśŚřŘŖŕœŏŊŀ-----","V":"--ŪŪŴŵŶŷŸŸŹźŻżŽžſ-------ŹŸŬũťŢşśŘŔőŎŊŇŃ-----","W":"--ŪŪųŴŴŵŶŶŷŷŸŹŹźŻ-------ůůŤšŝŚŗŔőŎŊŇńŁľ-----","X":"--ŹŹƄƇƉƋƎƍƈƄſźũŨ--------ŤŤŔŏŊņłŅŇŉŌŎŚŚ------","Y":"--ŨŨųŵŷźżžƀſžŽűŰ--------ŸŸŪťšŜŘœŎŌŊŉőő------","Z":"--ŽżźŹŷŷƈƃžźŵűŬū--------ŧŧŢŞřŕŐŌŞŝŜŚŘŗ------","a":"------ƃŵůŬŪŨŨŨũūŴ-----------ŇŚŚŚŘŗššŠŝŘ-----","b":"--ŭŬŲŰůŮŭūŪũũũũŬŴ-------ōŌŋŊŒşŢţţţŢşŜŗō-----","c":"-------ŶŰŬŪŨŨŨũŬŶ------------šŢŢŠńŃŢţŠŔ-----","d":"--ƌƌƑƐƃŵůŬŪŨŨŨũūŴ-------ŤţŢšŠŞŝŜśřŤŤŢŠŚ-----","e":"------ƆŵůŬũŨŨŨŪŭŷ-----------ŐŝşşŝřĿŞşŜŐ-----","f":"--ƋƈƆƅƄŵŵƁƀƀſžŽżŮūŪūų---ũũũŦřŧŦŖŕŔœŒőŐŏōŋŇĿ-","g":"------ƃŵůŬŪũŨŨũŭũŤŤŤů-------ŎţţŢšŠşŞŜśŚŘŗŒŃ-","h":"--ŰŰŵŴųűŰůŮŬūŪũũū-------łŁŀĿĽŗřřŘŗššŠŜŕ-----","i":"--źŹŹ-ŶŬũŧŦŰŮŭŬŭų-------ŝŝŜ-ŐřŚŚŘŖŠŠŞśŔ-----","j":"--ƅƄƄ--ŴŰŭŭžŽŻźŹŨţţţŪ---ŢŢš--ŞşşŞŝśŚřŘŖŕœŎŁ-","k":"--ŰŰŵŴųűŰůŮŬūŪũũū-------ňňņŅŚşŠŠşőššŠŝŗ-----","l":"--ŭŭŲűůŮŭŬŪũŨŧŧŨŮ-------şŞŝśŚřŘŗŕŔŞŞŝŚŕ-----","m":"------ųūŨŧŦűŰŮŭŭů-----------ŋŗŘŘŘŗššŠŜŕ-----","n":"------ųūŨŧŦűŰŮŭŭů-----------ŋŗŘŘŘŗššŠŜŕ-----","o":"------ƆŶŰŬũŨŨŨũŬŶ-----------ŏŞŢţţţŢŠŜŖŊ-----","p":"------ųūŨŧŦűůŮŭŬūũŢŢ--------ŒşŢţţţŢŠŜŗōĻŀŀ--","q":"------ƃŵůŬũŨŨŨũūŴƁŸŸ--------ţťŤţšŠşŞŜśŚřŞŞ--","r":"------ŲūŨŦŦűůŮŭŭů-----------ŘŠššŠŉňŇņńŀ-----","s":"-------ŷŴŲŲųŬŪŪūų------------ŝŞŞśŜŜŜśŗō-----","t":"---ŷŵŴųŦŦůŮŬūŪŪūŲ--------řřŘŗŠŠœŒŐššşśŒ-----","u":"------ŶŬŨŧŦűŰŰŰŲź-----------ĴŚŚřŘŗššŠŝŘ-----","v":"------ŶŬŨŧŦűŰŰŰŲź-----------śššššşŞŜřŕŎ-----","w":"------ŶŬũŧŦűŰŰŰŲŻ-----------ŚŠŠŠŠşŝśřŖŏ-----","x":"------ƓůūŨŨŽŪŨŨũů-----------œŜŞŞŝŉŞŞŜŘŏ-----","y":"------ŶŬũŧŦűŰŰŰŲŭūŪūŴ-------ĽŤŤţšŠşŞŜśŚŘŕŏŁ-","z":"------ŽųŰŰƁźŴůŪŧŨ-----------ŠŢŠśŖŐššşśœ-----","α":"------ƆŶŰŬũŨŨŨũŬŶ-----------ľŜŞŝśŘŕŔşşř-----","β":"--ƄſŻŸŷŵŴųŲŰůŮŭūŪũŨŧ----ŞšŢŢŠŞŝŞşşŞŜřœŇĮĭĬ--","γ":"-------ŭŨťťƉƊƋƊƉƇƆƅƅƅ--------ŧťŢŠŝśřŗŖŕŔœŒŏ-","δ":"-žźźźŻżŶŰŬũŨŨŨũŬŶ------śţţŠŖśŞşşşşŞŜřŕŎ-----","ε":"------ŽŲŮŬŬŪŨŨŨŪŰ-----------ŗşşŝŒŒŏśśŘŐ-----","ζ":"-ƆƄƄſŹŴűŮŬŪũũũũūůźŸŸƂ--ŗŘŤťťŎŊņńłŁŁŅœŝşşŞŜŕ-","η":"------ųūŨŧŦűůŮŭŭůƉƈƈƉ-------ĹŢŤŤŤŢšŠşŝŜśŚŘŕ-","θ":"-ƉżŶųŰŭūŪũŨŨŨŨŪŭŴ------œŞšŢţţţŢšŠŞŜřŕŐņ-----","ι":"------ŷűŰůŭŬŪŨŨũů-----------ŐŔŔœŒŐššşśŐ-----","κ":"------ŸűŰůŮŬūŪũũū-----------ĶŚŚřņőššŠŝŗ-----","λ":"--ŴŵżžƀƂƅƅſŸŲŬŨŨŪ-------ŅŇŉŌŎŐŒŔŗřśŝŠŢŢ-----","μ":"------żŵŴųűŰůŮŬūŪũŨŧũ-------ĶśśŚŘŗššŠŝŘİįĭĪ-","ν":"------ŻŪŪůŮŬūŪũŨŪ-----------ţŧŧŦţŠŜŗŏŅĴ-----","ξ":"-ƃƁƀŷŲůŮŮůŮŪŨŦŦŧŪŲŷŷƁ--ŔŕšŢŢōŊŉśśŘŀĿŋřŞŞŞŜŕ-","ο":"------ƆŶŰŬũŨŨŨũŬŶ-----------ŏŞŢţţţŢŠŜŖŊ-----","π":"-------ůŪŦŦŷŵŲŰŰŲ------------ţţšŏŐőŔŕŕő-----","ρ":"-------ŽŷŴŲŰůŮŭūŪũŨŧũ--------ŞŢţţţŢŠŜŗŌĹĸķĴ-","σ":"-------ŶŰŬŪŨŨŨŨūŴ------------ţţšœœŒŐōňĽ-----","τ":"-------ůŪŦŦŻźŸŶŶŸ------------ŭŭŪŒŒőŐŐŎŋ-----","υ":"------ŶŬŨŦŦűŰŰŰųż-----------śŠššŠşŞśŘŔŋ-----","φ":"------ƛűŮŬŪũũŪŬűźŸŷŶŷ-------ŒŜşşşşŞśŗŐŃĺĹĸĵ-","χ":"------ųũŨŨŻŽſƁżŷŲŭŨŧƗ-------įšŠśŖőŌŇŉŊōşŠŞŗ-","ψ":"--ƖƔƓƒŶŬũŧŦűŰŰűŴƀƃƂƁƁ---őŐŏōśššššşŞśŗőņľĽļĺ-","ω":"------ƠŮūũŨŧŦŦŧũŰ-----------śŠšššşŞŜřŕō-----","ϑ":"--ƇƃƂƁųūŨŧŦűŰůŰűŹ-------řŜŞŞŞŞŠŠśřŗŔŐŋł-----","ϕ":"--ƑƐƎƍƌŸűŭŪũũũūůźžŽżż---ŐŐŎōŌśŠŢŢŢšşŚŔņľĽļĺ-","ϖ":"-------ůŪŦŦŴųųųŵŻ------------ŢŢŠŚřŘŖŒŎŅ-----","ϱ":"-------ŽŷŴŲŰůŮŭŬŬŬŬů---------ŞŢţţţŢŠŜŗŌŕŕŕ--","ϵ":"-------ŶůŬũũŨũŪŮŹ------------šŠŌŜŜņņşşŖ-----","ς":"-------ŴŮŪŨŧŧũŬŵŸŷŻ----------ŧŧŋňŊŔŞšššşŘ---"}};
      var OPEN = {"script":{"A":[13,18],"B":[4,5],"C":[11,14],"D":[8,10],"E":[14,15],"F":[0,5],"G":[11,14],"H":[20,23],"I":[4,9],"J":[0,4],"K":[16,25],"L":[11,14],"M":[7,12],"N":[19,26],"O":[5,7],"P":[0,0],"Q":[3,4],"R":[5,6],"S":[7,11],"T":[16,21],"U":[11,14],"V":[12,19],"W":[11,18],"X":[8,15],"Y":[14,21],"Z":[15,17]},"caligraphic":{"A":[4,4],"B":[4,5],"C":[0,1],"D":[4,3],"E":[2,4],"F":[1,7],"G":[2,3],"H":[0,0],"I":[3,7],"J":[8,12],"K":[0,0],"L":[0,0],"M":[0,0],"N":[6,12],"O":[2,2],"P":[0,0],"Q":[1,2],"R":[0,0],"S":[4,6],"T":[15,25],"U":[7,10],"V":[5,5],"W":[6,6],"X":[8,10],"Y":[5,5],"Z":[5,6]}};
      var inkMemo = {}, kernMemo = {};
      function inkOf(font, ch) {
        var key = font + ch;
        if (key in inkMemo) return inkMemo[key];
        var s = INK[font][ch], ink = null;
        if (s) {
          var n = s.length / 2, left = [], right = [];
          for (var i = 0; i < n; i++) {
            left.push(s[i] === "-" ? null : s.charCodeAt(i) - 356);
            right.push(s[n + i] === "-" ? null : s.charCodeAt(n + i) - 356);
          }
          ink = { left: left, right: right };
        }
        return (inkMemo[key] = ink);
      }
      // The margin, in em, of the letter "a" before the letter "b" (null: not known).
      function kernOf(font, a, b) {
        var key = font + a + b;
        if (key in kernMemo) return kernMemo[key];
        var p = inkOf(font, a), q = inkOf(font, b), k = null;
        if (p && q) {
          var sum = 0, n = 0, near = null;
          for (var i = 0; i < p.right.length; i++) {
            if (p.right[i] === null) continue;
            if (q.left[i] !== null) { sum += Math.min(q.left[i] - p.right[i], 30); n++; }
            for (var j = i - 1; j <= i + 1; j++) { // (and a band up or down, a little farther)
              if (j < 0 || j >= q.left.length || q.left[j] === null) continue;
              var d = q.left[j] - p.right[i] + (j === i ? 0 : 3);
              if (near === null || d < near) near = d;
            }
          }
          if (n) {
            k = Math.max(-15, Math.min(0, 15 - (sum / n + near) / 2));
            if (near + k < 3) k = 3 - near;
            k = Math.round(k) / 100;
          }
        }
        return (kernMemo[key] = k);
      }
      function even(root) {
        var lets = root.querySelectorAll('.katex-html .mord.mathnormal, .katex-html .mord.boldsymbol, .katex-html .mord[style*="margin-right"]');
        for (var i = 0; i < lets.length; i++) {
          var el = lets[i];
          if (el.children.length || !/^\p{L}$/u.test(el.textContent)) continue;
          var at = el;
          while (!at.nextElementSibling && at.parentElement && at.parentElement.className === "mord") at = at.parentElement;
          var next = at.nextElementSibling;
          if (!next || !/(^| )mord( |$)/.test(next.className) || !/^[\p{L}\d]/u.test(next.textContent)) continue;
          var b = next; // the letter itself, in its wrappers or under its accent
          while (b && b.children.length && /^mord( accent)?$/.test(b.className)) b = b.className === "mord" ? b.firstElementChild : b.querySelector(".mord");
          var font = /(^| )mathnormal( |$)/.test(el.className) ? "italic" : /(^| )boldsymbol( |$)/.test(el.className) ? "bold" : null;
          var k = font && b && !b.children.length && b.className === el.className ? kernOf(font, el.textContent, b.textContent) : null;
          el.style.marginRight = k ? k + "em" : "";
        }
        var gaps = root.querySelectorAll(".katex-html .mspace + .minner");
        for (var g = 0; g < gaps.length; g++) {
          var space = gaps[g].previousElementSibling, before = space.previousElementSibling;
          var open = gaps[g].firstElementChild;
          if (before && /(^| )mord( |$)/.test(before.className) && open && /(^| )mopen( |$)/.test(open.className)
              && /^0\.1667em$/.test(space.style.marginRight)) space.style.marginRight = "0";
        }
        var caps = root.querySelectorAll(".katex-html .mord.mathscr, .katex-html .mord.mathcal");
        for (var c = 0; c < caps.length; c++) {
          var cap = caps[c], font = /(^| )mathscr( |$)/.test(cap.className) ? "script" : "caligraphic";
          if (cap.children.length || !OPEN[font][cap.textContent]) continue;
          var up = cap;
          while (!up.nextElementSibling && up.parentElement && up.parentElement.className === "mord") up = up.parentElement;
          var after = up.nextElementSibling;
          if (after && /(^| )mspace( |$)/.test(after.className) && parseFloat(after.style.marginRight) === 0) after = after.nextElementSibling;
          if (after && /(^| )minner( |$)/.test(after.className)) after = after.firstElementChild;
          if (!after || !/(^| )mopen( |$)/.test(after.className)) continue;
          var which = "([".indexOf(after.textContent);
          var had = parseFloat(cap.style.marginRight) || 0;
          if (which >= 0 && OPEN[font][cap.textContent][which] / 100 < had) cap.style.marginRight = OPEN[font][cap.textContent][which] / 100 + "em";
        }
      }
      // Sets the formulas under "root"; the displayed ones, which are fitted, are returned.
      // A formula in a sentence is tied to what is written right against it (see .eq-tail in
      // the CSS): its last piece to what follows, and its first piece to what stands before
      // it, where that is not a space (a space tied to the formula would keep the formula
      // from beginning a line at all).
      function wrap(piece, name) {
        var tie = document.createElement("span");
        tie.className = name;
        piece.parentNode.replaceChild(tie, piece);
        tie.appendChild(piece);
      }
      function glue(el) {
        var html = el.querySelector(".katex-html");
        if (!html || !html.lastElementChild) return;
        wrap(html.lastElementChild, "eq-tail");
        var before = el.previousSibling;
        if (before && before.nodeType === 3 && /\S$/.test(before.data)) wrap(html.firstElementChild, "eq-head");
      }
      function setAll(root) {
        var added = [];
        var all = root.querySelectorAll(".math");
        for (var k = 0; k < all.length; k++) {
          var el = all[k];
          var display = el.classList.contains("display");
          var src = el.textContent;
          var tex = src.slice(Number(el.dataset.open), src.length - Number(el.dataset.close)).trim();
          if (!display) { set(el, tex, false); glue(el); continue; }
          // The number: written behind the equation as text (pdf2md does: GitHub breaks an
          // equation with a \tag into a column of symbols), or as a \tag at its end.
          var m = /\\qquad \\text\{\(([^{}]*)\)\}$/.exec(tex) || /\\tag\{([^{}]*)\}$/.exec(tex);
          var num = null;
          if (m && tex.slice(0, m.index).indexOf("\\tag") < 0) {
            num = m[1];
            tex = tex.slice(0, m.index).trim();
          } else if (tex.indexOf("\\tag") >= 0) {
            set(el, tex, true); // tags of its own making: KaTeX's business
            continue;
          }
          el.textContent = "";
          var body = document.createElement("span");
          body.className = "eq-body";
          el.appendChild(body);
          set(body, tex, true);
          if (num !== null) {
            var no = document.createElement("span");
            no.className = "eqno";
            el.appendChild(no);
            try {
              katex.render("\\text{(" + num.replace(/[\\{}$&#^_%~]/g, "\\$&") + ")}", no, { throwOnError: true });
            } catch (e) {
              no.textContent = "(" + num + ")";
            }
            el.classList.add("numbered");
          }
          added.push({ el: el, body: body, no: num !== null ? el.lastChild : null, tex: tex, shown: tex });
        }
        return added;
      }
      displays = setAll(document);

      // ---- Reading a formula ----------------------------------------------------------------
      var REL = {};
      ("= < > \\approx \\equiv \\doteq \\sim \\simeq \\cong \\neq \\ne \\leq \\le \\geq \\ge \\ll \\gg \\propto \\to " +
        "\\rightarrow \\longrightarrow \\Rightarrow \\Longrightarrow \\leftrightarrow \\Leftrightarrow \\mapsto \\implies \\iff")
        .split(" ").forEach(function (r) { REL[r] = 1; });
      var BIN = { "+": 1, "-": 1, "\\pm": 1, "\\mp": 1 };
      var OPEN = { "(": 1, "[": 1, "\\{": 1, "\\langle": 1, "\\lbrace": 1, "\\lbrack": 1 };
      var CLOSE = { ")": 1, "]": 1, "\\}": 1, "\\rangle": 1, "\\rbrace": 1, "\\rbrack": 1 };
      var SPACE = { "\\,": 1, "\\;": 1, "\\:": 1, "\\!": 1, "\\ ": 1, "\\quad": 1, "\\qquad": 1 };
      // How wide each space is, in em, and the units of an \hspace: a space of a \quad or
      // more, at the top level and outside brackets, parts two equations.
      var GAP = { "\\,": 3 / 18, "\\:": 4 / 18, "\\;": 5 / 18, "\\!": -3 / 18, "\\ ": 0.25, "~": 0.25, "\\quad": 1, "\\qquad": 2 };
      var PUNCT = { ",": 1, ";": 1, ".": 1, ":": 1 };
      var UNIT = { em: 1, ex: 0.43, mu: 1 / 18, pt: 0.1, mm: 0.28, cm: 2.8, "in": 7.2 };

      // What stands at the top level of a piece of TeX (in no group, no \left…\right, no
      // \begin…\end): the places where a line may be broken, each with a level —
      //   1  before a relation sign, outside brackets
      //   2  before a plus or minus sign that stands between two terms, outside brackets
      //   3  the same inside plain brackets, which TeX lets a line end in
      //   4, 5  the same inside one or two pairs of \left … \right, which have to be closed
      //         at the line's end and opened again on the next (\right. and \left.)
      //   6, 7  the same, inside plain brackets there
      // — the wide spaces that part one equation from the next on the same line (see GAP),
      // the row ends and column marks of an environment, and where the first group, \left
      // or \begin of the text is closed.
      function scan(s) {
        var out = { breaks: [], cuts: [], rows: [], amps: [], close: -1 };
        var group = 0, left = 0, env = 0, paren = 0;
        var outer = []; // the plain brackets open around each \left that is open
        var after = "open"; // what the next sign follows: "open" (it is a sign of its term) or "term"
        var gap = null; // the space being read: where it began, its width in em, what stands before it
        var prev = ""; // the last thing read that is not space
        var i = 0, n = s.length;
        function closed(at) {
          if (out.close < 0 && group === 0 && left === 0 && env === 0) out.close = at;
        }
        while (i < n) {
          var c = s[i];
          var tok = c;
          if (c === "\\") {
            var m = /^\\([a-zA-Z]+|[\s\S])/.exec(s.slice(i));
            tok = m ? m[0] : c;
          }
          var top = group === 0 && left === 0 && env === 0;
          var next = i + tok.length;
          if (SPACE[tok] || tok === "~" || tok === "\\hspace" || /^\s$/.test(tok)) {
            // (space: the sign after it follows what stood before it)
            if (!gap) gap = { at: i, em: 0, prev: prev, top: top && paren === 0 };
            if (tok === "\\hspace") {
              var h = /^\s*\{\s*(-?[\d.]+)\s*([a-z]+)\s*\}/.exec(s.slice(next));
              if (h) { next += h[0].length; gap.em += Number(h[1]) * (UNIT[h[2]] || 0); }
            } else {
              gap.em += GAP[tok] || 0;
            }
            i = next;
            continue;
          }
          if (gap) {
            // Two equations on one line have a wide space between them, with or without a
            // comma before it. (A space is not that: before a plus or minus sign between two
            // terms, or after a relation sign, since no line ends in one. Whether what it
            // parts are equations is for read() to say.)
            if (gap.top && gap.em >= 1 && gap.at > 0 && !REL[gap.prev] && !(BIN[tok] && after === "term")) out.cuts.push({ at: gap.at, end: i, mark: PUNCT[gap.prev] === 1 });
            gap = null;
          }
          prev = tok;
          if (tok === "\\left" || tok === "\\right") {
            // (the bracket it sizes is part of it)
            var d = /^\s*(\\[a-zA-Z]+|\\[\s\S]|[\s\S])/.exec(s.slice(next));
            if (d) next += d[0].length;
            if (tok === "\\left") { left++; outer.push(paren); paren = 0; after = "open"; }
            else { left = Math.max(0, left - 1); paren = outer.length ? outer.pop() : 0; after = "term"; closed(next); }
          } else if (tok === "\\begin" || tok === "\\end") {
            var e = /^\s*\{[^{}]*\}/.exec(s.slice(next));
            if (e) next += e[0].length;
            if (tok === "\\begin") { env++; after = "open"; }
            else { env = Math.max(0, env - 1); after = "term"; closed(next); }
          } else if (tok === "{") {
            group++; after = "open";
          } else if (tok === "}") {
            group = Math.max(0, group - 1); after = "term"; closed(next);
          } else if (tok === "\\\\") {
            if (top) out.rows.push(i);
            after = "open";
          } else if (tok === "&") {
            if (top) out.amps.push(i);
            after = "open";
          } else if (REL[tok]) {
            if (top && paren === 0 && i > 0) out.breaks.push({ at: i, level: 1, open: 0 });
            after = "open";
          } else if (BIN[tok]) {
            if (top && after === "term") out.breaks.push({ at: i, level: paren === 0 ? 2 : 3, open: 0 });
            else if (group === 0 && env === 0 && left > 0 && left <= 2 && after === "term") out.breaks.push({ at: i, level: (paren === 0 ? 3 : 5) + left, open: left });
            after = "open";
          } else if (OPEN[tok]) {
            if (group === 0 && env === 0) paren++;
            after = "open";
          } else if (CLOSE[tok]) {
            if (group === 0 && env === 0) paren = Math.max(0, paren - 1);
            after = "term";
          } else if (tok === "^" || tok === "_" || tok === ",") {
            after = "open";
          } else {
            after = "term";
          }
          i = next;
        }
        return out;
      }

      // A formula as rows of two parts, lined up between the parts — "A" and "= B" — with
      // what stands around the rows: nothing, or a frame, or the braces of a system.
      var TAIL = /^\s*[.,;:]?\s*$/;
      var WORDS = /^\{?\s*\\(text|textrm|textit|textbf|mathrm|mathit|mathbf)\s*\{[^{}]*\}\s*\}?\s*[.,;:]?$/;
      function read(tex) {
        var t = tex.trim();
        var open = "\\begin{aligned}", shut = "\\end{aligned}";
        if (t.indexOf("\\boxed{") === 0) {
          var c = scan(t).close;
          if (c > 0 && TAIL.test(t.slice(c))) {
            var inner = read(t.slice(7, c - 1));
            return { pre: "\\boxed{" + inner.pre, post: inner.post + "}" + t.slice(c), rows: inner.rows, was: inner.was };
          }
        }
        if (t.indexOf("\\left\\{") === 0) {
          var c2 = scan(t).close;
          if (c2 > 0 && TAIL.test(t.slice(c2)) && /\\right\\\}$/.test(t.slice(0, c2))) {
            var body = t.slice(7, c2).replace(/\\right\\\}$/, "").trim();
            if (body.indexOf(open) === 0 && scan(body).close === body.length) {
              var sys = read(body);
              if (sys.was === "rows") return { pre: "\\left\\{ " + sys.pre, post: sys.post + " \\right\\}" + t.slice(c2), rows: sys.rows, was: "rows" };
            }
          }
        }
        if (t.indexOf(open) === 0) {
          var c3 = scan(t).close;
          if (c3 > 0 && TAIL.test(t.slice(c3))) {
            var inside = t.slice(open.length, c3 - shut.length);
            var marks = scan(inside);
            var rows = [], from = 0, good = true;
            marks.rows.concat([inside.length]).forEach(function (end) {
              var row = inside.slice(from, end);
              var amps = marks.amps.filter(function (a) { return a >= from && a < end; });
              if (amps.length === 1) rows.push({ l: row.slice(0, amps[0] - from).trim(), r: row.slice(amps[0] - from + 1).trim() });
              else if (amps.length === 0 && row.trim() === "") { /* an empty last row */ }
              else good = false;
              from = end + 2;
            });
            if (good && rows.length) return { pre: "", post: t.slice(c3), rows: rows, was: "rows" };
          }
        }
        // one line: its left side and the rest, parted before the first relation sign — and
        // where it is several equations, one after the other, a row for each of them. A wide
        // space parts two of them where a comma or the like stands before it, or what stands
        // before it is an equation (it has a relation sign), or a word comes after it ("and",
        // "for": that goes with what it leads to). So the cells of a table's row, a label
        // before a formula and the factors of a product stay on their line.
        var cuts = scan(t).cuts, line = [], begin = 0;
        cuts.concat([{ at: t.length, end: t.length }]).forEach(function (c, k) {
          var part = t.slice(begin, c.at).trim();
          var first = scan(part).breaks.filter(function (b) { return b.level === 1; })[0];
          if (k < cuts.length) {
            var next = t.slice(c.end, k + 1 < cuts.length ? cuts[k + 1].at : t.length).trim();
            if (WORDS.test(part) || TAIL.test(next)) return;
            if (!c.mark && !first && !RELSIGN.test(part) && !WORDS.test(next)) return;
          }
          line.push(first ? { l: part.slice(0, first.at).trim(), r: part.slice(first.at).trim() } : { l: "", r: part });
          begin = c.end;
        });
        return { pre: "", post: "", rows: line, was: "line" };
      }

      // The pieces a text may be broken into, at breaks up to a level: each with the number of
      // \left brackets that are open where it begins.
      function pieces(s, level) {
        var out = [], from = 0, open = 0;
        scan(s).breaks.forEach(function (b) {
          if (b.level <= level && s.slice(from, b.at).trim() !== "") {
            out.push({ raw: s.slice(from, b.at).trim(), open: open });
            from = b.at;
            open = b.open;
          }
        });
        out.push({ raw: s.slice(from).trim(), open: open });
        return out;
      }
      function times(what, n) {
        return n > 0 ? new Array(n + 1).join(what) : "";
      }
      // Pieces from..to as one line: the brackets open at its start opened (invisibly), those
      // open at its end closed.
      function lineOf(parts, from, to) {
        var raw = parts.slice(from, to + 1).map(function (p) { return p.raw; }).join(" ");
        var open = parts[from].open, shut = to + 1 < parts.length ? parts[to + 1].open : 0;
        return times("\\left. ", open) + (open && SIGN.test(raw) ? "{} " : "") + raw + times(" \\right.", shut);
      }

      // ---- Measuring ------------------------------------------------------------------------
      // All measuring is done in a box of its own, off the page and sealed from it (see its
      // style): setting a piece there and asking for its width lays out that box alone, not
      // the whole page each time.
      var ruler = document.createElement("span");
      ruler.className = "math eq-ruler";
      document.body.appendChild(ruler);
      var widths = {};
      // How wide a formula or a piece of one is set, in px (null: it cannot be set on its own).
      function width(tex) {
        if (tex in widths) return widths[tex];
        var w = null;
        try {
          // (without the MathML that goes with a formula for screen readers: laying that out
          // takes as long again)
          katex.render("\\displaystyle " + tex, ruler, { throwOnError: true, output: "html" });
          even(ruler);
          w =ruler.firstChild.getBoundingClientRect().width;
        } catch (e) {}
        return (widths[tex] = w);
      }
      var SIGN = /^(=|<|>|\+|-|\\(approx|equiv|doteq|sim|simeq|cong|neq|ne|leq|le|geq|ge|ll|gg|propto|to|rightarrow|longrightarrow|Rightarrow|Longrightarrow|leftrightarrow|Leftrightarrow|mapsto|implies|iff|pm|mp)(?![a-zA-Z]))/;
      var RELSIGN = /^(=|<|>|\\(approx|equiv|doteq|sim|simeq|cong|neq|ne|leq|le|geq|ge|ll|gg|propto|to|rightarrow|longrightarrow|Rightarrow|Longrightarrow|leftrightarrow|Leftrightarrow|mapsto|implies|iff)(?![a-zA-Z]))/;
      // (a piece that opens with a sign is measured with the space the sign has in a formula)
      function pieceWidth(parts, k) {
        var t = lineOf(parts, k, k);
        return width(SIGN.test(t) ? "{}" + t : t);
      }

      // Lines filled with pieces, each no wider than "room" (the lines after the first that
      // open with a plus or minus sign are set in by "inset", and have that much less; with
      // "hang", every line after the first). Each line: its TeX, and whether it opens with a
      // relation sign.
      function fill(parts, room, inset, hang) {
        var lines = [], from = -1, used = 0, mine = room;
        function close(to) {
          lines.push({ tex: lineOf(parts, from, to), rel: RELSIGN.test(parts[from].raw) });
        }
        for (var k = 0; k < parts.length; k++) {
          var w = pieceWidth(parts, k);
          if (w === null) return null;
          if (from >= 0 && used + w > mine) {
            close(k - 1);
            from = -1;
          }
          if (from < 0) {
            mine = room - (lines.length > 0 && (hang || !RELSIGN.test(parts[k].raw)) ? inset : 0);
            if (w > mine) return null;
            from = k;
            used = w;
          } else {
            used += w;
          }
        }
        if (from >= 0) close(parts.length - 1);
        return lines;
      }

      // The formula broken so that it is no wider than "room", at breaks up to "level" (0:
      // only between the equations of a line): its TeX, or null if that cannot be done. Lined
      // up at the relation signs where the left sides are short; else each equation begins at
      // the left and goes on set in.
      function broken(f, room, level) {
        var quad = width("\\quad") || 18;
        // (what stands around the rows — a frame, braces, a full stop — takes its room)
        var around = f.pre || f.post ? (width(f.pre + "\\begin{aligned} a \\\\ a \\\\ a \\end{aligned}" + f.post) || 0) - (width("a") || 0) + 4 : 0;
        room -= around;
        var lefts = f.rows.map(function (r) { return r.l === "" ? 0 : width(r.l); });
        if (lefts.indexOf(null) >= 0) return null;
        var lw = Math.max.apply(null, lefts);
        var out = [], ok = lw <= 0.5 * room;
        if (ok) {
          for (var k = 0; k < f.rows.length && ok; k++) {
            var lines = fill(pieces(f.rows[k].r, level), room - lw, quad, false);
            if (!lines) { ok = false; break; }
            lines.forEach(function (line, j) {
              out.push((j === 0 ? f.rows[k].l + " & " : "& " + (line.rel ? "" : "\\quad ")) + line.tex);
            });
          }
        }
        if (!ok) {
          out = [];
          for (var q = 0; q < f.rows.length; q++) {
            var all = f.rows[q].l === "" ? f.rows[q].r : f.rows[q].l + " " + f.rows[q].r;
            var hung = fill(pieces(all, level), room, quad, true);
            if (!hung) return null;
            hung.forEach(function (line, j) { out.push("& " + (j === 0 ? "" : "\\quad ") + line.tex); });
          }
        }
        if (out.length === 1 && f.was === "line") return null; // nothing was broken
        return { tex: f.pre + "\\begin{aligned} " + out.join(" \\\\ ") + " \\end{aligned}" + f.post, lines: out.length };
      }

      // ---- Fitting --------------------------------------------------------------------------
      // A formula that is wider than its place (a narrow window, a phone) is, in this order:
      // broken before its relation signs, with its number beside it; given the whole width,
      // its number on a row of its own under it; broken before plus and minus signs too, first
      // outside brackets, then inside them; and only if none of that is enough, left to be
      // scrolled sideways. Equations that stand one after the other on a line are parted
      // before any of them is broken: each has a line of its own.
      //
      // What a formula is to look like in a place "wide" px wide, "no" px of it its number's
      // (0: it has none): { tex, below (the number has its own row), scroll }.
      function plan(d, wide, no) {
        var whole = d.natural !== undefined ? d.natural : width(d.tex);
        if (whole === null || whole <= wide - no + 0.5) return { tex: d.tex, below: false, scroll: false };
        var f = null;
        function at(room, level) {
          f = f || read(d.tex);
          if (level === 0 && !(f.was === "line" && f.rows.length > 1)) return null; // (one equation)
          // (the pieces' widths, added up, are a little off the width of the whole: where it
          // comes out too wide by some pixels, once more with that much less room)
          var less = 0;
          for (var again = 0; again < 3; again++) {
            var b = broken(f, room - less, level);
            if (!b) return null;
            var w = width(b.tex);
            if (w === null) return null;
            if (w <= room + 0.5) return b.tex;
            less += Math.ceil(w - room) + 2;
          }
          return null;
        }
        var tex = no ? at(wide - no, 0) || at(wide - no, 1) : null;
        if (tex) return { tex: tex, below: false, scroll: false };
        if (no && whole <= wide + 0.5) return { tex: d.tex, below: true, scroll: false };
        for (var level = 0; level <= 7; level++) {
          tex = at(wide, level);
          if (tex) return { tex: tex, below: no > 0, scroll: false };
        }
        return { tex: d.tex, below: no > 0, scroll: true };
      }
      function apply(d, p) {
        if (p.tex !== d.shown) {
          set(d.body, p.tex, true);
          d.shown = p.tex;
          d.natural = undefined;
        }
        d.el.classList.toggle("eq-below", p.below);
        // (a formula that fits is not to be scrolled by the pixel or two that the ink of a
        // tall bracket leans out of its box)
        d.el.classList.toggle("eq-ok", !p.scroll);
      }

      var queue = [], pending = 0;
      // The formulas' places are read in one go (one layout of the page); what each is to look
      // like is worked out off the page; then they are written, a slice at a time, those
      // nearest to what the window shows first, the others when the browser has nothing else
      // to do, so that a long chapter does not hold up reading on a slow phone.
      function fitAll() {
        queue = [];
        // (what was shown in a dialog and is gone with it is forgotten)
        displays = displays.filter(function (d) { return d.el.isConnected; });
        displays.forEach(function (d) {
          var wide = d.el.clientWidth;
          if (wide === 0) return; // not shown (in a note that is folded)
          var box = d.el.getBoundingClientRect();
          if (d.shown === d.tex && d.natural === undefined) {
            var bases = d.body.querySelectorAll(".katex-html > .base");
            if (bases.length) d.natural = bases[bases.length - 1].getBoundingClientRect().right - bases[0].getBoundingClientRect().left;
          }
          queue.push({ d: d, wide: wide, no: d.no ? d.no.offsetWidth : 0, y: box.top + window.scrollY });
        });
        slice();
      }
      function nearest() {
        var middle = window.scrollY + window.innerHeight / 2, best = 0;
        for (var k = 1; k < queue.length; k++) {
          if (Math.abs(queue[k].y - middle) < Math.abs(queue[best].y - middle)) best = k;
        }
        return best;
      }
      function slice() {
        pending = 0;
        var until = performance.now() + 25, plans = [];
        while (queue.length && (performance.now() < until || plans.length < 2)) {
          var q = queue.splice(nearest(), 1)[0];
          var p = plan(q.d, q.wide, q.no);
          if (p.tex !== q.d.shown || p.below !== q.d.el.classList.contains("eq-below") || p.scroll === q.d.el.classList.contains("eq-ok")) plans.push([q.d, p]);
        }
        if (plans.length) {
          // What is at the top of the window stays there, whatever the formulas above it come
          // to in height (the browser may see to that itself: then nothing is left to do).
          var mark = window.scrollY > 0 ? document.elementFromPoint(window.innerWidth / 2, 8) : null;
          var was = mark ? mark.getBoundingClientRect().top : 0;
          plans.forEach(function (x) { apply(x[0], x[1]); });
          if (mark && document.contains(mark)) {
            var moved = mark.getBoundingClientRect().top - was;
            if (Math.abs(moved) > 1) window.scrollBy(0, moved);
          }
        }
        ruler.textContent = ""; // (nothing of it is to be found by a search of the page)
        if (!queue.length) { document.documentElement.dataset.mathFit = "done"; return; }
        delete document.documentElement.dataset.mathFit;
        pending = window.requestIdleCallback ? -window.requestIdleCallback(slice, { timeout: 400 }) : setTimeout(slice, 30);
      }
      // (the window is moved to formulas that are not fitted yet: those next, at once)
      window.addEventListener("scroll", function () {
        if (!queue.length || !pending) return;
        if (Math.abs(queue[nearest()].y - window.scrollY - window.innerHeight / 2) > 2 * window.innerHeight) return;
        if (pending < 0) window.cancelIdleCallback(-pending); else clearTimeout(pending);
        slice();
      }, { passive: true });
      var timer = 0;
      function later() {
        clearTimeout(timer);
        timer = setTimeout(fitAll, 150);
      }
      // For what is put into the page afterwards (a note, shown in its dialog as it will
      // look): its formulas are set, and the displayed ones fitted at once to their place.
      window.mdMath = {
        set: function (root) {
          setAll(root).forEach(function (d) {
            displays.push(d);
            var wide = d.el.clientWidth;
            if (wide > 0) apply(d, plan(d, wide, d.no ? d.no.offsetWidth : 0));
          });
          ruler.textContent = "";
        },
        even: even,
        fit: later,
        // (the size of the text has changed: nothing measured before holds. Until a formula
        // is fitted again it is as one not fitted yet, scrolled in its own place: fitted to
        // smaller text, it would else reach out of the page and make the page wider than
        // the window for as long as fitting a long chapter takes)
        refit: function () {
          widths = {};
          displays.forEach(function (d) {
            d.natural = undefined;
            d.el.classList.remove("eq-ok");
          });
          later();
        }
      };
      // The widths are those of KaTeX's fonts: not before they are there. (Laying the page
      // out makes the browser fetch them; fonts that come later are fitted to again.)
      void document.body.offsetWidth;
      var fonts = document.fonts;
      (fonts && fonts.ready ? fonts.ready : Promise.resolve()).then(function () {
        fitAll();
        if (fonts && fonts.addEventListener) fonts.addEventListener("loadingdone", function () { widths = {}; later(); });
        var last = window.innerWidth;
        window.addEventListener("resize", function () {
          if (window.innerWidth === last) return;
          last = window.innerWidth;
          later();
        });
        // (a note that is opened shows formulas that had no width before)
        document.addEventListener("toggle", later, true);
      });
    }
    document.addEventListener("DOMContentLoaded", mdMathStart);
`;
const KATEX_HEAD = `
  <link rel="stylesheet" href="${KATEX}/katex.min.css">
  <script defer src="${KATEX}/katex.min.js"></script>
  <script>${MATH_SCRIPT}</script>`;
// (for a page that has no formula but can be edited: see MATH_SCRIPT)
const MATH_LATER = `
  <script>${MATH_SCRIPT}</script>`;

// highlight.js colors fenced code that declares a language (```ts, ```python, ...).
// Blocks without a language are left alone rather than guessed at. Theme follows light/dark mode.
const HLJS = "https://cdn.jsdelivr.net/gh/highlightjs/cdn-release@11.12.0/build";
const HLJS_HEAD = `
  <link rel="stylesheet" href="${HLJS}/styles/github.min.css" media="(prefers-color-scheme: light)" data-theme-for="light">
  <link rel="stylesheet" href="${HLJS}/styles/github-dark.min.css" media="(prefers-color-scheme: dark)" data-theme-for="dark">
  <script defer src="${HLJS}/highlight.min.js"></script>
  <script>
    document.addEventListener("DOMContentLoaded", () => {
      if (!window.hljs) return; // CDN unreachable: code stays plain
      for (const el of document.querySelectorAll('pre code[class*="language-"]:not(.language-mermaid)')) {
        hljs.highlightElement(el);
      }
    });
  </script>`;

// Mermaid draws a diagram from the text in a block fenced with ```mermaid (a flowchart, a
// sequence, a timeline, …), as GitHub does. The script here is small; Mermaid itself is
// fetched only when a page has such a block, and of it only the parts for the kinds of
// diagram the page has (its ESM build loads them as they are needed). The version is pinned
// for the same reason as KaTeX's. It is the build that sets formulas in labels too
// ("$$\\frac{1}{2}$$" in a label in double quotes; "mermaid-max": the plain "mermaid" of
// version 13 leaves them as their TeX), and it fetches what sets them only for a diagram
// that has one.
//
// Each block is replaced by a <div class="mermaid-diagram"> that holds the drawing and keeps
// the block's text (data-source): one element for one, so the places the live reload finds
// by counting elements stay right. A block Mermaid cannot read stays as code, with what
// Mermaid says is wrong under it. The colors follow light and dark, and the diagrams are
// drawn again when that is switched.
const MERMAID = "https://cdn.jsdelivr.net/npm/@mermaid-js/mermaid-max@13.0.0/dist/mermaid-max.esm.min.mjs";
// (String.raw keeps the backslashes of its patterns as written; no backtick and no "${" in it)
const MERMAID_PLAIN = String.raw`
      // Mermaid 13 writes some colours of a diagram as CSS that works them out from its other
      // colours: color-mix(in srgb, …), rgb(from …), hsl(from …) and color(from …), all in the style of the
      // <svg> itself, as "--_x:var(--mermaid-name, what works it out)". A browser from before the
      // end of 2023 (Chrome 119; an e-ink tablet's is often older) knows the last two not at all,
      // one from before 2023's spring not the first either, and draws what has such a colour
      // black: a pie all black, the words on an arrow black on the dark ground. For such a
      // browser the colours are worked out here, by the same rules, and written in as plain ones.
      function plainColors(svg) {
        var probe = document.createElement("span"), known = {};
        document.body.appendChild(probe);
        var decls = (svg.getAttribute("style") || "").split(";");
        // (split where no bracket is open)
        function top(s, sep) {
          var out = [], depth = 0, cur = "";
          for (var i = 0; i < s.length; i++) {
            var c = s[i];
            if (c === "(") depth++; else if (c === ")") depth--;
            if (depth === 0 && c === sep) { if (cur.trim()) out.push(cur.trim()); cur = ""; } else cur += c;
          }
          if (cur.trim()) out.push(cur.trim());
          return out;
        }
        function lin(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
        function gam(c) { return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; }
        function unit(x) { return Math.min(Math.max(x, 0), 1); }
        // (one channel: sums and products of numbers and of r, g, b, alpha, with calc() and clamp())
        function num(expr, v, names) {
          if (expr === "none") return 0;
          if (/[^\d\s.+\-*\/(),e]/.test(expr.replace(/calc|clamp|alpha|[rgbhsl](?![a-z])/g, ""))) throw new Error("not a sum");
          var js = expr.replace(/calc\(/g, "(");
          return Function(names[0], names[1], names[2], "alpha", "clamp", "return " + js)(v[0], v[1], v[2], v[3], function (a, x, z) { return Math.min(Math.max(x, a), z); });
        }
        // (hue in degrees, saturation and lightness in hundredths, as CSS counts them)
        function toHsl(c) {
          var max = Math.max(c[0], c[1], c[2]), min = Math.min(c[0], c[1], c[2]), d = max - min, l = (max + min) / 2, h = 0;
          var s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
          if (d !== 0) h = max === c[0] ? ((c[1] - c[2]) / d) % 6 : max === c[1] ? (c[2] - c[0]) / d + 2 : (c[0] - c[1]) / d + 4;
          return [(h * 60 + 360) % 360, s * 100, l * 100];
        }
        function fromHsl(v) {
          var h = ((v[0] % 360) + 360) % 360, s = unit(v[1] / 100), l = unit(v[2] / 100);
          var f = function (n) { var k = (n + h / 30) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
          return [f(0), f(8), f(4)];
        }
        // (a colour as [r, g, b, alpha], each from 0 to 1)
        function color(s) {
          s = s.trim();
          var m, t;
          if (s.indexOf("var(") === 0) {
            var inner = s.slice(4, -1), k = inner.indexOf(","), name = (k < 0 ? inner : inner.slice(0, k)).trim();
            if (known[name] != null) return color(known[name]);
            if (k < 0) throw new Error("not known: " + name);
            return color(inner.slice(k + 1));
          }
          if (s.indexOf("color-mix(") === 0) {
            var a = top(s.slice(10, -1), ",");
            if (a.length !== 3 || a[0] !== "in srgb") throw new Error("not a mix in srgb");
            var parts = a.slice(1).map(function (x) {
              var w = top(x, " "), p = null;
              if (/%$/.test(w[w.length - 1])) p = parseFloat(w.pop()) / 100;
              return [color(w.join(" ")), p];
            });
            var p1 = parts[0][1], p2 = parts[1][1];
            if (p1 == null && p2 == null) p1 = p2 = 0.5; else if (p1 == null) p1 = 1 - p2; else if (p2 == null) p2 = 1 - p1;
            var sum = p1 + p2, c1 = parts[0][0], c2 = parts[1][0];
            if (!(sum > 0)) throw new Error("nothing to mix");
            p1 /= sum; p2 /= sum;
            var al = c1[3] * p1 + c2[3] * p2;
            return [0, 1, 2].map(function (i) { return al ? (c1[i] * c1[3] * p1 + c2[i] * c2[3] * p2) / al : 0; }).concat([al * Math.min(sum, 1)]);
          }
          if ((m = /^(rgb|hsl|color)\(from /.exec(s))) {
            t = top(s.slice(m[0].length, -1), " ");
            var from = color(t.shift()), space = m[1] === "color" ? t.shift() : m[1];
            var slash = t.indexOf("/"), ch = slash < 0 ? t : t.slice(0, slash), alpha = slash < 0 ? "alpha" : t[slash + 1];
            if (ch.length !== 3 || !alpha || ["rgb", "hsl", "srgb", "srgb-linear"].indexOf(space) < 0) throw new Error("not known: " + space);
            var v = from.slice(0, 3), names = space === "hsl" ? ["h", "s", "l"] : ["r", "g", "b"];
            if (space === "srgb-linear") v = v.map(lin); else if (space === "rgb") v = v.map(function (x) { return x * 255; }); else if (space === "hsl") v = toHsl(v);
            v.push(from[3]);
            var got = ch.map(function (e) { return num(e, v, names); });
            if (space === "srgb-linear") got = got.map(function (x) { return gam(unit(x)); }); else if (space === "rgb") got = got.map(function (x) { return x / 255; }); else if (space === "hsl") got = fromHsl(got);
            return got.map(unit).concat([unit(num(alpha, v, names))]);
          }
          // (any other colour the browser knows itself)
          if (/var\(|from /.test(s)) throw new Error("not known: " + s);
          probe.style.color = "";
          probe.style.color = s;
          if (!probe.style.color) throw new Error("no colour: " + s);
          var c = getComputedStyle(probe).color.match(/[\d.]+/g).map(Number);
          return [c[0] / 255, c[1] / 255, c[2] / 255, c.length > 3 ? c[3] : 1];
        }
        // (a colour may lean on one that is written after it: all are known before any is worked out)
        var at = decls.map(function (d) { var k = d.indexOf(":"); return k < 0 ? null : [d.slice(0, k).trim(), d.slice(k + 1).trim()]; });
        at.forEach(function (d) { if (d) known[d[0]] = d[1]; });
        at.forEach(function (d, i) {
          if (!d || !/color-mix\(|(rgb|hsl|color)\(from /.test(d[1])) return;
          try {
            var c = color(d[1]);
            known[d[0]] = "rgba(" + Math.round(c[0] * 255) + ", " + Math.round(c[1] * 255) + ", " + Math.round(c[2] * 255) + ", " + Math.round(c[3] * 1000) / 1000 + ")";
            decls[i] = d[0] + ":" + known[d[0]];
          } catch (err) {} // (left as it is: no worse than before)
        });
        svg.setAttribute("style", decls.join(";"));
        probe.remove();
      }
`;
const MERMAID_HEAD = `
  <script>
    (() => {
      const root = document.documentElement;
      const system = matchMedia("(prefers-color-scheme: dark)");
      const dark = () => (root.dataset.theme ? root.dataset.theme === "dark" : system.matches);
      let lib = null, count = 0, turn = Promise.resolve();
${MERMAID_PLAIN}
      // (a browser that knows colours worked out from others needs none of that)
      const plain = !(window.CSS && CSS.supports && CSS.supports("color", "rgb(from red r g b)"));
      async function one(source, into) {
        // (asked first whether it can be read: a failed drawing leaves its own picture of
        // an error behind in the page)
        await lib.parse(source);
        const { svg } = await lib.render("md-mermaid-" + ++count, source);
        into.innerHTML = svg;
        const drawn = into.querySelector("svg");
        if (plain && drawn) plainColors(drawn);
      }
      async function draw(within, again) {
        const blocks = [...within.querySelectorAll("pre > code.language-mermaid")];
        const drawn = again ? [...within.querySelectorAll(".mermaid-diagram")] : [];
        if (!blocks.length && !drawn.length) return;
        try { lib = lib || (await import("${MERMAID}")).default; } catch { return; } // CDN unreachable: the text stays as code
        lib.initialize({ startOnLoad: false, theme: dark() ? "dark" : "default", fontFamily: "ui-sans-serif, system-ui, sans-serif" });
        for (const code of blocks) {
          const pre = code.parentElement, source = code.textContent;
          pre.nextElementSibling?.matches(".mermaid-error") && pre.nextElementSibling.remove();
          const fig = document.createElement("div");
          fig.className = "mermaid-diagram";
          fig.dataset.source = source;
          try {
            await one(source, fig);
            pre.replaceWith(fig);
          } catch (err) {
            document.getElementById("dmd-mermaid-" + count)?.remove();
            // (inside the block, so that the page has as many elements as it had)
            const say = document.createElement("span");
            say.className = "mermaid-error";
            const lead = document.createElement("b");
            lead.textContent = "Mermaid cannot draw this: ";
            say.append(lead, String((err && err.message) || err).split("\\n").filter(Boolean).slice(0, 4).join("\\n"));
            pre.querySelector(".mermaid-error")?.remove();
            pre.append(say);
          }
        }
        for (const fig of drawn) {
          try { await one(fig.dataset.source, fig); } catch {}
        }
      }
      // (one drawing at a time: Mermaid is set up for one theme at a time)
      window.mdMermaid = (within = document.body, again = false) => (turn = turn.then(() => draw(within, again)).catch(() => {}));
      window.mdMermaid.plainColors = plainColors; // (to try it in a browser that has no need of it)
      document.addEventListener("DOMContentLoaded", () => {
        window.mdMermaid();
        new MutationObserver(() => window.mdMermaid(document.body, true)).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
        system.addEventListener("change", () => { if (!root.dataset.theme) window.mdMermaid(document.body, true); });
      });
    })();
  </script>`;

// Live reload: the page listens on a Server-Sent Events stream and reloads when told to.
// The scroll position is kept across the reload, and if the connection drops and comes back
// (the server was restarted) the page reloads once to pick up the new version. Only one tab
// at a time holds the stream open and relays it to the others (see listen() below).
//
// It also finds where you just edited. Bun's parser keeps no source positions, so instead of
// mapping source lines to elements the page compares the old and new *rendered* HTML: it
// snapshots the page as served, fetches the new version when told to reload, and walks both
// trees to the first element that differs (descending into lists, tables, quotes, alerts, etc.
// so a one-line edit in a long list points at that item, not the whole list). After the reload
// that element is scrolled into view if it is off-screen, and flashed briefly.
//
// A change the page made itself (the ✏️ tools) it does not wait to hear of: once the change is
// saved the page shows it, by window.mdShowChange, in the same way. What it then hears of
// that change from the server finds the page as the file has it, and nothing is done.
const liveHead = (self: string, isDir = false) => `
  <script>
    (() => {
      const SELF = ${JSON.stringify(self).replace(/</g, "\\u003c")};
      const IS_DIR = ${isDir};
      const SCROLL = "md-live-scroll", TARGET = "md-live-target";
      const CONTAINERS = new Set(["UL", "OL", "TABLE", "THEAD", "TBODY", "BLOCKQUOTE", "DETAILS", "DIV", "SECTION"]);

      // The browser restores scroll position on its own after a reload, and does it after our
      // load handler, undoing any jump to the edit. Take over so there is one source of truth.
      try { history.scrollRestoration = "manual"; } catch {}

      // Snapshot before KaTeX / highlight.js touch the DOM. This script is listed first in the
      // head, so its DOMContentLoaded listener runs before theirs.
      let pristine = null;
      const snapshot = new Promise((taken) => {
        document.addEventListener("DOMContentLoaded", () => { pristine = document.body.cloneNode(true); taken(); });
      });

      // Child-index path to the first element that differs between two trees, or null if none.
      function firstDiff(a, b) {
        const path = [];
        for (;;) {
          const ca = a.children, cb = b.children;
          let i = 0;
          while (i < ca.length && i < cb.length && ca[i].outerHTML === cb[i].outerHTML) i++;
          if (i === ca.length && i === cb.length) return path.length ? path : null;
          if (cb.length === 0) return path;
          if (i >= cb.length) { path.push(cb.length - 1); return path; } // content removed at the end
          path.push(i);
          if (ca[i] && ca[i].tagName === cb[i].tagName && CONTAINERS.has(cb[i].tagName)) {
            a = ca[i]; b = cb[i];
          } else {
            return path;
          }
        }
      }

      function resolve(path) {
        let el = document.body;
        for (const i of path) { el = el && el.children[i]; }
        return el || null;
      }

      let y = null, target = null;
      try {
        y = sessionStorage.getItem(SCROLL);
        target = JSON.parse(sessionStorage.getItem(TARGET) || "null");
        sessionStorage.removeItem(SCROLL);
        sessionStorage.removeItem(TARGET);
      } catch {}
      // A link to "#id" (an index entry, a footnote, a page marker): scroll the target into
      // view and flash it, so you see where you landed. Done again on load because KaTeX
      // changes the page height after the browser's own jump to the hash. An empty anchor
      // (<a id="x"></a>) shows nothing, so its parent (heading, paragraph) flashes instead.
      function flashHash() {
        let id = location.hash.slice(1);
        try { id = decodeURIComponent(id); } catch {}
        let el = id && document.getElementById(id);
        if (!el) return;
        if (!el.textContent.trim() && el.parentElement) el = el.parentElement;
        if (el.tagName === "DETAILS") el.open = true; // a ✎ marker leads to a note: show it
        el.scrollIntoView({ block: "center" });
        el.classList.remove("md-flash");
        void el.offsetWidth; // restart the animation when the same target is flashed again
        el.classList.add("md-flash");
      }
      addEventListener("hashchange", flashHash);
      // Clicking a link to the hash already in the address bar fires no hashchange.
      document.addEventListener("click", (e) => {
        const a = e.target.closest && e.target.closest("a[href*='#']");
        if (a && a.href === location.href) setTimeout(flashHash);
      });

      addEventListener("load", () => {
        // a live reload restores its own position; otherwise honour the link's #target
        if (y === null && target === null && location.hash) flashHash();
        if (y !== null) scrollTo(0, Number(y));
        const el = target && resolve(target);
        if (!el) return;
        const r = el.getBoundingClientRect();
        if (r.top < 0 || r.bottom > innerHeight) {
          el.scrollIntoView({ block: r.height > innerHeight * 0.7 ? "start" : "center" });
        }
        el.classList.add("md-flash");
      });

      // Reload only for this page's own file, or for a file it embeds (an image).
      // Other tabs may be showing other files; their changes don't concern this page.
      // mine: the page made the change itself, and reloads whatever it finds.
      let turn = 0, mustShow = false;
      async function onChange(changed, mine) {
        const uses = (el) => {
          try { return decodeURIComponent(new URL(el.src || el.href).pathname) === changed; }
          catch { return false; }
        };
        // A folder listing cares about anything directly inside the folder.
        const inside = IS_DIR && changed.slice(0, changed.lastIndexOf("/")) === SELF;
        const own = inside || changed === SELF;
        if (!own && ![...document.querySelectorAll("[src], link[href]")].some(uses)) return;
        if (mine) mustShow = true;
        // (of two changes one after the other, the later one is looked at, and shows both)
        const me = ++turn;
        let target = null, same = false;
        try {
          await snapshot;
          const res = await fetch(location.pathname, { cache: "no-store" });
          const text = res.ok ? await res.text() : null;
          if (me !== turn) return;
          if (text !== null) {
            target = firstDiff(pristine, new DOMParser().parseFromString(text, "text/html").body);
            // The page has it already: most edits in a folder don't change its listing, and
            // a page that showed its own change hears of that change afterwards.
            same = own && !target;
          }
        } catch {}
        if (same && !mustShow) return;
        try {
          sessionStorage.setItem(SCROLL, String(scrollY));
          if (target) sessionStorage.setItem(TARGET, JSON.stringify(target));
        } catch {}
        location.reload();
      }
      window.mdShowChange = () => onChange(SELF, true);

      // The server was restarted: reload to pick up the new version.
      function onRestart() {
        try { sessionStorage.setItem(SCROLL, String(scrollY)); } catch {}
        location.reload();
      }

      // Browsers allow only 6 connections to one server, and each event stream holds one open
      // for good, so with 6 tabs open new pages would wait forever. Instead one tab at a time
      // (whichever holds the "md-live" lock) listens to the server and passes what it hears on
      // to the other tabs. When it closes or moves to another page, its lock is released and
      // the next waiting tab takes over.
      function listen(relay) {
        let dropped = false;
        const es = new EventSource("/__reload");
        es.addEventListener("reload", (e) => { relay?.postMessage({ reload: e.data }); onChange(e.data); });
        es.onerror = () => { dropped = true; };
        es.onopen = () => {
          if (!dropped) return;
          relay?.postMessage({ restart: true });
          onRestart();
        };
      }
      if (navigator.locks && window.BroadcastChannel) {
        const relay = new BroadcastChannel("md-live");
        relay.onmessage = ({ data }) => data.restart ? onRestart() : onChange(data.reload);
        // Holding the lock until the page goes away: the promise never resolves.
        navigator.locks.request("md-live", () => { listen(relay); return new Promise(() => {}); });
      } else {
        listen(null);
      }
    })();
  </script>`;

// Remembering the place. Where each file was last being read is kept in localStorage, and the
// file opens there again (unless its address says where to go: a #target or a search result).
// And when you leave the place you were reading, by a link, a search, or a long scroll, the \u21A9\uFE0F
// button appears and takes you back to it; pressing it again returns to where you pressed it.
//
// A place is not a number of pixels, which would be wrong as soon as the window is another
// width: it is the block (child of <body>) at the top of the window and how far through it
// the top is. The pixels are kept as well, for when the file has changed and the block is gone.
//
// Moving more than a window and a half between two pauses counts as leaving, anything less as
// reading on. Once there is a place to go back to, later jumps don't replace it unless you
// stayed where you were for a while (DWELL), so stepping through search results still leads
// back to where you were reading. Scrolling back there yourself removes the button.
//
// A click on a link to somewhere in the page is different: the link is what you go back to,
// whatever there was to go back to before. The place then also says which link it was (the
// block it is in, which of that block's links, and its href, to tell that it still is that
// link), and going back flashes the paragraph the link is in, and the link in it.
//
// So is a click on a link to another page of the server (a chapter's citation to the
// bibliography, a contents entry, an equation in another chapter): the page it opens shows the
// button, which goes back to the page the link is in, to the link, and flashes it; there the
// button goes back again to where it was pressed. That place to go back to (away) is kept in
// sessionStorage, for this tab only, under the page it was made for; it gives way, as a place
// in the page does, to a link followed in the page or to a place read at for a while.
//
// This script must come before liveHead's in <head>: it looks at what a live reload left in
// sessionStorage before that script removes it, and its load handler must run first.
// As in BROWSE_HEAD, the script must not use "$" followed by "{", or backticks.
const PLACE_HEAD = String.raw`
  <script>
    (() => {
      const KEY = "md-place:" + location.pathname, root = document.documentElement;
      const UI = "script, style, button, dialog, .edit-bar, .find-bar, .was-tip";
      const DWELL = 30000;
      // Otherwise the browser's own idea of where to scroll to arrives after ours.
      try { history.scrollRestoration = "manual"; } catch {}

      const BLOCKS = "p, li, h1, h2, h3, h4, h5, h6, td, th, pre, blockquote, dt, dd, figcaption, summary";

      const ok = (p) => {
        if (!p || ![p.i, p.f, p.y].every(Number.isFinite)) return null;
        const pos = { i: p.i, f: p.f, y: p.y }, l = p.link;
        if (l && Number.isInteger(l.i) && Number.isInteger(l.n) && typeof l.href === "string") {
          pos.link = { i: l.i, n: l.n, href: l.href };
        }
        return pos;
      };
      let here = null, back = null, away = null;
      // away: { path, pos } — a place in another page to go back to (see above). ret: the place
      // in this page that the button of another page has just come back to.
      const AWAY = "md-away:", RETURN = "md-return:", PATH = location.pathname;
      let ret = null;
      try {
        const a = JSON.parse(sessionStorage.getItem(AWAY + PATH) || "null");
        if (a && typeof a.path === "string" && ok(a.pos)) away = { path: a.path, pos: ok(a.pos) };
        ret = ok(JSON.parse(sessionStorage.getItem(RETURN + PATH) || "null"));
        sessionStorage.removeItem(RETURN + PATH);
      } catch {}
      const keepAway = () => {
        try {
          if (away) sessionStorage.setItem(AWAY + PATH, JSON.stringify(away));
          else sessionStorage.removeItem(AWAY + PATH);
        } catch {}
      };
      try {
        const saved = JSON.parse(localStorage.getItem(KEY) || "null");
        here = ok(saved && saved.here);
        back = ok(saved && saved.back);
      } catch {}
      // Something else decides where this page opens: a #target, a search result, or a live
      // reload (which keeps its place, or shows the edit). The remembered place is then what
      // the button goes back to, if the page opens far from it.
      let elsewhere = !!ret || !!location.hash || !!new URLSearchParams(location.search).get("find");
      try { elsewhere = elsewhere || sessionStorage.getItem("md-live-scroll") !== null; } catch {}

      // rest: where you are reading, and since when you have been around there. The place a
      // file was left at has been read for long enough: since 0.
      let rest = here && { pos: here, since: 0 };
      let ready = false, timer;

      const block = (i) => {
        const el = document.body.children[i];
        return el && !el.matches(UI) ? el : null;
      };
      function where() {
        const kids = document.body.children;
        for (let i = 0; i < kids.length; i++) {
          if (kids[i].matches(UI)) continue;
          const r = kids[i].getBoundingClientRect();
          if (r.height > 0 && r.bottom > 0) return { i, f: -r.top / r.height, y: scrollY };
        }
        return { i: -1, f: 0, y: scrollY };
      }
      /** How far down the page has to be scrolled to be at this place. */
      function yOf(pos) {
        const el = block(pos.i);
        const r = el && el.getBoundingClientRect();
        return r && r.height > 0 ? r.top + scrollY + pos.f * r.height : pos.y;
      }

      /** Which link of the page this is, to be found again by linkOf. */
      function linkAt(a) {
        const kids = document.body.children;
        for (let i = 0; i < kids.length; i++) {
          if (!kids[i].contains(a)) continue;
          if (kids[i].matches(UI)) return null;
          const n = kids[i] === a ? 0 : [...kids[i].querySelectorAll("a[href]")].indexOf(a);
          return n < 0 ? null : { i, n, href: a.getAttribute("href") };
        }
        return null;
      }
      /** The link a place was left by, if the page still has it there. */
      function linkOf(pos) {
        const l = pos.link, el = l && block(l.i);
        const a = el && (el.matches("a[href]") ? el : el.querySelectorAll("a[href]")[l.n]);
        return a && a.getAttribute("href") === l.href ? a : null;
      }
      function flash(el) {
        el.classList.remove("md-flash");
        void el.offsetWidth; // restart the animation
        el.classList.add("md-flash");
      }

      // Called when scrolling pauses.
      function settle() {
        if (!ready) return;
        const now = Date.now(), p = where();
        if (!rest) {
          rest = { pos: p, since: now };
        } else if (Math.abs(p.y - yOf(rest.pos)) > innerHeight * 1.5) {
          if (away && now - rest.since >= DWELL) { away = null; keepAway(); }
          if (!away && (!back || now - rest.since >= DWELL)) back = rest.pos;
          rest = { pos: p, since: now };
        } else {
          rest.pos = p;
        }
        here = p;
        if (back && Math.abs(p.y - yOf(back)) < innerHeight * 0.75) back = null; // you are back
        root.toggleAttribute("data-back", !!back || !!away);
        try { localStorage.setItem(KEY, JSON.stringify({ here, back })); } catch {}
      }

      addEventListener("load", () => {
        if (here && !elsewhere) scrollTo(0, yOf(here));
        if (ret) { rest = { pos: ret, since: 0 }; goTo(ret); }
        root.toggleAttribute("data-back", !!back || !!away);
        // The load handlers after this one may scroll (to a #target, a match, an edit).
        setTimeout(() => { ready = true; settle(); });
      });
      addEventListener("scroll", () => { clearTimeout(timer); timer = setTimeout(settle, 250); }, { passive: true });
      addEventListener("pagehide", () => { clearTimeout(timer); settle(); });

      // A link to somewhere in this page: the link is where the button goes back to.
      document.addEventListener("click", (e) => {
        if (!ready || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        const a = e.target.closest && e.target.closest("a[href]");
        if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
        let to;
        try { to = new URL(a.href, location.href); } catch { return; }
        if (to.host !== location.host) return;
        const other = to.pathname !== PATH;
        if (!other && (!to.hash || to.search !== location.search)) return;
        const link = linkAt(a);
        if (!link) return;
        const pos = where(); // before the page moves
        pos.link = link;
        if (other) {
          // (the other click handlers have run by the time the page is left)
          addEventListener("pagehide", () => {
            if (e.defaultPrevented) return;
            try { sessionStorage.setItem(AWAY + to.pathname, JSON.stringify({ path: PATH + location.search, pos })); } catch {}
          }, { once: true });
          return;
        }
        // (after the other click handlers: one of them may have kept the link from being followed)
        setTimeout(() => {
          if (e.defaultPrevented) return;
          if (away) { away = null; keepAway(); }
          back = pos;
          rest = { pos, since: Date.now() };
          // Scrolling there calls settle; this is for a link to what is in the window already.
          clearTimeout(timer);
          timer = setTimeout(settle, 250);
        });
      });

      // Back to a place and the link it was left by, flashed.
      function goTo(to) {
        const a = linkOf(to);
        // (a link in a note that has been closed since)
        for (let d = a && a.closest("details"); d; d = d.parentElement.closest("details")) d.open = true;
        scrollTo(0, yOf(to));
        if (a) {
          // The link is in the window as it was when it was clicked, unless the page has changed.
          const r = a.getBoundingClientRect();
          if (r.top < 0 || r.bottom > innerHeight) a.scrollIntoView({ block: "center" });
          const el = a.closest(BLOCKS);
          if (el) flash(el);
          flash(a);
        } else {
          const el = block(to.i);
          if (el) flash(el);
        }
      }
      document.addEventListener("click", (e) => {
        if ((!back && !away) || !e.target.closest || !e.target.closest(".back-toggle")) return;
        clearTimeout(timer);
        if (away) {
          // To the other page, which goes back to the link there; its button comes back here.
          const go = away;
          away = null;
          keepAway();
          try {
            const path = new URL(go.path, location.href).pathname;
            sessionStorage.setItem(RETURN + path, JSON.stringify(go.pos));
            sessionStorage.setItem(AWAY + path, JSON.stringify({ path: PATH + location.search, pos: where() }));
          } catch {}
          location.href = go.path;
          return;
        }
        const to = back;
        back = where();
        rest = { pos: to, since: 0 };
        goTo(to);
        settle();
      });
    })();
  </script>`;

// Light/dark toggle. A choice made with the button is stored in localStorage, which every tab
// on localhost:3000 shares, so it applies to all pages and other open tabs switch at once.
// Switching back to whatever the system uses forgets the choice, so the page follows the
// system again. Runs in <head> so the page never flashes the wrong theme while loading.
const THEME_HEAD = `
  <script>
    (() => {
      const KEY = "md-theme", root = document.documentElement;
      const system = matchMedia("(prefers-color-scheme: dark)");
      const get = (key = KEY) => { try { return localStorage.getItem(key); } catch { return null; } };
      // The size of the text: a percentage of what it is otherwise, kept under "md-size" as
      // the theme is kept, and set on <html> as --text (see CSS): the prose, its formulas and
      // the width of its lines take it together. A browser has its own zoom; the Android app
      // has none, so its "Text size…" writes the percentage and calls mdTextSize (see
      // MainActivity.java). What is at the top of the window stays there, and the displayed
      // formulas are fitted again to their lines.
      const SIZE = "md-size";
      let turns = 0;
      window.mdTextSize = () => {
        const n = Math.round(Number(get(SIZE)));
        const size = n >= 50 && n <= 300 && n !== 100 ? String(n / 100) : "";
        if (root.style.getPropertyValue("--text") === size) return;
        // (the place: the first block that reaches into the window, and how far down it the
        // window's top is; the buttons and dialogs, which have no place in the page, are none)
        const high = (el) => { const r = el.getBoundingClientRect(); return r.height > 0 && r.bottom > 0 ? r : null; };
        const mark = document.body && scrollY > 0 ? [...document.body.children].find((el) => el.offsetParent && high(el)) : null;
        const part = mark ? -high(mark).top / high(mark).height : 0;
        if (size) root.style.setProperty("--text", size); else root.style.removeProperty("--text");
        const back = () => { const r = mark.getBoundingClientRect(); scrollBy(0, r.top + part * r.height); };
        if (mark) back();
        if (!window.mdMath) return;
        window.mdMath.refit();
        // (and once more when the formulas above it have been fitted, which moves it a little)
        const turn = ++turns;
        let tries = 0;
        const fitted = () => {
          if (turn !== turns || !mark || !mark.isConnected) return;
          if (root.dataset.mathFit === "done" || ++tries > 50) back(); else setTimeout(fitted, 100);
        };
        setTimeout(fitted, 250);
      };
      window.mdTextSize();
      function apply(theme) {
        if (theme) root.dataset.theme = theme; else delete root.dataset.theme;
        // highlight.js themes are picked by their media attribute, not by CSS selectors.
        for (const link of document.querySelectorAll("link[data-theme-for]")) {
          const t = link.dataset.themeFor;
          link.media = theme ? (t === theme ? "all" : "not all") : "(prefers-color-scheme: " + t + ")";
        }
      }
      apply(get());
      document.addEventListener("DOMContentLoaded", () => {
        apply(get()); // the highlight.js links come after this script
        document.querySelector(".theme-toggle")?.addEventListener("click", () => {
          const now = root.dataset.theme || (system.matches ? "dark" : "light");
          const next = now === "dark" ? "light" : "dark";
          const keep = next !== (system.matches ? "dark" : "light");
          try { keep ? localStorage.setItem(KEY, next) : localStorage.removeItem(KEY); } catch {}
          apply(keep ? next : null);
        });
      });
      addEventListener("storage", (e) => {
        if (e.key === KEY) apply(e.newValue);
        if (e.key === SIZE) window.mdTextSize();
      });
    })();
  </script>`;

// Browse and search. The 📂 button opens a dialog listing the Markdown files and folders in the
// page's folder. Folders open in the dialog; files open in the tab. Search looks through every
// Markdown file in the folder shown and the folders below it, and lists those that match with
// how many times. A result's link carries the search as "?find=", and the page it opens
// shows a find bar for stepping through every match in it.
//
// String.raw keeps the regular expressions' backslashes as written. The script must not use
// "${" or backticks, since it sits inside a template literal.
const BROWSE_HEAD = String.raw`
  <script>
    (() => {
      const pattern = (q) => new RegExp(
        q.trim().split(/\s+/).map((w) => w.replace(/[.*+?^$\{}()|[\]\\]/g, "\\$&")).join("\\s+"), "i");

      // ?find= : take it out of the address (so a reload doesn't jump again) and, once the
      // page has finished laying out (KaTeX changes its height), open the find bar on it.
      const params = new URLSearchParams(location.search);
      const find = params.get("find");
      if (find && find.trim()) {
        params.delete("find");
        const rest = params.toString();
        history.replaceState(history.state, "", location.pathname + (rest ? "?" + rest : "") + location.hash);
        addEventListener("load", () => findBar(find));
      }

      // Every match in the page's visible text. The text is read as one string, with where
      // each text node starts in it, so a match that spans <em> or a link is still found.
      function findAll(q) {
        const nodes = [];
        let text = "";
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
          acceptNode: (n) => n.parentElement && !n.parentElement.closest(
            "script, style, dialog, button, .find-bar, .edit-bar, .was-tip, .katex-mathml") ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT,
        });
        for (let n; (n = walker.nextNode()); ) { nodes.push([n, text.length]); text += n.data; }
        const locate = (pos, isEnd) => {
          for (let i = nodes.length - 1; i >= 0; i--) {
            const [n, start] = nodes[i];
            if (isEnd ? start < pos : start <= pos && pos < start + n.data.length) return [n, pos - start];
          }
        };
        const ranges = [];
        if (!q.trim()) return ranges;
        const re = new RegExp(pattern(q).source, "gi");
        for (const m of text.matchAll(re)) {
          const range = document.createRange();
          range.setStart(...locate(m.index, false));
          range.setEnd(...locate(m.index + m[0].length, true));
          ranges.push(range);
        }
        return ranges;
      }

      // A find bar like the browser's own (which a page can't open): every match highlighted,
      // the current one brighter, its paragraph flashed and scrolled to the middle of the
      // window. Enter / Shift+Enter or the arrows move between matches; Esc or ✕ closes it.
      function findBar(q) {
        const bar = document.createElement("form");
        bar.className = "find-bar";
        bar.setAttribute("role", "search");
        bar.innerHTML =
          '<input type="search" aria-label="Find in page">' +
          '<span class="find-count" aria-live="polite"></span>' +
          '<button type="button" class="find-prev" aria-label="Previous match" title="Previous (Shift+Enter)">▲</button>' +
          '<button type="button" class="find-next" aria-label="Next match" title="Next (Enter)">▼</button>' +
          '<button type="button" class="find-close" aria-label="Close" title="Close (Esc)">✕</button>';
        document.body.append(bar);
        const input = bar.querySelector("input");
        const count = bar.querySelector(".find-count");
        input.value = q;
        const canHighlight = !!(window.Highlight && CSS.highlights);
        let ranges = [], at = -1;

        function show(i) {
          if (!ranges.length) return;
          at = (i + ranges.length) % ranges.length;
          const range = ranges[at];
          count.textContent = (at + 1) + " of " + ranges.length;
          if (canHighlight) {
            const current = new Highlight(range);
            current.priority = 1;
            CSS.highlights.set("md-find-current", current);
          }
          const first = range.startContainer.parentElement;
          const block = first.closest("p, li, h1, h2, h3, h4, h5, h6, td, th, pre, blockquote, dt, dd, figcaption, summary") || first;
          const r = range.getBoundingClientRect();
          scrollBy(0, r.top - innerHeight / 2 + r.height / 2);
          block.classList.remove("md-flash");
          void block.offsetWidth;
          block.classList.add("md-flash");
        }
        function search() {
          ranges = findAll(input.value);
          at = -1;
          if (canHighlight) {
            CSS.highlights.set("md-find", new Highlight(...ranges));
            CSS.highlights.delete("md-find-current");
          }
          count.textContent = input.value.trim() ? (ranges.length ? "" : "No matches") : "";
          show(0);
        }
        function close() {
          if (canHighlight) { CSS.highlights.delete("md-find"); CSS.highlights.delete("md-find-current"); }
          bar.remove();
        }
        bar.addEventListener("submit", (e) => e.preventDefault());
        input.addEventListener("input", search);
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter") { e.preventDefault(); show(at + (e.shiftKey ? -1 : 1)); }
        });
        bar.querySelector(".find-prev").addEventListener("click", () => show(at - 1));
        bar.querySelector(".find-next").addEventListener("click", () => show(at + 1));
        bar.querySelector(".find-close").addEventListener("click", close);
        document.addEventListener("keydown", (e) => {
          if (e.key === "Escape" && bar.isConnected && !document.querySelector("dialog[open]")) close();
        });
        search();
      }

      // New (see makeNew): asks for a name, then makes a note or a folder in the folder dir (a
      // URL ending in "/"). A note opens in the tab, empty, in Write; a new folder is given to
      // made(href), or opened in the tab.
      function askNew(dir, name, made) {
        const d = document.createElement("dialog");
        d.className = "browse new-dialog";
        d.setAttribute("aria-label", "New note or folder");
        d.innerHTML =
          '<form class="new-form" method="dialog">' +
          '<div class="browse-head"><h2 class="browse-where"></h2><button class="browse-close" type="button" aria-label="Close">✕</button></div>' +
          '<label class="new-name">Name <input name="name" autocomplete="off" autocapitalize="none" spellcheck="false"></label>' +
          '<p class="browse-status new-hint">A note with no name is named by the time.</p>' +
          '<div class="new-buttons"><button type="submit" value="note">📝 Note</button><button type="submit" value="folder">📁 Folder</button></div>' +
          "</form>";
        d.querySelector(".browse-where").textContent = "New in 📁 " + name;
        document.body.append(d);
        const form = d.querySelector("form");
        const hint = d.querySelector(".new-hint");
        const buttons = d.querySelectorAll(".new-buttons button");
        d.addEventListener("close", () => d.remove());
        d.querySelector(".browse-close").addEventListener("click", () => d.close());
        d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
        form.addEventListener("submit", async (e) => {
          e.preventDefault();
          const kind = (e.submitter && e.submitter.value) || "note";
          buttons.forEach((b) => (b.disabled = true));
          hint.classList.remove("bad");
          hint.textContent = "Making it…";
          try {
            const res = await fetch("/__new", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ dir, kind, name: form.elements.name.value }),
            });
            const got = await res.json().catch(() => ({}));
            if (!res.ok || !got.href) throw new Error(got.error || "It couldn't be made.");
            if (kind === "folder" && made) { d.close(); made(got.href); }
            else location.href = got.href;
          } catch (err) {
            hint.classList.add("bad");
            hint.textContent = err.message;
            buttons.forEach((b) => (b.disabled = false));
          }
        });
        d.showModal();
        form.elements.name.focus();
      }

      // Delete (see deleteToTrash): asks first, then moves the file or the empty folder at
      // path (a URL) to the trash and shows the folder it was in. Errors go to say(text, true).
      window.mdDelete = async (path, say) => {
        const name = decodeURIComponent(path.replace(/\/$/, "").split("/").pop());
        const folder = path.endsWith("/");
        if (!confirm("Move " + (folder ? "the folder " + name : name) + " to the trash?")) return;
        try {
          const res = await fetch("/__delete", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ path }),
          });
          const got = await res.json().catch(() => ({}));
          if (!res.ok || !got.href) throw new Error(got.error || "It couldn't be deleted.");
          location.replace(got.href);
        } catch (err) {
          say(err.message, true);
        }
      };

      document.addEventListener("DOMContentLoaded", () => {
        // On an empty folder's page: its Delete button.
        const deleteHere = document.querySelector(".delete-here");
        if (deleteHere) deleteHere.addEventListener("click", () => window.mdDelete(location.pathname, (text) => alert(text)));

        // On a folder's page: its New button.
        const newHere = document.querySelector(".new-here");
        if (newHere) newHere.addEventListener("click", () => askNew(newHere.dataset.dir, newHere.dataset.name));

        const button = document.querySelector(".browse-toggle");
        const dialog = document.querySelector("dialog.browse");
        if (!button || !dialog) return;
        const where = dialog.querySelector(".browse-where");
        const status = dialog.querySelector(".browse-status");
        const list = dialog.querySelector(".listing");
        const form = dialog.querySelector(".browse-search");
        const input = form.elements.q;
        let folder = null; // the folder on show: { name, path, dir }
        let request = 0;   // answers to older requests are ignored

        // A link; a plain click runs onOpen instead of following it, but middle- and
        // ctrl-clicks still open it in a new tab.
        function item(label, href, onOpen, ...extras) {
          const li = document.createElement("li");
          const a = document.createElement("a");
          a.href = href;
          a.textContent = label;
          if (onOpen) a.addEventListener("click", (e) => {
            if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            onOpen();
          });
          li.append(a);
          for (const [cls, text] of extras) {
            if (!text) continue;
            const span = document.createElement("span");
            span.className = cls;
            span.textContent = text;
            li.append(span);
          }
          return li;
        }

        async function get(url) {
          const id = ++request;
          const res = await fetch(url, { cache: "no-store" });
          const data = res.ok ? await res.json() : null;
          return id === request ? { data } : null;
        }

        async function show(dir) {
          status.textContent = "Loading…";
          const got = await get("/__browse?dir=" + encodeURIComponent(dir)).catch(() => ({ data: null }));
          if (!got) return;
          const d = got.data;
          if (!d) { status.textContent = "This folder can't be shown."; return; }
          folder = d;
          where.textContent = "📁 " + d.name;
          where.title = d.path;
          const items = [];
          if (d.parent) items.push(item("../", d.parent, () => show(d.parent)));
          for (const f of d.folders) items.push(item(f.name + "/", f.href, () => show(f.href)));
          for (const f of d.files) items.push(item(f.name, f.href, null, ["doc-title", f.title !== f.name && f.title]));
          list.replaceChildren(...items);
          list.scrollTop = 0;
          status.textContent = d.folders.length + d.files.length ? "" : "No Markdown files or folders here.";
        }

        form.addEventListener("submit", async (e) => {
          e.preventDefault();
          const q = input.value.trim();
          if (!folder) return;
          if (!q) return show(folder.dir);
          status.textContent = "Searching…";
          list.replaceChildren();
          const url = "/__search?dir=" + encodeURIComponent(folder.dir) + "&q=" + encodeURIComponent(q);
          const got = await get(url).catch(() => ({ data: null }));
          if (!got) return;
          const d = got.data;
          if (!d) { status.textContent = "The search failed."; return; }
          const matches = d.results.reduce((sum, r) => sum + r.count, 0);
          const plural = (n, one, many) => n + " " + (n === 1 ? one : many);
          status.textContent = d.results.length
            ? plural(matches, "match", "matches") + " in " + plural(d.results.length, "file", "files") + " (of " + d.searched + " searched)"
            : "No matches in " + plural(d.searched, "file", "files") + ".";
          if (d.limited) status.textContent += " Only the first " + d.searched + " files were searched.";
          const back = item("← Back to " + folder.name, folder.dir, () => show(folder.dir));
          back.className = "back";
          list.replaceChildren(back, ...d.results.map((r) =>
            item(r.name, r.href + "?find=" + encodeURIComponent(q), null,
              ["count", "(" + r.count + ")"], ["doc-title", r.title])));
          list.scrollTop = 0;
        });

        button.addEventListener("click", () => {
          if (!folder) show(button.dataset.dir);
          dialog.showModal();
        });
        dialog.querySelector(".browse-close").addEventListener("click", () => dialog.close());
        dialog.querySelector(".browse-new").addEventListener("click", () => {
          if (folder) askNew(folder.dir, folder.name, (href) => { input.value = ""; show(href); });
        });
        // A click on the dimmed page around the dialog closes it.
        dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
      });
    })();
  </script>`;

const browseDialog = (dir: string) => `<button class="browse-toggle" type="button" data-dir="${escapeHtml(dir)}" aria-label="Browse and search Markdown files" title="Browse and search Markdown files"></button>
<dialog class="browse" aria-label="Browse Markdown files">
  <div class="browse-head"><h2 class="browse-where">📁</h2><button class="browse-new" type="button" title="A new note or folder here">＋ New</button><button class="browse-close" type="button" aria-label="Close">✕</button></div>
  <form class="browse-search" role="search"><input type="search" name="q" placeholder="Search this folder and below" aria-label="Search"><button type="submit">Search</button></form>
  <p class="browse-status"></p>
  <ul class="listing"></ul>
</dialog>
`;

// Editing. The ✏️ button turns it on for the tab (kept across reloads and links). Then:
//  - clicking an equation opens its TeX, with a preview, to correct it in the file;
//  - "Fix text" makes a fix of what is selected, <span class="fix" data-was="…">…</span>: its
//    Markdown opens under that tag, to be changed as Markdown (the selection may hold
//    formulas and formatting), and the tag can be given a style;
//  - "Note" and "Warning" add <details class="mine"> or > [!WARNING] after the paragraph of
//    the selected words (or after an equation, from its dialog), with an optional ✎ marker;
//    the dialog shows the note under its words as it will look, and can fill the window;
//  - the TeX that is written in those dialogs is in colour: an equation's, and the formulas
//    in the Markdown of a note or of a fix;
//  - clicking one of those notes, or any alert box, opens its Markdown to change or delete it:
//    anywhere in it, also on an equation or a fix that it holds;
//  - 🔬 shows the Markdown of whatever is selected (words, formatting, formulas), unchanged;
//  - "Editor" opens the file in the reader's own editor at the selection (see openEditor).
//  - "Next change" goes to the next thing that was changed, and from the last to the first.
// A fix and a corrected equation are either to match the original (the conversion got it
// wrong: the usual case, written as it always was) or to improve on it (the book is changed:
// marked so in the file, and shown in a colour of its own). The dialog asks which.
// Every change is written with whose it is and with what stood there before, so the page can
// say both (a pointer over the change, a tap on an improvement, the change's dialog; for an
// improvement, in a bubble that shows the original rendered) and can
// undo the change: a fix and a changed equation alike.
// These are the marks pdf2md keeps when it converts a book again. The page only says what to
// change and where; the server (saveEdit below) finds the place in the file and writes it,
// and the page then shows the result: it reloads at the change (see liveHead), without
// waiting for the server to tell it that the file has changed.
//
// Where the selected words are is told by counting: they are the nth of count places those
// words appear in the page's text. The server counts the same words in the file and only
// goes ahead if it finds as many, so a place it can't be sure of is refused, never guessed.
// A formula among the words counts as one character, the same for every formula, and so
// does the place where one piece of the page's text ends and the next begins (see place).
//
// As in BROWSE_HEAD, the script must not use "$" followed by "{", or backticks.
const EDIT_HEAD = String.raw`
  <script>
    (() => {
      const KEY = "md-edit", MARK = "md-edit-marker", root = document.documentElement;
      try { if (sessionStorage.getItem(KEY)) root.setAttribute("data-edit", ""); } catch {}
      const editing = () => root.hasAttribute("data-edit");
      // Text the file doesn't have as such: formulas, footnotes (moved to the end), our own controls.
      const SKIP = "script, style, dialog, button, .find-bar, .edit-bar, .was-tip, .math, .footnotes, .fnref, .alert-title";
      let HINT = "Select words, or click an equation or a note.";
      // A note of your own (see plainNote on the server): Markdown only, with no marks.
      let plain = false;
      const NOT_FOUND = "This selection can't be told apart on the page. Select a little more or less.";
      const texOf = new WeakMap(); // each formula's TeX, before KaTeX replaces it
      // What a change is for. The first is how fixes have always been written.
      const WHY =
        '<fieldset class="edit-why"><legend>This change is</legend>' +
        '<label><input type="radio" name="to" value="match">to match the original <span>(the conversion got it wrong)</span></label>' +
        '<label><input type="radio" name="to" value="improve">to improve the original <span>(the book is changed: shown in colour)</span></label>' +
        '</fieldset>';

      // The selection: { text, nth, count }, see above.
      // The page's text as the file has it, and where the range starts and ends in it. A
      // formula is one character of it, FORMULA, whatever the formula holds.
      const FORMULA = "\x01";
      function pageText(range) {
        const outside = (n) => n.parentElement && !n.parentElement.closest(SKIP);
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
          acceptNode: (n) =>
            n.nodeType === 1 ? (n.matches(".math[data-i]") && outside(n) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP)
            : outside(n) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT,
        });
        let text = "", start = -1, end = -1;
        for (let n; (n = walker.nextNode()); ) {
          // Words never run from one piece of text into the next: between two pieces stands
          // a tag or a formula, which the server blanks out when it looks for the words in
          // the file. ("Kohn" in a link and "–Sham" behind it are not one more "Kohn–Sham".)
          if (text) text += "\0";
          if (n.nodeType === 1) {
            // (a formula the selection touches is selected, all of it)
            if (range.intersectsNode(n)) {
              if (start < 0) start = text.length;
              end = text.length + 1;
            }
            text += FORMULA;
            continue;
          }
          if (start < 0) {
            if (n === range.startContainer) start = text.length + range.startOffset;
            else if (range.comparePoint(n, 0) >= 0) start = text.length;
          }
          if (n === range.endContainer) end = text.length + range.endOffset;
          else if (range.comparePoint(n, n.data.length) <= 0) end = text.length + n.data.length;
          text += n.data;
        }
        return { text, start, end };
      }

      // What is selected may run over formulas and over formatting: its text then has FORMULA
      // for each formula, and "\0" wherever one piece of the page's text ends and the next
      // begins (the server knows what the file may have there). The same words anywhere on
      // the page are counted, in one piece or in several.
      function place(range) {
        if (!range) throw new Error("Select something first.");
        const { text, start, end } = pageText(range);
        const raw = start < 0 || end <= start ? "" : text.slice(start, end);
        const picked = raw.replace(/^[\s\0]+|[\s\0]+$/g, "");
        if (!picked) throw new Error("Select something first.");
        const at = start + raw.search(/[^\s\0]/);
        const re = new RegExp(picked.split(/(\s+|\0+)/).map((piece) =>
          /^\s/.test(piece) ? "\\s+" : piece[0] === "\0" ? "\\0*" : piece.replace(/[.*+?^$\{}()|[\]\\]/g, "\\$&")).join(""), "g");
        let nth = -1, count = 0;
        for (const m of text.matchAll(re)) { if (m.index === at) nth = count; count++; }
        if (nth < 0) throw new Error(NOT_FOUND);
        return { text: picked, nth, count };
      }

      // The selection for 🔬, which may run over formatting and formulas: its first and its
      // last few words (letters and digits only, whatever stands between them), each the nth
      // of count as above, and its first and last formula.
      function span(range) {
        if (!range) throw new Error("Select something first.");
        const { text, start, end } = pageText(range);
        const words = start < 0 || end <= start ? [] :
          [...text.slice(start, end).matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ w: m[0], at: start + m.index }));
        const group = (some) => {
          const re = new RegExp(some.map((x) => x.w).join("[^\\p{L}\\p{N}]*"), "gu");
          let nth = -1, count = 0;
          for (const m of text.matchAll(re)) { if (m.index === some[0].at) nth = count; count++; }
          if (nth < 0) throw new Error("This selection can't be told apart on the page. Select a little more or less.");
          return { words: some.map((x) => x.w), nth, count };
        };
        const where = {};
        if (words.length) { where.head = group(words.slice(0, 8)); where.tail = group(words.slice(-8)); }
        const math = [...document.querySelectorAll(".math[data-i]")].filter((el) => range.intersectsNode(el) && texOf.has(el));
        const formula = (el) => ({ i: Number(el.dataset.i), was: texOf.get(el) });
        if (math.length) { where.first = formula(math[0]); where.last = formula(math[math.length - 1]); }
        if (!where.head && !where.first) throw new Error("Select something first.");
        return where;
      }

      document.addEventListener("DOMContentLoaded", () => {
        for (const el of document.querySelectorAll(".math[data-i]")) texOf.set(el, el.textContent);
        // A change says whose it is and shows what stood there before (what the original has,
        // or what the conversion made of it), rendered as the page is (the server rendered a
        // fix's Markdown into data-was-html; an equation's TeX is set here), so the two can be
        // compared as they look: in a bubble, to a pointer that rests on it a moment, and to a
        // finger, which can't point without pressing, where it tapped. Leaving it, or another
        // tap anywhere, takes the bubble away. (While editing, a tap opens the dialog of the
        // change, which says the same.) What was changed to match the original looks like the
        // rest of the page, but whoever made the change on a phone knows where it is, and can
        // tap it to compare once they have stopped editing.
        // The bubble is placed on the page, not in the text, and the text moves under it: for
        // a while after a long chapter opens, as its formulas are fitted to the window one
        // after another. So for as long as it shows, the bubble follows what it is about.
        const IMPROVED = '.math.improved, span.fix[data-to="improve"]';
        const CHANGED = IMPROVED + ', .math.corrected, span.fix[data-was]';
        const said = (el, more) => {
          const by = el.dataset.by ? " by " + el.dataset.by : "", was = el.dataset.was;
          const none = was == null || (more && was === "");
          return el.matches(IMPROVED)
            ? "Changed" + by + " to improve the original" + (none ? (more ? "." : "") : ", which has:" + (more ? "" : " " + was))
            : "Corrected" + by + " to match the original" + (none ? "" : ". As converted:" + (more ? "" : " " + was));
        };
        // (a reader of the page aloud hears what the bubble shows)
        for (const el of document.querySelectorAll(CHANGED)) el.setAttribute("aria-description", said(el));
        // What the bubble of a change holds: whose it is, and what stood there rendered.
        function wasOf(el) {
          const was = el.dataset.was;
          const box = document.createDocumentFragment();
          const head = document.createElement("div");
          head.textContent = said(el, true);
          box.append(head);
          if (was == null || was === "") return box;
          const shown = document.createElement("div");
          shown.className = "was-shown";
          if (el.classList.contains("math")) {
            const m = document.createElement("span");
            m.className = el.classList.contains("display") ? "math display" : "math inline";
            m.dataset.open = m.dataset.close = "0";
            m.textContent = was;
            shown.append(m);
          } else if (el.dataset.wasHtml != null) shown.innerHTML = el.dataset.wasHtml;
          else shown.textContent = was;
          box.append(shown);
          return box;
        }
        // (whose note it is, for its title to show: see the CSS)
        for (const note of document.querySelectorAll("details.mine[data-by]")) {
          const title = note.querySelector(":scope > summary");
          if (title) title.dataset.by = note.dataset.by;
        }
        let tip = null, tipOf = null, tipWidth = 0, finger = false, following = 0, resting = 0;
        function untip() { if (tip) tip.remove(); tip = tipOf = null; cancelAnimationFrame(following); }
        // x, y: where the pointer or the finger is.
        function showTip(el, x, y) {
          untip();
          tip = document.createElement("div");
          tip.className = "was-tip" + (el.matches(".math.display") ? " wide" : "") + (el.matches(IMPROVED) ? "" : " matched");
          tip.setAttribute("role", "status");
          tip.append(wasOf(el));
          document.body.append(tip);
          if (window.mdMath && tip.querySelector(".math")) mdMath.set(tip);
          tipOf = el;
          tipWidth = innerWidth;
          // Under what was changed, about the pointer; over it where the window ends; and
          // where the window shows neither end of it, under the line that was pointed at.
          const all = el.getBoundingClientRect();
          const line = [...el.getClientRects()].find((r) => y >= r.top && y <= r.bottom) || all;
          const w = tip.offsetWidth, h = tip.offsetHeight, wide = document.documentElement.clientWidth;
          const left = Math.max(8, Math.min(x - w / 2, wide - w - 8)) - all.left;
          const top = all.bottom + 6 + h <= innerHeight ? all.bottom + 6 : all.top - 6 - h >= 0 ? all.top - 6 - h : line.bottom + 6;
          // (where it is from the end of the change it was put by, which it keeps to)
          const under = top > all.top, dy = top - (under ? all.bottom : all.top);
          let px, py;
          const follow = () => {
            if (!el.isConnected) { untip(); return; }
            const r = el.getBoundingClientRect();
            const nx = Math.round(r.left + left + scrollX), ny = Math.round((under ? r.bottom : r.top) + dy + scrollY);
            if (nx !== px || ny !== py) { tip.style.left = (px = nx) + "px"; tip.style.top = (py = ny) + "px"; }
            following = requestAnimationFrame(follow);
          };
          follow();
        }
        document.addEventListener("pointerdown", (e) => { finger = e.pointerType !== "mouse"; }, true);
        document.addEventListener("click", (e) => {
          if (tip && tip.contains(e.target)) return;
          const el = finger && !editing() && e.target.closest ? e.target.closest(CHANGED) : null;
          const again = el === tipOf;
          if (!finger && !el && tipOf) return; // (a click beside a pointer's bubble leaves it)
          untip();
          const sel = getSelection();
          if (!el || again || (sel && !sel.isCollapsed)) return;
          showTip(el, e.clientX, e.clientY);
        });
        // A pointer: the bubble comes when it has rested on the change a moment, and
        // goes when it leaves it (for the bubble itself it stays, to be selected from).
        document.addEventListener("pointerover", (e) => {
          if (e.pointerType !== "mouse" || !e.target.closest) return;
          if (tip && tip.contains(e.target)) { clearTimeout(resting); return; }
          const el = e.target.closest(CHANGED);
          if (el === tipOf && el) { clearTimeout(resting); return; }
          clearTimeout(resting);
          if (!el) { if (tipOf) resting = setTimeout(untip, 300); return; }
          const x = e.clientX, y = e.clientY;
          resting = setTimeout(() => { if (el.isConnected) showTip(el, x, y); }, tipOf ? 0 : 400);
        });
        document.documentElement.addEventListener("pointerleave", () => { clearTimeout(resting); if (!finger) untip(); });
        document.addEventListener("keydown", (e) => { if (e.key === "Escape") untip(); });
        // (a window of another width lays the words out anew; a phone's address bar coming
        // and going only changes the height)
        addEventListener("resize", () => { if (innerWidth !== tipWidth) untip(); });
        const toggle = document.querySelector(".edit-toggle");
        const bar = document.querySelector(".edit-bar");
        const dialog = document.querySelector("dialog.edit-dialog");
        if (!toggle || !bar || !dialog) return;
        const msg = bar.querySelector(".edit-msg");
        plain = bar.hasAttribute("data-plain");
        if (plain) HINT = "Write the whole file, or select words to edit their paragraphs, or click an equation.";
        let msgTimer;
        function say(text, bad) {
          clearTimeout(msgTimer);
          msg.textContent = text;
          msg.classList.toggle("bad", !!bad);
          if (text !== HINT) msgTimer = setTimeout(() => say(HINT), 8000);
        }
        say(HINT);

        toggle.addEventListener("click", () => {
          const on = root.toggleAttribute("data-edit");
          try { on ? sessionStorage.setItem(KEY, "1") : sessionStorage.removeItem(KEY); } catch {}
          say(HINT);
        });

        // Tapping a button on a phone drops the selection first, so the last one is kept
        // for a moment after it goes.
        let kept = null, lostAt = 0;
        document.addEventListener("selectionchange", () => {
          const sel = getSelection();
          if (sel && sel.rangeCount && !sel.isCollapsed) { kept = sel.getRangeAt(0).cloneRange(); lostAt = 0; }
          else if (kept && !lostAt) lostAt = Date.now();
        });
        function picked() {
          const sel = getSelection();
          if (sel && sel.rangeCount && !sel.isCollapsed) return sel.getRangeAt(0);
          return kept && lostAt && Date.now() - lostAt < 1500 ? kept : null;
        }

        async function send(payload) {
          const res = await fetch("/__edit", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(Object.assign({ path: location.pathname }, payload)),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || "The change couldn't be saved.");
          return data;
        }

        // The dialog with these fields; save(form) gives what to send (nothing: no change)
        // or throws what is wrong. Ctrl+Enter saves, Esc cancels.
        function ask(title, fields, extra, save) {
          dialog.className = "edit-dialog";
          delete dialog.dataset.saved;
          dialog.innerHTML =
            '<form><h2>' + title + '</h2>' + fields + '<p class="edit-error" role="alert"></p>' +
            '<div class="edit-actions">' + extra + '<span class="edit-gap"></span>' +
            '<button type="button" class="edit-cancel">Cancel</button>' +
            '<button type="submit" class="edit-save">Save</button></div></form>';
          const form = dialog.querySelector("form");
          const error = form.querySelector(".edit-error");
          const button = form.querySelector(".edit-save");
          form.querySelector(".edit-cancel").addEventListener("click", () => dialog.close());
          form.addEventListener("keydown", (e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); form.requestSubmit(); }
          });
          form.addEventListener("submit", async (e) => {
            e.preventDefault();
            if (button.disabled) return;
            let payload;
            try { payload = save(form); } catch (err) { error.textContent = err.message; return; }
            if (!payload) { dialog.close(); return; }
            button.disabled = true;
            try {
              await send(payload);
              dialog.dataset.saved = "";
              dialog.close();
              say("Saved.");
              // (shown at once, and where it is: see liveHead)
              if (window.mdShowChange) window.mdShowChange(); else location.reload();
            } catch (err) {
              error.textContent = err.message;
              button.disabled = false;
            }
          });
          dialog.showModal();
          return form;
        }

        function openMath(el) {
          const src = texOf.get(el);
          if (src == null) return;
          const display = el.classList.contains("display");
          const tex = src.slice(Number(el.dataset.open), src.length - Number(el.dataset.close)).trim();
          const where = { math: { i: Number(el.dataset.i), was: src } };
          const was = el.classList.contains("improved") ? "improve" : "match";
          // What the file tells of a change made to it before: whose it is, and what the
          // equation was (with that, the change can be undone).
          const by = el.dataset.by, before = el.dataset.was;
          // (in a note of your own: the TeX and nothing else)
          const form = ask(plain ? "Edit this equation" : "Correct this equation",
            '<p class="edit-was"></p>' +
            '<textarea name="tex" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="The equation in TeX"></textarea>' +
            '<div class="edit-preview"></div>' + (plain ? "" : WHY),
            plain ? '<button type="button" data-help="latex" title="How to write formulas and equations">LaTeX help</button>' :
            (before == null ? "" : '<button type="button" class="edit-undo">Undo this change</button>') +
            '<button type="button" data-then="note">Note after it…</button>' +
            '<button type="button" data-then="warning">Warning after it…</button>',
            (f) => {
              if (f.dataset.undo) return { op: "math", where, undo: true };
              const now = f.elements.tex.value.trim();
              if (!now) throw new Error("The equation can't be empty.");
              if (plain) return now === tex ? null : { op: "math", where, now };
              const to = f.elements.to.value;
              return now === tex && to === was ? null : { op: "math", where, now, to };
            });
          const area = form.elements.tex;
          if (plain) helpButtons(form, area, true);
          const preview = form.querySelector(".edit-preview");
          const error = form.querySelector(".edit-error");
          area.value = tex;
          area.rows = Math.min(16, Math.max(3, tex.split("\n").length + 1));
          inked(area, false);
          if (!plain) form.elements.to.value = was;
          const told = form.querySelector(".edit-was");
          told.hidden = plain || (!by && before == null);
          function show() {
            const improve = !plain && form.elements.to.value === "improve";
            preview.classList.toggle("improved", improve);
            told.textContent = (by ? "Changed by " + by + ". " : "") +
              (before == null ? "" : (improve ? "The original has: " : "As converted: ") + before);
            if (!window.katex) return;
            error.textContent = "";
            try {
              katex.render(area.value, preview, { displayMode: display, throwOnError: true });
            } catch (err) {
              error.textContent = err.message;
              try { katex.render(area.value, preview, { displayMode: display, throwOnError: false }); } catch {}
            }
            if (window.mdMath) mdMath.even(preview); // as the page sets it
          }
          area.addEventListener("input", show);
          form.addEventListener("change", show);
          show();
          for (const b of form.querySelectorAll("[data-then]")) {
            b.addEventListener("click", () => { dialog.close(); openNote(b.dataset.then, where, display ? "" : "the formula"); });
          }
          const undo = form.querySelector(".edit-undo");
          if (undo) undo.addEventListener("click", () => { form.dataset.undo = "1"; form.requestSubmit(); });
        }

        // A fix: of what is selected, or the one that was clicked (where: which). The server
        // says how the file writes it, since the page has formulas and formatting only as
        // HTML: the Markdown to change, and the tag the fix opens with (see peekFix).
        async function askFix(where) {
          let got;
          try { got = await send({ op: "fixsource", where }); }
          catch (err) { say(err.message, true); return; }
          say(HINT);
          openFix(where, got);
        }

        // The style as the server will write it into the tag (see styleOf and toAttr there).
        function styleOf(typed) {
          const css = typed.replace(/\s+/g, " ").trim();
          const whole = css.match(/^style\s*=\s*(["'])(.*)\1$/i);
          return (whole ? whole[2] : css).trim();
        }
        const toAttr = (text) =>
          text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
            .replace(/\$/g, "&#36;").replace(/\x60/g, "&#96;");

        // The Markdown stands between the tag the fix opens with and the one that closes
        // it, as it will in the file. got.old: it is a fix already, which can be undone.
        function openFix(where, got) {
          const form = ask("Fix the text",
            '<p class="edit-was"></p>' +
            '<code class="edit-tag"></code>' +
            '<label class="edit-style" hidden>Style of the tag <span>(CSS, such as white-space:nowrap;)</span>' +
            '<input type="text" name="style" spellcheck="false" autocapitalize="off" autocomplete="off"></label>' +
            '<textarea name="now" rows="3" autocapitalize="off" aria-label="The Markdown as it should be"></textarea>' +
            '<code class="edit-tag">&lt;/span&gt;</code>' + WHY,
            '<button type="button" class="edit-styling" title="Give the tag a style, such as white-space:nowrap; to keep its words on one line">Style…</button>' +
            (got.old ? '<button type="button" class="edit-undo">Undo this fix</button>' : ""),
            (f) => {
              const now = f.elements.now.value.trim();
              const to = f.elements.to.value, style = styleOf(f.elements.style.value);
              // (the same words for another reason: an earlier fix only)
              const same = now === got.now && style === got.style && (!got.old || to === got.to);
              return same ? null : { op: "fix", where, source: got.now, now, to, style };
            });
          const area = form.elements.now, styling = form.elements.style;
          form.elements.to.value = got.to;
          styling.value = got.style;
          // What the words were is the conversion's doing, or the original itself.
          const show = () => {
            const improve = form.elements.to.value === "improve";
            const style = styleOf(styling.value);
            form.querySelector(".edit-was").textContent = (got.by ? "Changed by " + got.by + ". " : "") +
              (improve ? "The original has: " : "As converted: ") + got.was;
            form.querySelector(".edit-tag").textContent =
              '<span class="fix" data-was="' + got.attr + '"' + (improve ? ' data-to="improve"' : "") +
              ' data-by="' + got.me + '"' + got.rest +
              (style ? ' style="' + toAttr(style) + '"' : "") + ">";
          };
          form.addEventListener("change", show);
          styling.addEventListener("input", show);
          show();
          const field = form.querySelector(".edit-style");
          field.hidden = !got.style;
          form.querySelector(".edit-styling").addEventListener("click", () => { field.hidden = false; styling.focus(); });
          area.value = got.now;
          area.rows = Math.min(12, Math.max(3, got.now.split("\n").length + 1));
          inked(area, true);
          area.select();
          const undo = form.querySelector(".edit-undo");
          if (undo) undo.addEventListener("click", () => { area.value = got.was; styling.value = ""; form.requestSubmit(); });
        }

        // What a dialog showed is gone with it: a note shown in it is no note of the page.
        dialog.addEventListener("close", () => {
          if (dialog.open) return; // (closed for the next one, which is open already)
          dialog.textContent = "";
          dialog.className = "edit-dialog";
        });

        // TeX in colour, for a text box that it is written in: each kind of thing in a
        // colour of its own (see .tex-k and the others in the CSS).
        const esc = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
        const GREEK = new RegExp("^\\\\(?:(?:var)?(?:epsilon|theta|pi|rho|sigma|phi|kappa)|alpha|beta|gamma|delta|zeta|eta|iota|lambda|mu|nu|xi|tau|upsilon|chi|psi|omega|" +
          "Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Upsilon|Phi|Psi|Omega|hbar|ell)$");
        // 1 a comment, 2 layout, 3 a command of letters, 4 one of a sign, 5 a brace, 6 ^ or _, 7 a number
        const TEX = /(%[^\n]*)|(\\(?:begin|end)(?![a-zA-Z])\s*\{[^{}\n]*\}|\\\\|&)|(\\[a-zA-Z]+)|(\\[\s\S])|([{}])|([\^_])|(\d+(?:\.\d+)?)/g;
        function texInk(tex) {
          let out = "", at = 0;
          for (const m of tex.matchAll(TEX)) {
            const kind = m[1] ? "c" : m[2] ? "s" : m[3] ? (GREEK.test(m[3]) ? "g" : "k") : m[4] ? "k" : m[5] ? "b" : m[6] ? "p" : "n";
            out += esc(tex.slice(at, m.index)) + '<span class="tex-' + kind + '">' + esc(m[0]) + "</span>";
            at = m.index + m[0].length;
          }
          return out + esc(tex.slice(at));
        }
        // The same for Markdown: its formulas only, which are the ones the server reads in
        // it (the dialog has the server's own pattern for them, PROTECT, and its groups).
        // A displayed formula that is not closed yet, the one being written, is one to the end.
        let MATH = null;
        try { MATH = new RegExp(dialog.dataset.math, "gm"); } catch {}
        const FENCE = "\x60\x60\x60";
        const mark = (text) => '<span class="tex-d">' + esc(text) + "</span>";
        function markdownInk(text) {
          if (!MATH) return esc(text);
          let out = "", at = 0, last = 0;
          for (const m of text.matchAll(MATH)) {
            last = m.index + m[0].length;
            const math = m[1] || m[2] || m[5] || m[6];
            if (!math) continue; // (code, a comment: kept as it is)
            const fenced = math.startsWith(FENCE);
            const open = fenced ? math.indexOf("\n") + 1 : math.startsWith("$$") || math.startsWith("$\x60") ? 2 : 1;
            const close = fenced ? math.length - math.lastIndexOf("\n") : open;
            out += esc(text.slice(at, m.index)) + mark(math.slice(0, open)) +
              texInk(math.slice(open, math.length - close)) + mark(math.slice(math.length - close));
            at = m.index + math.length;
          }
          const begun = text.slice(last).match(/^[ \t]*\x60\x60\x60math[ \t]*\n|\$\$/m);
          if (!begun) return out + esc(text.slice(at));
          const from = last + begun.index + begun[0].length;
          return out + esc(text.slice(at, last + begun.index)) + mark(begun[0]) + texInk(text.slice(from));
        }
        // The text box gets the words over it, in colour (see .edit-ink in the CSS): written
        // anew with every change, and kept where the box has its own, as it is scrolled and
        // as its size changes. markdown: the box holds Markdown, else TeX and nothing else.
        function inked(area, markdown) {
          const box = document.createElement("div"), ink = document.createElement("div");
          box.className = "edit-code " + area.name;
          ink.className = "edit-ink";
          ink.setAttribute("aria-hidden", "true");
          area.replaceWith(box);
          box.append(area, ink);
          function place() {
            ink.style.left = area.offsetLeft + area.clientLeft + "px";
            ink.style.top = area.offsetTop + area.clientTop + "px";
            ink.style.width = area.clientWidth + "px";
            ink.style.height = area.clientHeight + "px";
            ink.scrollTop = area.scrollTop;
            ink.scrollLeft = area.scrollLeft;
          }
          function paint() {
            // (a last line that is empty has its height only with something after it)
            ink.innerHTML = (markdown ? markdownInk(area.value) : texInk(area.value)) + "\n";
            place();
          }
          area.addEventListener("input", paint);
          area.addEventListener("scroll", place);
          if (window.ResizeObserver) new ResizeObserver(place).observe(area);
          paint();
        }

        // KaTeX and the page's way of setting formulas (see MATH_SCRIPT), fetched now if
        // the page had no formula of its own. Nothing, if it can't be had: the TeX stays.
        let fetching = null;
        function mathTools() {
          if (window.mdMath) return Promise.resolve(window.mdMath);
          if (!fetching) fetching = new Promise((done) => {
            const from = dialog.dataset.katex;
            const css = document.createElement("link"), js = document.createElement("script");
            css.rel = "stylesheet";
            css.href = from + "/katex.min.css";
            js.src = from + "/katex.min.js";
            js.onload = () => { if (window.mdMathStart) window.mdMathStart(); done(window.mdMath || null); };
            js.onerror = () => { fetching = null; js.remove(); css.remove(); done(null); };
            document.head.append(css, js);
          });
          return fetching;
        }

        // A note's dialog shows the note under its words as it will look on the page, a
        // moment after each change: the server renders it, as it does the page (see
        // previewNote), and its formulas are set as the page's are. what(): the note as it
        // would be saved. "Full page" gives the words and the note the whole window, side by
        // side where it is wide; that is kept for the next note. Esc leaves the full page
        // before it cancels, so that what was written isn't lost to one key.
        const FULL = "md-edit-full";
        function fill(on) {
          dialog.classList.toggle("full", on);
          const button = dialog.querySelector(".edit-full");
          if (button) button.textContent = on ? "Leave full page" : "Full page";
          if (window.mdMath) window.mdMath.fit(); // (the note is as wide as its place)
        }
        dialog.addEventListener("cancel", (e) => {
          if (dialog.classList.contains("full")) { e.preventDefault(); fill(false); }
        });
        const SHOWN = '<div class="edit-shown" aria-label="The note as it will look" aria-live="off"></div>';
        const FULL_BUTTON = '<button type="button" class="edit-full" title="Give the words, and the note as it will look, the whole window">Full page</button>';
        function showing(form, what) {
          const area = form.elements.body, shown = form.querySelector(".edit-shown");
          dialog.classList.add("noting");
          inked(area, true);
          let full = false;
          try { full = !!localStorage.getItem(FULL); } catch {}
          fill(full);
          form.querySelector(".edit-full").addEventListener("click", () => {
            const on = !dialog.classList.contains("full");
            try { localStorage.setItem(FULL, on ? "1" : ""); } catch {}
            fill(on);
            area.focus();
          });
          // (in the dialog a link leads nowhere, and the note's title doesn't fold it)
          shown.addEventListener("click", (e) => {
            if (e.target.closest("a, summary")) { e.preventDefault(); e.stopPropagation(); }
          });
          let timer = 0, asked = 0;
          async function show() {
            const n = ++asked;
            const note = what();
            if (!note.body.trim()) { shown.textContent = ""; return; }
            let got, math = null;
            try {
              got = await send(Object.assign({ op: "preview" }, note));
              if (got.math) math = await mathTools();
            } catch { return; } // (the note stays as it was last shown)
            if (n !== asked || !form.isConnected) return;
            // What is being written stays in sight: the end of the note while words are
            // added to it, else the part that was shown.
            const top = shown.scrollTop, atEnd = !area.value.slice(area.selectionEnd).trim();
            shown.innerHTML = got.html;
            for (const el of shown.querySelectorAll("details.mine[data-by]")) {
              const title = el.querySelector(":scope > summary");
              if (title) title.dataset.by = el.dataset.by;
            }
            if (math) math.set(shown);
            if (window.hljs) {
              for (const el of shown.querySelectorAll('pre code[class*="language-"]:not(.language-mermaid)')) hljs.highlightElement(el);
            }
            if (window.mdMermaid) window.mdMermaid(shown);
            shown.scrollTop = atEnd ? shown.scrollHeight : top;
          }
          form.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(show, 200); });
          show();
        }

        // kind: "note" (collapsible) or "warning" (a box). markAfter: what a ✎ marker would
        // follow ("" if there can't be one).
        function openNote(kind, where, markAfter) {
          const note = kind === "note";
          const form = ask(note ? "Add a note" : "Add a warning",
            (note ? '<label class="edit-title">Title<input type="text" name="title" value="My note"></label>' : "") +
            '<textarea name="body" rows="6" aria-label="Your words (Markdown, with $math$)" placeholder="Your words (Markdown, with $math$)"></textarea>' +
            SHOWN +
            (note && markAfter ? '<label class="edit-marker"><input type="checkbox" name="marker">Put a ✎ marker after ' + markAfter + ', linked to the note</label>' : ""),
            FULL_BUTTON,
            (f) => {
              const body = f.elements.body.value.trim();
              if (!body) throw new Error("Write something first.");
              const marker = !!(f.elements.marker && f.elements.marker.checked);
              if (f.elements.marker) { try { localStorage.setItem(MARK, marker ? "1" : ""); } catch {} }
              return { op: "note", where, kind, body, marker, title: note ? f.elements.title.value.trim() : "" };
            });
          if (form.elements.marker) { try { form.elements.marker.checked = !!localStorage.getItem(MARK); } catch {} }
          showing(form, () => ({ kind, body: form.elements.body.value, title: note ? form.elements.title.value.trim() : "" }));
          form.elements.body.focus();
        }

        // Help for writing (kind: "markdown" or "latex"): examples as typed beside them as they
        // look, in a dialog over the one being written in. A click on one (or Enter) puts it
        // where the cursor was in area: on lines of its own if it is a block, and without its
        // dollar signs in an equation's box (tex), which holds TeX alone.
        const helpBox = document.createElement("dialog");
        helpBox.className = "edit-dialog edit-help";
        document.body.append(helpBox);
        function putIn(area, text, block) {
          const s = area.selectionStart, e = area.selectionEnd, v = area.value;
          let t = text;
          if (block) {
            const before = v.slice(0, s), after = v.slice(e);
            if (before && !/\n\n$/.test(before)) t = (before.endsWith("\n") ? "\n" : "\n\n") + t;
            if (after && !/^\n\n/.test(after)) t += after.startsWith("\n") ? "\n" : "\n\n";
          }
          area.focus();
          area.setRangeText(t, s, e, "end");
          area.dispatchEvent(new Event("input", { bubbles: true }));
        }
        async function openHelp(kind, area, tex) {
          let got, math = null;
          try {
            got = await send({ op: "help", kind });
            if (got.math) math = await mathTools();
          } catch (err) { return; }
          helpBox.innerHTML =
            '<form method="dialog"><h2></h2><p class="edit-hint">Click an example to put it where your cursor is.</p>' +
            '<div class="edit-help-list"></div>' +
            '<div class="edit-actions"><span class="edit-gap"></span><button>Close</button></div></form>';
          helpBox.querySelector("h2").textContent = got.title + " help";
          const list = helpBox.querySelector(".edit-help-list");
          for (const it of got.items) {
            const item = document.createElement("div");
            item.className = "edit-help-item";
            item.tabIndex = 0;
            item.setAttribute("role", "button");
            const say = document.createElement("div"), code = document.createElement("pre"), shown = document.createElement("div");
            say.className = "edit-help-say";
            say.textContent = it.say;
            code.textContent = it.src;
            shown.className = "edit-help-shown";
            shown.innerHTML = it.html;
            item.append(say, code, shown);
            const take = (e) => {
              e.preventDefault();
              helpBox.close();
              // (in an equation's box: the formulas of the example, without the words around them)
              if (tex) putIn(area, [...it.src.matchAll(/\$\$\n?([\s\S]*?)\n?\$\$|\$([^$]+)\$/g)].map((m) => m[1] || m[2]).join(", "), false);
              else putIn(area, it.src, it.block);
            };
            item.addEventListener("click", take);
            item.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") take(e); });
            list.append(item);
          }
          if (math) math.set(list);
          if (window.mdMermaid) window.mdMermaid(list);
          helpBox.showModal();
          list.scrollTop = 0;
        }
        const HELP_BUTTONS =
          '<button type="button" data-help="markdown" title="How to write headings, lists, tables, links and the like">Markdown help</button>' +
          '<button type="button" data-help="latex" title="How to write formulas and equations">LaTeX help</button>';
        function helpButtons(form, area, tex) {
          for (const b of form.querySelectorAll("[data-help]")) b.addEventListener("click", () => openHelp(b.dataset.help, area, tex));
        }

        // A note of your own (plain): its Markdown, written into the file as it is typed, with
        // what is written shown under it as it will look. "Write" is the whole file, on the
        // whole window; "Edit text" the paragraphs the selection is in, which go if it is
        // left empty. The page sends what it was shown, and the server writes nothing over a
        // file that has changed since.
        async function openPlain(whole) {
          let where = null, got;
          try {
            if (!whole) where = span(picked());
            got = await send(whole ? { op: "wholesource" } : { op: "plainsource", where });
          } catch (err) { say(err.message, true); return; }
          say(HINT);
          const was = whole ? got.source : got.text;
          const form = ask(whole ? "Write" : "Edit the text",
            '<textarea name="body" rows="10" aria-label="Markdown, with $math$" placeholder="Markdown, with $math$"></textarea>' + SHOWN,
            FULL_BUTTON + HELP_BUTTONS,
            (f) => {
              const now = f.elements.body.value;
              if (now.trim() === was.trim()) return null;
              return whole ? { op: "whole", source: was, now } : { op: "plain", where, source: was, now };
            });
          form.elements.body.value = was;
          helpButtons(form, form.elements.body, false);
          showing(form, () => ({ op: "plainpreview", body: form.elements.body.value }));
          if (whole) fill(true);
          form.elements.body.focus();
        }

        // A note of your own or an alert box that is already in the file: change or delete it.
        // The page only has it as HTML, so the server is asked for its Markdown first. Which
        // one it is is told by counting, like the selected words: the nth of count.
        async function openOld(el) {
          const mine = el.matches("details.mine");
          const all = [...document.querySelectorAll(mine ? "details.mine" : ".alert")];
          const note = { kind: mine ? "mine" : "alert", i: all.indexOf(el), count: all.length };
          let got;
          try { got = await send({ op: "peek", where: { note } }); }
          catch (err) { say(err.message, true); return; }
          note.was = got.was;
          const heading = el.querySelector(".alert-title");
          const name = mine || !heading ? "note" : heading.textContent.trim().toLowerCase();
          const form = ask("Change this " + name,
            (mine ? '<label class="edit-title">Title<input type="text" name="title"></label>' : "") +
            '<textarea name="body" rows="8" aria-label="Your words (Markdown, with $math$)"></textarea>' + SHOWN,
            FULL_BUTTON + '<button type="button" class="edit-delete">Delete</button>',
            (f) => {
              if (f.dataset.remove) return { op: "renote", where: { note }, remove: true };
              const body = f.elements.body.value.trim();
              if (!body) throw new Error("Write something, or use Delete.");
              const title = mine ? f.elements.title.value.trim() : "";
              if (body === got.body && title === got.title) return null;
              return { op: "renote", where: { note }, body, title, sameTitle: title === got.title };
            });
          if (mine) form.elements.title.value = got.title;
          form.elements.body.value = got.body;
          showing(form, () => {
            const title = mine ? form.elements.title.value.trim() : "";
            return { where: { note }, body: form.elements.body.value, title, sameTitle: title === got.title };
          });
          form.elements.body.focus();
          // Deleting takes a second press, since what you wrote is gone for good.
          const del = form.querySelector(".edit-delete");
          del.addEventListener("click", () => {
            if (!del.dataset.sure) { del.dataset.sure = "1"; del.textContent = "Really delete this " + name + "?"; return; }
            form.dataset.remove = "1";
            form.requestSubmit();
          });
        }

        // "Table": the table the selection is in, as a whole. Each box is a cell, in Markdown
        // as the file has it (a formula between dollar signs and backticks; a new line is a line break of the cell). The
        // buttons over a column and behind a row add one after it or take it away. A row that
        // holds the table's title or the note at its foot is one box across the table.
        async function openTable(where) {
          let got;
          try { got = await send({ op: "tablesource", where }); }
          catch (err) { say(err.message, true); return; }
          say(HINT);
          const rows = got.rows.map((r) => ({ attrs: r.attrs, cells: r.cells.map((c) => ({ ...c, text: c.text.replace(/<br>/g, "\n") })) }));
          const start = JSON.stringify(rows);
          const whole = (r) => /\bclass=/.test(r.attrs);
          // (its style, how it looks: shown under "Styling", see styledTables on the server)
          const form = ask("Edit this table",
            '<p class="edit-was"></p><div class="edit-grid"></div>' +
            '<div class="edit-style" hidden><p class="edit-hint">How the table looks, in CSS: <code>table</code> is the table, ' +
            'any other selector is of what is in it (<code>td</code>, <code>tr:nth-child(2) td</code>, <code>tr.title td</code>).</p>' +
            '<textarea name="style" rows="7" spellcheck="false" aria-label="The table\'s style (CSS)"></textarea></div>' +
            '<div class="edit-table-shown" aria-label="The table as it will look"></div>' + WHY,
            '<button type="button" class="edit-styling" aria-expanded="false">Styling</button>' +
            (got.styleUndo ? '<button type="button" class="edit-style-undo">Undo the styling</button>' : "") +
            (got.undo ? '<button type="button" class="edit-undo">Undo the changes to this table</button>' : ""),
            (f) => {
              if (f.dataset.undo) return { op: "table", where, source: got.source, styleSource: got.style, undo: true };
              if (f.dataset.styleUndo) return { op: "table", where, source: got.source, styleSource: got.style, styleUndo: true };
              read();
              const to = f.elements.to.value, style = f.elements.style.value;
              const sameRows = JSON.stringify(rows) === start && to === got.to;
              const sameStyle = style.replace(/\s+/g, " ").trim() === got.style.replace(/\s+/g, " ").trim();
              if (sameRows && sameStyle) return null;
              if (!rows.some((r) => !whole(r) && r.cells.length)) throw new Error("A table needs a row of cells.");
              const out = { op: "table", where, source: got.source, styleSource: got.style };
              if (!sameRows) { out.rows = rows; out.to = to; }
              if (!sameStyle) out.style = style;
              return out;
            });
          dialog.classList.add("tabling");
          form.elements.to.value = got.to;
          form.elements.style.value = got.style;
          const styling = form.querySelector(".edit-style");
          const toggle = form.querySelector(".edit-styling");
          toggle.addEventListener("click", () => {
            styling.hidden = !styling.hidden;
            toggle.setAttribute("aria-expanded", String(!styling.hidden));
            if (!styling.hidden) form.elements.style.focus();
          });
          const styleUndo = form.querySelector(".edit-style-undo");
          if (styleUndo) styleUndo.addEventListener("click", () => { form.dataset.styleUndo = "1"; form.requestSubmit(); });
          // The table as it will look, its cells and its style as they stand in the dialog.
          const shown = form.querySelector(".edit-table-shown");
          shown.addEventListener("click", (e) => { if (e.target.closest("a")) e.preventDefault(); });
          let timer = 0, asked = 0;
          async function show() {
            const n = ++asked;
            read();
            let seen, math = null;
            try {
              seen = await send({ op: "tablepreview", where, rows, style: form.elements.style.value });
              if (seen.math) math = await mathTools();
            } catch (err) {
              if (n === asked) shown.dataset.error = err.message;
              return;
            }
            if (n !== asked || !form.isConnected) return;
            delete shown.dataset.error;
            shown.innerHTML = seen.html;
            if (math) math.set(shown);
            if (window.mdMermaid) window.mdMermaid(shown);
          }
          const later = () => { clearTimeout(timer); timer = setTimeout(show, 250); };
          form.addEventListener("input", later);
          form.querySelector(".edit-was").textContent = (got.by ? "Changed by " + got.by + ". " : "") +
            "Each box is a cell, in Markdown: $\`…\`$ for a formula, a new line for a line break. + adds a row or column after it, ✕ takes it away.";
          const grid = form.querySelector(".edit-grid");
          const width = () => Math.max(1, ...rows.filter((r) => !whole(r)).map((r) => r.cells.length));
          const empty = () => ({ tag: "td", attrs: "", text: "" });
          function read() {
            for (const box of grid.querySelectorAll("textarea")) rows[box.dataset.r].cells[box.dataset.c].text = box.value;
          }
          function button(label, title, act) {
            const b = document.createElement("button");
            b.type = "button"; b.textContent = label; b.title = title;
            b.addEventListener("click", () => { read(); act(); draw(); });
            return b;
          }
          function draw() {
            const n = width();
            const t = document.createElement("table");
            const head = t.insertRow();
            head.insertCell().append(button("+", "Add a row at the top", () => rows.splice(0, 0, { attrs: "", cells: Array.from({ length: n }, empty) })));
            for (let c = 0; c < n; c++) {
              const cell = head.insertCell();
              cell.append(button("✕", "Take column " + (c + 1) + " away", () => {
                if (n < 2) return;
                for (const r of rows) if (!whole(r) && r.cells.length > c) r.cells.splice(c, 1);
              }), button("+", "Add a column after column " + (c + 1), () => {
                for (const r of rows) if (!whole(r)) r.cells.splice(Math.min(c + 1, r.cells.length), 0, empty());
              }));
            }
            rows.forEach((r, i) => {
              const tr = t.insertRow();
              tr.insertCell().append(button("✕", "Take row " + (i + 1) + " away", () => rows.splice(i, 1)),
                button("+", "Add a row after row " + (i + 1), () => rows.splice(i + 1, 0, { attrs: "", cells: Array.from({ length: n }, empty) })));
              r.cells.forEach((c, j) => {
                const td = tr.insertCell();
                if (whole(r)) td.colSpan = n;
                const box = document.createElement("textarea");
                box.dataset.r = i; box.dataset.c = j;
                box.spellcheck = false;
                box.value = c.text;
                box.rows = Math.max(1, c.text.split("\n").length);
                box.setAttribute("aria-label", "Row " + (i + 1) + ", cell " + (j + 1));
                td.append(box);
              });
            });
            grid.replaceChildren(t);
            if (typeof later === "function") later();
          }
          draw();
          show();
          const undo = form.querySelector(".edit-undo");
          if (undo) undo.addEventListener("click", () => { form.dataset.undo = "1"; form.requestSubmit(); });
        }

        // 🔬: the Markdown of the selection, in the whole of its paragraphs, to read (or copy).
        async function openSource() {
          let got;
          try { got = await send({ op: "source", where: span(picked()) }); }
          catch (err) { say(err.message, true); return; }
          say(HINT);
          dialog.innerHTML =
            '<form method="dialog"><h2>The Markdown of the selection</h2><pre class="edit-source"></pre>' +
            '<div class="edit-actions"><span class="edit-gap"></span><button>Close</button></div></form>';
          const mark = document.createElement("mark");
          mark.textContent = got.picked;
          dialog.querySelector("pre").append(got.before, mark, got.after);
          dialog.showModal();
          mark.scrollIntoView({ block: "center" });
        }

        // What the window shows, for want of a selection: the first block of text that
        // begins in it (told as a selection of it would be), or nothing if there is none.
        function shown() {
          const top = bar.getBoundingClientRect().bottom;
          for (const el of document.querySelectorAll("p, li, h1, h2, h3, h4, h5, h6, td, th, pre, summary, .math.display")) {
            if (el.getBoundingClientRect().top < top || el.closest("dialog, .edit-bar, .find-bar, .footnotes")) continue;
            const range = document.createRange();
            range.selectNodeContents(el);
            try {
              const where = span(range);
              return where.head ? { head: where.head } : { first: where.first };
            } catch { return null; }
          }
          return null;
        }

        // "Editor": the file in your own editor, at the selection. The server starts the
        // editor; where it can't, it gives the command that would, to paste into a terminal.
        async function openEditor() {
          const range = picked();
          let where, got;
          try {
            where = range ? span(range) : shown();
            got = await send({ op: "editor", where, about: !range });
          } catch (err) { say(err.message, true); return; }
          if (got.ran) {
            say("Opened in " + got.editor + (got.line ? " at line " + got.line + "." : "."));
            return;
          }
          say(HINT);
          dialog.innerHTML =
            '<form method="dialog"><h2>Open in your editor</h2><p class="edit-was"></p><pre class="edit-command"></pre>' +
            '<div class="edit-actions"><span class="edit-gap"></span>' +
            '<button type="button" class="edit-copy">Copy</button><button>Close</button></div></form>';
          dialog.querySelector(".edit-was").textContent = got.why;
          const pre = dialog.querySelector("pre");
          pre.textContent = got.command;
          const copy = dialog.querySelector(".edit-copy");
          copy.addEventListener("click", async () => {
            try { await navigator.clipboard.writeText(got.command); }
            catch {
              // (no clipboard for the page: select it, to be copied by hand)
              getSelection().selectAllChildren(pre);
              try { if (!document.execCommand("copy")) throw 0; } catch { copy.textContent = "Selected: copy it"; return; }
            }
            copy.textContent = "Copied";
          });
          dialog.showModal();
          copy.focus();
        }

        // "Next change": through what was changed in the file, in the order the page has it:
        // a fix, a changed equation, a note of your own, an alert box. What stands inside one
        // of them (the formula of a fix) is the same place. After the last comes the first.
        // The next is the one behind the one last shown, for as long as the window shows that
        // one; after scrolling away from it, the first that begins in the window or under it.
        // Which one was last shown is kept for the tab, since saving a change loads the page
        // anew: it is known again if the page has as many changes as it had.
        const STOPS = CHANGED + ", table.changed, details.mine, .alert", AT = "md-edit-at";
        let stop = null;
        function nextChange() {
          const all = [...document.querySelectorAll(STOPS)].filter((el) => !el.parentElement.closest(STOPS + ", dialog"));
          if (!all.length) { say("Nothing on this page was changed."); return; }
          if (!stop || !stop.isConnected) {
            stop = null;
            try {
              const kept = JSON.parse(sessionStorage.getItem(AT) || "null");
              if (kept && kept.path === location.pathname && kept.count === all.length) stop = all[kept.i] || null;
            } catch {}
          }
          // (what a closed <details> hides is where that is)
          const box = (el) => {
            while (el.parentElement && !el.getClientRects().length) el = el.parentElement;
            return el.getBoundingClientRect();
          };
          const last = stop ? all.indexOf(stop) : -1;
          const r = last < 0 ? null : box(stop);
          let i = r && r.bottom > 0 && r.top < innerHeight ? last + 1 : all.findIndex((el) => box(el).top >= 0);
          const again = i < 0 || i >= all.length;
          if (again) i = 0;
          stop = all[i];
          try { sessionStorage.setItem(AT, JSON.stringify({ path: location.pathname, i, count: all.length })); } catch {}
          // Shown: a note opened, as its ✎ marker opens it, and whatever it is folded away in.
          for (let d = stop.closest("details"); d; d = d.parentElement.closest("details")) d.open = true;
          stop.scrollIntoView({ block: stop.getBoundingClientRect().height > innerHeight * 0.7 ? "start" : "center" });
          stop.classList.remove("md-flash");
          void stop.offsetWidth; // restart the animation
          stop.classList.add("md-flash");
          say("Change " + (i + 1) + " of " + all.length + (again && all.length > 1 ? ": the first again, after the last." : "."));
        }

        // Keep the selection when a button of the bar is pressed.
        bar.addEventListener("mousedown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
        bar.addEventListener("click", (e) => {
          const button = e.target.closest("button[data-do]");
          if (!button) return;
          if (button.dataset.do === "source") { openSource(); return; }
          if (button.dataset.do === "editor") { openEditor(); return; }
          if (button.dataset.do === "next") { nextChange(); return; }
          if (button.dataset.do === "delete") { if (window.mdDelete) window.mdDelete(location.pathname, say); return; }
          if (button.dataset.do === "whole") { openPlain(true); return; }
          if (button.dataset.do === "plain") { openPlain(false); return; }
          let where;
          try { where = place(picked()); } catch (err) { say(err.message, true); return; }
          say(HINT);
          if (button.dataset.do === "table") { openTable(where); return; }
          if (button.dataset.do === "fix") askFix(where);
          else openNote(button.dataset.do, where, "what you selected");
        });

        // While editing, a click on an equation corrects it, and one on a fix, a note of your
        // own or an alert box changes it.
        document.addEventListener("click", (e) => {
          if (!editing() || e.button || !e.target.closest) return;
          const sel = getSelection();
          if (sel && !sel.isCollapsed) return; // the end of selecting, not a click
          if (e.target.closest("dialog, .edit-bar")) return;
          // A note is changed as a whole, so a click anywhere in it opens the note: on an
          // equation or a fix in it too, which are changed in its Markdown. (Else a note that
          // holds nothing but an equation could not be changed or deleted.)
          const note = plain ? null : e.target.closest("details.mine, .alert");
          if (note) {
            // Links in a note still work, and its title still opens and closes it.
            const own = e.target.closest("a, summary");
            if (!own || !note.contains(own)) { e.preventDefault(); openOld(note); }
            return;
          }
          const math = e.target.closest(".math[data-i]");
          if (math) { e.preventDefault(); openMath(math); return; }
          const fix = plain ? null : e.target.closest("span.fix[data-was]");
          if (!fix) return;
          // Which fix of the file it is.
          e.preventDefault();
          askFix({ fix: [...document.querySelectorAll("span.fix[data-was]")].indexOf(fix), was: fix.dataset.was });
        });

        // A new note, or one with nothing in it yet, opens in the editor.
        if (plain && bar.hasAttribute("data-empty")) {
          root.setAttribute("data-edit", "");
          try { sessionStorage.setItem(KEY, "1"); } catch {}
          openPlain(true);
          // A new note whose file isn't made yet: closed with nothing saved, it is left for
          // its folder's listing, which takes its place in the tab's history (nothing was made).
          if (bar.hasAttribute("data-new")) {
            dialog.addEventListener("close", function left() {
              dialog.removeEventListener("close", left);
              if (!("saved" in dialog.dataset)) location.replace("./");
            });
          }
        }
      });
    })();
  </script>`;

/**
 * The edit button, the bar it shows, and the dialog; checklist: link to check-equations.md.
 * plain: the file is a note of your own (see plainNote), whose bar writes Markdown and nothing
 * else; empty: it has nothing in it yet, and the page opens it in the editor.
 */
const editTools = (opts: { checklist: boolean; plain?: boolean; empty?: boolean; fresh?: boolean }) =>
  opts.plain ? plainTools(!!opts.empty, !!opts.fresh) : bookTools(opts.checklist);

// Delete (see mdDelete in BROWSE_HEAD): not on a new note, which has no file yet.
const DEL = `  <button type="button" data-do="delete" aria-label="Delete this file" title="Move this file to the trash (you are asked first)">🗑</button>
`;

const plainTools = (empty: boolean, fresh: boolean) => `<button class="edit-toggle" type="button" aria-label="Edit" title="Edit"></button>
<div class="edit-bar" role="toolbar" aria-label="Editing" data-plain${empty ? " data-empty" : ""}${fresh ? " data-new" : ""}>
  <button type="button" data-do="whole" title="Write the whole file, with what you write shown as it will look">Write</button>
  <button type="button" data-do="plain" title="Edit the Markdown of the paragraphs you selected words in">Edit text</button>
  <button type="button" data-do="source" aria-label="See the Markdown of the selection" title="See the Markdown of the selection: how what you selected is written in the file">🔬</button>
  <button type="button" data-do="editor" title="Open the file in your own editor, at the selection (or at what the window shows)">Editor</button>
${fresh ? "" : DEL}  <span class="edit-msg" aria-live="polite"></span>
</div>
<dialog class="edit-dialog" aria-label="Edit" data-katex="${KATEX}" data-math="${escapeHtml(PROTECT.source)}"></dialog>
`;

const bookTools = (checklist: boolean) => `<button class="edit-toggle" type="button" aria-label="Edit: correct equations and text, add notes" title="Edit: correct equations and text, add notes"></button>
<div class="edit-bar" role="toolbar" aria-label="Editing">
  <button type="button" data-do="fix" title="Correct what you selected (words, with the formulas among them): where the conversion got it wrong, or where the original did">Fix text</button>
  <button type="button" data-do="note" title="Add a collapsible note of your own after the paragraph of the selected words">Note</button>
  <button type="button" data-do="warning" title="Add a warning box after the paragraph of the selected words">Warning</button>
  <button type="button" data-do="table" title="Edit the table you selected words in as a whole: its cells, and its rows and columns">Table</button>
  <button type="button" data-do="source" aria-label="See the Markdown of the selection" title="See the Markdown of the selection: how what you selected is written in the file">🔬</button>
  <button type="button" data-do="editor" title="Open the file in your own editor, at the selection (or at what the window shows)">Editor</button>
  <button type="button" data-do="next" title="Go to the next change on the page: a fix, a changed equation, a note or a warning. After the last, the first again">Next change</button>
  ${checklist ? '<a href="check-equations.md" title="The equations most worth comparing with the book">Equations to check</a>' : ""}
${DEL}  <span class="edit-msg" aria-live="polite"></span>
</div>
<dialog class="edit-dialog" aria-label="Edit" data-katex="${KATEX}" data-math="${escapeHtml(PROTECT.source)}"></dialog>
`;

// Its HTML never changes (the page shows it by setting data-back on <html>), so live reload's
// comparison of old and new pages sees no difference in it.
const BACK_BUTTON = `<button class="back-toggle" type="button" aria-label="Back to where you were" title="Back to where you were"></button>
`;

const clients = new Set<ReadableStreamDefaultController<Uint8Array>>();
const encoder = new TextEncoder();

function broadcast(message: string) {
  for (const client of clients) {
    try {
      client.enqueue(encoder.encode(message));
    } catch {
      clients.delete(client);
    }
  }
}

// Watch the folder of every file that has been served (the Markdown pages and their images),
// and nothing else, so opening ~/notes.md doesn't watch the whole home directory. Folders
// rather than files: many editors save by writing a temp file and renaming it over the
// original, which a watcher on the file itself would lose track of. Edits are debounced so
// one save triggers one reload, and the changed file's path is sent so each tab can decide
// whether the change concerns it.
//
// A change mdBun writes itself (saveEdit) is announced by it as well, so the other tabs that
// show the file don't depend on the folder's watcher for it.
const watched = new Set<string>();
let pending = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;

function announce(path: string) {
  if (!LIVE_RELOAD) return;
  pending.add(path);
  clearTimeout(timer);
  timer = setTimeout(() => {
    for (const path of pending) broadcast(`event: reload\ndata: ${path}\n\n`);
    pending = new Set();
  }, 100);
}

function watchFolder(dir: string) {
  if (!LIVE_RELOAD || watched.has(dir)) return;
  watched.add(dir);
  try {
    watch(dir, (_event, name) => {
      if (!name || name.startsWith(".") || /(~|\.sw[a-p]|\.tmp)$/.test(name)) return;
      announce(join(dir, String(name)));
    });
  } catch (err) {
    console.error(`Can't watch ${dir}:`, err);
  }
}

const watchFolderOf = (file: string) => watchFolder(dirname(file));

// Keep idle connections alive through proxies and browsers.
if (LIVE_RELOAD) setInterval(() => broadcast(": ping\n\n"), 15_000);

// A page marker in a book links to "book.pdf#page=38". A desktop browser's PDF viewer opens
// at that page, but the viewers of phone browsers ignore "#page" and show page 1. For those,
// the links are pointed at /__pdf/..., mdBun's own viewer (PDF_VIEWER below). Firefox is left
// alone: on Android too it shows a PDF with pdf.js, which goes to the page.
const PDF_HEAD = `
  <script>
    if (navigator.pdfViewerEnabled === false ||
        (/Android/.test(navigator.userAgent) && !/Firefox/.test(navigator.userAgent))) {
      addEventListener("DOMContentLoaded", () => {
        for (const a of document.querySelectorAll("a[href*='.pdf#page=']")) {
          const u = new URL(a.href);
          if (u.origin === location.origin && /\\.pdf$/i.test(u.pathname) && /^#page=\\d+$/.test(u.hash)) {
            a.href = "/__pdf" + u.pathname + u.hash;
          }
        }
      });
    }
  </script>`;

// The PDF at /__pdf/<its path>#page=N, drawn by pdf.js (from a CDN, like KaTeX). Every page
// has its place in one long column from the start, so "#page=N" can be scrolled to at once;
// only the pages near the window are drawn, and they are dropped again when they are far
// away, since a textbook has hundreds and a phone little memory. pdf.js is built twice: for
// the browsers of the last years, and ("legacy") for older ones, such as the browser view of
// an e-ink tablet that gets no updates. The second is tried where the first fails.
const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38";
const PDF_VIEWER = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>PDF</title>
  <link rel="icon" type="image/svg+xml" href="/__icon.svg">
  <style>
    :root { color-scheme: light dark; }
    body { margin: 0; background: light-dark(#d4d4d4, #222); font: 16px system-ui, sans-serif; }
    .page { width: 100%; max-width: 60rem; margin: 0 auto 8px; background: #fff; }
    .page canvas { display: block; width: 100%; height: 100%; }
    #where {
      position: fixed; right: 8px; bottom: 8px; padding: 2px 8px; border-radius: 6px;
      background: rgb(0 0 0 / 0.6); color: #fff; font-size: 0.85rem;
    }
    #note { padding: 1rem; }
  </style>
</head>
<body>
  <main></main>
  <div id="where" hidden></div>
  <p id="note">Loading…</p>
  <script type="module">
    const src = location.pathname.slice("/__pdf".length);
    const main = document.querySelector("main");
    const where = document.getElementById("where");
    const note = document.getElementById("note");
    try { document.title = decodeURIComponent(src.split("/").pop()); } catch {}
    try {
      // (the first build is known not to run without Promise.withResolvers)
      const builds = Promise.withResolvers ? ["build", "legacy/build"] : ["legacy/build"];
      let doc;
      for (const build of builds) {
        try {
          const pdfjs = await import("${PDFJS}/" + build + "/pdf.min.mjs");
          pdfjs.GlobalWorkerOptions.workerSrc = "${PDFJS}/" + build + "/pdf.worker.min.mjs";
          doc = await pdfjs.getDocument({ url: src }).promise;
          break;
        } catch (err) {
          if (build === builds[builds.length - 1]) throw err;
        }
      }
      const size = (await doc.getPage(1)).getViewport({ scale: 1 });

      const slots = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const slot = document.createElement("div");
        slot.className = "page";
        slot.dataset.n = n;
        slot.style.aspectRatio = size.width + " / " + size.height; // corrected when drawn
        main.append(slot);
        slots.push(slot);
      }
      note.remove();

      const tasks = new Map(); // slot -> its drawing in progress
      async function draw(slot) {
        if (slot.firstChild || tasks.has(slot)) return;
        tasks.set(slot, null);
        const page = await doc.getPage(Number(slot.dataset.n));
        if (!tasks.has(slot)) return; // scrolled away meanwhile
        const base = page.getViewport({ scale: 1 });
        slot.style.aspectRatio = base.width + " / " + base.height;
        // Finer than the screen, so pinching in stays sharp for a while; within 6 megapixels.
        let scale = (slot.clientWidth * devicePixelRatio * 1.5) / base.width;
        scale = Math.min(scale, Math.sqrt(6e6 / (base.width * base.height)));
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement("canvas");
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const task = page.render({ canvasContext: canvas.getContext("2d"), viewport });
        tasks.set(slot, task);
        try {
          await task.promise;
          slot.replaceChildren(canvas);
        } catch {} // cancelled
        if (tasks.get(slot) === task) tasks.delete(slot);
      }
      function drop(slot) {
        tasks.get(slot)?.cancel();
        tasks.delete(slot);
        const canvas = slot.firstChild;
        if (canvas) { canvas.width = canvas.height = 0; canvas.remove(); } // frees its memory now
      }
      const near = new IntersectionObserver(
        (entries) => { for (const e of entries) (e.isIntersecting ? draw : drop)(e.target); },
        { rootMargin: "150% 0px" },
      );
      for (const slot of slots) near.observe(slot);

      const wanted = () => Number(/^#page=(\\d+)$/.exec(location.hash)?.[1] ?? 1);
      const go = () => slots[Math.min(Math.max(wanted(), 1), slots.length) - 1].scrollIntoView();
      // The page in the middle of the window is shown in the corner and kept in the address,
      // so a reload comes back to it.
      function show() {
        const slot = document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest(".page");
        if (!slot) return;
        where.textContent = slot.dataset.n + " / " + slots.length;
        where.hidden = false;
        if (wanted() !== Number(slot.dataset.n)) history.replaceState(null, "", "#page=" + slot.dataset.n);
      }
      go();
      show();
      addEventListener("hashchange", go);
      addEventListener("scroll", show, { passive: true });
    } catch (err) {
      console.error(err);
      // (why: without a connection the viewer isn't there; otherwise what went wrong in it)
      const why = navigator.onLine === false ? "the viewer is loaded from the internet" : String(err?.message || err);
      note.textContent = "This PDF could not be shown here (" + why + "). ";
      const a = document.createElement("a");
      a.href = src;
      a.textContent = "Open the PDF itself";
      note.append(a);
      document.body.append(note);
    }
  </script>
</body>
</html>`;

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function page(
  title: string,
  body: string,
  opts: {
    status?: number;
    math?: boolean;
    code?: boolean;
    /** It has a diagram written for Mermaid (a block fenced with ```mermaid). */
    mermaid?: boolean;
    live?: string;
    dir?: boolean;
    /** Show the browse button, starting in this folder (a URL ending in "/"). */
    browse?: string;
    /** Remember where the page was being read, and show the ↩️ button (see PLACE_HEAD). */
    place?: boolean;
    /** Show the edit button; checklist: the folder has a check-equations.md to link to. */
    edit?: { checklist: boolean; plain?: boolean; empty?: boolean; fresh?: boolean };
    /** The book the page is of: its tab gets the book's icon in place of mdBun's. */
    book?: string;
    /** The type the page's prose is set in (a value of FACES); the system's if none. */
    face?: string;
    /** How wide its lines are (see measureOf), in pixels; 760 if not said. */
    measure?: number;
    /** How far its paragraphs' first lines are set in (see indentOf), as "1.05em". */
    indent?: string;
  } = {},
) {
  const html = `<!doctype html>
<html lang="en"${opts.face ? ` data-face="${opts.face}"` : ""}${htmlStyle(opts)}>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <link rel="icon" type="image/svg+xml" href="${opts.book ? bookIconUrl(opts.book) : ICON_URL}">
  <style>${CSS}</style>${THEME_HEAD}${PDF_HEAD}${opts.place ? PLACE_HEAD : ""}${opts.live ? liveHead(opts.live, opts.dir) : ""}${opts.browse ? BROWSE_HEAD : ""}${opts.edit ? EDIT_HEAD : ""}${opts.math ? KATEX_HEAD : opts.edit ? MATH_LATER : ""}${opts.code ? HLJS_HEAD : ""}${opts.mermaid || opts.edit ? MERMAID_HEAD : ""}
</head>
<body>
${body}
${opts.browse ? browseDialog(opts.browse) : ""}${opts.edit ? editTools(opts.edit) : ""}${opts.place ? BACK_BUTTON : ""}<button class="theme-toggle" type="button" aria-label="Switch between light and dark" title="Switch between light and dark"></button>
</body>
</html>`;
  return new Response(html, {
    status: opts.status ?? 200,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

/**
 * Markdown mangles LaTeX (it eats backslashes in `\{` / `\,` / `\\` and turns `*` and `_`
 * into emphasis), so lift math out first, render the Markdown, then put the untouched
 * source back for KaTeX to typeset. Code blocks/spans are skipped so `$` in code is safe,
 * and so is the tag that opens a fix (it keeps the converted text, formulas and all).
 *
 * Math is also read in the two forms GitHub leaves untouched (in "$" and "$$" it mangles the
 * LaTeX the same way): a block fenced with ```math, and $`…`$ in a sentence.
 */
const PROTECT = new RegExp(
  [
    // the tag a fix opens with: the converted text it keeps may hold a formula, which is
    // not one of the page's (kept as is; no group, so the numbers below stay)
    '<span class="fix" data-was="[^"]*"[^>]*>',
    // a comment: what it holds is no formula of the page either (the mark above a corrected
    // equation keeps the equation as converted)
    "<!--[\\s\\S]*?-->",
    // (also set in, as inside a list item: the fence and each line of the TeX
    // stand under the item's words; or in a quote or an alert box, where each of those
    // lines begins with the quote's ">")
    "((?<=^[ \\t]*)```math[ \\t]*\\n[\\s\\S]*?^[ \\t]*```" +
      "|(?<=^[ \\t]*(?:>[ \\t]*)+)```math[ \\t]*\\n(?:[ \\t]*>[^\\n]*\\n)*?[ \\t]*(?:>[ \\t]*)+```)[ \\t]*$", // 1: display math, fenced
    "(\\$`[^`]+`\\$)", // 2: inline math, in backticks
    "^(`{3,}|~{3,})[^\\n]*\\n[\\s\\S]*?^\\3[ \\t]*$", // 3: fenced code  (kept as is)
    "(`+)(?:(?!\\4)[\\s\\S])+?\\4", // 4: inline code (kept as is)
    "\\\\\\$", // escaped \$ (kept as is)
    "(\\$\\$[\\s\\S]+?\\$\\$)", // 5: display math
    "(\\$(?=\\S)(?:\\\\.|[^$\\\\\\n])+?(?<=\\S)\\$(?!\\d))", // 6: inline math
  ].join("|"),
  "gm",
);

/** The formula a match of PROTECT holds, as written in the file (undefined: it is code). */
const mathOf = (groups: (string | undefined)[]) => groups[0] ?? groups[1] ?? groups[4] ?? groups[5];

/** How a formula is written: is it a displayed one, and how long are the marks around it. */
function mathMarks(math: string): { display: boolean; open: number; close: number } {
  // (the closing fence with the line break before it, and its indent in a list item)
  if (math.startsWith("```")) return { display: true, open: math.indexOf("\n") + 1, close: math.length - math.lastIndexOf("\n") };
  if (math.startsWith("$`")) return { display: false, open: 2, close: 2 };
  if (math.startsWith("$$")) return { display: true, open: 2, close: 2 };
  return { display: false, open: 1, close: 1 };
}

// A formula that was changed has a mark behind it that says what for, whose change it is and
// what the formula was: a formula in a sentence right behind it (behind pdf2md's own mark of
// the formula's picture, if it has one), a displayed one on the line under it.
//   <!-- mdBun:corrected by="Ann" was="E = m c^{3}" -->   changed to match the original
//   <!-- mdBun:improved by="Ann" was="E = m c^{3}" -->    changed to improve on it
// by: who changed it (see myName). was: its TeX before the change, which "Undo" puts back. It
// is left out where the file keeps that already: in pdf2md's mark above a displayed equation
// (<!-- pdf2md:fix … -->), or in the fix a formula stands in (data-was). Its line breaks are
// written "&#10;", so the mark is of one line. An equation read from a picture has it without
// the equation's number (see NUMBER_END). <!-- mdBun:improved --> alone is how an
// improvement was marked before the mark said more.
const EQ_KEY = /^<!-- pdf2md:eq [0-9a-f]+ -->/;
const MARK_AFTER =
  /(<!-- pdf2md:eq [0-9a-f]+ -->)?((?:[ \t]*\r?\n[ \t>]*)?<!-- mdBun:(improved|corrected)((?: [a-z]+="[^"]*")*) -->)/y;

/** A change as the file tells it: what for, by whom, and what stood there before. */
type Change = { to: "improve" | "match"; by?: string; was?: string };

/** What a mark of ours says, from what stands in its tag (` by="Ann" was="…"`). */
const markSays = (attrs: string, name: string): string | undefined => {
  const value = attrs.match(new RegExp(` ${name}="([^"]*)"`))?.[1];
  return value === undefined ? undefined : fromAttr(value);
};

/** That mark (with the line break before it) and what it says, for the formula that ends at `end`. */
function changeMark(src: string, end: number): (Change & Span) | null {
  MARK_AFTER.lastIndex = end;
  const m = MARK_AFTER.exec(src);
  if (!m) return null;
  return {
    start: end + (m[1]?.length ?? 0),
    end: end + m[0].length,
    to: m[3] === "improved" ? "improve" : "match",
    by: markSays(m[4], "by"),
    was: markSays(m[4], "was"),
  };
}

/** The mark as written. (A comment can't hold two hyphens in a row.) */
const markAttr = (s: string) => toAttr(s).replace(/\r?\n/g, "&#10;").replace(/--/g, "-&#45;");
const markOf = (c: Change) =>
  `<!-- mdBun:${c.to === "improve" ? "improved" : "corrected"}` +
  (c.by ? ` by="${markAttr(c.by)}"` : "") +
  (c.was !== undefined ? ` was="${markAttr(c.was)}"` : "") +
  " -->";

/**
 * Lines without what they are set in by: the blanks of a list item (a block stands under the
 * item's words), the ">" of a quote. (A quote's ">" may have a blank behind it or none, and
 * an empty line of it has none.)
 */
const atMargin = (s: string, indent: string) => {
  if (!indent) return s;
  const quote = indent.includes(">") ? new RegExp(`^(?:[ \\t]*>[ \\t]?){${indent.split(">").length - 1}}`) : null;
  return s
    .split("\n")
    .map((l) => (l.startsWith(indent) ? l.slice(indent.length) : quote ? l.replace(quote, "") : l))
    .join("\n");
};

/** The other way, for a quote: every line but the first behind the quote's ">". */
const inQuote = (s: string, quote: string) =>
  s.split("\n").map((l, i) => (i === 0 ? l : l.trim() ? quote + l : quote.trimEnd())).join("\n");

/**
 * What the lines of a displayed formula are set in by, which is no part of its TeX: the
 * blanks before it if it begins its line (a list item), the ">" its line begins with (a
 * quote, an alert box).
 */
function setIn(src: string, span: Span): string {
  if (!mathMarks(src.slice(span.start, span.end)).display) return "";
  const before = src.slice(src.lastIndexOf("\n", span.start - 1) + 1, span.start);
  return /^[ \t]*$/.test(before) ? before : (before.match(/^[ \t]*(?:>[ \t]*)+/)?.[0] ?? "");
}

/**
 * A formula as the page has it: as the file writes it, but one in a quote without the ">"
 * its lines begin with (KaTeX would typeset them). The page says which formula it means
 * with this (see locate).
 */
function shownMath(src: string, span: Span): string {
  const math = src.slice(span.start, span.end);
  const quote = setIn(src, span);
  return quote.includes(">") ? atMargin(math, quote) : math;
}

/** The same TeX, but for how its blanks are set. */
const sameTex = (a: string, b: string) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

/** A formula's TeX without the marks around it, a displayed one's at the margin; indent: what its lines are set in by. */
function texAt(src: string, span: Span): { tex: string; indent: string } {
  const indent = setIn(src, span);
  const math = atMargin(src.slice(span.start, span.end), indent);
  const { open, close } = mathMarks(math);
  return { tex: math.slice(open, math.length - close).trim(), indent };
}

// An equation read from a picture (pdf2md's mark of the picture is above it) has its number
// from the text beside the picture, and pdf2md keeps our mark by picture: for every place the
// book shows that picture, whatever number the equation has there. So what such an equation
// was is kept without its number, and put back with the number the equation has now.
const NUMBER_END = /\s*(?:\\qquad \\text\{\([^{}]*\)\}|\\tag\*?\{[^{}]*\})$/;
const numberOf = (tex: string) => tex.match(NUMBER_END)?.[0] ?? "";
const fromPicture = (src: string, span: Span) => {
  const line = src.lastIndexOf("\n", span.start - 1) + 1;
  return /<!-- pdf2md:eq [0-9a-f]+ -->[ \t]*\n(?:[ \t]*\n)?$/.test(src.slice(Math.max(0, line - 120), line));
};
/** A displayed equation's TeX as our mark keeps it (see above). */
const asKept = (src: string, span: Span, tex: string) =>
  fromPicture(src, span) ? tex.slice(0, tex.length - numberOf(tex).length) : tex;

/**
 * pdf2md's mark right above a displayed block, with an empty line between them (see
 * keepCorrection): where the mark's line begins, and the block's TeX as converted.
 */
function fixAbove(src: string, span: Span): { markLine: number; was: string } | null {
  const line = src.lastIndexOf("\n", span.start - 1) + 1;
  const indent = src.slice(line, span.start);
  const gap = src.slice(Math.max(0, line - 200), line).match(/ -->\n[ \t]*\n$/);
  if (!gap) return null;
  const close = line - gap[0].length;
  const at = src.lastIndexOf("<!-- ", close);
  if (at < 0 || !src.startsWith(FIX_MARK, at)) return null;
  const markLine = src.lastIndexOf("\n", at - 1) + 1;
  if (src.slice(markLine, at) !== indent) return null;
  return { markLine, was: fromAttr(atMargin(src.slice(at + FIX_MARK.length, close), indent)) };
}

/**
 * What the file tells of each formula: changed or not, what for, by whom, and what it was.
 * Returns the question to ask per formula (the fixes of the file are looked up once).
 *
 * What it was is in our mark, or where the file has it besides: in pdf2md's mark above a
 * displayed equation, or in the fix the formula stands in, whose converted text has as many
 * formulas as the fix (the nth was this one). A formula that stands as it was is not changed,
 * whatever mark is above it (pdf2md's mark above an equation as converted only says that the
 * equation was looked at).
 */
function changesIn(src: string): (span: Span) => Change | null {
  const fixes = [...src.matchAll(FIX_SPAN)].map((m) => ({ start: m.index, end: m.index + m[0].length, m }));
  let from = 0; // (formulas are asked about in their order, mostly)
  const fixAround = (span: Span) => {
    if (from >= fixes.length || (from > 0 && fixes[from - 1].end > span.start)) from = 0;
    while (from < fixes.length && fixes[from].end <= span.start) from++;
    const fix = fixes[from];
    return fix && fix.start < span.start && span.end < fix.end ? fix.m : undefined;
  };
  return (span) => {
    const mark = changeMark(src, span.end);
    const { tex } = texAt(src, span);
    const display = mathMarks(src.slice(span.start, span.end)).display;
    let was = mark?.was;
    let by = mark?.by;
    if (display) {
      was ??= fixAbove(src, span)?.was;
    } else {
      const fix = fixAround(span);
      if (fix) {
        by ??= markSays(fix[2], "data-by");
        if (was === undefined) {
          const at = fix.index! + fix[0].length - "</span>".length - fix[3].length;
          const now = mathSpans(fix[3]);
          const converted = fromAttr(fix[1]);
          const then = mathSpans(converted);
          const n = now.findIndex((f) => at + f.start === span.start);
          if (n >= 0 && now.length === then.length) was = texAt(converted, then[n]).tex;
        }
      }
    }
    if (was !== undefined && sameTex(was, display ? asKept(src, span, tex) : tex)) was = undefined;
    if (mark) return { to: mark.to, by, was };
    return was === undefined ? null : { to: "match", by, was };
  };
}

type Formula = { math: string; change: Change | null };

function protectMath(src: string) {
  const stash: Formula[] = [];
  const changeOf = changesIn(src);
  const text = src.replace(PROTECT, (m, ...groups) => {
    const math = mathOf(groups);
    if (!math) return m;
    const at = groups[6] as unknown as number; // where the match is: what follows the six groups
    const span = { start: at, end: at + math.length };
    stash.push({ math: shownMath(src, span), change: changeOf(span) });
    // What stands for a formula begins and ends with "$", as the formula does in the file:
    // whether a "_" or "*" beside it opens or closes emphasis depends on the character next to
    // it, and beside a letter "$`A`$_, then_" kept its underscores.
    return `$ZZMATH${stash.length - 1}ZZ$`;
  });
  return { text, stash };
}

function restoreMath(html: string, stash: Formula[]) {
  return html.replace(/\$ZZMATH(\d+)ZZ\$/g, (_, i) => {
    const { math, change } = stash[Number(i)];
    const { display, open, close } = mathMarks(math);
    const cls =
      (display ? "math display" : "math inline") + (!change ? "" : change.to === "improve" ? " improved" : " corrected");
    // data-i: which formula of the file it is, so the page can ask to correct it;
    // data-open, data-close: how long the marks around the TeX are;
    // data-by, data-was: who changed it, and its TeX before
    const told =
      (change?.by ? ` data-by="${escapeHtml(change.by)}"` : "") +
      (change?.was !== undefined ? ` data-was="${escapeHtml(change.was)}"` : "");
    return `<span class="${cls}" data-i="${i}" data-open="${open}" data-close="${close}"${told}>${escapeHtml(math)}</span>`;
  });
}

/**
 * Footnotes (Bun's parser has none): `text[^1]` plus `[^1]: note` anywhere in the file.
 * Numbered in order of first reference, rendered as a list at the end with ↩ back-links.
 * References without a definition are left as typed; definitions never referenced are dropped.
 * Code is stashed first so footnote syntax inside code stays literal.
 */
const CODE_SPAN =
  /^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[ \t]*$|(`+)(?:(?!\2)[\s\S])+?\2/gm;

const FOOTNOTE_DEF =
  /^\[\^([^\]\s]+)\]:[ \t]*([^\n]*(?:\n(?:[ \t]+\S[^\n]*|[ \t]*(?=\n[ \t]+\S)))*)/gm;

function extractFootnotes(src: string): { text: string; section: string } {
  const code: string[] = [];
  const unstash = (s: string) => s.replace(/ZZCODE(\d+)ZZ/g, (_, i) => code[Number(i)]);
  let text = src.replace(CODE_SPAN, (m) => `ZZCODE${code.push(m) - 1}ZZ`);

  // Definitions: "[^label]: first line" plus any indented continuation lines.
  const defs = new Map<string, string>();
  text = text.replace(
    FOOTNOTE_DEF,
    (_, label: string, body: string) => {
      if (!defs.has(label)) defs.set(label, body.replace(/\n {1,4}|\n\t/g, "\n").trim());
      return "";
    },
  );
  if (defs.size === 0) return { text: unstash(text), section: "" };

  // References, numbered by first use.
  const order: string[] = [];
  const uses = new Map<string, number>();
  const idOf = (label: string) => encodeURIComponent(label);
  text = text.replace(/\[\^([^\]\s]+)\]/g, (m, label: string) => {
    if (!defs.has(label)) return m;
    if (!order.includes(label)) order.push(label);
    const n = (uses.get(label) ?? 0) + 1;
    uses.set(label, n);
    const num = order.indexOf(label) + 1;
    const refId = n === 1 ? `fnref-${idOf(label)}` : `fnref-${idOf(label)}-${n}`;
    return `<sup class="fnref"><a href="#fn-${idOf(label)}" id="${refId}">${num}</a></sup>`;
  });
  if (order.length === 0) return { text: unstash(text), section: "" };

  const items = order.map((label) => {
    let html = Bun.markdown.html(unstash(defs.get(label)!), MD_OPTIONS).trimEnd();
    const backs = Array.from({ length: uses.get(label)! }, (_, i) => {
      const refId = i === 0 ? `fnref-${idOf(label)}` : `fnref-${idOf(label)}-${i + 1}`;
      return `<a href="#${refId}" class="fn-back" aria-label="Back to reference">↩${i ? `<sup>${i + 1}</sup>` : ""}</a>`;
    }).join(" ");
    html = html.endsWith("</p>")
      ? html.slice(0, -4) + ` ${backs}</p>`
      : `${html}\n<p>${backs}</p>`;
    return `<li id="fn-${idOf(label)}">\n${html}\n</li>`;
  });
  const section =
    `<section class="footnotes"><h2 class="sr-only">Footnotes</h2>\n<ol>\n` +
    items.join("\n") +
    `\n</ol></section>`;
  return { text: unstash(text), section };
}

/**
 * GitHub alerts: a blockquote whose first line is [!NOTE], [!TIP], [!IMPORTANT], [!WARNING]
 * or [!CAUTION] (any case). Bun renders these as ordinary blockquotes, so rewrite them into
 * styled callouts. The matching </blockquote> is found by counting, so quotes nested inside
 * an alert survive.
 */
const OCTICON = (d: string) =>
  `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="${d}"/></svg>`;

const ALERTS: Record<string, { title: string; icon: string }> = {
  note: {
    title: "Note",
    icon: OCTICON(
      "M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.5 7.75A.75.75 0 0 1 7.25 7h1a.75.75 0 0 1 .75.75v2.75h.25a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1 0-1.5h.25v-2h-.25a.75.75 0 0 1-.75-.75ZM8 6a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z",
    ),
  },
  tip: {
    title: "Tip",
    icon: OCTICON(
      "M8 1.5c-2.363 0-4 1.69-4 3.75 0 .984.424 1.625.984 2.304l.214.253c.223.264.47.556.673.848.284.411.537.896.621 1.49a.75.75 0 0 1-1.484.211c-.04-.282-.163-.547-.37-.847a8.456 8.456 0 0 0-.542-.68c-.084-.1-.173-.205-.268-.32C3.201 7.75 2.5 6.766 2.5 5.25 2.5 2.31 4.863 0 8 0s5.5 2.31 5.5 5.25c0 1.516-.701 2.5-1.328 3.259-.095.115-.184.22-.268.319-.207.245-.383.453-.541.681-.208.3-.33.565-.37.847a.751.751 0 0 1-1.485-.212c.084-.593.337-1.078.621-1.489.203-.292.45-.584.673-.848.075-.088.147-.173.213-.253.561-.679.985-1.32.985-2.304 0-2.06-1.637-3.75-4-3.75ZM5.75 12h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1 0-1.5ZM6 15.25a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 0 1.5h-2.5a.75.75 0 0 1-.75-.75Z",
    ),
  },
  important: {
    title: "Important",
    icon: OCTICON(
      "M0 1.75C0 .784.784 0 1.75 0h12.5C15.216 0 16 .784 16 1.75v9.5A1.75 1.75 0 0 1 14.25 13H8.06l-2.573 2.573A1.458 1.458 0 0 1 3 14.543V13H1.75A1.75 1.75 0 0 1 0 11.25Zm1.75-.25a.25.25 0 0 0-.25.25v9.5c0 .138.112.25.25.25h2a.75.75 0 0 1 .75.75v2.19l2.72-2.72a.749.749 0 0 1 .53-.22h6.5a.25.25 0 0 0 .25-.25v-9.5a.25.25 0 0 0-.25-.25Zm7 2.25v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 9a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z",
    ),
  },
  warning: {
    title: "Warning",
    icon: OCTICON(
      "M6.457 1.047c.659-1.234 2.427-1.234 3.086 0l6.082 11.378A1.75 1.75 0 0 1 14.082 15H1.918a1.75 1.75 0 0 1-1.543-2.575Zm1.763.707a.25.25 0 0 0-.44 0L1.698 13.132a.25.25 0 0 0 .22.368h12.164a.25.25 0 0 0 .22-.368Zm.53 3.996v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 11a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z",
    ),
  },
  caution: {
    title: "Caution",
    icon: OCTICON(
      "M4.47.22A.749.749 0 0 1 5 0h6c.199 0 .389.079.53.22l4.25 4.25c.141.14.22.331.22.53v6a.749.749 0 0 1-.22.53l-4.25 4.25A.749.749 0 0 1 11 16H5a.749.749 0 0 1-.53-.22L.22 11.53A.749.749 0 0 1 0 11V5c0-.199.079-.389.22-.53Zm.84 1.28L1.5 5.31v5.38l3.81 3.81h5.38l3.81-3.81V5.31L10.69 1.5ZM8 4a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 8 4Zm0 8a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z",
    ),
  },
};

function renderAlerts(html: string): string {
  const opener = /<blockquote>\n<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\n|(?=<\/p>))/gi;
  let out = "";
  let pos = 0;
  let m: RegExpExecArray | null;
  while ((m = opener.exec(html))) {
    // Find the </blockquote> that closes this one, skipping nested blockquotes.
    const tag = /<(\/?)blockquote>/g;
    tag.lastIndex = m.index + "<blockquote>".length;
    let depth = 1;
    let end = -1;
    for (let t; (t = tag.exec(html)); ) {
      depth += t[1] ? -1 : 1;
      if (depth === 0) {
        end = t.index;
        break;
      }
    }
    if (end < 0) continue;

    const alert = ALERTS[m[1].toLowerCase()];
    // The marker line is gone; drop the paragraph too if the marker was alone in it.
    let body = ("<p>" + html.slice(m.index + m[0].length, end)).replace(/^<p><\/p>\n?/, "");
    // Whose box it is (see NOTE_BY) goes behind its title.
    const by = markSays(body.match(NOTE_BY)?.[1] ?? "", "by");
    if (by !== undefined) body = body.replace(new RegExp(`\\n?${NOTE_BY.source}`), "");
    out += html.slice(pos, m.index);
    out +=
      `<div class="alert alert-${m[1].toLowerCase()}"${by ? ` data-by="${escapeHtml(by)}"` : ""}>` +
      `<p class="alert-title"${by ? ` data-by="${escapeHtml(by)}"` : ""}>${alert.icon}${alert.title}</p>\n${body}</div>`;
    pos = end + "</blockquote>".length;
    opener.lastIndex = pos;
  }
  return out + html.slice(pos);
}

/** Replace :shortcode: with its emoji; unknown names (and things like 10:30:45) are left alone. */
const SHORTCODE = /:([a-z0-9_+-]+):/g;
const replaceShortcodes = (text: string) =>
  text.replace(SHORTCODE, (m, name) => EMOJIS[name] ?? m);

/** Emojify rendered HTML, touching only visible text: never code, math, scripts or tag attributes. */
function emojify(html: string): string {
  const skip =
    /(<(pre|code|script|style)\b[\s\S]*?<\/\2>|<span class="math[^>]*>[\s\S]*?<\/span>|<[^>]+>)|:([a-z0-9_+-]+):/g;
  return html.replace(skip, (m, protectedSegment, _tag, name) =>
    protectedSegment ? m : (EMOJIS[name] ?? m),
  );
}

/** Markdown source to the HTML of a page's body. */
function renderMarkdown(source: string, inner = false) {
  const { text: mathFree, stash } = protectMath(source);
  const { text, section } = extractFootnotes(mathFree);
  const html = Bun.markdown.html(text, MD_OPTIONS) + (section ? "\n" + section : "");
  const body = emojify(renderAlerts(changedTables(styledTables(indented(restoreMath(html, stash))))));
  return {
    body: inner ? body : wasShown(body),
    math: stash.length > 0,
    code: /<code class="language-(?!mermaid")/.test(html),
    mermaid: html.includes('<code class="language-mermaid"'),
  };
}

// A paragraph whose first line the book's PDF sets in: pdf2md writes the line
// <!-- pdf2md:indent --> right above it, and it is given class="indent" (see CSS).
function indented(html: string): string {
  return html.replace(/<!-- pdf2md:indent -->\s*<p>/g, '<p class="indent">');
}

// A table's style: how the table looks in the book's PDF, as pdf2md writes it on the lines
// right above the table (under its key), or as the reader changed it in the table dialog
// (by="…", and was="…": the style it replaced, which Undo puts back). It is CSS: `table` is
// the table itself, any other selector is of what is in it, and the page sets it for that
// table only (an id of its own, see scopeCss). To other programs it is a comment.
const STYLE_OPEN = "<!-- pdf2md:style";
const TABLE_STYLE_HTML = /<!-- pdf2md:style((?: [a-z]+="[^"]*")*)[ \t]*\r?\n([\s\S]*?)-->\s*<table\b/g;
let styledCount = 0;

function styledTables(html: string): string {
  return html.replace(TABLE_STYLE_HTML, (_m, attrs: string, css: string) => {
    const id = `t-style-${++styledCount}`;
    const scoped = scopeCss(css, "#" + id);
    const by = markSays(attrs, "by");
    return (scoped ? `<style>${scoped}</style>\n` : "") +
      `<table id="${id}" data-styled${by ? ` data-style-by="${escapeHtml(by)}"` : ""}`;
  });
}

/** Why a style can't be taken ("" if it can): what would break out of its comment or its table. */
function badCss(css: string): string {
  if (/-->|--|</.test(css)) return 'A style can\'t hold "<" or two hyphens in a row.';
  if (/@|\\|url\s*\(|expression\s*\(/i.test(css)) return "A style can't hold @, \\, url( or expression(.";
  return "";
}

/** A table's CSS for that table only: each selector put under `scope` (its id). */
function scopeCss(css: string, scope: string): string {
  if (badCss(css)) return "";
  const out: string[] = [];
  for (const rule of css.split("}")) {
    const at = rule.indexOf("{");
    if (at < 0) continue;
    const sels = rule.slice(0, at).split(",").map((x) => x.trim()).filter(Boolean);
    const body = rule.slice(at + 1).trim();
    if (!sels.length || !body) continue;
    out.push(sels.map((x) => (/^table\b/.test(x) ? scope + x.slice(5) : `${scope} ${x}`)).join(", ") + ` { ${body} }`);
  }
  return out.join("\n");
}

/** The style right above a table that begins at `start` in the file, if it has one. */
function styleAbove(src: string, start: number): (Span & { css: string; by: string; was?: string }) | null {
  const open = src.lastIndexOf(STYLE_OPEN, start);
  if (open < 0) return null;
  const close = src.indexOf("-->", open);
  if (close < 0 || close > start || src.slice(close + 3, start).trim()) return null;
  const m = src.slice(open, close).match(/^<!-- pdf2md:style((?: [a-z]+="[^"]*")*)[ \t]*\r?\n([\s\S]*)$/);
  if (!m) return null;
  return { start: open, end: start, css: m[2].replace(/\r\n/g, "\n"), by: markSays(m[1], "by"), was: markSays(m[1], "was") };
}

/** A style as the file writes it, whose it is and what it replaced said on its first line. */
function styleComment(css: string, by: string, was: string | undefined): string {
  const body = css.replace(/\r\n/g, "\n").trim();
  return STYLE_OPEN + (by ? ` by="${markAttr(by)}"` : "") + (was !== undefined ? ` was="${markAttr(was)}"` : "") +
    "\n" + (body ? body + "\n" : "") + "-->\n";
}

// A table changed as a whole (mdBun's mark on the line under it, see editTable) is told from
// the others: class="changed" (and "improved"), and whose change it is, for "Next change".
function changedTables(html: string): string {
  const MARK = /<\/table>\s*<!-- mdBun:(improved|corrected)((?: [a-z]+="[^"]*")*) -->/g;
  let out = "", from = 0;
  for (const m of html.matchAll(MARK)) {
    const open = html.lastIndexOf("<table", m.index);
    if (open < from) continue;
    const tag = html.slice(open, html.indexOf(">", open));
    const by = markSays(m[2], "by");
    const more = ` class="changed${m[1] === "improved" ? " improved" : ""}"` + (by ? ` data-by="${escapeHtml(by)}"` : "");
    out += html.slice(from, open) + tag + more;
    from = open + tag.length;
  }
  return out + html.slice(from);
}

// A fix says what stood there before it (what the original has, or what the conversion made
// of it): rendered, as the page is, so that the reader compares the two as they look and
// needn't read the Markdown and TeX. It is put into the fix's tag (data-was-html) for the page
// to show in a bubble over the fix.
// Its formulas are not the file's, so they have no data-i (the page can't correct them).
const FIX_TAG = /<span class="fix" data-was="([^"]*)"([^>]*)>/g;

function wasShown(html: string): string {
  return html.replace(FIX_TAG, (tag, was: string) => {
    if (!was) return tag;
    let shown = renderMarkdown(fromAttr(was), true).body.trim();
    const one = shown.match(/^<p>([\s\S]*)<\/p>$/);
    if (one && !one[1].includes("<p>")) shown = one[1];
    shown = shown.replace(/(<span class="math[^"]*") data-i="\d+"/g, "$1");
    return tag.slice(0, -1) + ` data-was-html="${escapeHtml(shown)}">`;
  });
}

// pdf2md lists there the equations of a book most worth comparing with the book.
const CHECKLIST = "check-equations.md";

// Re-read the file on every request so edits show up on refresh. One of mdBun's own documents
// (see HELP_URL) is only read: its page has no 📂, no ✏️ and no reloading.
async function renderFile(path: string, own = false) {
  const source = await textOf(path);
  const title =
    plainHeading(source.match(/^#\s+(.+)$/m)?.[1] ?? "") || basename(path, extname(path));
  const { body, math, code, mermaid } = renderMarkdown(source);
  // A file of a book says in its tab which book it is of: "Contents" is in every one of them.
  const book = await bookOf(dirname(path));
  // (a file that is no chapter of a book may name its type itself, in its first lines)
  const face = book.face || faceOf(source.slice(0, 512));
  const measure = book.face ? book.measure : measureOf(source.slice(0, 512), face);
  const indent = book.title ? book.indent : indentOf(source.slice(0, 512));
  const tab = tabOf(title, book);
  const checklist =
    basename(path) !== CHECKLIST && (await Bun.file(join(dirname(path), CHECKLIST)).exists());
  return page(tab, body, {
    math,
    code,
    mermaid,
    book: book.title,
    face,
    measure,
    indent,
    place: true,
    ...(own ? {} : {
      live: LIVE_RELOAD ? path : undefined,
      browse: dirUrl(dirname(path)),
      edit: {
        checklist,
        plain: await plainNote(path, source),
        empty: !source.trim(),
        // (a new note not saved yet: see newNote)
        fresh: newNotes.has(path) && !(await Bun.file(path).exists()),
      },
    }),
  });
}

// A book is a folder with a book.md, the whole book in one file, beside its chapters' files
// (pdf2md writes it so). Its first heading is the book's title.
const BOOK_FILE = "book.md";

/**
 * The book a folder holds: its title ("" if the folder is no book), and whom it is by in a
 * word, an author's last name or a course's school, if book.md opens with a line
 * `<!-- pdf2md:by Lucid -->`. Change that line, or add it, to change the name: pdf2md keeps it.
 * And the type its prose is set in, from a line `<!-- pdf2md:font times -->` among the first
 * (see FACES), and how wide its lines are (see measureOf).
 */
async function bookOf(
  dir: string,
): Promise<{ title: string; by: string; face: string; measure?: number; indent?: string }> {
  const path = join(dir, BOOK_FILE);
  const title = await headingOf(path);
  if (!title) return { title, by: "", face: "" };
  const top = await Bun.file(path).slice(0, 512).text();
  return {
    title,
    by: top.match(/^<!--\s*pdf2md:by\s+(.+?)\s*-->/)?.[1] ?? "",
    face: faceOf(top),
    measure: measureOf(top, faceOf(top)),
    indent: indentOf(top),
  };
}

/**
 * The type a book's prose is set in, by what pdf2md found the book's own text set in: a free
 * type like it, made with Greek letters (a reader of physics tells ν from v by them). The mark
 * names the book's type; FACES says which of mdBun's types stands for it.
 *
 *   times            Times and its kin                          → STIX Two Text
 *   computer-modern  TeX's Computer Modern (CMR, Latin Modern)  → CMU Serif
 *   scan, handwriting, serif: a book with no type of its own     → STIX Two Text
 *
 * A file of no book, or of a book without the mark, keeps the system's type, with only its
 * Greek letters from STIX Two Text (see CSS).
 */
const FACES: Record<string, string> = {
  times: "stix",
  "computer-modern": "cmu",
  scan: "stix",
  handwriting: "stix",
  serif: "stix",
};

/** The face of a mark `<!-- pdf2md:font NAME -->` in this text ("" without one). */
function faceOf(top: string): string {
  const name = top.match(/^<!--\s*pdf2md:font\s+([\w-]+)\s*-->/m)?.[1]?.toLowerCase() ?? "";
  return FACES[name] ?? (name ? "stix" : "");
}

/** The size of the prose in each of FACES, in pixels, as the CSS sets it. */
const FACE_SIZE: Record<string, number> = { stix: 22.5, cmu: 21.78 };

/**
 * How wide the lines of a page are, in pixels: as wide as the lines of the book's PDF, where
 * book.md tells it in a line `<!-- pdf2md:measure 31.48em -->` among the first. pdf2md
 * measures it in ems of the type the prose is set in here (`face`), as the width at which the
 * most of the PDF's prose lines break here where they break in the PDF. Undefined without it
 * (760px: see CSS), or for a page in the system's type, whose letters are of other widths.
 */
function measureOf(top: string, face: string): number | undefined {
  const em = Number(top.match(/^<!--\s*pdf2md:measure\s+(\d+(?:\.\d+)?)em\s*-->/m)?.[1]);
  const size = FACE_SIZE[face];
  return em > 0 && size ? Math.round(em * size * 100) / 100 : undefined;
}

/**
 * How far a paragraph marked as set in (see `indented`) has its first line set in: as far as
 * the book's paragraphs are in its PDF, where book.md tells it in a line
 * `<!-- pdf2md:indent 1.05em -->` among the first, in ems of the text's type. Undefined
 * without it (1.5em: see CSS).
 */
function indentOf(top: string): string | undefined {
  const em = top.match(/^<!--\s*pdf2md:indent\s+(\d+(?:\.\d+)?)em\s*-->/m)?.[1];
  return em ? `${em}em` : undefined;
}

/** The style of <html>: how wide the page's lines are and how far its paragraphs are set in. */
function htmlStyle(opts: { measure?: number; indent?: string }): string {
  const parts = [
    // (in rem, of 16px, as the type's size is: see CSS)
    opts.measure ? `--measure: ${Math.round((opts.measure / 16) * 1e4) / 1e4}rem` : "",
    opts.indent ? `--indent: ${opts.indent}` : "",
  ].filter(Boolean);
  return parts.length ? ` style="${parts.join("; ")}"` : "";
}

// The types of FACES, served from mdBun's own folder (fonts/, each with its licence) so a
// book looks the same without an internet connection and on a phone.
const FONTS_URL = "/__fonts/";
const FONTS_DIR = join(import.meta.dir, "fonts");

/**
 * The name of a tab: whom the book is by, the file's title in quotes, the book's title, as in
 * Lucid "Chapter 4 Lagrangian Mechanics" Advanced Theoretical Physics. A course's title is
 * written without the school it opens with: MIT "Readings" Relativistic Quantum Field Theory I.
 */
function tabOf(title: string, book: { title: string; by: string }): string {
  if (!book.title) return title;
  // (a school, in capitals, is left out wherever the title has it: "(UCSD Physics 130)")
  const school = book.by.length > 1 && book.by === book.by.toUpperCase();
  const esc = book.by.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rest = !book.by
    ? book.title
    : book.title.replace(new RegExp((school ? "(?<![\\p{L}\\p{N}])" : "^") + esc + "(?![\\p{L}\\p{N}])\\s*", "u"), "").trim();
  const chapter = title === book.title ? [] : [`"${title}"`];
  return [book.by, ...chapter, rest].filter(Boolean).join(" ");
}

// A book's tabs have an icon of their own: the first letters of its title on the book's own
// color, so tabs of different books are told apart even where there is no room for a title.
const BOOK_ICON_URL = "/__book.svg";
const bookIconUrl = (title: string) => `${BOOK_ICON_URL}?t=${encodeURIComponent(title)}`;

/** "Advanced Theoretical Physics" → "ATP"; a number at the end is kept ("… Theory II" → "…2"). */
function bookLetters(title: string): string {
  const SMALL = /^(a|an|and|at|for|from|in|of|on|or|the|to|with)$/i;
  const ROMAN: Record<string, string> = { I: "1", II: "2", III: "3", IV: "4", V: "5", VI: "6" };
  const words = title.split(/[^\p{L}\p{N}]+/u).filter((w) => w && !SMALL.test(w));
  const last = words.at(-1) ?? "";
  const number = /^\d$/.test(last) ? last : ROMAN[last];
  const letters = (number ? words.slice(0, -1) : words).map((w) => [...w][0].toUpperCase());
  return number ? letters.slice(0, 2).join("") + number : letters.slice(0, 3).join("");
}

function bookIcon(title: string): string {
  // FNV-1a over the title, its bits mixed (titles that begin alike get unlike colors), as a
  // place on the color wheel
  let h = 2166136261;
  for (const c of title) h = Math.imul(h ^ c.codePointAt(0)!, 16777619) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  const hue = ((h ^ (h >>> 16)) >>> 0) % 360;
  const letters = bookLetters(title);
  const size = letters.length > 2 ? 124 : letters.length > 1 ? 150 : 190;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <rect x="4" y="4" width="248" height="248" rx="44" fill="hsl(${hue} 65% 36%)"/>
  <text x="128" y="128" dy=".36em" text-anchor="middle" ${letters.length > 2 ? 'textLength="232" lengthAdjust="spacingAndGlyphs" ' : ""}font-family="'Noto Sans', 'DejaVu Sans', Arial, sans-serif" font-weight="700" font-size="${size}" fill="#fff">${escapeHtml(letters)}</text>
</svg>`;
}

const MD_FILE = /\.(md|markdown)$/i;
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }).compare;

/** A heading's words: a line break in it is a space, and its tags and link targets are left out. */
const plainHeading = (heading: string) =>
  replaceShortcodes(
    heading
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]+>/g, "")
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#36;/g, "$").replace(/&#96;/g, "`")
      .replace(/\s+/g, " ")
      .trim(),
  );

/** The first "# heading" near the top of a Markdown file, or "" if there isn't one. */
async function headingOf(path: string): Promise<string> {
  try {
    const top = await Bun.file(path).slice(0, 8192).text();
    return plainHeading(top.match(/^#\s+(.+)$/m)?.[1] ?? "");
  } catch {
    return "";
  }
}

/**
 * Is there a Markdown file in this folder or any folder below it? Looks one level at a time,
 * so a nearby file is found without walking the whole tree. Skips what search skips (hidden
 * folders, node_modules, symlinked folders). A huge tree is assumed to have some Markdown
 * rather than walked to the end.
 */
const MAX_FOLDERS_CHECKED = 2000;

async function hasMarkdown(dir: string): Promise<boolean> {
  let level = [dir];
  let checked = 0;
  while (level.length) {
    const next: string[] = [];
    for (const d of level) {
      if (++checked > MAX_FOLDERS_CHECKED) return true;
      let entries;
      try {
        entries = await readdir(d, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        if (e.name.startsWith(".")) continue;
        if (MD_FILE.test(e.name) && !e.isDirectory()) return true;
        if (e.isDirectory() && e.name !== "node_modules") next.push(join(d, e.name));
      }
    }
    level = next;
  }
  return false;
}

/**
 * The Markdown files directly inside a folder, and its subfolders that have Markdown somewhere
 * inside them, sorted so "chapter2" comes before "chapter10".
 */
async function listDir(dir: string) {
  const entries = (await readdir(dir, { withFileTypes: true }))
    .filter((e) => !e.name.startsWith("."))
    .sort((a, b) => byName(a.name, b.name));
  const folders: string[] = [];
  const files: string[] = [];
  const subfolders: string[] = [];
  for (const e of entries) {
    const full = join(dir, e.name);
    // Follow symlinks: stat says what they point at.
    const kind = e.isSymbolicLink() ? await kindOf(full) : e.isDirectory() ? "dir" : "file";
    if (kind === "dir") subfolders.push(e.name);
    else if (kind === "file" && MD_FILE.test(e.name)) files.push(e.name);
  }
  // (a folder made with New is listed while it is still empty, to put notes in)
  const keep = await Promise.all(subfolders.map((n) => madeFolders.has(join(dir, n)) || hasMarkdown(join(dir, n))));
  folders.push(...subfolders.filter((_, i) => keep[i]));
  const titles = await Promise.all(files.map((n) => headingOf(join(dir, n))));
  return { folders, files, titles };
}

/**
 * New, from a folder's listing (see NEW_HEAD): a note or a folder in it. A note is a new note
 * like one named to `md` (see newNote): the file is made when it is first saved. With no name
 * it is called by the time, as note-2026-12-21-1430.md. A folder is made at once, and is
 * listed while it is empty (madeFolders). Answers with the URL to go to.
 */
const madeFolders = new Set<string>();

async function makeNew(dir: string, kind: unknown, name: unknown): Promise<string> {
  if (kind !== "note" && kind !== "folder") throw new EditError("Make a note or a folder.");
  let given = typeof name === "string" ? name.trim() : "";
  if (!given && kind === "folder") throw new EditError("Give the folder a name.");
  if (/[\/\0]/.test(given) || given.startsWith(".")) {
    throw new EditError('A name can\'t hold "/" or begin with ".".');
  }
  if (kind === "folder") {
    const full = join(dir, given);
    if (Buffer.byteLength(given) > 255) throw new EditError("That name is too long.");
    if (await kindOf(full)) throw new EditError(`There is already something called ${given} here.`);
    try {
      await mkdir(full);
    } catch (err) {
      throw new EditError(`The folder couldn't be made: ${(err as Error).message}`);
    }
    madeFolders.add(full);
    announce(full);
    console.log(`Made ${full}`);
    return dirUrl(full);
  }
  // (only what is on disk: a new note left unsaved, as by Cancel, is nothing, and its name is
  // free to be given again)
  const taken = async (full: string) => !!(await kindOf(full));
  let full: string;
  if (given) {
    if (!MD_FILE.test(given)) given += ".md";
    if (Buffer.byteLength(given) > 255) throw new EditError("That name is too long.");
    full = join(dir, given);
    if (await taken(full)) throw new EditError(`There is already a file called ${given} here.`);
  } else {
    const t = new Date();
    const two = (n: number) => String(n).padStart(2, "0");
    const stem = `note-${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())}-${two(t.getHours())}${two(t.getMinutes())}`;
    full = join(dir, stem + ".md");
    for (let n = 2; await taken(full); n++) full = join(dir, `${stem}-${n}.md`);
  }
  newNotes.add(full);
  return urlPath(full);
}

/**
 * Delete (see mdDelete in BROWSE_HEAD): a Markdown file, or a folder with nothing at all in it, is moved
 * to the trash, as a file manager does (the freedesktop.org trash in $XDG_DATA_HOME/Trash,
 * ~/.local/share/Trash: the file in files/, where it was and when in info/, so that it can be
 * put back). A folder opened with `md` is not deleted here. Answers with the URL of the
 * folder to show next.
 */
async function emptyFolder(dir: string): Promise<boolean> {
  return !roots.has(dir) && (await readdir(dir).catch(() => ["?"])).length === 0;
}

/**
 * In mdBun's Android app (MDBUN_APP=android), what only the app can do is asked of it: in a
 * line of the server's output ("@mdbun:trash 7 [\"/storage/…/note.md\"]": what, a number, and
 * what about), which the app answers in a line of the server's input ("@mdbun:done 7 ok", or
 * what went wrong).
 *
 *  - trash: a file goes to Android's own trash, which file managers show. Android's trash
 *    takes no folders: an empty one is simply removed there.
 *  - editor: the file is shown in another app, the one picked in the app's menu (see openFromApp).
 *  - termux: Termux runs a command, the editor on the file.
 */
const IN_APP = process.env.MDBUN_APP === "android";
const appAnswers = new Map<number, (answer: string) => void>();
let appAsked = 0;
if (IN_APP) {
  (async () => {
    for await (const line of console) {
      const m = /^@mdbun:done (\d+) (.*)$/.exec(line);
      if (m) appAnswers.get(Number(m[1]))?.(m[2]);
    }
  })();
}

async function askApp(what: string, about: string[], wait = 60_000): Promise<string> {
  const id = ++appAsked;
  let late: ReturnType<typeof setTimeout>;
  const answer = await new Promise<string>((done) => {
    appAnswers.set(id, done);
    late = setTimeout(() => done("the app didn't answer"), wait);
    console.log(`@mdbun:${what} ${id} ${JSON.stringify(about)}`);
  });
  clearTimeout(late!);
  appAnswers.delete(id);
  return answer;
}

async function appTrash(full: string): Promise<void> {
  const answer = await askApp("trash", [full]);
  if (answer !== "ok") throw new Error(answer);
}

async function toTrash(full: string): Promise<void> {
  if (IN_APP) {
    if ((await kindOf(full)) === "dir") await rmdir(full);
    else await appTrash(full);
    return;
  }
  const trash = join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "Trash");
  await mkdir(join(trash, "files"), { recursive: true });
  await mkdir(join(trash, "info"), { recursive: true });
  const t = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  const date =
    `${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())}` +
    `T${two(t.getHours())}:${two(t.getMinutes())}:${two(t.getSeconds())}`;
  const ext = extname(full);
  const stem = basename(full, ext);
  // A name not yet in the trash, claimed by writing its info file first (wx: only if new).
  let name = basename(full);
  for (let n = 2; ; n++) {
    try {
      if (await kindOf(join(trash, "files", name))) throw Object.assign(new Error(), { code: "EEXIST" });
      await writeFile(join(trash, "info", name + ".trashinfo"),
        `[Trash Info]\nPath=${urlPath(full)}\nDeletionDate=${date}\n`, { flag: "wx" });
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      name = `${stem}.${n}${ext}`;
    }
  }
  const to = join(trash, "files", name);
  try {
    try {
      await rename(full, to);
    } catch (err) {
      // (on another drive than the trash, as the phone's shared storage is from Termux's home)
      if ((err as NodeJS.ErrnoException).code !== "EXDEV") throw err;
      await cp(full, to, { recursive: true, preserveTimestamps: true });
      await rm(full, { recursive: true });
    }
  } catch (err) {
    await rm(join(trash, "info", name + ".trashinfo"), { force: true });
    throw err;
  }
}

async function deleteToTrash(full: string): Promise<string> {
  const kind = await kindOf(full);
  if (kind === "file" && !MD_FILE.test(full)) throw new EditError("Only Markdown files are deleted here.");
  if (kind === "dir" && !(await emptyFolder(full))) {
    throw new EditError(roots.has(full)
      ? "A folder opened with md isn't deleted here."
      : "Only an empty folder is deleted here, and this one has something in it (perhaps a file that isn't Markdown, which isn't listed).");
  }
  if (!kind) throw new EditError("It isn't there any more.");
  try {
    await toTrash(full);
  } catch (err) {
    throw new EditError(`It couldn't be moved to the trash: ${(err as Error).message}`);
  }
  newNotes.delete(full);
  madeFolders.delete(full);
  announce(full);
  console.log(`Moved ${full} to the trash`);
  return dirUrl(dirname(full));
}

/** The folder above, if it can be served too. */
const parentOf = (dir: string) =>
  dirname(dir) !== dir && isServable(dirname(dir)) ? dirname(dir) : null;

// A folder is shown as a list of links to its Markdown files (with each file's title, if it
// has one) and to its subfolders that have Markdown somewhere inside them. Its URL ends in "/", so the links are
// just the names.
async function renderDir(dir: string) {
  const { folders, files, titles } = await listDir(dir);

  const link = (name: string, href: string, title = "") =>
    `<li><a href="${escapeHtml(href)}">${escapeHtml(name)}</a>` +
    (title && title !== name ? `<span class="doc-title">${escapeHtml(title)}</span>` : "") +
    `</li>`;
  const items = [
    ...(parentOf(dir) ? [link("../", "../")] : []),
    ...folders.map((n) => link(n + "/", encodeURIComponent(n) + "/")),
    ...files.map((n, i) => link(n, encodeURIComponent(n), titles[i])),
  ];
  if (folders.length + files.length === 0) {
    items.push(`<li class="empty">No Markdown files here.</li>`);
  }
  const name = basename(dir) || dir;
  return page(
    name,
    `<h1>📁 ${escapeHtml(name)}</h1>\n` +
      `<p class="dir-buttons"><button class="new-here" type="button" data-dir="${escapeHtml(dirUrl(dir))}" data-name="${escapeHtml(name)}" title="A new note or folder here">＋ New</button>` +
      // (only a folder with nothing at all in it: see deleteToTrash)
      ((await emptyFolder(dir)) ? `<button class="delete-here" type="button" title="Move this empty folder to the trash (you are asked first)">🗑 Delete</button>` : "") +
      `</p>\n` +
      `<ul class="listing">\n${items.join("\n")}\n</ul>`,
    { live: LIVE_RELOAD ? dir : undefined, dir: true, browse: dirUrl(dir), book: (await bookOf(dir)).title },
  );
}

// The browse dialog asks for a folder's contents as JSON: the same files and folders as the
// folder page.
async function browseJson(dir: string) {
  const { folders, files, titles } = await listDir(dir);
  const parent = parentOf(dir);
  return Response.json({
    name: basename(dir) || dir,
    path: dir,
    dir: dirUrl(dir),
    parent: parent && dirUrl(parent),
    folders: folders.map((n) => ({ name: n, href: dirUrl(join(dir, n)) })),
    files: files.map((n, i) => ({ name: n, href: urlPath(join(dir, n)), title: titles[i] })),
  });
}

// Search looks at the text a page shows, not its Markdown source, so link addresses and
// markup don't count as matches and the counts agree with what the page will highlight.
// Each file's text is kept until the file changes, so searching again is quick.
const MAX_SEARCH_FILES = 5000;
const textCache = new Map<string, { mtime: number; text: string; title: string }>();

const decodeEntities = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (m, e: string) => {
    const lower = e.toLowerCase();
    if (lower.startsWith("#x")) return String.fromCodePoint(parseInt(lower.slice(2), 16));
    if (lower.startsWith("#")) return String.fromCodePoint(Number(lower.slice(1)));
    return ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" } as Record<string, string>)[lower] ?? m;
  });

async function plainText(path: string) {
  const { mtimeMs } = await stat(path);
  const hit = textCache.get(path);
  if (hit && hit.mtime === mtimeMs) return hit;
  const source = await Bun.file(path).text();
  const html = renderMarkdown(source).body.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "");
  const entry = {
    mtime: mtimeMs,
    text: decodeEntities(html.replace(/<[^>]*>/g, "")),
    title: replaceShortcodes(source.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? ""),
  };
  textCache.set(path, entry);
  return entry;
}

/** Markdown files in a folder and all its subfolders: each folder's files before its subfolders. */
async function markdownFilesUnder(dir: string, out: string[] = []): Promise<string[]> {
  let entries;
  try {
    entries = (await readdir(dir, { withFileTypes: true }))
      .filter((e) => !e.name.startsWith(".") && e.name !== "node_modules")
      .sort((a, b) => byName(a.name, b.name));
  } catch {
    return out;
  }
  const subfolders: string[] = [];
  for (const e of entries) {
    if (out.length >= MAX_SEARCH_FILES) return out;
    const full = join(dir, e.name);
    // Symlinked folders are not followed: one pointing back up would never end.
    if (e.isDirectory()) subfolders.push(full);
    else if (MD_FILE.test(e.name) && (e.isFile() || (await kindOf(full)) === "file")) out.push(full);
  }
  for (const sub of subfolders) await markdownFilesUnder(sub, out);
  return out;
}

/** Whitespace in the query matches any run of whitespace, so line breaks don't hide a phrase. */
const searchPattern = (q: string) =>
  new RegExp(
    q.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"),
    "gi",
  );

async function searchJson(dir: string, q: string) {
  const files = await markdownFilesUnder(dir);
  const re = searchPattern(q);
  const results: { name: string; href: string; title: string; count: number }[] = [];
  for (let i = 0; i < files.length; i += 16) {
    const batch = await Promise.all(
      files.slice(i, i + 16).map(async (path) => {
        try {
          const { text, title } = await plainText(path);
          const count = text.match(re)?.length ?? 0;
          return count ? { name: relative(dir, path), href: urlPath(path), title, count } : null;
        } catch {
          return null;
        }
      }),
    );
    for (const r of batch) if (r) results.push(r);
  }
  return Response.json({ searched: files.length, limited: files.length >= MAX_SEARCH_FILES, results });
}

// One server shows any number of files, each in its own tab. A page's URL is the file's
// absolute path (http://localhost:3000/home/me/book/toc.md), so relative links between files
// just work. Only folders that were opened explicitly (the folder of the file given at startup,
// or the folder itself, plus any added later through /__open by the `md` script) and their
// subfolders can be served. A folder's URL ends in "/".
const roots = new Set<string>();
let lastOpened = "";

function open(path: string, kind: "file" | "dir") {
  roots.add(kind === "dir" ? path : dirname(path));
  lastOpened = urlPath(path) + (kind === "dir" && path !== "/" ? "/" : "");
  return lastOpened;
}

function urlPath(file: string) {
  return file.split(sep).map(encodeURIComponent).join("/");
}

/** A folder's URL, which ends in "/". */
const dirUrl = (dir: string) => (dir === "/" ? "/" : urlPath(dir) + "/");

const isServable = (full: string) =>
  [...roots].some((root) => full === root || full.startsWith(root === "/" ? "/" : root + sep));

/** Map a URL path to a file inside an opened folder, or null if it is outside all of them. */
function safePath(pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;
  const full = resolve("/", "." + decoded);
  return isServable(full) ? full : null;
}

// Editing: the changes the page's ✏️ tools ask for (see EDIT_HEAD), made in the Markdown
// file. What is written is what pdf2md keeps when it converts a book again:
//   an equation corrected where it stands (one that pdf2md built from the PDF's text: under
//     a mark of pdf2md's, or as a fix; see keepCorrection);
//   <span class="fix" data-was="as converted">as in the book</span>;
//   the same with data-to="improve", and an equation with <!-- mdBun:improved … --> behind
//     it, where the change is not to match the original but to improve on it;
//   whose change it is: data-by="Ann" in a fix and in a note, by="Ann" in the mark behind a
//     changed equation (<!-- mdBun:corrected … --> where it is to match the original), which
//     also keeps what the equation was, and <!-- mdBun:note by="Ann" --> in an alert box;
//   <details class="mine"> … </details> or > [!WARNING] after a block, between empty lines;
//   <sup>[✎](#mine-N)</sup> in a sentence, with id="mine-N" on its note.
// A change whose place in the file isn't certain is refused with a message for the reader.
class EditError extends Error {}

const NOT_IN_FILE =
  "This selection can't be found for sure in the file (the file may write something in it " +
  "differently than the page shows it, or have the same words elsewhere in another form). " +
  "Select a little more or less.";
const CHANGED = "The file has changed since this page was shown. Reload the page and try again.";

type Span = { start: number; end: number };

/** Where each formula is in the source; the nth is the page's data-i="n". */
function mathSpans(src: string): Span[] {
  const spans: Span[] = [];
  for (const m of src.matchAll(PROTECT)) {
    const math = mathOf(m.slice(1));
    if (math) spans.push({ start: m.index, end: m.index + math.length });
  }
  return spans;
}

const codeSpans = (src: string) =>
  [...src.matchAll(CODE_SPAN)].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
    fenced: m[1] !== undefined,
  }));

/**
 * The source with everything the page doesn't show as text blanked out (formulas, tags,
 * comments, link addresses, footnote definitions), each character replaced so that positions
 * stay the same. The page leaves the same things out when it counts. A formula is one
 * character of the page's text, FORMULA, and so it is here, where the formula begins.
 */
const FORMULA = "\x01";

function shownText(src: string): string {
  const blank = (m: string) => "\0".repeat(m.length);
  return src
    .replace(PROTECT, (m, ...groups) => (mathOf(groups) ? FORMULA + blank(m.slice(1)) : m))
    .replace(FOOTNOTE_DEF, blank)
    .replace(/<!--[\s\S]*?-->|<\/?[a-zA-Z][^<>]*>|!\[[^\]\n]*\]\([^)\n]*\)|\]\([^)\n]*\)/g, blank);
}

/** The place in the source the page means: a formula, or the selected words. */
function locate(src: string, where: any): Span {
  if (where?.math) {
    const span = mathSpans(src)[where.math.i];
    if (!span || shownMath(src, span).replace(/\r\n/g, "\n") !== where.math.was) {
      throw new EditError(CHANGED);
    }
    return span;
  }
  // The selection as the page has it: its words, FORMULA for each formula, and "\0" wherever
  // one piece of the page's text ends and the next begins. There the file has what makes the
  // difference: a tag, the marks of emphasis, of a link, of code or of a footnote, and behind
  // a formula the rest of it with its own marks.
  const picked = typeof where?.text === "string" ? where.text.replace(/^[\s\0]+|[\s\0]+$/g, "") : "";
  if (!picked) throw new EditError("Select something first.");
  if (picked.length > 5000) throw new EditError("That is too much to find in the file. Select less.");
  const GAP = String.raw`(?:\[\^[^\]\s]+\]|[\0*_~\[\x60])*`;
  const parts: string[] = [];
  for (const piece of picked.split(/(\s+|\0+|\x01)/)) {
    if (!piece) continue;
    const part = /^\s/.test(piece) ? "\\s+"
      : piece[0] === "\0" ? GAP
      : piece === FORMULA ? "\\x01"
      : piece.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (part === GAP && parts.at(-1) === GAP) continue;
    parts.push(part);
    if (piece === FORMULA) parts.push(GAP);
  }
  // (a formula that ends the selection ends it: what stands behind it is not looked at)
  if (parts.at(-1) === GAP) parts.pop();
  const shown = shownText(src);
  const found = [...shown.matchAll(new RegExp(parts.join(""), "g"))];
  const m = found.length === where.count ? found[where.nth] : undefined;
  if (!m) throw new EditError(NOT_IN_FILE);
  let start = m.index;
  let end = m.index + m[0].length;
  // A formula at either end is taken whole, with its marks.
  const formulas = mathSpans(src);
  const first = shown[start] === FORMULA && formulas.find((f) => f.start === start);
  if (first) start = formulaUnit(src, first).start;
  const last = shown[end - 1] === FORMULA && formulas.find((f) => f.start === end - 1);
  if (last) end = formulaUnit(src, last).end;
  return { start, end };
}

/**
 * A formula in a sentence with the marks that belong to it: pdf2md's of the picture it was
 * read from (behind it; in a book of the older form in front of it) and ours of an
 * improvement. key: the picture's mark, if it has one.
 */
const EQ_KEY_BEFORE = /<!-- pdf2md:eq [0-9a-f]+ -->$/;

function formulaUnit(src: string, span: Span): Span & { key?: string } {
  if (mathMarks(src.slice(span.start, span.end)).display) return span;
  const behind = src.slice(span.end, span.end + 60).match(EQ_KEY)?.[0];
  const front = behind ? undefined : src.slice(Math.max(0, span.start - 60), span.start).match(EQ_KEY_BEFORE)?.[0];
  return {
    start: span.start - (front?.length ?? 0),
    end: changeMark(src, span.end)?.end ?? span.end + (behind?.length ?? 0),
    key: behind ?? front,
  };
}

// 1: the converted text, 2: what else the tag has (data-to="improve", data-by="Ann"), 3: the
// words now.
const FIX_SPAN = /<span class="fix" data-was="([^"]*)"([^>]*)>([\s\S]*?)<\/span>/g;
const TO_IMPROVE = ' data-to="improve"';

/**
 * A fix as written in the file. was: the converted text as the attribute has it; rest: what
 * else the tag had before; to: "match" or "improve" as the page chose (neither: as it was);
 * by: whose change it is (not given: as it was).
 */
function fixSpan(was: string, rest: string, now: string, to: unknown, style?: string, by?: string): string {
  return `<span class="fix" data-was="${was}"${fixRest(rest, to, style, by)}>${now}</span>`;
}

/**
 * What the tag of a fix has behind data-was. style: the CSS the reader gave the tag ("" for
 * none; not given: as it was). Whatever else the tag has, written into the file by hand, stays.
 */
const STYLE_ATTR = /\s+style="([^"]*)"/;
const BY_ATTR = /\s+data-by="([^"]*)"/;

function fixRest(rest: string, to: unknown, style?: string, by?: string): string {
  const improve = to === "improve" || (to !== "match" && rest.includes(TO_IMPROVE));
  const who = by === undefined ? rest.match(BY_ATTR)?.[1] : toAttr(by);
  let others = rest.replace(/\s+data-to="[^"]*"/g, "").replace(new RegExp(BY_ATTR, "g"), "");
  if (style !== undefined) {
    others = others.replace(new RegExp(STYLE_ATTR, "g"), "") + (style ? ` style="${toAttr(style)}"` : "");
  }
  return (improve ? TO_IMPROVE : "") + (who ? ` data-by="${who}"` : "") + others;
}

/** The style as the dialog's field has it: CSS, on one line (also taken as style="…", as the tag has it). */
function styleOf(given: unknown): string | undefined {
  if (typeof given !== "string") return undefined;
  const css = given.replace(/\s+/g, " ").trim();
  return (css.match(/^style\s*=\s*(["'])(.*)\1$/i)?.[2] ?? css).trim();
}
// The marks of a formula are kept by their numbers ("&#36;" for "$", "&#96;" for "`"): a
// program that reads the Markdown would else take the converted formula inside the tag
// for one of the page's. pdf2md writes and reads them the same way.
const toAttr = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/\$/g, "&#36;").replace(/`/g, "&#96;");
const fromAttr = (s: string) =>
  s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/**
 * me: whose change it is. edit.undo: the equation is to be what it was before it was changed,
 * as the file keeps it (see changesIn).
 */
function editMath(src: string, edit: any, book: boolean, me: string, plain = false): string {
  const { start, end } = locate(src, { math: edit.where?.math ?? {} });
  const written = src.slice(start, end);
  const { tex, indent: setBy } = texAt(src, { start, end });
  // One in a quote is changed as the page has it, without the ">" its lines begin with,
  // and written back behind them.
  const quote = setBy.includes(">") ? setBy : "";
  const old = quote ? atMargin(written, quote) : written;
  const indent = quote ? "" : setBy;
  const { display, open, close } = mathMarks(old);
  const inner = old.slice(open, old.length - close);
  // keep the delimiters and the line breaks inside them as they were
  const lead = inner.match(/^\s*/)![0];
  const trail = inner.trim() ? inner.match(/\s*$/)![0] : "";
  const had = plain ? null : changesIn(src)({ start, end });
  if (edit.undo && had?.was === undefined) {
    throw new EditError("The file doesn't keep what this equation was before it was changed.");
  }
  // (what it was, as the mark keeps it: one read from a picture without its number)
  const own = (t: string) => (display ? asKept(src, { start, end }, t) : t);
  const now = edit.undo
    ? (had!.was! + (own(tex) === tex ? "" : numberOf(tex))).split("\n").join("\n" + indent)
    : String(edit.now ?? "").trim();
  if (!now) throw new EditError("The equation can't be empty.");
  // What it is for: as the page chose, or as it was. Put back as it was, it is no change.
  const before = had?.was ?? own(tex);
  const changed = !sameTex(own(atMargin(now, indent)), before);
  const to: Change["to"] =
    edit.undo ? "match" : edit.to === "improve" || edit.to === "match" ? edit.to : had?.to ?? "match";
  if (sameTex(atMargin(now, indent), tex) && to === (had?.to ?? "match")) return src;
  // (the check below would take these for a formula in "$", which they would no longer be
  // on GitHub)
  if (old.startsWith("$`") && now.includes("`")) {
    throw new EditError("This can't be saved as one formula: it must not contain a backtick (`).");
  }
  if (old.startsWith("```") && /^```/m.test(now)) {
    throw new EditError("This can't be saved as one equation: no line of it may start with ```.");
  }
  const shown = old.slice(0, open) + lead + now + trail + old.slice(old.length - close);
  const next = quote ? inQuote(shown, quote) : shown;
  const out = src.slice(0, start) + next + src.slice(end);
  // It must still be one formula, the same one of the file.
  const after = mathSpans(out);
  const same = after[edit.where.math.i];
  if (after.length !== mathSpans(src).length || !same || out.slice(same.start, same.end) !== next) {
    throw new EditError(
      !old.startsWith("$$") && !old.startsWith("$`") && display
        ? "This can't be saved as one equation."
        : old.startsWith("$`")
          ? "This can't be saved as one formula."
          : display
            ? "This can't be saved as one equation: it must not contain $$."
            : "This can't be saved as one formula: it must stay on one line, without a $ that isn't written \\$.",
    );
  }
  // A note of your own gets the equation as written, and nothing more.
  if (plain) return out;
  const change: Change | null = changed || to === "improve" ? { to, by: me, was: changed ? before : undefined } : null;
  const marked = markChange(out, same, change);
  const kept = book ? keepCorrection(marked, same, written, me) : marked;
  const lean = leanMark(kept, mathSpans(kept)[edit.where.math.i]);
  return keyedInFix(lean, mathSpans(lean)[edit.where.math.i]);
}

/**
 * The mark of the formula at `span` without what the formula was, where the file keeps that
 * besides: in pdf2md's mark above it, or in the fix it stands in.
 */
function leanMark(src: string, span: Span | undefined): string {
  const mark = span && changeMark(src, span.end);
  if (!span || !mark || mark.was === undefined) return src;
  const bare = changesIn(src.slice(0, mark.start) + src.slice(mark.end))(span);
  if (bare?.was === undefined || !sameTex(bare.was, mark.was)) return src;
  return markChange(src, span, { to: mark.to, by: mark.by });
}

// A book converted by pdf2md is converted again whenever pdf2md gets better, and a corrected
// formula is kept then only if pdf2md can tell it was corrected. One read from a picture it
// knows by the picture (<!-- pdf2md:eq KEY -->): that one is corrected where it stands. One
// built from the PDF's text has nothing of the kind, so the correction is written the way
// pdf2md keeps it:
//   a displayed equation (a block fenced with ```math, or between lines of "$$") under a
//     mark that holds its LaTeX as converted,
//     <!-- pdf2md:fix AS CONVERTED -->, an empty line, the corrected block
//     (pdf2md corrects every equation of the chapter that is converted to that LaTeX again);
//   a formula in a sentence as a fix, <span class="fix" data-was="AS CONVERTED">…</span>,
//     with as many of the words before it as it takes to be the first such text of its line
//     (pdf2md puts a fix back at the first place its converted text stands in the paragraph).
// Corrected back to what was converted, either is as it was again, without mark or fix.
const FIX_MARK = "<!-- pdf2md:fix ";
// (a comment can't hold two hyphens in a row; "$" and "`" would read as a formula's)
const toMark = (s: string) => s.replace(/--/g, "-&#45;").replace(/\$/g, "&#36;").replace(/`/g, "&#96;");
const PLAIN_WORD = /^[\p{L}\p{N}.,;:!?'’"“”()=+\-–—]+$/u;

/** Is the folder a book that pdf2md wrote? */
async function convertedBook(dir: string): Promise<boolean> {
  const names = new Set(await readdir(dir).catch(() => [] as string[]));
  if (!names.has(BOOK_FILE)) return false;
  if (["book.pdf", ".pdf2md-written", ".pdf2md-course"].some((n) => names.has(n))) return true;
  return (await Bun.file(join(dir, BOOK_FILE)).slice(0, 512).text().catch(() => "")).includes("<!-- pdf2md:");
}

/** The corrected formula at `span` (`old`: as it was), written so that pdf2md keeps it. me: whose correction it is. */
function keepCorrection(src: string, span: Span, old: string, me: string): string {
  const math = src.slice(span.start, span.end);
  // a note of the reader's own is kept whole, with what it holds
  if (noteSpans(src, "mine").some((n) => n.start < span.start && span.end <= n.end)) return src;
  const line = src.lastIndexOf("\n", span.start - 1) + 1;

  if (mathMarks(math).display) {
    // A block as pdf2md writes one: fenced, or (in a book written in the standard form)
    // between two lines of "$$". Each stands on lines of its own.
    const indent = src.slice(line, span.start);
    const block = (m: string) => m.startsWith("```") || /^\$\$\n[\s\S]*\n[ \t]*\$\$$/.test(m);
    if (!block(math) || !block(old) || /\S/.test(indent) || !/^[ \t]*(?:\n|$)/.test(src.slice(span.end))) return src;
    const above = src.slice(0, line);
    if (/<!-- pdf2md:eq [0-9a-f]+ -->[ \t]*\n(?:[ \t]*\n)?$/.test(above)) return src;
    // what stands between the fences, as at the margin (in a list item all of it is set in)
    const body = (m: string) => atMargin(m.slice(m.indexOf("\n") + 1, m.lastIndexOf("\n")), indent);
    // (the mark right above the block: nothing but an empty line between its end and the fence)
    const fix = fixAbove(src, span);
    if (fix) return body(math) === fix.was ? src.slice(0, fix.markLine) + src.slice(line) : src;
    const was = body(old);
    if (was === body(math)) return src;
    return above + indent + FIX_MARK + toMark(was).split("\n").join("\n" + indent) + " -->\n\n" + src.slice(line);
  }

  if (math === old) return src;
  if (EQ_KEY.test(src.slice(span.end)) || /<!-- pdf2md:eq [0-9a-f]+ -->$/.test(src.slice(0, span.start))) return src;
  // (a quote, an alert box: the reader's own too)
  if (QUOTE_LINE.test(src.slice(line, span.start))) return src;
  // In a fix already: that keeps it. Undone, if its words are the converted ones again.
  for (const m of src.matchAll(FIX_SPAN)) {
    const end = m.index + m[0].length;
    if (m.index < span.start && span.end < end) {
      return m[3] === fromAttr(m[1]) ? src.slice(0, m.index) + m[3] + src.slice(end) : src;
    }
  }
  // The fix: the formula with our mark behind it, and the words around it that make its
  // converted text the first of its kind in the line as converted.
  let start = span.start;
  let end = changeMark(src, span.end)?.end ?? span.end;
  const after = end;
  const lineEnd = (src.indexOf("\n", end) + 1 || src.length + 1) - 1;
  const first = line + src.slice(line, span.start).match(/^[ \t]*(?:(?:[-+*>|]|\d+[.)]|#{1,6})[ \t]+)*/)![0].length;
  const converted = (src.slice(line, span.start) + "\0" + old + src.slice(after, lineEnd))
    .replace(FIX_SPAN, (_, was: string) => fromAttr(was));
  const here = converted.indexOf("\0");
  const text = converted.replace("\0", "");
  const was = () => src.slice(start, span.start) + old + src.slice(after, end);
  const isFirst = () => text.indexOf(was()) === here - (span.start - start);
  for (let n = 0; n < 12 && !isFirst(); n++) {
    const word = src.slice(first, start).match(/(\S+)\s*$/);
    if (!word || !PLAIN_WORD.test(word[1])) break;
    start -= word[0].length;
  }
  for (let n = 0; n < 12 && !isFirst(); n++) {
    const word = src.slice(end, lineEnd).match(/^\s*(\S+)/);
    if (!word || !PLAIN_WORD.test(word[1])) break;
    end += word[0].length;
  }
  return src.slice(0, start) + fixSpan(toAttr(was()), "", src.slice(start, end), "match", undefined, me) + src.slice(end);
}

/** The formula at `span` with this mark behind it (see changeMark), or with none. */
function markChange(src: string, span: Span, change: Change | null): string {
  const mark = changeMark(src, span.end);
  if (mark) {
    if (!change) return src.slice(0, mark.start) + src.slice(mark.end);
    // (the mark where the old one was: on its own line under a displayed formula)
    const lead = src.slice(mark.start, mark.end).match(/^[ \t]*\r?\n[ \t>]*/)?.[0] ?? "";
    return src.slice(0, mark.start) + lead + markOf(change) + src.slice(mark.end);
  }
  if (!change) return src;
  const at = span.end + (src.slice(span.end, span.end + 60).match(EQ_KEY)?.[0].length ?? 0);
  // A displayed formula that ends its line has the mark on a line of its own, set in like
  // the formula's last line (in a list item, in a quote).
  if (mathMarks(src.slice(span.start, span.end)).display && /^[ \t]*(?:\r?\n|$)/.test(src.slice(at, at + 200))) {
    const line = src.lastIndexOf("\n", span.end - 1) + 1;
    const indent = src.slice(line, span.end).match(/^[ \t>]*/)![0];
    return src.slice(0, at) + "\n" + indent + markOf(change) + src.slice(at);
  }
  return src.slice(0, at) + markOf(change) + src.slice(at);
}

/** The fix the page clicked: the one of that number in the file, if it still keeps the same converted text. */
function fixOf(src: string, where: any): RegExpMatchArray {
  const m = [...src.matchAll(FIX_SPAN)][where?.fix];
  if (!m || fromAttr(m[1]) !== where?.was) throw new EditError(CHANGED);
  return m;
}

// A fix is of whatever was selected in one paragraph: words, with the formulas of the sentence
// and its formatting between them, as the file writes them. The dialog shows that Markdown
// under the tag the fix opens with, and what is typed there is written as it is typed:
// Markdown, formulas, HTML. Two things a fix can't hold: a displayed equation (it is corrected
// by clicking it), and a part of something that has to stay whole (a tag without its closing
// tag, half of a link).

/** Everything of `text` that is code, a formula or a comment blanked out: what is left are its words and its tags. */
const wordsAndTags = (text: string) =>
  text.replace(PROTECT, (m) => (m.startsWith("<span") || m === "\\$" ? m : "\0".repeat(m.length)));

const VOID_TAGS = new Set(["br", "hr", "img", "wbr", "input", "col", "area", "source", "track", "embed"]);

/** The tag that `text` opens without closing it, or closes without having opened it (none: undefined). */
function looseTag(text: string): string | undefined {
  const open: string[] = [];
  for (const m of wordsAndTags(text).matchAll(/<(\/?)([a-zA-Z][\w-]*)\b[^<>]*?(\/?)>/g)) {
    const name = m[2].toLowerCase();
    if (VOID_TAGS.has(name) || m[3]) continue;
    if (!m[1]) open.push(name);
    else if (open.pop() !== name) return m[0];
  }
  return open.length ? `<${open.at(-1)}>` : undefined;
}

/** The fix to change (clicked, or all of its words selected), or the place in the file to make one of. */
function fixTarget(src: string, where: any): { old?: RegExpMatchArray; start: number; end: number } {
  if (where?.math) throw new EditError("Click an equation to correct it.");
  if (typeof where?.fix === "number") {
    const old = fixOf(src, where);
    return { old, start: old.index!, end: old.index! + old[0].length };
  }
  const { start, end } = locate(src, where);
  const was = src.slice(start, end);
  if (/\n[ \t]*\r?\n/.test(was)) throw new EditError("A fix has to stay inside one paragraph.");
  for (const m of src.matchAll(PROTECT)) {
    if (m.index >= end) break;
    if (m.index + m[0].length <= start) continue;
    const math = mathOf(m.slice(1));
    if (math && mathMarks(math).display) {
      throw new EditError("A displayed equation can't be part of a fix. Click it to correct it.");
    }
    if (!math && /^(?:`|~~~)/.test(m[0])) throw new EditError("Words inside code can't be marked as a fix.");
  }
  // An earlier fix: its words are changed, or it is undone if they are the converted ones again.
  for (const m of src.matchAll(FIX_SPAN)) {
    const spanEnd = m.index + m[0].length;
    if (end <= m.index || start >= spanEnd) continue;
    const textEnd = spanEnd - "</span>".length;
    if (start !== textEnd - m[3].length || end !== textEnd) {
      throw new EditError(
        "A part of this is a fix made earlier. Click that fix to change it, or select all of its words and no others.",
      );
    }
    return { old: m, start: m.index, end: spanEnd };
  }
  return wholeMarks(src, start, end);
}

/**
 * The place of a fix with the marks that belong to what it holds. The page can't say whether
 * a selection that begins with the first word of a link, of bold words or of a tag's words
 * begins before the mark that opens them or behind it. It is behind it if the selection
 * stays within those words; if it goes on beyond them, the marks are taken in at both ends,
 * so that what the fix holds is whole. What still begins or ends inside one is refused.
 */
function wholeMarks(src: string, start: number, end: number): Span {
  const text = wordsAndTags(src);
  for (let n = 0; n < 8; n++) {
    const was = text.slice(start, end);
    const before = text.slice(Math.max(0, start - 300), start);
    const after = text.slice(end, end + 300);
    const loose = looseTag(was);
    if (loose) {
      // (not the tags of another fix, which would be a fix inside a fix)
      const opening = loose.startsWith("</") && before.match(/<[a-zA-Z][^<>]*>$/)?.[0];
      const closing = !loose.startsWith("</") && after.match(/^<\/[a-zA-Z][^<>]*>/)?.[0];
      if (opening && !opening.startsWith('<span class="fix"')) start -= opening.length;
      else if (closing && looseTag(was + closing) === undefined) end += closing.length;
      else {
        throw new EditError(`The selection begins or ends inside what ${loose} holds. Select all of that, or none of it.`);
      }
      continue;
    }
    // a link: [its words](its address)
    let moved = false;
    for (const m of text.matchAll(/\[([^\]\n]*)\]\([^)\n]*\)/g)) {
      const textStart = m.index + 1;
      const textEnd = textStart + m[1].length;
      const linkEnd = m.index + m[0].length;
      if (start >= linkEnd || end <= m.index) continue;
      if ((start >= textStart && end <= textEnd) || (start <= m.index && end >= linkEnd)) continue;
      if (start === textStart && end > textEnd) start = m.index;
      else if (end === textEnd && start < m.index) end = linkEnd;
      else throw new EditError("The selection begins or ends inside a link. Select all of the link, or only words of it.");
      moved = true;
    }
    if (moved) continue;
    // emphasis: an odd number of its marks, and the one that pairs with it right outside
    // (a single * or _ may be just that, so only the double ones are held to be pairs)
    const marks = was.replace(/\\[*_~]/g, "");
    const odd = ["**", "~~", "*", "_"].find((mark) => {
      const rest = mark === "*" ? marks.split("**").join("") : marks;
      return (rest.split(mark).length - 1) % 2 === 1 && (mark.length > 1 || after.startsWith(mark) || before.endsWith(mark));
    });
    if (!odd) return { start, end };
    if (after.startsWith(odd)) end += odd.length;
    else if (before.endsWith(odd)) start -= odd.length;
    else {
      throw new EditError(`The selection begins or ends inside words set in ${odd} … ${odd}. Select all of them, or only words of them.`);
    }
  }
  throw new EditError(NOT_IN_FILE);
}

// A formula read from a picture is corrected per picture: pdf2md converts it corrected from
// then on, and with the mark of an improvement if it has one. So the converted text a fix
// keeps has such a formula as the fix has it. (pdf2md looks for the converted text in the
// paragraph it converts; with the formula as it was read, the fix would find no place.)
const keyedFormulas = (text: string) =>
  mathSpans(text).map((f) => formulaUnit(text, f)).filter((u) => u.key);

function rekey(was: string, now: string): string {
  const mine = keyedFormulas(now);
  if ((now.match(/<!-- pdf2md:eq [0-9a-f]+ -->/g) ?? []).length !== mine.length) {
    throw new EditError(
      "<!-- pdf2md:eq … --> says which picture a formula was read from. It has to stay right behind its formula, or go with it.",
    );
  }
  let out = was;
  for (const u of keyedFormulas(was).reverse()) {
    const same = mine.find((n) => n.key === u.key);
    if (same) out = out.slice(0, u.start) + now.slice(same.start, same.end) + out.slice(u.end);
  }
  return out;
}

/**
 * What the dialog of a fix shows: the Markdown to change, and the tag as the file has it or
 * will have it. by: whose fix it is so far; me: whose it will be (as the tag writes it).
 */
function peekFix(src: string, edit: any, me: string) {
  const { old, start, end } = fixTarget(src, edit.where);
  if (!old) {
    const now = src.slice(start, end).replace(/\r\n/g, "\n");
    return { old: false, now, was: now, attr: toAttr(now), rest: "", style: "", to: "match", by: "", me: toAttr(me) };
  }
  return {
    old: true,
    now: old[3].replace(/\r\n/g, "\n"),
    was: fromAttr(old[1]),
    attr: old[1],
    rest: fixRest(old[2], "match", "", ""),
    style: fromAttr(old[2].match(STYLE_ATTR)?.[1] ?? ""),
    to: old[2].includes(TO_IMPROVE) ? "improve" : "match",
    by: fromAttr(old[2].match(BY_ATTR)?.[1] ?? ""),
    me: toAttr(me),
  };
}

function editFix(src: string, edit: any, me: string): string {
  const { old, start, end } = fixTarget(src, edit.where);
  const had = old ? old[3] : src.slice(start, end);
  if (typeof edit.source === "string" && edit.source !== had.replace(/\r\n/g, "\n")) throw new EditError(CHANGED);
  const now = String(edit.now ?? "").trim().replace(/\n\s*\n/g, "\n");
  if (/<\/span>/i.test(now)) throw new EditError("A fix can't contain </span>.");
  const loose = looseTag(now);
  if (loose) throw new EditError(`${loose} is not closed in the fix, or is closed without being opened in it.`);
  const converted = old ? fromAttr(old[1]) : had;
  const original = rekey(converted, now);
  const rest = fixRest(old?.[2] ?? "", edit.to, styleOf(edit.style), me);
  // The converted words again, and no style: no fix (an earlier one is undone).
  const squash = (s: string) => s.replace(/\s+/g, " ");
  const plain = (old ? squash(now) === squash(original) : now === original) && !STYLE_ATTR.test(rest);
  const attr = old && original === converted ? old[1] : toAttr(original);
  const next = plain ? original : `<span class="fix" data-was="${attr}"${rest}>${now}</span>`;
  return src.slice(0, start) + next + src.slice(end);
}

// A table edited as a whole: its rows and cells, more or fewer of them, as the file writes a
// table (HTML, with Markdown between empty lines in each cell, as pdf2md writes one). Under it,
// on the line after </table>, the mark a changed equation has (see markOf): what the change is
// for, whose it is, and the table as it was before anyone changed it, which "Undo" puts back.
// pdf2md keeps a table so marked whole when it converts the book again.
type TableCell = { tag: "td" | "th"; attrs: string; text: string };
type TableRow = { attrs: string; cells: TableCell[] };
const TABLE_TAG = /<\/?table\b[^>]*>/gi;
const TABLE_MARK = /\r?\n<!-- mdBun:(improved|corrected)((?: [a-z]+="[^"]*")*) -->/y;

/** The innermost table of the file around `at` (where the selection begins). */
function tableAround(src: string, at: number): Span {
  const open: number[] = [];
  let best: Span | null = null;
  for (const m of src.matchAll(TABLE_TAG)) {
    if (m[0][1] !== "/") { open.push(m.index); continue; }
    const start = open.pop();
    if (start === undefined) continue;
    const end = m.index + m[0].length;
    if (start <= at && at < end && (!best || start > best.start)) best = { start, end };
  }
  if (!best) throw new EditError("Select some words in the table you want to edit.");
  const tag = src.slice(best.start, src.indexOf(">", best.start) + 1);
  if (/table-layout:\s*fixed/i.test(tag)) {
    throw new EditError("These are columns of the page, not a table. Select words inside a table.");
  }
  return best;
}

/** A table's rows and cells; null if it holds more than that (another table, text between rows). */
function tableRows(html: string): { open: string; colgroup: string; rows: TableRow[] } | null {
  const open = html.match(/^<table\b[^>]*>/i)?.[0];
  if (!open || /<table\b/i.test(html.slice(open.length))) return null;
  const colgroup = html.match(/<colgroup>[\s\S]*?<\/colgroup>/i)?.[0] ?? "";
  const rows: TableRow[] = [];
  const ROW = /<tr\b([^>]*)>([\s\S]*?)<\/tr>/gi;
  for (const r of html.matchAll(ROW)) {
    const cells: TableCell[] = [];
    for (const c of r[2].matchAll(/<(td|th)\b([^>]*)>([\s\S]*?)<\/\1>/gi)) {
      cells.push({ tag: c[1].toLowerCase() as "td" | "th", attrs: c[2], text: c[3].trim() });
    }
    if (r[2].replace(/<(td|th)\b[^>]*>[\s\S]*?<\/\1>/gi, "").trim()) return null;
    rows.push({ attrs: r[1], cells });
  }
  const rest = html.slice(open.length, -"</table>".length).replace(colgroup, "").replace(ROW, "");
  return rest.replace(/<\/?(thead|tbody)>/gi, "").trim() ? null : { open, colgroup, rows };
}

/** A row that is no row of cells: a table's title or the note at its foot (class="…"). */
const wholeRow = (r: TableRow) => /\bclass=/.test(r.attrs);

/** The table written again from its rows (the colgroup only while the columns are as many). */
function tableHtml(open: string, colgroup: string, rows: TableRow[]): string {
  const span = (c: TableCell) => Number(c.attrs.match(/colspan="(\d+)"/)?.[1] ?? 1);
  const width = Math.max(1, ...rows.filter((r) => !wholeRow(r)).map((r) => r.cells.reduce((n, c) => n + span(c), 0)));
  const cols = (colgroup.match(/<col\b/gi) ?? []).length;
  let out = open + "\n" + (colgroup && cols === width ? colgroup + "\n" : "");
  for (const row of rows) {
    out += `<tr${row.attrs}>\n`;
    for (const cell of row.cells) {
      const attrs = wholeRow(row) ? cell.attrs.replace(/colspan="\d+"/, `colspan="${width}"`) : cell.attrs;
      out += cell.text ? `<${cell.tag}${attrs}>\n\n${cell.text}\n\n</${cell.tag}>\n` : `<${cell.tag}${attrs}></${cell.tag}>\n`;
    }
    out += "</tr>\n";
  }
  return out + "</table>";
}

/** The table the selection is in, with its mark if it has one. */
function tableTarget(src: string, where: any) {
  const span = tableAround(src, locate(src, where).start);
  const html = src.slice(span.start, span.end);
  const parts = tableRows(html);
  if (!parts) throw new EditError("This table holds more than rows of cells; change it in your editor (Editor).");
  TABLE_MARK.lastIndex = span.end;
  const m = TABLE_MARK.exec(src);
  const mark: (Change & Span) | null = m
    ? { start: span.end, end: span.end + m[0].length, to: m[1] === "improved" ? "improve" : "match", by: markSays(m[2], "by"), was: markSays(m[2], "was") }
    : null;
  return { span, html, parts, mark, style: styleAbove(src, span.start) };
}

/** What the table dialog shows. */
function peekTable(src: string, edit: any) {
  const { html, parts, mark, style } = tableTarget(src, edit.where);
  return {
    source: html.replace(/\r\n/g, "\n"), rows: parts.rows, to: mark?.to ?? "match", by: mark?.by ?? "", undo: mark?.was !== undefined,
    style: style?.css ?? "", styleBy: style?.by ?? "", styleUndo: style?.was !== undefined,
  };
}

/** The rows a table dialog sends, as the file will write them; or why they can't be. */
function sentRows(edit: any): TableRow[] {
  if (!Array.isArray(edit.rows) || !edit.rows.length) throw new EditError("A table needs a row.");
  const BAD = /<\/?(table|tr|td|th)\b/i;
  return edit.rows.map((r: any) => {
    const attrs = String(r?.attrs ?? "");
    if (/[<>]/.test(attrs) || !Array.isArray(r?.cells)) throw new EditError("Unknown change.");
    return {
      attrs,
      cells: r.cells.map((c: any) => {
        const cattrs = String(c?.attrs ?? "");
        // (a line of its own in a cell is a line break of it, as pdf2md writes one)
        const text = String(c?.text ?? "").trim().replace(/[ \t]*\r?\n\s*/g, "<br>");
        if (/[<>]/.test(cattrs)) throw new EditError("Unknown change.");
        if (BAD.test(text)) throw new EditError("A cell can't hold the tags of a table.");
        const loose = looseTag(text);
        if (loose) throw new EditError(`${loose} is not closed in a cell, or is closed without being opened in it.`);
        return { tag: c?.tag === "th" ? "th" : "td", attrs: cattrs, text };
      }),
    };
  });
}

/** The table of the dialog as it will look: its rows as sent, with the style as sent. */
function previewTable(src: string, edit: any) {
  const { parts } = tableTarget(src, edit.where);
  const css = String(edit.style ?? "");
  const why = badCss(css);
  if (why) throw new EditError(why);
  const text = (css.trim() ? styleComment(css, "", undefined) : "") + tableHtml(parts.open, parts.colgroup, sentRows(edit));
  const { body, math } = renderMarkdown(text);
  return { html: body, math };
}

function editTable(src: string, edit: any, me: string): string {
  const { span, html, parts, mark, style } = tableTarget(src, edit.where);
  if (edit.source !== html.replace(/\r\n/g, "\n")) throw new EditError(CHANGED);
  if (edit.styleSource !== undefined && edit.styleSource !== (style?.css ?? "")) throw new EditError(CHANGED);
  const end = mark ? mark.end : span.end;
  // (the table as it was before anyone changed it)
  const original = mark?.was ?? html;
  // The style, which stands above the table: changed, put back, or as it was.
  let above = "";
  if (edit.styleUndo) {
    if (style?.was === undefined) throw new EditError("This table's earlier style isn't in the file: change it by hand.");
    above = styleComment(style.was, "", undefined);
  } else if (edit.style !== undefined && String(edit.style).replace(/\s+/g, " ").trim() !== (style?.css ?? "").replace(/\s+/g, " ").trim()) {
    const css = String(edit.style);
    const why = badCss(css);
    if (why) throw new EditError(why);
    // (back to the style it replaced: that one again, as the conversion wrote it)
    const was = style?.was ?? style?.css;
    above = was !== undefined && css.replace(/\s+/g, " ").trim() === was.replace(/\s+/g, " ").trim()
      ? styleComment(was, "", undefined)
      : styleComment(css, me, was);
  }
  const head = above ? src.slice(0, style ? style.start : span.start) + above : src.slice(0, span.start);
  if (edit.undo) {
    if (mark?.was === undefined) throw new EditError("This table's earlier form isn't in the file: change it by hand.");
    return head + mark.was + src.slice(end);
  }
  if (edit.rows === undefined) return head + src.slice(span.start);
  const now = tableHtml(parts.open, parts.colgroup, sentRows(edit));
  const squash = (s: string) => s.replace(/\s+/g, " ").trim();
  // As it was again: no change (an earlier one is undone).
  if (squash(now) === squash(original)) return head + original + src.slice(end);
  if (squash(now) === squash(html)) return head + src.slice(span.start);
  const to = edit.to === "improve" ? "improve" : "match";
  return head + now + "\n" + markOf({ to, by: me || undefined, was: original }) + src.slice(end);
}

/**
 * After a formula read from a picture was corrected by clicking it: the fix it stands in, if
 * any, keeps the converted text with the formula as it is now (see rekey).
 */
function keyedInFix(src: string, span: Span | undefined): string {
  if (!span || !formulaUnit(src, span).key) return src;
  for (const m of src.matchAll(FIX_SPAN)) {
    const end = m.index + m[0].length;
    if (m.index >= span.start || span.end > end) continue;
    const converted = fromAttr(m[1]);
    const original = rekey(converted, m[3]);
    if (original === converted) return src;
    const next = original === m[3] && !STYLE_ATTR.test(m[2]) ? original : fixSpan(toAttr(original), m[2], m[3], undefined);
    return src.slice(0, m.index) + next + src.slice(end);
  }
  return src;
}

/** The next free N for id="mine-N", looking at every Markdown file of the folder (book.md holds them all). */
async function nextMineId(file: string): Promise<number> {
  const dir = dirname(file);
  let max = 0;
  const names = (await readdir(dir)).filter((n) => MD_FILE.test(n));
  await Promise.all(
    names.map(async (n) => {
      try {
        const text = await Bun.file(join(dir, n)).text();
        for (const m of text.matchAll(/\bmine-(\d+)/g)) max = Math.max(max, Number(m[1]));
      } catch {}
    }),
  );
  return max + 1;
}

// Whose note it is: data-by="Ann" in the tag of a note, and in an alert box a last line of
// the quote, > <!-- mdBun:note by="Ann" -->. The page shows the name behind the title.
const NOTE_BY = /<!-- mdBun:note((?: [a-z]+="[^"]*")*) -->/;
const noteBy = (me: string) => `<!-- mdBun:note by="${markAttr(me)}" -->`;

/** A note of the reader's own or a warning as the file writes it; id: ` id="mine-3"`, or "". */
function noteText(kind: unknown, title: unknown, body: string, me: string, id: string): string {
  if (kind === "note") {
    const name = (String(title ?? "").trim() || "My note").replace(/\s+/g, " ").replace(/</g, "&lt;");
    return (
      `<details class="mine" data-by="${toAttr(me)}"${id}>\n<summary>${name.startsWith("✎") ? name : "✎ " + name}</summary>\n\n` +
      `${body}\n\n</details>`
    );
  }
  if (kind === "warning") {
    return "> [!WARNING]\n" + body.split(/\r?\n/).map((l) => (l.trim() ? "> " + l : ">")).join("\n") + "\n> " + noteBy(me);
  }
  throw new EditError("Unknown kind of note.");
}

async function editNote(src: string, edit: any, file: string, me: string): Promise<string> {
  const { start, end: found } = locate(src, edit.where);
  // (behind a formula's own marks: pdf2md's of its picture, and ours of a change)
  const end = !edit.where?.math || mathMarks(src.slice(start, found)).display
    ? found
    : changeMark(src, found)?.end ?? found + (src.slice(found).match(EQ_KEY)?.[0].length ?? 0);
  const body = String(edit.body ?? "").trim();
  if (!body) throw new EditError("Write something first.");
  const code = codeSpans(src);
  const displayMath = !!edit.where?.math && mathMarks(src.slice(start, found)).display;
  const marker = edit.kind === "note" && !!edit.marker && !displayMath;
  if (marker && code.some((c) => end > c.start && end <= c.end)) {
    throw new EditError("A marker can't be put inside code. Untick it, or select other words.");
  }

  let id = "";
  let mark = "";
  if (marker) {
    const n = await nextMineId(file);
    id = ` id="mine-${n}"`;
    mark = `<sup>[✎](#mine-${n})</sup>`;
  }
  const note = noteText(edit.kind, edit.title, body, me, id);

  // After the block the place is in: at the next empty line (or the end of the file). A place
  // inside a code block or a table means after the whole of it.
  let from = end;
  const fence = code.find((c) => c.fenced && c.start < from && from < c.end);
  if (fence) from = fence.end;
  const table = src.lastIndexOf("<table", from);
  if (table >= 0 && src.lastIndexOf("</table>", from) < table) {
    const close = src.indexOf("</table>", from);
    if (close >= 0) from = close + "</table>".length;
  }
  const gap = /\r?\n[ \t]*\r?\n/g;
  gap.lastIndex = from;
  const at = Math.max(end, gap.exec(src)?.index ?? src.trimEnd().length);
  const rest = src.slice(at);
  return src.slice(0, end) + mark + src.slice(end, at) + "\n\n" + note + (rest.trim() ? rest : "\n");
}

// Changing or deleting a note that is already in the file: one of your own
// (<details class="mine">) or an alert box (> [!WARNING] etc.; in a book converted by pdf2md
// those are all yours too, since pdf2md never writes one). The page says which it means by
// counting, the nth of count on the page, and the server only goes ahead if it finds as many
// in the file. Alerts in footnotes, lists or other quotes are on the page but not counted
// here, so a file with any of those has its alerts changed in the file itself.
const ONLY_IN_FILE = "This one can't be found for sure in the file. Change it in the file itself.";
const ALERT_LINE = /^( {0,3})> ?\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*$/i;
const QUOTE_LINE = /^ {0,3}>/;

function noteSpans(src: string, kind: unknown): Span[] {
  const code = codeSpans(src);
  const spans: Span[] = [];
  if (kind === "mine") {
    const inCode = (at: number) => code.some((c) => c.start <= at && at < c.end);
    // A note inside another is on the page too, so the search goes on inside each one.
    for (const m of src.matchAll(/<details class="mine"[^>]*>/g)) {
      if (inCode(m.index)) continue;
      const tag = /<(\/?)details\b[^>]*>/g;
      tag.lastIndex = m.index + m[0].length;
      let depth = 1;
      for (let t; (t = tag.exec(src)); ) {
        depth += t[1] ? -1 : 1;
        if (depth === 0) {
          spans.push({ start: m.index, end: t.index + t[0].length });
          break;
        }
      }
    }
  } else if (kind === "alert") {
    const inFence = (at: number) => code.some((c) => c.fenced && c.start <= at && at < c.end);
    const lines = src.split("\n");
    const starts: number[] = [];
    let at = 0;
    for (const line of lines) {
      starts.push(at);
      at += line.length + 1;
    }
    const text = (i: number) => lines[i].replace(/\r$/, "");
    for (let i = 0; i < lines.length; i++) {
      // the marker has to be the first line of its quote
      if (!ALERT_LINE.test(text(i)) || (i > 0 && QUOTE_LINE.test(lines[i - 1])) || inFence(starts[i])) continue;
      let j = i;
      while (j + 1 < lines.length && QUOTE_LINE.test(lines[j + 1])) j++;
      spans.push({ start: starts[i], end: starts[j] + text(j).length });
      i = j;
    }
  }
  return spans;
}

/** The note the page means, taken apart: head (kept as it is), title (notes only) and body. */
function findNote(src: string, where: any) {
  const n = where?.note ?? {};
  const spans = noteSpans(src, n.kind);
  const span = spans.length === n.count ? spans[n.i] : undefined;
  if (!span) throw new EditError(ONLY_IN_FILE);
  const was = src.slice(span.start, span.end).replace(/\r\n/g, "\n");
  if (n.kind === "mine") {
    const m = was.match(/^(<details[^>]*>)\s*<summary>([\s\S]*?)<\/summary>([\s\S]*)<\/details>$/);
    if (!m) throw new EditError(ONLY_IN_FILE);
    const title = m[2].trim().replace(/^✎\s*/, "");
    return { kind: "mine", spans, span, was, head: m[1], summary: m[2], title, body: m[3].trim(), indent: "" };
  }
  const lines = was.split("\n");
  // A line of the quote written without its ">" would be left behind.
  const next = src.slice(span.end).match(/^\r?\n([^\n]*)/)?.[1] ?? "";
  if (next.trim()) throw new EditError(ONLY_IN_FILE);
  const indent = lines[0].match(ALERT_LINE)![1];
  // (without the line that says whose it is: that is written again with the change)
  const body = lines.slice(1).map((l) => l.replace(/^ {0,3}> ?/, "")).filter((l) => !new RegExp(`^${NOTE_BY.source}$`).test(l.trim())).join("\n").trim();
  return { kind: "alert", spans, span, was, head: lines[0], summary: "", title: "", body, indent };
}

/** What the page shows in its dialog; "was" comes back with the change, to check nothing moved. */
function peekNote(src: string, edit: any) {
  const { was, title, body } = findNote(src, edit.where);
  return { was, title, body };
}

/** A note of the file (see findNote) with the words it is given now, as the file will write it. */
function noteChanged(note: ReturnType<typeof findNote>, edit: any, me: string): string {
  const body = String(edit.body ?? "").trim();
  if (!body) throw new EditError("Write something, or use Delete.");
  if (note.kind === "mine") {
    // An unchanged title stays as written in the file, whatever HTML it has.
    let summary = note.summary;
    if (!edit.sameTitle) {
      const title = (String(edit.title ?? "").trim() || "My note").replace(/\s+/g, " ").replace(/</g, "&lt;");
      summary = title.startsWith("✎") ? title : "✎ " + title;
    }
    // (whose it is now: right behind class="mine", where pdf2md looks for the tag's beginning)
    const head = note.head.replace(new RegExp(BY_ATTR, "g"), "").replace(/^<details class="mine"/, `$& data-by="${toAttr(me)}"`);
    return `${head}\n<summary>${summary}</summary>\n\n${body}\n\n</details>`;
  }
  const quote = note.indent + ">";
  return note.head + "\n" + body.split(/\r?\n/).map((l) => (l.trim() ? `${quote} ${l}` : quote)).join("\n") + `\n${quote} ${noteBy(me)}`;
}

function editOldNote(src: string, edit: any, me: string): string {
  const note = findNote(src, edit.where);
  const { span, spans } = note;
  if (note.was !== edit.where.note.was) throw new EditError(CHANGED);
  if (edit.remove) {
    // Its empty lines go with it, and so does the ✎ marker that led to it.
    const before = src.slice(0, span.start).replace(/(\r?\n[ \t]*)+$/, "");
    const after = src.slice(span.end).replace(/^([ \t]*\r?\n)+/, "");
    const out = before && after ? before + "\n\n" + after : before ? before + "\n" : after;
    const id = note.head.match(/\bid="(mine-\d+)"/)?.[1];
    return id ? out.replaceAll(`<sup>[✎](#${id})</sup>`, "") : out;
  }
  const next = noteChanged(note, edit, me);
  const out = src.slice(0, span.start) + next + src.slice(span.end);
  // It must still be one note, the same one of the file.
  const after = noteSpans(out, note.kind);
  const same = after[edit.where.note.i];
  if (after.length !== spans.length || !same || out.slice(same.start, same.end) !== next) {
    throw new EditError("This can't be saved as one note: it must not contain </details> or a note of its own.");
  }
  return out;
}

/**
 * A note as the page will show it, for its dialog to show under the words while they are
 * written: the Markdown that saving would write (a new note or warning, or the one of the
 * file that edit.where names, with these words), rendered as a page is. The note is rendered
 * by itself, so a link or a footnote that the file defines elsewhere is not known to it.
 */
function previewNote(src: string, edit: any, me: string) {
  if (!String(edit.body ?? "").trim()) return { html: "", math: false };
  const text = edit.where?.note
    ? noteChanged(findNote(src, edit.where), edit, me)
    : noteText(edit.kind, edit.title, String(edit.body).trim(), me, "");
  const { body, math } = renderMarkdown(text);
  // A note of the reader's own is shown open, and without the id it has for its ✎ marker
  // (the note on the page under the dialog has that id).
  const html = body.replace(/<details class="mine"([^>]*)>/, (_, rest: string) =>
    `<details class="mine"${rest.replace(/\s+id="[^"]*"/, "")} open>`);
  return { html, math };
}

// 🔬: the Markdown of the page's selection. Nothing is changed, so the selection may run over
// formatting and formulas: its first and its last few words are looked for with anything but
// letters and digits allowed between them (and what the file has there but the page doesn't:
// the number of a list item, the language of a code block, &amp; and the like, an emoji's
// :name:).
const WORD_GAP = String.raw`(?:[^\p{L}\p{N}]|(?<=^[ \t>]*)\d+[.)](?=[ \t])|(?<=^[ \t]*(?:\x60{3,}|~{3,}))[\w+-]+|&#?\w+;|:[a-z0-9_+-]+:)*`;

function findWords(text: string, group: any): Span {
  const words: string[] = Array.isArray(group?.words) ? group.words.slice(0, 20) : [];
  if (!words.length || !words.every((w) => typeof w === "string" && /^[\p{L}\p{N}]+$/u.test(w))) {
    throw new EditError("Select something first.");
  }
  const found = [...text.matchAll(new RegExp(words.join(WORD_GAP), "gmu"))];
  const m = found.length === group.count ? found[group.nth] : undefined;
  if (!m) {
    throw new EditError(
      "This selection can't be found for sure in the file. Select a little more or less, or start and end it on plain words.",
    );
  }
  return { start: m.index, end: m.index + m[0].length };
}

/** Where the selection is in the file, with the marks right around it. */
function sourceSpan(src: string, where: any): Span {
  where ??= {};
  const spans: Span[] = [];
  if (where.head) {
    // footnote marks and the [!WARNING] of a box aren't in the page's text either
    const text = shownText(src).replace(
      /\[\^[^\]\s]+\]|\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/gi,
      (m) => "\0".repeat(m.length),
    );
    spans.push(findWords(text, where.head), findWords(text, where.tail ?? where.head));
  }
  for (const math of [where.first, where.last]) if (math) spans.push(locate(src, { math }));
  if (!spans.length) throw new EditError("Select something first.");
  let start = Math.min(...spans.map((s) => s.start));
  let end = Math.max(...spans.map((s) => s.end));
  // The marks right around it are part of how it is written: ** _ ~~, the brackets and the
  // address of a link, and what starts its line (# - 1. > |).
  start -= src.slice(Math.max(0, start - 100), start).match(/[*_~[]*$/)![0].length;
  const line = src.lastIndexOf("\n", start - 1) + 1;
  if (/^[ \t]*(?:(?:[-+*>|]|\d+[.)]|#{1,6})[ \t]+)+$/.test(src.slice(line, start))) start = line;
  end += src.slice(end, end + 2000).match(/^[*_~]*(?:\]\([^)\n]*\))?[*_~]*(?:[ \t]*\|[ \t]*(?=\r?\n|$))?/)![0].length;
  return { start, end };
}

/** The paragraphs the selection is in, and where in them the selection is. */
function paragraphsAround(src: string, where: any): Span & { from: number; to: number } {
  const { start, end } = sourceSpan(src, where);
  // The paragraphs it is in: from the empty line before it to the one after, taking the
  // whole of a code block or an equation that has empty lines of its own.
  let from = start;
  let to = end;
  for (const s of [...codeSpans(src).filter((c) => c.fenced), ...mathSpans(src)]) {
    if (s.start < to && s.end > from) {
      from = Math.min(from, s.start);
      to = Math.max(to, s.end);
    }
  }
  from = src.slice(0, from).match(/^[\s\S]*\n[ \t]*\r?\n/)?.[0].length ?? 0;
  const gap = /\r?\n[ \t]*\r?\n/g;
  gap.lastIndex = to;
  to = Math.max(to, gap.exec(src)?.index ?? src.trimEnd().length);
  return { start, end, from, to };
}

/** The selection as written in the file, and the rest of its paragraphs before and after it. */
function peekSource(src: string, edit: any) {
  const { start, end, from, to } = paragraphsAround(src, edit.where);
  return { before: src.slice(from, start), picked: src.slice(start, end), after: src.slice(end, to) };
}

// A note of your own: a Markdown file that pdf2md didn't write, so that there is no original
// document it stands for. It is edited as Markdown and nothing else: what is written is what
// the file gets, with no tag or comment around it, no name, and nothing of matching or
// improving an original. pdf2md's files are told by its marks in them, or by the folder they
// are in: one pdf2md wrote (see convertedBook) or keeps its own files in (.pdf2md-kept and the
// like), since many a chapter of a book holds no mark of its own.
async function plainNote(file: string, src: string): Promise<boolean> {
  if (/<!--\s*pdf2md:/.test(src)) return false;
  // (nothing in it yet is nothing of pdf2md's, in a book's folder too)
  if (!src.trim()) return true;
  const dir = dirname(file);
  const names = await readdir(dir).catch(() => [] as string[]);
  return !names.some((n) => n.startsWith(".pdf2md")) && !(await convertedBook(dir));
}

const lf = (text: string) => text.replace(/\r\n/g, "\n");

/** "Edit text": the Markdown of the paragraphs the selection is in, to change. */
function peekPlain(src: string, edit: any) {
  const { from, to } = paragraphsAround(src, edit.where);
  return { text: lf(src.slice(from, to)) };
}

/** Those paragraphs as written in the dialog (all of them gone, if it is left empty). */
function editPlain(src: string, edit: any): string {
  const { from, to } = paragraphsAround(src, edit.where);
  if (typeof edit.source !== "string" || lf(src.slice(from, to)) !== edit.source) throw new EditError(CHANGED);
  const now = lf(String(edit.now ?? "")).replace(/^\s*\n|\s+$/g, "");
  if (now) return src.slice(0, from) + now + src.slice(to);
  // (and the empty lines after them, so that no gap is left twice as wide)
  const before = src.slice(0, from), after = src.slice(to).replace(/^\s+/, "");
  if (after) return before + after;
  return before.trim() ? before.replace(/\s+$/, "") + "\n" : "";
}

// The help of a note's dialog: examples of Markdown and of LaTeX, each as it is typed and as it
// looks, rendered as the page renders a note. A click on one puts it where the cursor is (see
// openHelp in EDIT_HEAD); block: it stands on lines of its own.
type HelpItem = { say: string; src: string; block?: boolean };
const FENCE3 = "\x60\x60\x60";
const HELP: Record<string, { title: string; items: HelpItem[] }> = {
  markdown: {
    title: "Markdown",
    items: [
      { say: "Headings: one # for the title, more for smaller ones", src: "# Title\n\n## Section\n\n### Subsection", block: true },
      { say: "Bold, italic, both", src: "**bold**, *italic*, ***both***" },
      { say: "Struck out", src: "~~struck out~~" },
      { say: "Code in a sentence", src: "Run \x60md notes.md\x60 to see it." },
      { say: "A link, and an address as it is", src: "[link text](https://example.com) or <https://example.com>" },
      { say: "Another note in the same folder", src: "[my other note](other.md)" },
      { say: "A picture in the same folder", src: "![what it shows](picture.png)" },
      { say: "A paragraph: an empty line between paragraphs", src: "First paragraph.\n\nSecond paragraph.", block: true },
      { say: "A new line in the same paragraph: \\ at the end of the line", src: "First line\\\nSecond line", block: true },
      { say: "A list; two spaces in for one under it", src: "- First\n- Second\n  - Under the second", block: true },
      { say: "A numbered list", src: "1. First\n2. Second\n3. Third", block: true },
      { say: "A list of things to do", src: "- [ ] To do\n- [x] Done", block: true },
      { say: "A table: the line of dashes ends its head; a colon on the right sets that column to the right", src: "| Name | Value |\n|------|------:|\n| a    |   1.5 |\n| b    |    20 |", block: true },
      { say: "A table with formulas in it", src: "| Quantity | Formula |\n|---|---|\n| Energy | $E = mc^2$ |\n| Momentum | $p = \\hbar k$ |", block: true },
      { say: "A quote", src: "> Quoted words.", block: true },
      { say: "A box: also [!TIP], [!IMPORTANT], [!WARNING], [!CAUTION]", src: "> [!NOTE]\n> Something to notice.", block: true },
      { say: "A footnote: its text goes to the end of the page", src: "A claim.[^1]\n\n[^1]: Where it comes from.", block: true },
      { say: "A block of code, coloured by its language", src: FENCE3 + "python\nprint(\"hello\")\n" + FENCE3, block: true },
      { say: "A diagram, drawn from its description by Mermaid", src: FENCE3 + "mermaid\nflowchart LR\n    A[Start] --> B{Choice}\n    B -->|yes| C[One way]\n    B -->|no| D[Another]\n" + FENCE3, block: true },
      { say: "A line across the page", src: "---", block: true },
      { say: "An emoji", src: ":smile: :thumbsup: :warning:" },
    ],
  },
  latex: {
    title: "LaTeX",
    items: [
      { say: "A formula in a sentence: between single $", src: String.raw`The energy is $E = mc^2$.` },
      { say: "An equation on its own line: between $$ on lines of their own", src: "$$\nE = mc^2\n$$", block: true },
      { say: "A numbered equation", src: String.raw`$$
E = mc^2 \tag{1}
$$`, block: true },
      { say: "Powers and indices: braces round more than one letter", src: String.raw`$x^2$, $x_i$, $x^{n+1}$, $a_{ij}$, $x_1^2$` },
      { say: "Fractions", src: String.raw`$\frac{a}{b}$, $\frac{1}{2}mv^2$, $\dfrac{1}{2}$ (full size)` },
      { say: "Roots", src: String.raw`$\sqrt{x}$, $\sqrt[3]{x}$` },
      { say: "Greek letters: a capital for the capital", src: String.raw`$\alpha, \beta, \gamma, \Gamma, \delta, \Delta, \epsilon, \varepsilon, \theta, \lambda, \mu, \nu, \pi, \rho, \sigma, \tau, \phi, \varphi, \chi, \psi, \Psi, \omega, \Omega$` },
      { say: "Signs", src: String.raw`$\hbar, \nabla, \partial, \infty, \ell, \pm, \times, \cdot, \otimes, A^\dagger, x'$` },
      { say: "Relations and arrows", src: String.raw`$=, \neq, \approx, \sim, \simeq, \equiv, \propto, <, \leq, \geq, \ll, \to, \Rightarrow, \leftrightarrow, \in$` },
      { say: "Sums and integrals, with limits", src: String.raw`$$
\sum_{n=0}^{\infty} a_n x^n, \qquad \int_0^1 f(x)\,dx, \qquad \oint \mathbf{E}\cdot d\mathbf{a}, \qquad \prod_{i=1}^N p_i
$$`, block: true },
      { say: "Derivatives", src: String.raw`$\frac{df}{dx}$, $\frac{\partial^2 \psi}{\partial x^2}$, $\dot{x}$, $\ddot{x}$, $f'(x)$` },
      { say: "Vectors and accents", src: String.raw`$\mathbf{v}$, $\vec{v}$, $\hat{x}$, $\bar{z}$, $\tilde{a}$, $\boldsymbol{\sigma}$, $z^*$` },
      { say: "Bras and kets", src: String.raw`$|\psi\rangle$, $\langle\phi|$, $\langle \phi | \psi \rangle$, $\langle a | H | b \rangle$` },
      { say: "Brackets that grow with what they hold", src: String.raw`$\left( \frac{a}{b} \right)$, $\left[ \frac{a}{b} \right]$, $\left\{ \frac{a}{b} \right\}$, $\left| \frac{a}{b} \right|$` },
      { say: "Functions: a backslash sets them upright", src: String.raw`$\sin\theta$, $\cos\omega t$, $\ln x$, $\exp(x)$, $e^{i\omega t}$, $\lim_{x \to 0}$` },
      { say: "Words in a formula", src: String.raw`$E_\text{kin}$, $f(x) = 0 \text{ for } x < 0$` },
      { say: "Space in a formula: thin, wider, wide", src: String.raw`$a\,b$, $a\;b$, $a\quad b$, $a\qquad b$` },
      { say: "Other alphabets", src: String.raw`$\mathcal{O}(x^2)$, $\mathbb{R}$, $\mathscr{L}$, $\mathrm{d}x$` },
      { say: "A matrix: & between columns, \\\\ ends a row (bmatrix for square brackets)", src: String.raw`$$
\begin{pmatrix} a & b \\ c & d \end{pmatrix}
$$`, block: true },
      { say: "Lines lined up at &", src: String.raw`$$
\begin{aligned}
f(x) &= (x+1)^2 \\
     &= x^2 + 2x + 1
\end{aligned}
$$`, block: true },
      { say: "Cases", src: String.raw`$$
f(x) = \begin{cases} 1 & x > 0 \\ 0 & x \le 0 \end{cases}
$$`, block: true },
    ],
  },
};

/** The help of one kind, each example rendered as a note is. */
function helpOf(kind: unknown) {
  const help = HELP[String(kind)];
  if (!help) throw new EditError("No such help.");
  let math = false;
  const items = help.items.map((it) => {
    const r = renderMarkdown(it.src, true);
    math ||= r.math;
    return { say: it.say, src: it.src, block: !!it.block, html: r.body };
  });
  return { title: help.title, items, math };
}

/** "Write": the whole file as written in the dialog. */
function editWhole(src: string, edit: any): string {
  if (typeof edit.source !== "string" || lf(src) !== edit.source) throw new EditError(CHANGED);
  const now = lf(String(edit.now ?? "")).replace(/\s+$/, "");
  return now ? now + "\n" : "";
}

/** What is being written in a note's dialog, as it will look. */
function previewPlain(edit: any) {
  const text = String(edit.body ?? "");
  if (!text.trim()) return { html: "", math: false };
  const { body, math } = renderMarkdown(text);
  return { html: body, math };
}

// The "Editor" button: the file opened in the reader's own editor, at the selection.
//
// Which editor is never the page's to say: a page is made from a Markdown file, which may hold
// a script, and what the page named would be run on this computer. It is what `md --editor`
// wrote into mdBun's settings, or else $VISUAL or $EDITOR as the server was started with them.
// The page only says where; the file, a line and a column are all that is filled in.
//
// The editor's own way of naming a place is known for those below. A setting that names the
// place itself, with {file}, {line} and {column} ({byte}: the column counted in bytes, as vim
// counts), is used as written; any other editor gets "+line file", which most understand.
// An editor that runs in a terminal is started in a terminal's window. Where the command
// can't be run (no editor set, no terminal to be found, as in Termux, or it fails), the page
// gets the command to show, to be pasted into a terminal.
//
// In Termux the editor may be an Android app, named by its package (com.example.editor, or
// com.example.editor/.Activity): Android is asked to show the file in it, as termux-open asks
// for any app. An app can't be told a line, so the file opens as the app opens files.
// In mdBun's own Android app the app starts the editor: another app, or a command that it has
// Termux run (see openFromApp).
const AT_COLONS = ["{file}:{line}:{column}"];
const AT_GOTO = ["--goto", "{file}:{line}:{column}"];
const AT_PLUS = ["+{line}:{column}", "{file}"];
const AT_VIM = ["+call cursor({line},{byte})", "{file}"];
const AT_LINE = ["+{line}", "{file}"];
const EDITORS: Record<string, { at: string[]; terminal?: boolean }> = {
  code: { at: AT_GOTO }, "code-insiders": { at: AT_GOTO }, codium: { at: AT_GOTO }, vscodium: { at: AT_GOTO },
  cursor: { at: AT_GOTO }, windsurf: { at: AT_GOTO },
  zed: { at: AT_COLONS }, zeditor: { at: AT_COLONS }, subl: { at: AT_COLONS }, sublime_text: { at: AT_COLONS },
  geany: { at: AT_COLONS }, lapce: { at: AT_COLONS }, pulsar: { at: AT_COLONS },
  kate: { at: ["--line", "{line}", "--column", "{column}", "{file}"] },
  kwrite: { at: ["--line", "{line}", "--column", "{column}", "{file}"] },
  gedit: { at: AT_PLUS }, pluma: { at: AT_PLUS }, xed: { at: AT_PLUS },
  emacs: { at: AT_PLUS }, emacsclient: { at: AT_PLUS },
  gvim: { at: AT_VIM }, neovide: { at: ["{file}", "--", "+call cursor({line},{byte})"] },
  vim: { at: AT_VIM, terminal: true }, nvim: { at: AT_VIM, terminal: true }, vi: { at: AT_VIM, terminal: true },
  hx: { at: AT_COLONS, terminal: true }, helix: { at: AT_COLONS, terminal: true },
  nano: { at: ["+{line},{column}", "{file}"], terminal: true },
  micro: { at: AT_PLUS, terminal: true }, kak: { at: AT_PLUS, terminal: true },
};
// How each terminal is told what to run in its window.
const TERMINALS: Record<string, string[]> = {
  "xdg-terminal-exec": [], konsole: ["-e"], "gnome-terminal": ["--"], ptyxis: ["--"], kitty: [], foot: [],
  alacritty: ["-e"], wezterm: ["start", "--"], ghostty: ["-e"], "xfce4-terminal": ["-x"], xterm: ["-e"],
};

const SETTINGS = join(process.env.XDG_CONFIG_HOME || join(process.env.HOME ?? "", ".config"), "mdBun");
const EDITOR_SETTING = join(SETTINGS, "editor");

/** The first line of a setting's file that says something (read each time, so `md --name` counts at once). */
async function setting(file: string): Promise<string | undefined> {
  const lines = (await Bun.file(file).text().catch(() => "")).split("\n");
  return lines.map((l) => l.trim()).find((l) => l && !l.startsWith("#"));
}

/**
 * Whose changes the page's are: the name every change made from a page is written with (see
 * changeMark, fixRest, NOTE_BY). Set with `md --name`; else the name the computer knows its
 * user by.
 */
async function myName(): Promise<string> {
  let login = "";
  try { login = userInfo().username; } catch {}
  const name = (await setting(join(SETTINGS, "name"))) || login || "me";
  return name.replace(/[\s"<>]+/g, " ").trim().slice(0, 60) || "me";
}

/** The reader's editor as set (read each time, so `md --editor` counts at once), and where from. */
async function editorSetting(): Promise<{ command: string; from: string } | null> {
  const set = await setting(EDITOR_SETTING);
  if (set) return { command: set, from: "md --editor" };
  for (const name of ["VISUAL", "EDITOR"]) {
    const command = process.env[name]?.trim();
    if (command) return { command, from: "$" + name };
  }
  return null;
}

/** A command line taken apart into its words, as a shell would: quotes and backslashes. */
function shellWords(line: string): string[] {
  const words: string[] = [];
  let word: string | null = null;
  let quote = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = "";
      else if (c === "\\" && quote === '"' && i + 1 < line.length && '"\\$`'.includes(line[i + 1])) word += line[++i];
      else word += c;
    } else if (c === "'" || c === '"') {
      quote = c;
      word ??= "";
    } else if (c === "\\" && i + 1 < line.length) {
      word = (word ?? "") + line[++i];
    } else if (/\s/.test(c)) {
      if (word !== null) words.push(word);
      word = null;
    } else {
      word = (word ?? "") + c;
    }
  }
  if (word !== null) words.push(word);
  return words;
}

/** A word as it is typed in a shell (bash, zsh and fish read it the same). */
const shellQuote = (word: string) =>
  /^[\w@%+=:,./-]+$/.test(word) ? word : "'" + word.replace(/'/g, "'\\''") + "'";

/** The line (from 1) of a place in the file, and its column in characters and in bytes. */
function lineColumn(src: string, at: number) {
  const before = src.slice(0, at);
  const line = before.split("\n").length;
  const inLine = before.slice(before.lastIndexOf("\n") + 1);
  return { line, column: [...inLine].length + 1, byte: Buffer.byteLength(inLine) + 1 };
}

/** Start a program on its own, so that it outlives the server; says why if it didn't start. */
async function launch(argv: string[], cwd: string): Promise<string | null> {
  return new Promise((done) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(argv[0], argv.slice(1), { cwd, detached: true, stdio: ["ignore", "ignore", "pipe"] });
    } catch (err) {
      done((err as Error).message);
      return;
    }
    let said = "";
    child.stderr?.on("data", (d) => { if (said.length < 2000) said += d; });
    // An editor that hands the file to a window already open ends at once, and well; one
    // that can't start ends at once, and badly. Any other is still running after a moment.
    const wait = setTimeout(() => finish(null), 1200);
    function finish(why: string | null) {
      clearTimeout(wait);
      child.stderr?.destroy();
      child.unref();
      done(why);
    }
    child.on("error", (err: NodeJS.ErrnoException) =>
      finish(err.code === "ENOENT" ? "it isn't installed, or isn't where the server looks for programs" : err.message),
    );
    child.on("exit", (code, signal) => {
      const line = said.trim().split("\n").pop()?.trim();
      finish(code === 0 ? null : line || (signal ? `it was stopped (${signal})` : `it ended with status ${code}`));
    });
  });
}

// (Termux says so in its shell; a server started some other way is still on Android where
// Android's own folders are.)
const ON_ANDROID =
  !!(process.env.TERMUX_VERSION || process.env.ANDROID_ROOT || process.env.ANDROID_DATA) ||
  existsSync("/system/bin/app_process");
const ANDROID_APP = /^[A-Za-z]\w*(?:\.[A-Za-z_]\w*)+(?:\/[\w.$]+)?$/;

/** A program run to its end (a few seconds at most): what it printed, and how it ended. */
async function runToEnd(argv: string[]): Promise<{ ok: boolean; said: string }> {
  try {
    const child = Bun.spawn(argv, { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    const late = setTimeout(() => child.kill(), 8000);
    const [out, err, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    clearTimeout(late);
    return { ok: code === 0, said: (out + "\n" + err).trim() };
  } catch (err) {
    return { ok: false, said: (err as Error).message };
  }
}

/**
 * The file shown in an Android app, from Termux. The app gets the file as termux-open would
 * give it: by an address of Termux's own (content://com.termux.files/…) that it is let read.
 * `am` says "Error: …" where Android finds nothing in the app to show such a file; an app
 * that takes plain text only is asked once more with that.
 */
async function openInApp(app: string, file: string) {
  const user = /^(?:0|[1-9]\d*)$/.test(process.env.TERMUX__USER_ID ?? "") ? process.env.TERMUX__USER_ID! : "0";
  const uri = "content://com.termux.files" + file.split(sep).map(encodeURIComponent).join("/");
  const command = (type: string) => [
    "am", "start", "--user", user, "-a", "android.intent.action.VIEW", "-d", uri, "-t", type,
    "--grant-read-uri-permission", ...(app.includes("/") ? ["-n", app] : ["-p", app]),
  ];
  let failed = "";
  for (const type of ["text/markdown", "text/plain"]) {
    const { ok, said } = await runToEnd(command(type));
    const error = said.split("\n").map((l) => l.trim()).find((l) => /\bError\b|Exception/.test(l));
    if (ok && !error) return null;
    failed = error || said.split("\n").pop() || "am didn't say why";
    if (!/unable to resolve/i.test(failed)) break;
  }
  return { failed, command: command("text/markdown").map(shellQuote).join(" ") };
}

/** A terminal to run a program in: $TERMINAL, the desktop's own, or the first one found. */
function terminalCommand(): string[] | null {
  if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) return null;
  const set = shellWords(process.env.TERMINAL ?? "");
  if (set.length && Bun.which(set[0])) {
    return set.length > 1 ? set : [...set, ...(TERMINALS[basename(set[0])] ?? ["-e"])];
  }
  const desktop = (process.env.XDG_CURRENT_DESKTOP ?? "").toUpperCase();
  const first = desktop.includes("KDE") ? ["konsole"] : desktop.includes("GNOME") ? ["gnome-terminal", "ptyxis"] : [];
  const name = [...first, ...Object.keys(TERMINALS)].find((t) => Bun.which(t));
  return name ? [name, ...TERMINALS[name]] : null;
}

/** The editor among a setting's words, and the command that opens the file in it at the place. */
function editorCommand(words: string[], fill: (word: string) => string) {
  // (a terminal may be named before it: "konsole -e nvim")
  const known = words.findIndex((w) => EDITORS[basename(w)]);
  const editor = known >= 0 ? EDITORS[basename(words[known])] : undefined;
  const name = basename(words[Math.max(known, 0)]);
  const argv = (words.some((w) => w.includes("{file}")) ? words : [...words, ...(editor?.at ?? AT_LINE)]).map(fill);
  return { known, editor, name, argv };
}

/**
 * In the Android app the editor is started by the app itself, which is asked to (see askApp).
 * What is set, under "Editor…" in the app's menu, is one of two:
 *
 *  - another app, by its package: the app shows the file in it ("editor"), and answers "ok" and
 *    the editor's name. An app can't be told a line.
 *  - a command, as `md --editor` takes: the app has Termux run it on the file, at the place
 *    ("termux"), and answers "ok".
 *
 * With nothing set that will do, the app asks the reader which (who may take a while), and
 * answers "picked" once it is set: then it is asked again, with what was picked. Any other
 * answer is why not.
 */
async function openFromApp(file: string, fill: (word: string) => string, line: number | null) {
  for (let again = false; ; again = true) {
    const set = (await setting(EDITOR_SETTING)) ?? "";
    const words = shellWords(set);
    if (words.length > 1 || (words.length === 1 && !ANDROID_APP.test(words[0]))) {
      const { name, argv } = editorCommand(words, fill);
      const answer = await askApp("termux", argv);
      if (answer !== "ok") throw new EditError(answer);
      console.log(`Opened ${file} in ${name}, in Termux`);
      return { ran: true, editor: name, line };
    }
    const answer = await askApp("editor", [file, set], 10 * 60_000);
    if (answer === "picked" && !again) continue;
    if (!answer.startsWith("ok ")) throw new EditError(answer);
    console.log(`Opened ${file} in ${answer.slice(3)}`);
    return { ran: true, editor: answer.slice(3), line: null };
  }
}

async function openEditor(file: string, src: string, edit: any) {
  // Where: the selection, or (nothing selected) what the window shows, if that can be found.
  let place: ReturnType<typeof lineColumn> | null = null;
  if (edit.where) {
    try {
      place = lineColumn(src, sourceSpan(src, edit.where).start);
    } catch (err) {
      if (!edit.about || !(err instanceof EditError)) throw err;
    }
  }
  const at = place ?? { line: 1, column: 1, byte: 1 };
  const fill = (word: string) =>
    word.replace(/\{(file|line|column|byte)\}/g, (_, k: "file" | "line" | "column" | "byte") =>
      k === "file" ? file : String(at[k]),
    );
  const where = place ? `at line ${place.line}` : "at its start";
  if (IN_APP) return openFromApp(file, fill, place?.line ?? null);

  const setting = await editorSetting();
  if (!setting) {
    return {
      ran: false,
      why:
        "No editor is set. Name yours once in a terminal, for example: md --editor kate\n" +
        "Until then, this opens the file " + where + " in the editor your shell knows:",
      command: "$EDITOR " + AT_LINE.map(fill).map(shellQuote).join(" "),
    };
  }
  const words = shellWords(setting.command);
  if (!words.length) throw new EditError("The editor's setting is empty.");
  if (ON_ANDROID && words.length === 1 && ANDROID_APP.test(words[0]) && !Bun.which(words[0])) {
    const app = await openInApp(words[0], file);
    if (app) {
      return {
        ran: false,
        why: `${words[0]} couldn't be started: ${app.failed}\nThis is what was asked of Android, to try in Termux:`,
        command: app.command,
      };
    }
    console.log(`Opened ${file} in ${words[0]}`);
    return { ran: true, editor: words[0], line: null };
  }
  const { known, editor, name, argv } = editorCommand(words, fill);
  const command = argv.map(shellQuote).join(" ");
  const inTerminal =
    known === 0 && (editor!.terminal || words.some((w) => ["-nw", "-t", "-tty", "--tty", "--no-window-system"].includes(w)));

  let run = argv;
  if (inTerminal) {
    const terminal = terminalCommand();
    if (!terminal) {
      return {
        ran: false,
        why: `${name} runs in a terminal, and there is none here for mdBun to open. This opens the file ${where}:`,
        command,
      };
    }
    run = [...terminal, ...argv];
  }
  const failed = await launch(run, dirname(file));
  if (failed) {
    return {
      ran: false,
      why: `${basename(run[0])} couldn't be started: ${failed}. This opens the file ${where}, from a terminal:`,
      command,
    };
  }
  console.log(`Opened ${file} in ${name} (${where})`);
  return { ran: true, editor: name, line: place?.line ?? null };
}

// One change at a time, so two can't read the same file and overwrite each other.
let editQueue: Promise<unknown> = Promise.resolve();

function saveEdit(file: string, edit: any): Promise<void> {
  const run = editQueue.then(async () => {
    const src = await textOf(file);
    const me = await myName();
    // A note of your own is only ever written as Markdown (see plainNote).
    const plain = await plainNote(file, src);
    const out =
      plain ? (
        edit.op === "math" ? editMath(src, { ...edit, to: "match" }, false, me, true)
        : edit.op === "plain" ? editPlain(src, edit)
        : edit.op === "whole" ? editWhole(src, edit)
        : null)
      : edit.op === "math" ? editMath(src, edit, await convertedBook(dirname(file)), me)
      : edit.op === "fix" ? editFix(src, edit, me)
      : edit.op === "note" ? await editNote(src, edit, file, me)
      : edit.op === "renote" ? editOldNote(src, edit, me)
      : edit.op === "table" ? editTable(src, edit, me)
      : null;
    if (out === null) throw new EditError("Unknown change.");
    if (out === src) return;
    try {
      await Bun.write(file, out);
    } catch (err) {
      throw new EditError(`The file couldn't be written: ${(err as Error).message}`);
    }
    announce(file);
    console.log(`Edited ${file} (${edit.op})`);
  });
  editQueue = run.catch(() => {});
  return run;
}

// Only answer requests addressed to this machine by name, which defeats DNS rebinding (a web
// page pointing its own hostname at 127.0.0.1 to read local files).
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function reloadStream(): Response {
  let self: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      self = controller;
      clients.add(controller);
      controller.enqueue(encoder.encode("retry: 1000\n\n"));
    },
    cancel() {
      clients.delete(self);
    },
  });
  return new Response(stream, {
    headers: { "content-type": "text/event-stream", "cache-control": "no-cache" },
  });
}

open(FILE, FILE_KIND);

// mdBun's icon as drawn for the browser tab (favicon.svg; icon.svg has too much detail for 16
// pixels). Pages name it in their <head>; a tab showing an image or
// a PDF has no <head>, and there the browser asks for /favicon.ico, which gets the same SVG.
const ICON_URL = "/__icon.svg";
const ICON_FILE = join(import.meta.dir, "favicon.svg");

// mdBun's own documents, where they are beside server.ts: in the Android app, whose Help shows
// them (android/build.sh packs them), and in a clone. They are served under /__help/ as they
// lie in the repository, so the links between them work, whatever folders are opened.
const HELP_URL = "/__help/";
const HELP_FILE = /^(?:README\.md|MANUAL\.md|LICENSE|android\/README\.md|screenshots\/[\w-]+\.(?:png|md))$/;

const server = Bun.serve({
  port: PORT,
  hostname: "127.0.0.1", // never reachable from other machines
  idleTimeout: 0, // the live-reload stream stays open indefinitely
  async fetch(req) {
    const url = new URL(req.url);
    const { pathname } = url;
    if (!LOCAL_HOSTS.has(url.hostname)) return new Response("Forbidden", { status: 403 });

    // `md` adds a file here and gets back its URL. Browsers always send an Origin header with
    // a POST and curl doesn't, so refusing one stops web pages from adding folders.
    if (pathname === "/__open") {
      if (req.method !== "POST" || req.headers.has("origin")) {
        return new Response("Forbidden", { status: 403 });
      }
      const path = new URLSearchParams(await req.text()).get("path") ?? "";
      const kind = path.startsWith("/") ? await newNote(path) : null;
      if (!kind) return new Response(`Not found: ${path}\n`, { status: 404 });
      const full = resolve(path);
      const where = open(full, kind);
      console.log(`Opened ${full}`);
      return new Response(`http://localhost:${server.port}${where}\n`);
    }

    // `md --stop` ends the server, under the same rule: never at a web page's request.
    if (pathname === "/__stop") {
      if (req.method !== "POST" || req.headers.has("origin")) {
        return new Response("Forbidden", { status: 403 });
      }
      console.log("Stopped");
      setTimeout(() => process.exit(0), 50); // once the answer has gone out
      return new Response("Stopped\n");
    }

    // A page's ✏️ tools change its Markdown file. Only our own pages may ask: a browser says
    // in the Origin header which site a POST comes from, and another site can't send JSON here
    // without asking first (which gets no permission).
    if (pathname === "/__edit") {
      if (
        req.method !== "POST" ||
        req.headers.get("origin") !== url.origin ||
        !req.headers.get("content-type")?.startsWith("application/json")
      ) {
        return Response.json({ error: "Forbidden" }, { status: 403 });
      }
      const edit = await req.json().catch(() => null);
      const file = typeof edit?.path === "string" ? safePath(edit.path) : null;
      if (!file || !MD_FILE.test(file) || ((await kindOf(file)) !== "file" && !newNotes.has(file))) {
        return Response.json({ error: "This file can't be edited." }, { status: 404 });
      }
      try {
        // Not a change: the Markdown of a note or of the selection, or a note as it will look,
        // for the page to show.
        if (edit.op === "peek") return Response.json(peekNote(await textOf(file), edit));
        if (edit.op === "preview") return Response.json(previewNote(await textOf(file), edit, await myName()));
        if (edit.op === "source") return Response.json(peekSource(await textOf(file), edit));
        if (edit.op === "fixsource") return Response.json(peekFix(await textOf(file), edit, await myName()));
        if (edit.op === "tablesource") return Response.json(peekTable(await textOf(file), edit));
        if (edit.op === "tablepreview") return Response.json(previewTable(await textOf(file), edit));
        if (edit.op === "plainsource") return Response.json(peekPlain(await textOf(file), edit));
        if (edit.op === "wholesource") return Response.json({ source: lf(await textOf(file)) });
        if (edit.op === "plainpreview") return Response.json(previewPlain(edit));
        if (edit.op === "help") return Response.json(helpOf(edit.kind));
        if (edit.op === "editor") return Response.json(await openEditor(file, await textOf(file), edit));
        await saveEdit(file, edit);
        return Response.json({ ok: true });
      } catch (err) {
        if (err instanceof EditError) return Response.json({ error: err.message }, { status: 409 });
        throw err;
      }
    }

    // New: a note or a folder, in a folder that is served (see makeNew). Our own pages only,
    // as with /__edit.
    if (pathname === "/__new") {
      if (
        req.method !== "POST" ||
        req.headers.get("origin") !== url.origin ||
        !req.headers.get("content-type")?.startsWith("application/json")
      ) {
        return Response.json({ error: "Forbidden" }, { status: 403 });
      }
      const ask = await req.json().catch(() => null);
      const dir = typeof ask?.dir === "string" ? safePath(ask.dir) : null;
      if (!dir || (await kindOf(dir)) !== "dir") {
        return Response.json({ error: "Nothing can be made in this folder." }, { status: 404 });
      }
      try {
        return Response.json({ href: await makeNew(dir, ask.kind, ask.name) });
      } catch (err) {
        if (err instanceof EditError) return Response.json({ error: err.message }, { status: 409 });
        throw err;
      }
    }

    // Delete: a Markdown file or an empty folder, to the trash (see deleteToTrash). Our own
    // pages only, as with /__edit.
    if (pathname === "/__delete") {
      if (
        req.method !== "POST" ||
        req.headers.get("origin") !== url.origin ||
        !req.headers.get("content-type")?.startsWith("application/json")
      ) {
        return Response.json({ error: "Forbidden" }, { status: 403 });
      }
      const ask = await req.json().catch(() => null);
      const full = typeof ask?.path === "string" ? safePath(ask.path.replace(/\/$/, "")) : null;
      if (!full || full === "/") return Response.json({ error: "This can't be deleted." }, { status: 404 });
      try {
        return Response.json({ href: await deleteToTrash(full) });
      } catch (err) {
        if (err instanceof EditError) return Response.json({ error: err.message }, { status: 409 });
        throw err;
      }
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405 });
    }
    if (pathname === "/" && lastOpened !== "/") return Response.redirect(lastOpened, 302);

    // The browse dialog: a folder's contents, or a search of the Markdown files below it.
    if (pathname === "/__browse" || pathname === "/__search") {
      const dir = safePath(url.searchParams.get("dir") ?? "");
      if (!dir || (await kindOf(dir)) !== "dir") {
        return Response.json({ error: "Not available" }, { status: 404 });
      }
      const q = url.searchParams.get("q")?.trim();
      if (pathname === "/__browse") return browseJson(dir);
      if (!q) return Response.json({ error: "Nothing to search for" }, { status: 400 });
      return searchJson(dir, q);
    }
    if (LIVE_RELOAD && pathname === "/__reload") return reloadStream();
    // The viewer is the same for every PDF: it fetches the one its address names, which is
    // served, or refused, like any other file.
    if (pathname.startsWith("/__pdf/")) {
      return new Response(PDF_VIEWER, { headers: { "content-type": "text/html; charset=utf-8" } });
    }
    if (pathname.startsWith(FONTS_URL)) {
      const name = pathname.slice(FONTS_URL.length);
      const file = Bun.file(join(FONTS_DIR, name));
      if (!/^[\w-]+\.woff2$/.test(name) || !(await file.exists())) return new Response("Not found", { status: 404 });
      return new Response(file, {
        headers: { "content-type": "font/woff2", "cache-control": "max-age=604800" },
      });
    }
    if (pathname === BOOK_ICON_URL) {
      return new Response(bookIcon(url.searchParams.get("t") ?? ""), {
        headers: { "content-type": "image/svg+xml", "cache-control": "no-cache" },
      });
    }
    if (pathname === ICON_URL || pathname === "/favicon.ico") {
      // Read each time and never kept by the browser, so a changed icon shows on a reload.
      return new Response(Bun.file(ICON_FILE), {
        headers: { "content-type": "image/svg+xml", "cache-control": "no-cache" },
      });
    }

    if (pathname.startsWith(HELP_URL)) {
      const name = pathname.slice(HELP_URL.length);
      const full = join(import.meta.dir, name);
      if (!HELP_FILE.test(name) || (await kindOf(full)) !== "file") {
        return page("Not found", "<h1>404</h1><p>Page not found.</p>", { status: 404 });
      }
      if (MD_FILE.test(name)) return renderFile(full, true);
      // (the licence has no ending to tell a browser that it is text)
      return new Response(Bun.file(full), name === "LICENSE" ? { headers: { "content-type": "text/plain; charset=utf-8" } } : undefined);
    }

    // Serve files (Markdown and images etc.) from the opened folders.
    const target = safePath(pathname);
    if (!target) {
      return page(
        "Not available",
        "<h1>Not available</h1><p>This file isn't in a folder opened with <code>md</code>. " +
          "Run <code>md</code> on it (or on a file in a folder above it) to view it.</p>",
        { status: 404 },
      );
    }

    const kind = await kindOf(target);
    // (a new note, not yet saved: see newNote)
    if (!kind && newNotes.has(target)) {
      watchFolderOf(target);
      return renderFile(target);
    }
    if (kind === "dir") {
      // Without the trailing slash, relative links in the listing would point at the parent.
      if (!pathname.endsWith("/")) return Response.redirect(pathname + "/" + url.search, 302);
      watchFolder(target);
      return renderDir(target);
    }
    if (kind === "file") {
      watchFolderOf(target);
      // Linked Markdown files (e.g. TOC -> chapter) are rendered too, not sent as raw text.
      if (MD_FILE.test(target)) return renderFile(target);
      return new Response(Bun.file(target));
    }

    return page("Not found", "<h1>404</h1><p>Page not found.</p>", { status: 404 });
  },
  error(err) {
    console.error(err);
    return page("Server error", "<h1>500</h1><p>Something went wrong.</p>", { status: 500 });
  },
});

console.log(`Serving ${FILE} at http://localhost:${server.port}${lastOpened}`);
