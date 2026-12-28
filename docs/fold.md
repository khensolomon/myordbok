# A screen that folds

How the app behaves on a phone whose screen folds (iPhone Duo, the Android
foldables): what is kept when it opens and closes, how the fold is learnt,
and what is laid out for it. The rules are `app/core/fold.js`; the page's
side is `app/core/fold-page.js`; the styles are the "a screen that folds"
section of `app/styles/app.css`.

## The place is kept

Closed, an iPhone Duo is 466 points wide; open, 669 by 951. Either way the
app is a phone's (the tab bar; under 1024 px), but the text is set again at
the new width, and a scroll position is a number of pixels: a reader
half-way down an entry would find themselves several meanings on.
`keepPlace` notes the block at the top of the page as the reader scrolls
(a heading, a meaning's gloss, a list item, a tile…), how far down it
starts and how wide the window was, and puts the page back at that block
when the width changes: a fold, a turn of the device, a window resized. It
puts back for a moment (until twelve frames have passed with nothing to
move), because a layout can be drawn again a frame or more after the window
changes; the reader's own hand on the page ends it at once. The place is
noted a moment after the page moves, not on every scroll event. Height
alone (a keyboard) moves nothing, a page at its top has nothing to keep,
and a place noted on one page is not used on the next. A page too short to
bring the block back to the top stays where it stopped.

## Where the fold is

A fold is two segments of the screen, as the Viewport Segments API gives
them, and a posture, as the Device Posture API gives it. `foldOf` turns the
two into one of three:

| Fold | When | Layout |
|---|---|---|
| `none` | one segment, or a report that is not two rectangles | as on any screen |
| `book` | two segments side by side, each at least 240 px wide | the page read on the first half, nothing under the fold |
| `tabletop` | two segments one over the other, posture `folded` | nothing laid out for it yet; the marks are set |

A fold across the screen with the device held flat is `none`: the screen is
one page.

The report comes from one of two places.

1. **The browser.** Where `visualViewport.segments` and
   `navigator.devicePosture` exist they are read, and read again when the
   viewport or the posture changes.
2. **The app's native side.** An app's web view on iPhone Duo has neither
   API. On iOS 27.1 the web-sheet plugin
   (`src-tauri/plugins/tauri-plugin-web-sheet`) asks UIKit what the system
   keeps (`reservedRegions`) and sends it after each load and each change
   of layout:

   ```js
   window.dispatchEvent(new CustomEvent('myordbok:regions', { detail: {
     width, height,                                   // the web view, in points
     occlusions: [{ x, y, width, height, active }],   // camera, clock and battery
     divisions:  [{ x, y, width, height, active }],   // the fold
   } }));
   ```

   A division is active only while the device is partly folded;
   `reportOfRegions` turns an active one into two segments and the posture
   `folded`, and an inactive one into a screen in one piece. Any other
   shell may send the fold directly:

   ```js
   window.dispatchEvent(new CustomEvent('myordbok:fold', { detail: {
     segments: [{ x, y, width, height }, { x, y, width, height }], // or null: one piece
     posture: 'continuous', // or 'folded'
   } }));
   ```

   Rectangles are in CSS pixels of the viewport. What was last sent stands,
   and is taken over the browser's own report. A `detail` that is not an
   object throws.

The page sets `body[data-fold]` (`book` or `tabletop`), `--fold-at` (where
the first half ends) and `--fold-gap` (what lies between the halves).

## Open like a book

Under the phone's layout, the page is read on the first half: `main`, the
search bar and the footer's inner are no wider than `--fold-at`, and the
tab bar floats in the middle of that half. The second half, past the gap,
is the search box's column — `.book-page`, `core/book.js`: the box's list
is moved there while the phone is open and back into the box when it
closes, and the box is told it is a column. So the second page shows the
matches while the reader types (nothing drops over the entry), the words
around the entry at rest, and the recent searches on other pages — the Mac
window's column (`core/column.js` holds what the two share: what the
column shows at rest, and the row of the page open marked `aria-current`).
Each page scrolls on its own, and the entry's headword keeps the top of the
first page (sticky under the search bar). The definition's aside, which the
second half held before, sits under the entry again. Nothing is drawn under
the fold.

The column follows the page (`core/column.js`): on an entry the words
around it; on the grammar its contents, every topic with the open one
marked, so the grammar reads as a book — contents left, topic right; on
Home the recent searches and then the words due for practice today (kept
on the device). Elsewhere the recent searches.

Standing half open (tabletop, `body[data-fold="tabletop"]`), a quiz is
answered on the flat half: the choices, the typed answer and Next are
fixed below the fold, two choices to a row and big under the thumbs, and
the question is scrolled onto the upright half as each is asked
(`core/book.js`); the keyboard rises over the flat half only. Other pages
read on as one.

On a screen wide enough for the sidebar or the classic layout (1024 px and
up) the fold is marked and nothing else is done: no folding device that
wide has been seen.

## What has been tried, and what has not

- Tried, in `tests/fold.test.js` and `tests/e2e/`: the rules; the place
  kept from 466 to 669 points; the book layout from the report the Duo's
  simulator gives (the entry left of 455.5, the second page past 495.5
  with the words around the entry and then the matches typed, the tab bar
  in the first half, the list back in the box when closed), in Chromium.
- Tried too: the grammar's contents on the second page, Home's column,
  and the tabletop quiz with its choices below the fold, in Chromium with
  the simulator's numbers.
- Not tried: the browser's own two APIs (written to their specifications,
  never run against a device that has them); the iOS plugin's report on a
  device or in the simulator (the code is the one proven in
  laisiangtho/scripture, with the event renamed); the open Duo turned on
  its side; the keyboard over the flat half; and any real folding device.
