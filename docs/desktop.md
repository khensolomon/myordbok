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
  the list's toggle (once folded), back and forward (⌘[ ⌘]), a separator, the four
  sections Home, Grammar, Practice and Liked (⌘1–4; the icons the tab bar
  draws), and the person button at the right (⌘, opens it; Settings as its
  own window is a follow-up). The section lights as soon as
  `body[data-route]` changes. When the sections do not fit beside the
  person button — measured, not guessed from the width — they fold into a
  » menu. The entry's actions (Listen, Liked, Share) stay on the headword,
  never here; ⌘L and ⌘D reach the first entry's.
- **The page**, `main#view` inside `.mac-main`, which scrolls on its own
  (`pageScroller()` in `app/core/scroll.js` returns it) and is a container
  (`container: page / inline-size`), so the page lays itself out by the
  column's width, not the window's. The toolbar is sticky and gains a
  hairline once the page has scrolled (`body[data-scrolled]`). An entry's
  headword sticks under the toolbar; the definition's aside sits beside the
  entry only when the column is at least 880 px wide, under it otherwise.

## Compact

Under 600 px the window is compact (`body[data-compact]`): the list folds,
the search field moves into the toolbar and takes its width, and the
suggestions open under it as a popover of the field's own width and
radius. The window's smallest size is 400 × 400, because learners keep the
dictionary beside their work on half a laptop's screen; nothing switches
to the phone's tab bar. Growing past 600 brings the list back as it was.

## Follow-ups

Settings (⌘,) as its own window; the app's native menus; the window's
size and place remembered (the window-state plugin); workspace routes with
a rail in place of the list column.

## Checking

`make test-e2e` runs `tests/e2e/desktop.test.js` in Chromium with the
platform marked as the splash marks it: the list column holds the search
and its results, the toolbar the four sections, every headword its Listen
button, and a 520-wide window folds the list, puts the search in the
toolbar, and unfolds when it grows.
