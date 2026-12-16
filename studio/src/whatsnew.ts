// What's new: shown once, the first time someone opens Studio after pulling a change they would notice.
// Shipping such a change? Add an entry at the TOP with a new id (the date, plus a letter for a second one that day).
// Plain words, one line each, what the person can now do and where to find it. Leave out internals.

export interface WhatsNew { id: string; date: string; items: string[] }

export const WHATS_NEW: WhatsNew[] = [
  {
    id: '2026-12-07',
    date: 'Dec 7, 2026',
    items: [
      '**Studios.** The board menu (top left) lists your Studios (Work, Personal, a client...) on the left and that Studio\'s boards on the right.',
      '**Use stays on until you say Done.** After **Use** on a web page you can still drag the board, hold Space to move around, pinch to zoom, and scroll past the page. The green bar at the top has **Done** (or press Esc).',
      '**Rename and move boards.** Hover a board: the pencil renames it, the folder arrow moves it to another Studio (or type a new one). You can also drag a board onto a Studio. Double-click a Studio to rename it.',
    ],
  },
  {
    id: '2026-12-05',
    date: 'Dec 5, 2026',
    items: ['**Find your exports.** Every export now says where it saved (your Downloads folder) and has a **Show in Finder** button that opens the folder with the file selected.'],
  },
  {
    id: '2026-12-03',
    date: 'Dec 3, 2026',
    items: [
      '**Drag a frame out of a section and it is out.** Sections no longer stretch or appear on their own when you move frames.',
      '**Updates in one click.** When a new version of Studio is on GitHub, a bar at the top says so: **Update** gets it and restarts Studio for you.',
      '**Archive any frames.** Right-click a frame, or several selected frames, then **Archive**. **Archived** (top left) puts them back.',
    ],
  },
  {
    id: '2026-12-02',
    date: 'Dec 2, 2026',
    items: [
      '**Big boards are faster.** Frames you are not working on show as still pictures, and only the ones you zoom in on run live.',
      '**Archive a section.** Click a section’s name, then **Archive section**. It leaves the board and stops loading. **Archived** (top left) puts it back exactly. Files are never moved.',
      '**Notes on any design or clip.** The small **i** on a frame (or **How to use** under a clip) opens notes on when and how to use it. Agents read the same notes.',
      '**Use a web page on the board.** Pages (emails, libraries, old artifacts) show **Use** on their label: click, scroll and type in them. Esc to stop.',
      '**Every board folder has an INDEX.md**, so an agent sent to the folder knows what is on the board.',
      '**Glass panel** in the right panel: frost, tint, light, angle and edge for glass tiles, with Clear, Frosted and Dark presets.',
      '**Shadows** on text and cut-outs follow the letters and shapes, with no box behind them.',
      '**Resizing inside a frame** no longer pushes the pieces next to it. **Clip content** (in Position) hides what spills out of a box.',
      '**K (scale)** now scales the spacing inside too, so a tile keeps its proportions.',
      '**Exports go straight to Downloads.**',
      'Approve and Deny cards are gone from the chat panel.',
    ],
  },
]

const KEY = 'studioWhatsNew'
/** The entries this browser has not seen yet, newest first. */
export function unseen(): WhatsNew[] {
  let seen = ''
  try { seen = localStorage.getItem(KEY) || '' } catch { /* private window */ }
  const at = WHATS_NEW.findIndex((w) => w.id === seen)
  return at === -1 ? WHATS_NEW.slice(0, 1) : WHATS_NEW.slice(0, at)
}
export function markSeen() {
  try { localStorage.setItem(KEY, WHATS_NEW[0]?.id || '') } catch { /* private window */ }
}
