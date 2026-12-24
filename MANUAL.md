# mdBun manual

Everything mdBun does, in detail. The [README](README.md) says what it is for and how to install it.

* [Use](#use): [links](#links), [folders, browsing and search](#folders-browsing-and-search), [your place](#your-place), [light and dark](#light-and-dark), [editing](#editing), [math](#math), [tabs and reloading](#tabs-and-reloading)
* [Reading books from pdf2md](#reading-books-from-pdf2md)
* [Installing](#installing): [Linux](#linux), [Termux on Android](#termux-on-android)

## Use

```sh
md notes.md     # show a file
md book/        # list a folder's Markdown files
md              # the same, for the current folder
md --stop       # stop the server
md --editor kate   # name your editor, for the page's Editor button
md --name Ann      # name yourself: your changes are marked as yours
```

On Linux you can also click a `.md` file in the file manager, or right-click a folder and choose **Open With → mdBun**.

The first `md` starts the server. Later ones add their file to the running server and open a new tab, so open tabs keep working. The server runs until you stop it with `md --stop`. Stop it after you update mdBun (`git pull`), too: it loads its code when it starts, so a running server keeps the old version until the next `md` starts a new one. It listens only on `127.0.0.1`, so other machines cannot reach it.

**Which files can be reached.** A page can link to any `.md` file in a folder you opened with `md`, or below it, and to nothing outside. Open the top-level file or the folder itself, not a chapter in a subfolder. After the server restarts, folders other than the one it was started with show "Not available" until you run `md` on them again.

Two environment variables change the server: `PORT` sets a port other than 3000, and `LIVE_RELOAD=0` turns reloading off.

### Links

Links to other `.md` files, into subfolders, back up (`../toc.md`) and to headings (`ch1.md#section-a`) all work. Following a link to a place in a page, such as an index entry or a footnote, scrolls that place to the middle of the window and flashes it briefly, so you can see where you landed.

### Folders, browsing and search

A folder's page lists its `.md` files in natural order (`chapter2.md` before `chapter10.md`), each with its title, and the subfolders that hold Markdown somewhere inside. The list updates itself when files change.

The 📂 button on any page opens the same listing in a dialog. Pick a file to show it in the tab; middle-click or Ctrl-click opens it in a new tab.

**＋ New**, on a folder's page and in the 📂 dialog, makes a note or a folder there: give it a name and press **Note** or **Folder**. A note opens empty in **Write**, and its file is made when you first save it (see [New note](#notes-of-your-own)); with no name it is called by the time, as `note-2026-12-21-1430.md`. A folder is made at once and opened, and is listed while it is still empty until the server restarts.

**🗑 Delete** moves a file or a folder to the trash, after asking you to be sure. For a file, it is in the ✏️ editing bar of the file's page (of any `.md` file, a book's chapters too). For a folder, it is beside **＋ New** on the folder's page, and only while the folder has nothing at all in it, hidden files included; a folder opened with `md` is never deleted. Either way you are then shown the folder it was in. The trash is the one your desktop's file manager shows (`~/.local/share/Trash`, or under `$XDG_DATA_HOME`), so a file can be put back from there. In the Android app it is Android's own trash, which file managers such as Files by Google show. In Termux that is in Termux's own home, which Android's file manager can't see: to put a file back, move it from `~/.local/share/Trash/files` to where it was (its `.trashinfo` in `info/` says where).

Type in the dialog's search field and press **Search** to look through every `.md` file in the folder shown and below it. Search ignores case, looks at the text a page shows and not at markup or link addresses, and finds phrases that break across lines. The results list each matching file with its number of matches.

Clicking a result opens the file with a find bar at the bottom. Every match is highlighted. **Enter** or ▼ goes to the next match, **Shift+Enter** or ▲ to the previous one, and **Esc** closes the bar. You can change the words in the bar to find something else on the page.

Search skips hidden folders and `node_modules`, and stops after 5000 files.

### Your place

Each file opens where you were last reading it, in any tab and after a restart of the server or the browser. The place is kept as the paragraph at the top of the window, so it is still right at a different window width. A link to a place in the file, or a search result, opens there instead.

When you leave where you were reading, by following a link within the page, stepping through matches, or scrolling a long way, a ↩️ button appears. It takes you back; pressing it again returns you to where you pressed it. A new place replaces the old one only after you have stayed there for half a minute, so stepping through matches still leads back to where you started.

A link within the page is different: clicking it always makes that link the place to go back to, and going back shows the paragraph the link is in, lit up for a moment.

Places are kept by the browser, in its storage for `localhost:3000`, not in the files.

### Light and dark

Pages follow the system's light or dark setting. The ☀️/🌙 button switches, for every tab, and the choice is remembered. Switching back to what the system uses makes pages follow the system again.

**The size of the text** is your browser's to set, with its zoom (Ctrl + and Ctrl − on a computer). The Android app has **Text size…** in its menu (⋮) for it: the text, its formulas and the width of its lines grow and shrink together, the buttons stay as they are, and the size is remembered for every page.

### Editing

The ✏️ button turns editing on for the tab and shows a bar of buttons. Every change is written to the `.md` file itself; the page then reloads and flashes what changed.

* **Correct an equation**: click it. Its TeX opens [in colour](#tex-in-colour), with a preview that follows your typing and shows KaTeX's complaint if it cannot be typeset. **Save** or Ctrl+Enter writes it.
* **Fix text**: select what is wrong and press the button. [The dialog](#fixing-text) shows the selection as the file writes it, in Markdown, for you to change. Both dialogs ask what the change is for: [to match the original or to improve it](#to-match-the-original-or-to-improve-it). Words in a table can be fixed the same way, also in the title and the note that pdf2md sets across the top and the foot of a table.
* **Change or undo a change**: while editing, fixes and changed equations are underlined with dots. Click one: its dialog says [whose change it is and what stood there before](#whose-change-it-is-and-what-it-was), and **Undo** puts that back.
* **Table**: select words in a table and press the button to edit the table as a whole. Each cell is a box holding its Markdown (a new line in a box is a line break of the cell); the buttons over a column and before a row add one after it or take it away. The changed table gets the mark a changed equation has, under its `</table>`: whose change it is and what the table was, so **Undo** in the same dialog puts the table back. pdf2md keeps a table so changed whole when it converts the book again (rows and columns added or taken away too, which a correction of single cells cannot do). While editing, a changed table has a dotted frame, and **Next change** stops at it.
  **Styling** in the same dialog shows how the table looks, as CSS (`table` is the table itself, any other selector is of what is in it): pdf2md writes it from how the table looks in the PDF (its panel, its rules and frame, the size of its type), on the lines right above `<table>`. Under the boxes, the dialog shows the table as it will look, cells and style as they are in the dialog, as you type. A style you change says whose it is, and **Undo the styling** puts back the one it replaced; pdf2md keeps your style when it converts the book again. A table without such lines looks as mdBun sets every table.
* **Note**: select words and press the button to add a collapsible note after their paragraph. Tick the box to also put a ✎ marker after the selected words; clicking the marker opens the note.
* **Warning**: the same, as a box that is always visible, for example where you think the book is wrong.
* **🔬 See the Markdown**: select anything (words, bold text, a link, a list, a table, a formula) and press the button to see how it is written in the file. The selection is highlighted within the whole of its paragraphs. Nothing is changed, so it may be of anything: several paragraphs, a list, a displayed equation.
* **Editor**: opens the file in [your own editor](#your-editor), at what you selected.
* **Next change**: goes to the next thing that was changed on the page and flashes it: a fix, a changed equation, a note or a warning. It starts from where you are reading, says which one it is ("Change 3 of 12"), and after the last goes back to the first.
* **Equations to check** opens `check-equations.md` if the folder has one.

**A corrected equation in a book from pdf2md** is written so that pdf2md keeps it when it converts the book again:

* One that pdf2md read from a picture is corrected where it stands. pdf2md knows it by its picture.
* One that pdf2md built from the PDF's text has no picture. A displayed equation gets a mark above it that holds the equation as converted, `<!-- pdf2md:fix … -->`. A formula in a sentence is wrapped as a fix, like corrected words, together with a few of the words around it if the same formula stands earlier in the line.

Undo the change, or correct the equation back to what was converted, and the mark or the fix is gone again. pdf2md corrects every displayed equation of the chapter that it converts to the same LaTeX, so a mistake the conversion makes several times needs correcting once. That goes for both forms of math, a block fenced with ```` ```math ```` and one between lines of `$$`. In a folder that pdf2md did not write, an equation is simply corrected where it stands.

Notes and warnings are Markdown and can hold math. While you write one, the dialog shows it under your words as it will look on the page, with its formulas typeset and fitted to the width the note will have. **Full page** gives the words and the note the whole window: one above the other, or side by side in a wide window. The choice is kept for the next note. Esc leaves the full page first and cancels on a second press.

<a id="tex-in-colour"></a>**TeX is in colour where you write it**: all of an equation's in its dialog, and the formulas in the Markdown of a note or of a fix, a displayed one from the moment you open it with `$$` or ```` ```math ````. Commands such as `\frac` are blue, Greek letters purple, numbers green, `^` and `_` amber. What lays a formula out is red: `\begin{…}` and `\end{…}`, the `&` of a column, the `\\` that ends a row. Braces, comments and the marks around a formula are grey. On the page a formula is typeset as before.

To change or remove a note or a warning, click it while editing: anywhere in it, also on an equation in it, which is changed in the note's Markdown. **Delete** has to be pressed twice, since what you wrote is gone for good.

Two limits:

* **A selection must be found in the file for sure.** The page tells the server which occurrence of the selection it means, and the server counts the same in the file. The selection may run over formulas, links, bold words and tags. The counts differ if the file writes something in it differently than the page shows it (`&amp;` for &, an emoji's `:name:`), or if it is in a footnote. Nothing is changed then, and you are asked to select a little more or less.
* **Alert boxes inside a list, a footnote or another quote** cannot be told apart from the page, so in a file that has one, change alert boxes in the file itself.

Only pages served by mdBun can ask for changes, and only to `.md` files in folders opened with `md`.

#### Notes of your own

A Markdown file that pdf2md did not write has no original to match or improve, so its editing bar is plain: what you write goes into the file as you typed it, with no tags, no comments, no name, nothing about an original.

* **New note**: **＋ New** in a folder's listing, or `md idea.md` for a file that is not there yet, shows an empty page that opens in **Write**. The file is made when you first save; Cancel (or Esc) leaves no file behind and shows the folder's listing in its place. Any empty `.md` file opens in Write too, and counts as a note of your own even in a book's folder.
* **Write**: the whole file, on the whole window, with what you write shown beside it as it will look.
* **Edit text**: select words and press it to edit the Markdown of the paragraphs they are in. Leave the box empty to delete those paragraphs.
* **Click an equation** to edit its TeX.
* **🔬** and **Editor** work as on any page.
* **Markdown help** and **LaTeX help** (in Write and Edit text; LaTeX help also in an equation's box): examples of headings, lists, tables, links, boxes, and of fractions, sums, Greek, matrices, aligned lines and the like, each as typed beside how it looks. Click one to put it where your cursor is: a block on lines of its own, and in an equation's box only its TeX.

A file counts as pdf2md's if it has a `<!-- pdf2md:` comment in it, or if its folder is one pdf2md wrote (a `book.md` that pdf2md wrote, or `.pdf2md-*` files beside it). Such files keep the full bar described above.

#### Fixing text

A fix is of whatever you select in one paragraph: words, with the formulas among them and with their formatting. Where the book has "the $z-$ direction", select the formula and the word behind it, and the dialog shows

```
<span class="fix" data-was="&#36;&#96;z -&#96;&#36; direction">
$`z -`$ direction
</span>
```

The first and the last line are the tags the fix is written between, as they will stand in the file. Between them is the Markdown of what you selected, which is yours to change: to ``$`z`$-direction``, or to anything else. What you type is written as you type it, so it may be Markdown, formulas and HTML (`<sub>`, `<br>`), and a space is there or gone as you leave it.

**Style…** opens a field for CSS that the opening tag is to have. `white-space:nowrap;` keeps the words of the fix on one line, so that "z-direction" is not broken behind its hyphen. The tag shows the style as you type it. A style can be all there is to a fix: leave the words as they are and they are written between the tags unchanged. Whatever else you write into the tag in the file itself, a `title` for instance, stays when the fix is changed from the page.

The converted text is kept in `data-was`, where the `$` and the backticks of a formula are written `&#36;` and `&#96;`, as pdf2md writes them, so that no program takes it for a formula of the page. **Undo this fix** puts the converted text back and takes the tags away.

What a fix can't be of:

* **A displayed equation**, or words of more than one paragraph. Click the equation to correct it.
* **Words inside code.**
* **A part of something that has to stay whole**: the first words of a link with the words behind the link, half of what is bold, half of what a tag holds. Select all of it, or only words inside it. (A selection that begins with the first word of a link or of bold words and goes on beyond their last takes their marks in.)
* **A part of an earlier fix.** Click that fix, or select all of its words and no others.

In a book from pdf2md, a formula that was read from a picture has pdf2md's mark of the picture behind it, `<!-- pdf2md:eq … -->`, and the dialog shows the mark. Leave it right behind its formula, or take it out with the formula. Such a formula is corrected per picture, so pdf2md converts it corrected from then on; the converted text that the fix keeps is written with the formula as you corrected it, and pdf2md finds the place of the fix again.

#### To match the original or to improve it

A fix or a corrected equation is one of two things, and its dialog has a radio button for each:

* **To match the original.** The conversion got the book wrong and you put it right. This is the usual case and the one that is selected. The page then reads as the book does, so nothing marks the change unless you are editing.
* **To improve the original.** The book itself is wrong, or could say it better, and you change what it says. These changes are shown in purple on every page, editing or not, so you always see where the text is not the book's. Rest the pointer on one and a bubble by it shows what the original has, rendered as the page is (its formulas set, not in TeX), so you can compare the two as they look; it goes when the pointer leaves. On a phone, where nothing points, tap it: the same bubble shows until you tap again, there or anywhere else. (While editing, a tap opens the change's dialog instead, which says it too.)

Click a fix or an equation while editing to change which of the two it is.

In the file, an improving fix has one more attribute, `<span class="fix" data-was="…" data-to="improve">`, and an improved equation has the comment `<!-- mdBun:improved … -->` behind it: right behind a formula in a sentence, on the next line under a displayed one. An equation changed to match the original has `<!-- mdBun:corrected … -->` there. Notes and warnings are your own words in a box of their own and are not asked about.

#### Whose change it is, and what it was

Every change made from a page is written with the name of who made it, and with what stood there before. Rest the pointer on a change (or tap it on a phone, where a correction to match the original is where you remember making it, since it looks like the rest of the page) and a bubble says both, over what stood there rendered as the page renders it: "Changed by Ann to improve the original, which has:" and the original, or "Corrected by Ann to match the original. As converted:" and what the conversion made of it. The change's dialog says the same, and its **Undo** button puts back what was there and takes the mark away. A note or a warning has the name behind its title.

Your name is the one you are logged in with, until you give another:

```sh
md --name Ann     # your changes are marked as made by Ann
md --name         # which name is set
md --name ""      # forget it
```

In Termux the login name is no name (`u0_a123`), so set one there. In the Android app there is no login name: set yours with **Your name…** in the app's menu (⋮). A change you make to somebody else's change becomes yours.

In the file, the name is `data-by="Ann"` in the tag of a fix or of a note, and `by="Ann"` in the comment behind a changed equation. That comment also keeps the equation as it was, which a fix keeps in `data-was`:

```
$`E = m c^{2}`$<!-- mdBun:corrected by="Ann" was="E = m c^{3}" -->
```

`was` is left out where the file has the equation's first form already: under pdf2md's own mark above a displayed equation (`<!-- pdf2md:fix … -->`), and inside a fix. A warning or another alert box has a last line, `> <!-- mdBun:note by="Ann" -->`. A program that writes into your Markdown can say so the same way, so the page tells its changes from yours. `<!-- mdBun:improved -->` alone, as improvements were marked before, is still read.

#### Your editor

**Editor** opens the page's file in the editor you name, with the cursor at the start of what you selected: words, a formula, or anything 🔬 can find. With nothing selected it opens at the first paragraph the window shows.

Name the editor once, in a terminal:

```sh
md --editor kate                # an editor mdBun knows
md --editor 'konsole -e nvim'   # one that runs in a terminal, and the terminal to open
md --editor 'myedit --at {line}:{column} {file}'   # any other: say where the place goes
md --editor                     # which is set
md --editor ""                  # forget it
```

mdBun knows how these are told a line and a column: VS Code and its relatives (`code`, `codium`, `cursor`, `windsurf`), `zed`, `subl`, `kate`, `kwrite`, `gedit`, `geany`, `emacs`, `emacsclient`, `gvim`, `neovide`, and in a terminal `nvim`, `vim`, `hx`, `nano`, `micro` and `kak`. Any other editor is given `+line file`, which most understand. If yours needs something else, write the command out with `{file}`, `{line}` and `{column}` where they belong (`{byte}` is the column counted in bytes, as vim counts it).

With no editor named, mdBun uses `$VISUAL` or `$EDITOR`, as they were when the server started. An editor that runs in a terminal is opened in a terminal window: `$TERMINAL`, your desktop's own, or the first one found.

**In Termux the editor may be an Android app**, named by its package: `md --editor com.adeeteya.markdown_editor` (or `package/.Activity` for one screen of an app). Android is asked to show the file in that app, as `termux-open` asks for any app. Two things differ from an editor on a computer. An app cannot be told a line, so the file opens at its start. And the app is let read the file, not write it: what you change there reaches the file only if the app can save over it by its own means, with "Save as" onto a file in shared storage for instance. An editor that runs in Termux (`nvim`, `micro`) has neither limit; for those mdBun shows the command to paste.

**In the Android app the editor is another app**, picked with **Editor…** in the app's menu (⋮) from the apps that offer to open a Markdown or a text file. With none picked, the Editor button asks which, and keeps the answer. Here the app is let read the file and write it, so saving in the editor changes the file. It still cannot be told a line. Where Termux is installed, the editor may instead be one that runs in Termux, such as `nvim`: Termux runs it on the file, at the line of what you selected. [android/README.md](android/README.md) says what Termux needs for that.

**When mdBun cannot start the editor**, it shows the command that would, with a **Copy** button, for you to paste into a terminal. That happens when no editor is named, when the editor is not installed where the server looks, when it fails to start, and when it needs a terminal and there is none to open, as in Termux.

The editor is always the one named on your computer, never one named by a page: a Markdown file can hold a script, and a page must not be able to choose what is run. The setting is kept in `~/.config/mdBun/editor`.

### Math

mdBun reads math in four forms: `$…$` and `$$…$$`, and the two that GitHub shows correctly whatever the formula contains, ``$`…`$`` in a sentence and a block fenced with ```` ```math ````. All four look the same in mdBun. A displayed formula can stand in a quote or an alert box too, such as a warning of your own: each of its lines then begins with the quote's `>`, the fences included.

A formula in a sentence stays with what is written right against it: a comma, a full stop or a closing bracket behind it never begins the next line, and an opening bracket before it never ends one.

A displayed formula is fitted to the width it has, so that on a phone it need not be scrolled sideways and never runs into its number. A formula that is too wide is, in this order:

1. broken before its relation signs (`=`, `≈`, `→` and the like), the lines after the first lined up at the sign, its number beside it;
2. given the whole width, its number on a row of its own under it at the right;
3. broken before plus and minus signs too: first outside brackets, then inside them (a bracket set with `\left … \right` is closed at the line's end and opened again on the next, invisibly);
4. left as it is, to be scrolled sideways, if none of that is enough: a wide matrix, a long fraction or root.

Several equations on one line are parted before any of them is broken: each has a line of its own, lined up at their relation signs. What parts two equations is a space of a `\quad` or more between them, with or without a comma before it (`a = b, \quad c = d`, `a = b \qquad c = d`); a word between them (`\text{and}`) goes with the equation after it. Without a comma, the space has to follow an equation (something with a relation sign) or come before such a word, so the cells of a table's row or a label before a formula stay on their line. A space inside brackets, before a plus or minus sign between two terms, or after a relation sign does not part anything.

A formula already in lines (`aligned`, also inside the braces of a system or a `\boxed` frame) has its lines broken the same way. The number is taken from a `\tag{…}` at the formula's end, or from the text pdf2md writes there for GitHub. Formulas near what the window shows are fitted first, the rest while the browser is idle; turning the phone or resizing the window fits them again.

### Diagrams

A block fenced with ```` ```mermaid ```` is drawn as a diagram by [Mermaid](https://mermaid.js.org), as GitHub draws it: a flowchart, a sequence of messages, a timeline, states and the ways between them, and the other kinds Mermaid knows.

````
```mermaid
flowchart LR
    L["Lagrangian"] --> F["Feynman rules"]
    F --> A["Amplitude $$\mathcal{M}$$"]
```
````

You say what is connected to what, and Mermaid decides where everything goes, so it suits charts of boxes and arrows and not a drawing with exact places, such as a plot or a Feynman diagram. A formula goes between `$$` in a label in double quotes. The colours follow light and dark. A block Mermaid cannot read stays as written, with what Mermaid says is wrong under it. Mermaid is fetched from a CDN the first time a page has a diagram, and only the parts that kind of diagram needs. Mermaid leaves some of a diagram's colours for the browser to work out from the others, in ways only browsers since the end of 2023 know; in an older one, such as an e-ink tablet's, mdBun works them out itself, so that a pie chart or the words on an arrow in dark mode are not black.

### Tabs and reloading

Each file has its own address from its full path, such as `http://localhost:3000/home/me/book/toc.md`, so every tab can show a different file. A tab reloads only when its own file, or an image it shows, changes.

## Reading books from pdf2md

[pdf2md](https://github.com/colinkeenan/pdf2md) converts a PDF textbook into a folder of Markdown: one file per chapter, formulas as LaTeX, and the contents, index and footnotes as links. The two programs are made to work together.

* **Math in either form.** pdf2md can write formulas [for GitHub or in the standard form](https://github.com/colinkeenan/pdf2md/blob/main/MANUAL.md#math-github-or-standard). mdBun reads both and shows them the same, with equation numbers at the right margin.
* **Corrections that last.** What you change with mdBun's editing buttons is written in the marks that pdf2md [keeps when it converts the book again](https://github.com/colinkeenan/pdf2md/blob/main/MANUAL.md#correcting-and-annotating-a-book). Whether a change was made to match the original or [to improve it](#to-match-the-original-or-to-improve-it) is kept with it, and so is [whose change it is and what stood there before](#whose-change-it-is-and-what-it-was).
* **Equations to check.** pdf2md lists the equations it is least sure of in `check-equations.md`. mdBun adds a button for that list when the folder has one.
* **Index terms in blue.** Some words in a converted book are blue like links but do nothing when clicked. They are the words the book's index points to: pdf2md marks them so an index link can land on them, and mdBun colours every such mark. They are most noticeable in section titles.
* **Sentences that go on behind a picture.** Where a book breaks a sentence off for the pictures at the top of the next page, pdf2md writes the two parts in one block (`<div class="over-page">`) with the page's bar and the pictures between. mdBun sets the two parts as one run of words, so the line above the bar is filled to the right margin as on the printed page, and the sentence goes on under the last caption.
* **Tabs that say which book.** Every book has a "Contents" and a "Preface". A tab of a book's file is named by the author, the file's title and the book's: `Lucid "Chapter 4 Lagrangian Mechanics" Advanced Theoretical Physics`; for a course, by the school, which is left out of the title: `MIT "Readings" Relativistic Quantum Field Theory I`. Its icon has the book's own colour and the first letters of its title, so the tabs of one book look alike and unlike those of another. The title is the first heading of the folder's `book.md`; the author or school is in its first line, `<!-- pdf2md:by Lucid -->`, which pdf2md writes and you can change or add.
* **Type like the book's.** pdf2md names the type a book's text is set in, in a line of `book.md`: `<!-- pdf2md:font times -->` (Times and its kin), `computer-modern` (books made with TeX), or `scan` / `handwriting` (books with no type of their own). mdBun sets the prose of the book's files in a free type like it, served from its own `fonts/` folder (with each type's licence): STIX Two Text for Times, scans and handwriting, CMU Serif with TeX's math-italic Greek for Computer Modern. Every one has Greek letters that are not mistaken for Latin ones, as ν for v. A file of no book keeps your system's type, with only its Greek letters from STIX Two Text; any Markdown file can name a type itself with the same line among its first.
* **Lines as wide as the book's.** Where pdf2md has measured it, `book.md` also says how wide the PDF's lines are in the book's type: `<!-- pdf2md:measure 31.48em -->`. mdBun makes the text that wide instead of 760px, so most lines break where they break in the PDF. In a narrower window the text still fits the window. A paragraph the PDF sets in (`<!-- pdf2md:indent -->` right above it) has its first line set in by the book's indent (`<!-- pdf2md:indent 1.05em -->` in `book.md`).
* **Page markers** in a converted book open that page of the PDF in a new tab. A phone's browser would open the PDF at its first page whatever the link says, so there mdBun shows the PDF in a viewer of its own (pdf.js, loaded from a CDN like KaTeX), which goes to the page. A browser too old for pdf.js gets its build for older browsers, so the viewer also works in the app on a tablet whose browser view is no longer updated; where it can't show the PDF, it says why.

In pdf2md's window, enter `md` as the Reader and "Open Book" starts mdBun on the book.

## Installing

The [README](README.md#install) has the commands for Linux and the steps for the Android app. [android/README.md](android/README.md) says what the app does differently from `md` (its menu, Open with, the trash) and how to build it yourself; in the app, **Help** in the menu (⋮) shows it, and this manual.

`bun run build` makes the `md` command for your computer and puts it in the `build/` folder: it writes in where you cloned mdBun and where Bun is, so there is nothing to edit. `install` then copies it to where your system finds it. Run both again if you move the cloned folder.

### Linux

Of the README's commands, the second installs the `md` command. The third adds mdBun to your desktop, so a file manager can open `.md` files with it; to finish, make mdBun the default application for `.md` files in your file manager. The fourth installs its icon.

`md` works in a terminal only if `~/.local/bin` is on your PATH. Not every distribution puts it there: check with `echo $PATH`. If it is missing, add `export PATH="$HOME/.local/bin:$PATH"` to `~/.profile` (zsh: `~/.zprofile`), or to `~/.bashrc` or `~/.zshrc`; in fish, run `fish_add_path ~/.local/bin`. Opening files from the file manager works without it.

The desktop file also offers mdBun under **Open With** for folders. To keep your file manager as the default for folders, run `xdg-mime default org.kde.dolphin.desktop inode/directory` (with your file manager's desktop file) and then `update-desktop-database ~/.local/share/applications`.

mdBun's icon is a bun fresh from the oven, carrying the Markdown mark. For another, such as your icon theme's `text-markdown`, change the `Icon=` line of the installed desktop file.

**A package for Arch Linux and its relatives.** The package `mdbun-git` is [in the AUR](https://aur.archlinux.org/packages/mdbun-git), for an AUR helper to install (`yay -S mdbun-git`, `paru -S mdbun-git`). Without one, `makepkg -si` in the `arch` folder builds the same package and installs it with pacman, which also installs what mdBun needs (Bun, `curl`, `psmisc`, `xdg-utils`). The package is made from the newest commit on GitHub, not from your clone: `md` goes to `/usr/bin`, the server and its type to `/usr/share/mdbun`, and this manual to `/usr/share/doc/mdbun-git`, where `md /usr/share/doc/mdbun-git/MANUAL.md` shows it. To update, let the helper update it or run `makepkg -si` again, and then `md --stop`, so that the next `md` starts the new server. `pacman -R mdbun-git` removes it. Don't have both this and a `md` in `~/.local/bin`: the one earlier on your PATH is the one that runs.

### Termux on Android

Install [Bun](https://bun.sh) and `curl`, and clone this repository. The commands below are run in the cloned folder.

1. Allow Termux to display over other apps and to run in the background without battery limits.
2. Build `md`. Bun runs through `grun` in Termux, so start the build script with bash. It makes the Termux form of `md`, which expects Bun at `~/.bun/bin/bun`. You may need to install packages to get `grun` and `curl`.

   ```bash
   bash build.sh
   ```

3. Install it, and make it what Termux runs when another app sends it a file:

   ```bash
   install -Dm755 build/md $PREFIX/bin/md
   mkdir -p ~/bin
   ln -s $PREFIX/bin/md ~/bin/termux-file-editor
   ```

4. In a file manager such as Fluffy, tap a `.md` file, open it with Termux and choose "Edit". The file appears in your default browser.

**A home screen icon for a folder.** One tap on the icon shows the folder's listing in your browser.

1. Install [Termux:Widget](https://github.com/termux/termux-widget), which runs a script from `~/.shortcuts` when you tap its icon. Get it from the same place as Termux (F-Droid or GitHub): the two apps must be signed with the same key.

2. Make the script. In `tasks` it runs in the background, with no terminal window:

   ```bash
   mkdir -p ~/.shortcuts/tasks
   cat > ~/.shortcuts/tasks/Documents <<'EOF'
   #!/data/data/com.termux/files/usr/bin/sh
   exec "$PREFIX/bin/md" ~/Documents
   EOF
   chmod 700 ~/.shortcuts ~/.shortcuts/tasks
   chmod +x ~/.shortcuts/tasks/Documents
   ```

   `~` is Termux's own home folder. For the phone's Documents folder, run `termux-setup-storage` once and use `~/storage/shared/Documents` in the script.

3. Give it mdBun's icon: a PNG with the script's name, in `~/.shortcuts/icons`. Run this in the cloned folder, before the next step, because the widget takes its icon when you add it:

   ```bash
   mkdir -p ~/.shortcuts/icons
   chmod 700 ~/.shortcuts/icons
   cp icon.png ~/.shortcuts/icons/Documents.png
   ```

4. Long-press the home screen, choose Widgets, drag the Termux:Widget shortcut (the small one, not the list) onto the screen and pick `Documents`.

The server keeps running with no Termux window open, and after you swipe Termux:Widget away. `md` takes Termux's wake lock for that, which Termux's notification shows as "wake lock held"; without it, Android freezes the server after some pages. `md --stop` gives the lock back.

If a tap does nothing, move the script up to `~/.shortcuts/Documents`: there it runs in a terminal, where you can read the error.
