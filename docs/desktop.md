# The Mac window

How the app is set out when it runs on a computer: the frame around the
website's pages, as a Mac app's. The frame is `app/core/desktop.js`; its
styles are `app/styles/desktop.css`, every rule scoped to
`html[data-app="desktop"]`; the window itself is
`src-tauri/tauri.macos.conf.json`. The pages are the website's, unchanged; the room the website keeps on
`body` for its tab bar or rail (`--tabs-room`, `--nav-room`) is zero here.
The design was settled on the canvas first (the approved boards: 1280, 900,
640 and 400 wide).

## The frame

The platform is marked on `<html data-app="desktop">` by the splash's
inline script before `main.js` runs (`scripts/build.js`, appSplash), so the
frame is built before the first page is drawn. `startDesktop` moves the
search field (`<mo-search id="search">`) out of the website's bar into the
frame, hides the website's chrome (the header, the tab bar, the footer, the
title bar, the search bar) and wraps the page in three parts:

- **The list**, a column at the left (220–380 px, the edge drags; a button
  or ⌘⌥S folds it; both kept on the device as `mo:mac-list` and
  `mo:mac-list-width`). The traffic lights sit in its first 52 px (the
  window's title bar is overlaid, its title hidden, the lights placed as
  Finder's), with the list's toggle at the right end of that strip while
  the list is shown; folded, the toggle moves into the toolbar, and in a
  compact window it is not offered at all. Under them, the
  search field; under that, the results as the reader types, or the recent
  searches when the field is empty. The row of the word being read is
  marked `aria-current`. In this column the search box is told
  `search.column = true` (`app/reader/search-box.js`): the list stays open
  when the field loses focus, is not fitted to the viewport, and keeps its
  rows while new ones load.
- **The toolbar**, on the content, 52 px, holding nothing but navigation:
  at the left the list's toggle (once folded) and back and forward
  (⌘[ ⌘]); at the right, before the person button, the four sections Home,
  Grammar, Practice and Liked (⌘1–4; the icons the tab bar draws), so they
  keep one place whatever the window does. The person button opens Settings
  (⌘,; the page the phone calls More — its own window is a follow-up). The
  section lights as soon as `body[data-route]` changes. When nothing is left
  between the navigation and the sections — measured, not guessed from the
  width — and always in a compact window, the sections fold into a » menu
  in their place. The entry's actions (Listen, Liked, Share) stay on the
  headword, Liked beside Listen, never here; ⌘L and ⌘D reach the first
  entry's. ⌘F (and ⌘K, the website's) puts the cursor in the search field;
  Esc gives it back to the page.
- **The page**, `main#view` inside `.mac-main`, which scrolls on its own
  (`pageScroller()` in `app/core/scroll.js` returns it) and is a container
  (`container: page / inline-size`), so the page lays itself out by the
  column's width, not the window's. The toolbar is sticky and gains a
  hairline once the page has scrolled (`body[data-scrolled]`). An entry's
  headword sticks under the toolbar; the definition's aside sits beside the
  entry only when the column is at least 880 px wide, under it otherwise.

## The column at rest

While the field is empty, or holds the word of the page open, the column
shows what `search.idle()` gives (`core/column.js`, shared with the phone
opened like a book, docs/fold.md; read by search-box.js): with an entry open, **the words around it** — the
alphabetical neighbours from the word list kept on the device
(`around()` in `app/data/offline.js`: a few before, the word's own place,
the words after), under the heading "Around “love”", the open word marked
`aria-current`. It is a paper dictionary's page: the next word is one
click or one arrow key away, and it needs no request. On other pages the
column shows the recent searches, and Home drops its own Recent on the Mac
(`.home-recent`): the column owns the reader's words, Home keeps the
dictionary's. The foot, pinned at the bottom and gone when the column is
under 440 px tall (a container query), says what is on this Mac: the two
word lists' sizes, or that they are not here yet.

## The search field's hint

WebKit's search field keeps its own text position unless `appearance:
none`, and even then a placeholder that mixes English and Myanmar sits off
centre: the Myanmar font's line is taller, and one line box holds both.
In the window the placeholder is transparent and `.search-hint`
(search-box.js) shows the same words instead, each script in a span of
its own with `line-height: 1`, centred by flex, hidden once anything is
typed (`input:not(:placeholder-shown) ~ .search-hint`).

## The menu bar and the window

The app has a menu bar of its own (`menu_bar` in `src-tauri/src/lib.rs`):
MyOrdbok (About, Settings… ⌘,, Services, Hide, Quit), File (Print… ⌘P,
Close), Edit (the web view's editing, then Find a Word ⌘F), View (the
list ⌘⌥S, full screen), Go (Back, Forward, the four sections ⌘1–4), Word
(Listen ⌘L, Like ⌘D), Window and Help (About the Dictionary and Privacy,
the website's pages in the window; the website itself). "About MyOrdbok"
is the Mac's standard panel — icon, name, version from the bundle, the
copyright and a line of credits — as the guidelines want it; the About
page is under Help. Each item is sent to the page as the event
`mo:menu` with the item's id, and `act(id)` in desktop.js does what the id
names — the same function the keys call, so the menu and the keyboard
cannot drift apart. The menu's accelerators are those keys, so in the app
the menu hears them first. The window's size and place are remembered
between runs (`tauri-plugin-window-state`, Rust only).

Dragging the window by its toolbar or the list's top strip
(`data-tauri-drag-region`) is a command of the window, which the
capability must allow: `core:window:allow-start-dragging`
(`src-tauri/capabilities/default.json`; `core:window:default` leaves it
out). A word in a page, double-clicked, is looked up, as in Dictionary.app
(not in a link, a button, a field or the headword; one word of either
script). Printed (⌘P), the page is the entry alone in one column, without
the list, the toolbar, Listen or Liked (`@media print`, desktop.css).

The window's own settings (`src-tauri/tauri.macos.conf.json`, merged into
`tauri.conf.json` on macOS only): the title bar overlaid and its title
hidden, the traffic lights placed as Finder's (`trafficLightPosition`),
the smallest size 400 × 400, and the Mac's icon `src-tauri/app-icon.icns`.
macOS before 26 rounds nothing: the picture itself is the rounded square
of Apple's grid (824 of 1024, a squircle) with its shadow, at every size
the .icns holds, written by `node scripts/app-icon.js render` (the format
is a list of PNGs).

## Compact

Under 600 px the window is compact (`body[data-compact]`): the list folds,
the search field moves into the toolbar and takes its width, and the
suggestions open under it as a popover of the field's own width and
radius. The window's smallest size is 400 × 400, because learners keep the
dictionary beside their work on half a laptop's screen; nothing switches
to the phone's tab bar. Growing past 600 brings the list back as it was.

## Follow-ups

Settings (⌘,) as its own small window; the list column's translucency
(vibrancy needs a transparent window, which on macOS means
`macOSPrivateApi`, and the App Store refuses private API — so not until
Tauri offers it without); look-up from any app (a global shortcut and a
Services entry); workspace routes with a rail in place of the list column.

## Checking

`make test-e2e` runs `tests/e2e/desktop.test.js` in Chromium with the
platform marked as the splash marks it: the list column holds the search
and its results, the toolbar the four sections, every headword its Listen
button, and a 520-wide window folds the list, puts the search in the
toolbar, and unfolds when it grows.
