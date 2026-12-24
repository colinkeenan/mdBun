# mdBun

mdBun shows Markdown files in your browser, as pages you can read, search and write in. It has two uses:

* **[Taking notes](#taking-notes)**: a folder of Markdown notes, with math, written in the browser.
* **[Reading textbooks](#reading-textbooks)** that [pdf2md](https://github.com/colinkeenan/pdf2md) converted from PDF, and correcting them as you read.

It runs on Linux, on [Bun](https://bun.sh) with no other dependencies, and on Android as an app. The [manual](MANUAL.md) has the details of everything below.

## Taking notes

Run `md` on a folder, or open the Android app, and the folder's notes are listed in your browser.

![Writing a note: the Markdown in a box across the window, and under it how it will look](screenshots/write.png)

* **＋ New** makes a note or a folder. A new note opens in **Write**: the Markdown you type in a box across the window, and under it how it will look.
* **✏️** on a note's page lets you change it: **Write** for the whole note, **Edit text** for the paragraphs of what you selected, a click on an equation for its TeX.
* **Markdown help** and **LaTeX help** show examples of what you can write, each beside how it looks. Click one to put it into your note.
* **📂** on any page lists the folder's notes and searches through all of them.
* **🗑 Delete** moves a note to the trash.

A note is a plain `.md` file in a folder of yours, and mdBun writes nothing into it but what you type. It can have what GitHub's Markdown has (tables, footnotes, alert boxes, highlighted code, diagrams written for [Mermaid](https://mermaid.js.org)) and math in TeX. Links between notes work, a note opens where you stopped reading it, and its page reloads when the file changes.

## Reading textbooks

[pdf2md](https://github.com/colinkeenan/pdf2md) converts a PDF textbook into a folder of Markdown: a file per chapter, formulas as LaTeX, and the contents, index and footnotes as links. Run `md` on that folder, or enter `md` as the Reader in pdf2md's window and press "Open Book". To try it without a PDF of your own, clone pdf2md and run `md pdf2md/samples/mit-quantum-theory-1`: two converted courses of MIT OpenCourseWare are in its `samples` folder.

**On a computer**, in a browser window half the screen wide:

![A page of lecture notes in mdBun on a computer](screenshots/book.png)

**On a phone**, the same place in the notes:

<img src="screenshots/phone.png" width="432" alt="The same place in the notes on a phone">

* **It reads like the book.** The text is set in a type like the book's, in lines as wide as the book's, with equation numbers at the right margin. A formula too wide for the window is broken into lines that fit, so a phone need not scroll sideways.
* **Links show where they lead.** A link from the contents, the index or a footnote scrolls its target to the middle of the window and flashes it, and ↩️ takes you back. A page marker opens that page of the PDF.
* **You can correct it.** With ✏️ on, click an equation to correct its TeX, or select words to fix them. A change says whose it is and what stood there before, can be undone, and is kept when pdf2md converts the book again.
* **Changes to the book itself stand out.** A change is either to match the original, where the conversion went wrong, or to improve it, where the book did. Improvements are purple on every page, and show the original when pointed at.
* **You can add to it**: a collapsible note, or a warning box, after any paragraph.
* **Equations to check** opens pdf2md's list of the equations it is least sure of.

**Correcting an equation**: its TeX in colour, and under it how it will look.

![The dialog for correcting an equation](screenshots/equation.png)

The pages shown above are from Andrew Turner's lecture notes for [8.321 Quantum Theory I](https://ocw.mit.edu/courses/8-321-quantum-theory-i-fall-2017/) on MIT OpenCourseWare, which are under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).

**Beside the Kindle app**, on the same phone, at Theorem 2 of the first chapter of Sakurai and Napolitano's *Modern Quantum Mechanics*. On the left is the Kindle edition, where the formulas come out much smaller than the text. On the right is mdBun, showing a PDF of the book that I found on the internet, as pdf2md converted it.

<p><img src="screenshots/kindle.png" width="49%" alt="The theorem in the Kindle app: the formulas are much smaller than the text"> <img src="screenshots/kindle-mdbun.png" width="49%" alt="The same theorem in mdBun: the formulas are the size of the text"></p>

The book is under copyright. A page of it is shown only to compare the two displays: see [screenshots/README.md](screenshots/README.md).

## Install

### Linux

Install [Bun](https://bun.sh), `curl` and `fuser` (package `psmisc`), clone this repository, and run in the cloned folder:

```sh
bun run build
install -Dm755 build/md ~/.local/bin/md
install -Dm644 build/mdBun.desktop ~/.local/share/applications/mdBun.desktop
install -Dm644 icon.svg ~/.local/share/icons/hicolor/scalable/apps/mdBun.svg
```

That installs the `md` command, which needs `~/.local/bin` on your PATH, and adds mdBun to your desktop with its icon. To open `.md` files by clicking them, make mdBun their default application in your file manager. Run the commands again if you move the cloned folder. The manual has [more on this](MANUAL.md#linux).

On Arch Linux and its relatives you can install a package instead, which also brings in Bun and the rest: [`mdbun-git`](https://aur.archlinux.org/packages/mdbun-git) from the AUR, or `makepkg -si` in the `arch` folder.

### Android

The app carries Bun itself and needs no Termux. It is for 64-bit phones with Android 10 or later.

1. On the phone, download `mdbun.apk` from the [latest release](https://github.com/colinkeenan/mdBun/releases/latest).
2. Open it. Android asks you to allow installing apps from your browser (or the app you opened it from); allow it, and go back to install. Google Play Protect may say it doesn't know the app: choose to install anyway.
3. Open **mdBun**. It asks for **All files access**, which it needs to read and write your Markdown files, and to show a notification while its server runs. It starts on your Documents folder.

A new version installs over the old one in the same way. What the app does differently from `md`, and how to build it yourself, is in [the app's own README](android/README.md); on the phone, **Help** in the app's menu (⋮) shows it, and the manual. mdBun also runs [in Termux](MANUAL.md#termux-on-android).

## Commands

```sh
md notes.md        # show a file, or start a new note of that name
md book/           # list a folder's Markdown files
md                 # the same, for the current folder
md --stop          # stop the server
md --name Ann      # name yourself: your changes to a book are marked as yours
md --editor kate   # name your editor, for the page's Editor button
```

The first `md` starts a server on `localhost:3000`, which only your own computer can reach, and opens a tab; later ones open another tab. The server runs until you stop it. Math, code highlighting, Mermaid and the PDF viewer on a phone are loaded from a CDN, so they need an internet connection.

## History

The first `server.ts` was written in a chat with Claude: a Markdown-to-HTML server on Bun's built-in Markdown, with math and expandable content. Colin Keenan wrote the `md` script and the desktop file. Since November 2026 the rest has been written by Claude in [Claude Code](https://claude.com/claude-code) (Opus 5.5, then Fable 5.2), working from his requests. Each commit says which model wrote it.

## Licence

Copyright (C) 2026 Colin Keenan

mdBun is free software under the GNU Affero General Public License, version 3 or later. It comes with no warranty. See [LICENSE](LICENSE) for the full text.

Three of the screenshots show MIT OpenCourseWare's notes and are under that course's licence instead, and two show a page of a book that is under copyright: see [screenshots/README.md](screenshots/README.md).
