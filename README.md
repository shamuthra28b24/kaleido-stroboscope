# Kaleido Stroboscope

A three-level optical puzzle game built with Canvas, CSS, and plain JavaScript.

## Run locally

Open `index.html` in a current desktop or mobile browser. There is no build step and no runtime package dependency. Node.js is only needed for the test suite.

## How to play

Compare the live rings with the target pattern. Select a ring or mirror by clicking it, then use the arrow keys or the turn buttons. In the Mirror Labyrinth and Stroboscopic Paradox, align all three mirrors with the target path as well.

The board has a move limit and a countdown timer. Fire the strobe with **Space** or the **STROBE** button during the bright pulse on the target flash. Solve the full pattern and timing lock to unlock the next puzzle.

| Control | Action |
| --- | --- |
| Click a ring or mirror | Select it |
| Left / Right Arrow | Rotate selected object |
| 1–6 | Select a ring |
| Shift + 1–3 | Select a mirror |
| Space | Fire the strobe |
| U | Undo the previous turn |
| H | Show a non-consuming hint |
| R | Reset the current puzzle |
| P or Escape | Pause or resume |

Progress and personal bests are stored in this browser using local storage. If storage is unavailable, the game remains playable and the menu explains that progress is session-only. The timer pauses when the page is hidden. Canvas ring drift follows the operating system's reduced-motion preference.

## Project layout

- `index.html` contains the menu, status bar, controls, and overlay.
- `style.css` contains the responsive neon interface.
- `game.js` contains puzzle data, state transitions, controls, timing, progress saving, and Canvas rendering.
- `tests/game.test.cjs` checks all three playable solutions and move budgets, timing locks, mirror routing, controls, pause behavior, accessibility helpers, progress saves, and storage fallback using Node.js built-ins.

Run `npm test` to execute the game logic tests, or `npm run check` to run the JavaScript syntax check followed by the full test suite.
