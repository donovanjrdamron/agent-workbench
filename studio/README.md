# Studio

A Figma-style canvas over the agent's own HTML files. **The HTML file is the design.** Nothing is converted.

- **Editor:** http://127.0.0.1:4517. Runs always as launchd `com.local.studio` (`~/Library/LaunchAgents/com.local.studio.plist`): starts at login, restarts itself if it stops. After a server change: `launchctl kickstart -k gui/$(id -u)/com.local.studio`. Never start a second copy by hand. Log: `~/Library/Application Support/Studio/server.log`.
- **iCloud:** this repo sits in iCloud Documents, and macOS moves files it hasn't used lately to the cloud. A launchd job can't download them (error -11, EDEADLK), so the plist starts Studio through `~/Library/Application Support/Studio/icloud-ok`, which allows it and then runs tsx. Its source is `bin/icloud-ok.c`; build it with `clang -O2 -o ~/Library/Application\ Support/Studio/icloud-ok bin/icloud-ok.c`. The plist's ProgramArguments are `[icloud-ok, node_modules/.bin/tsx, server/index.ts]`.
- **A board** is any folder of HTML designs (a static ad batch, an email set, a carousel). Each HTML file is one frame on the canvas.
- **Editor state** (board list, layouts, baselines, version history): `~/Library/Application Support/Studio/`. Local disk on purpose, never a cloud-synced folder.
- **Exports:** `~/Downloads/` (slices in a `<design>-slices` folder there) unless `--out` says otherwise.
- **How to build designs that stay editable:** [`AUTHORING.md`](AUTHORING.md). Run `studio check <board> <design>` before handing a design over.

## Why it works this way

Agents design in HTML and CSS: masks, transforms, flexbox, mixed type in one line, inline SVG. An audit of ~340 recent files showed any other format loses some of that. So the editor renders each file live in the browser and writes the user's hand edits back into that same file as the smallest possible change.

- **Agent:** writes and edits HTML files exactly as before. Saving a file updates the canvas within 2 seconds.
- **You:** clicks any element to move, resize, restyle or retype it. Each edit lands as an inline style or text change on that one element. Every other byte of the file stays the same.
- **Export** renders the real file in headless Chromium. Output is pixel-identical to the canvas.

## Agent workflow

`apps/studio/bin/studio help` lists every command.

```bash
S=apps/studio/bin/studio

$S boards                                   # boards and their folders
$S board add "Batch 06" "<folder>"          # put a folder of HTML designs on the canvas
$S board close "Batch 02"                   # put a finished board away (nothing is deleted)
$S board open "Batch 02"                    # bring it back

# before editing a design the user has touched
$S changes "Batch 06"                       # what the user changed since your last write, element by element
$S diff "Batch 06" E-us-vs-them             # the same as a diff of your file
$S comments "Batch 06"                      # notes the user pinned on the canvas, with the element under each
$S selection                                # the element the user has selected right now, with file and line

# work: just edit the HTML files. These help.
$S tree "Batch 06" E-us-vs-them             # outline: line, element, text, inline style
$S new "Batch 06" F-new-angle --size 4x5    # scaffold a blank ad, or write the file yourself
$S copy "Batch 06" F-new-angle ads/F-new-angle/index-9x16.html
$S shot "Batch 06" F-new-angle              # half-size PNG to look at
$S reply "Batch 06" c_ab12cd "Made the 99% bigger and red" --resolve

# ship
$S export "Batch 06" F-new-angle --scale 2 --out "<Board Picks folder>"
$S export-all "Batch 06" --scale 2 --out "<folder>" --match "F-"
$S export "Emails" restock-A --width 600 --format png     # emails render full length
```

Rules for agents:

- **Build to `AUTHORING.md`.** One real element per piece, directly in `.ad`, placed with `left`/`top`. `studio check` must come back clean.
- **Read before you write.** Run `studio changes` and `studio comments` first. The user's tweaks and notes are the brief.
- **Keep the user's tweaks.** They are inline styles on the element (`style="translate:0px 71px;font-size:64px"`). When you rewrite a file, carry them over or fold them into your CSS. Do not regenerate the file from scratch and drop them.
- `translate` on an element means the user dragged it. Fold it into `left`/`top` if you like.
- Reply to each comment you act on and resolve it.
- Look at your work with `studio shot` before saying it is ready.
- An ad's artboard is its `.ad` element (or any element with `data-artboard`). Files without one are treated as pages and render full length.

## Closed boards and idle boards

Studio only spends effort on boards in use. The server scans the folder of every board it has in memory every 2 seconds, so boards are kept out of memory when nobody needs them.

- **Close a board** when it is done: the × beside the board switcher, or `studio board close <name>`. It leaves the switcher and is no longer loaded or scanned. Nothing is deleted: the folder, the designs, the board's state and its version history stay exactly as they are (it is one `closed` flag in `boards.json`).
- **Reopen it** with one click under **Closed boards** in the left panel (collapsed, names only), with `studio board open <name>`, or by opening its `?board=` link.
- **Every command still works on a closed board by name** (`studio plan`, `designs`, `export`…). It is loaded for that call and dropped again afterwards. The first load of an old board whose folder Dropbox keeps online-only can take minutes, because Dropbox downloads the files.
- **Idle boards unload by themselves.** A board with no editor tab on it and no call for 3 minutes (`STUDIO_IDLE_MS`) is dropped from memory after its pending state save is written. The next use loads it again. Hand edits are already in the HTML files, so nothing is lost; only that board's undo history goes. A board showing in an editor tab is never unloaded.
- `studio boards` marks each board `(closed)` and `(in memory)`, with the number of editor tabs showing it.

## What's new pop-up

The first time someone opens Studio after pulling a change, a **What's new** pop-up lists what changed (once per browser). It reads `src/whatsnew.ts`. **When you ship a change people would notice, add an entry at the top of that file** with a new id, in plain words: what they can now do and where to find it.

## Updates from GitHub

The live Studio (port 4517) runs `git fetch` 20 seconds after it starts and every 30 minutes after that (`server/update.ts`). When commits touching `apps/studio` are waiting, the editor shows **A new version of Studio is ready · Update**. Update fast-forwards the clone, runs `npm install` if `package.json` or the lock file changed, and restarts Studio (launchd brings it back; a hand-started server starts its own successor). The page then reloads and What's new shows. It never merges, rebases or stashes: unpushed local commits, or local edits to a file the update changes, and it stops and says so. Tests and sandboxes (any other port, or `STUDIO_NO_UPDATE=1`) never check.

## Big boards: stills, archive, notes, pages you can use

- **Stills.** A frame runs live only when it is big enough on screen to work on (about 150px wide) and near the view, 20 at most. Every other frame shows a still the server renders once per version (`/api/thumb`, cached in `<state>/thumbs/`). Big pictures on the board load as small copies until you zoom in (`/api/small`, made with `sips`), and media far off screen does not load at all.
- **Archive a section.** Select a section, then **Archive section** (or `studio archive <board> <section>`). Everything whose own section it is leaves the canvas and stops loading. A section named after a task folder takes that whole folder, also files added to it later. Nothing moves on disk. **Archived (N)** (top left) or `studio unarchive <board> <section>` puts it back exactly. Kept in the board's `state.json` under `archived`.
- **Notes: how to use a design or a clip.** Each design and each picture/video/file on the board can have notes in `<file>.md` beside it (`ads/x/index.html.md`, `library/orbit.mp4.md`). On the canvas they sit behind a small **i** (on a frame's label; on a clip's corner, or **How to use** under a selected clip), so the board stays clean. Agents write them with `studio notes <board> <design|file> --set "..."` or by editing the file. They are part of `studio plan` and `INDEX.md`.
- **`INDEX.md`.** Studio writes the board in plain language (the `studio plan` text) to `INDEX.md` in the board folder, and on a permanent board to each task folder too, whenever the board changes. An agent that lands in a board folder reads it first. Never edit it by hand.
- **Use a page.** A page-type frame (no `.ad`: an email, a library page, an old artifact) shows **Use** on its label. While in use, clicks, scrolling and typing go into the page like a normal web page; **Done**, Esc or a click outside goes back to editing. Nothing is saved to the file while you use it.

## Planning on the board

A board is also where the task is planned. Next to the design frames, you lay out **planning objects**. They are stored in the board's `state.json` and never touch an HTML file:
- **Step boxes** (B): the + on each side adds the next step, joined by an arrow. Typing goes straight into a new box.
- **Sections** (S): named areas. Dragging a section moves everything in it, design frames included.
- **Pictures and videos**: drop them on the bare board, or use the media button. **+ Note** ties a note to one, and the note moves with it. A picture dragged onto an ad goes into its HTML, and its notes become comments on that ad.
- **Links**: paste a URL on the board.

`studio plan <board>` prints all of it in plain language: sections, steps in arrow order (with branches), notes and the file path of every picture, video and design, plus open comments. The same text is kept in `<state dir>/boards/<board>/plan.md`. **Read it before planning a task that has a board.** Agents add objects with `POST /api/items {board, put, remove, by: "agent"}`, though the plan normally belongs to the user.

When the board belongs to a card on the work board, a **Claude** panel at top right shows that card's live session and can send it a follow-up. It uses the work board server, set with `WORKBOARD_URL` (default `http://127.0.0.1:4477`).

## What you can do in the editor

- **Draw a frame anywhere (F).** Drag on the board for any size, or click for a 4:5 ad. It is a new HTML file with an empty `.ad`. Double-click a frame's label to call it anything: that is its title on the board, the file keeps its own name. Drag the right or bottom edge of a selected frame to resize it.
- **Pieces can sit on the bare board.** Drop or paste a picture outside the frames, or use the text and box tools there. Each one is a small file of its own under `loose/`.
- **Drag pieces between frames and the board.** Drag a piece past the edge of its frame and let go on another frame or on the board: it moves there with its look written inline. Drag a loose piece onto a frame to put it in. One ⌘Z takes the whole move back.
- **Click a frame to select it, drag to move it.** Click again to reach inside. ⌫ on a selected frame deletes the design file (confirmed first, ⌘Z restores it).
- Select any element (⌘-click for the exact one, Esc for its parent), drag it with snapping, resize it, nudge with arrows.
- A hairline (a rule, a divider, a dotted line) takes the click from a few pixels away, so it does not have to be hit exactly. Whatever sits in front of it still wins.
- **A press on what is selected moves it**, also inside a selected group or on a see-through spot of a selected cut-out; a plain click there still reaches inside. Shift-drag keeps the move level or plumb.
- Frames stay where the user puts them. Only the Tidy button re-sorts the board; a new design that lands on top of another is placed below the rest.
- **Pictures behave like what you see.** Cut-outs, CSS masks and rotation are read from the rendered image: you click the visible picture, transparent parts let the click through, and the box and handles hug the visible part. Pictures always scale as a whole.
- Double-click copy to retype it: the word under the pointer is selected. Inline styling like `<em>` is kept, and decorative bits inside a line (a toggle graphic) cannot take typed text. Pasted text comes in plain, line by line. Deleting every word deletes the text block.
- ⌘Z covers everything, including moving a frame on the canvas, and says what it undid. What was selected stays selected, also when the step being undone retyped or restyled copy.
- Change font, size, weight, tracking, line height, alignment, colour, background, radius, opacity, rotation.
- **Layers:** the left list shows each design's pieces front first; drag a row up or down to change what sits in front. `]` / `[` send to front / back, `⌘]` / `⌘[` step one layer, and the same four are buttons in the right panel. A reorder writes a `z-index` on every sibling (1, 2, 3…), so the order is explicit in the file. "To back" stops just above a full-bleed background.
- **Style part of a line:** double-click copy, select the words, then use the Text controls (font, size, weight, tracking, italic, caps, colour). Only the selection changes: each selected stretch is wrapped in a `<font style>` run inside that text block (a `<font>` so the file's own CSS, like `.sale span`, cannot restyle it). ⌘B / ⌘I / ⌘U do the same, and ⌘Z takes the last restyle back. Esc or a click elsewhere finishes.
- **Fonts and colour dots come from the file**: the font list is the families the design uses (plus system fonts), the dots are the colours it declares as custom properties on `:root`.
- **Copy and paste between designs** keeps the look: the piece's real font, size, colour and spacing are written inline, because the other file's CSS does not know its classes. That goes for the tags inside it too (the label a `.sale span` rule styles).
- Edit any element's inline CSS directly for everything else.
- Add text, boxes, circles and images. Duplicate, delete, hide.
- Replace an image. Preview emails at phone, email or desktop width.
- Pin comments for the agent (`C`). Undo and redo.
- Export PNG, JPG or PDF.

Safety net:

- A plain click never selects a whole-design container (a full-bleed background, an email's outer cell). ⌘-click does.
- Deleting anything with content inside it asks first.
- Emails and other pages are flow layouts: text, colour and image edits only. Nothing inside can be dragged or resized, and a drag moves the frame.
- Every version of a design the server sees is kept: `studio versions <board> <design>`, `studio restore <board> <design> <n>`.
- "Revert my edits" on a design drops all hand edits and returns to the agent's last version.
- Files are written atomically, and a file that is empty or still being written is never taken as a new version.
- A hand edit never lands on top of an agent save: if the file changed on disk a moment earlier, the edit is refused, the user is told, and the design reloads with the agent's version.
- If the server stops answering, a red banner says so and each change that could not be saved is called out. Those designs reload from the files when it is back.
- If the agent saves a design while the user is typing in it, the typing is dropped (and the user is told) instead of being written into whatever element now sits at that place.

Known limits:

- Edits are per element, inline. Changing a shared class for every ad at once is an agent job.
- Elements created by a design's own `<script>` cannot be edited by hand.
- Selection boxes are axis-aligned, so a rotated element shows its bounding box.
- Layer order is set with z-index; elements are never moved in the file itself.
- Line height and alignment always apply to the whole text block, not to selected words.
- The canvas runs at most 28 designs live at once. The rest show a placeholder until you move near them.

## Code

- `server/html.ts`: edits an HTML file's source by exact offsets, and the authoring check (tested in `test/html.test.ts`)
- `src/alpha.ts`: reads how each picture really renders, so clicks and boxes follow the visible part
- `server/index.ts`: boards (closing, idle unloading), file watching, edits, undo, change log, comments, export
- `src/`: the canvas (`canvas/`), live-document helpers (`dom.ts`), editing commands (`commands.ts`), panels
- `npm test`, `npm run typecheck` (`test/boards.test.ts` starts a real server on port 4631 with a throwaway state folder)

## Image tools

Select a picture (on the board, or an image inside an ad, in the right panel) for:

- **Remove BG**: cuts the subject out on this Mac with Apple Vision (free, about a second). Built from `server/cutout.swift` on first use.
- **Edit…** (describe a change), **Erase…** (brush over something), **Expand…** (outpaint to a new shape) and **Upscale** (to 4K)
  run on Higgsfield through its official MCP server (`mcp.higgsfield.ai`), paid from the Higgsfield plan's credits
  (about 2–3 per edit). Edit/Erase default to GPT Image 2.6; Nano Banana Pro and FLUX 3 can be picked in the dialog.

The first use opens Higgsfield's sign-in (`/oauth/higgsfield/start`). The sign-in is kept in
`~/Library/Application Support/Studio/settings.json` (owner-only), never in code.
Results are saved in the board folder's `studio-assets/` and replace the picture as one undo step (⌘Z brings the old one back).

## Video timelines

On the desktop board, double-click a video or right-click and choose **Edit timeline**.
Studio uses local FFmpeg and FFprobe to prepare a seekable proxy, waveform and filmstrip once per source.
Use Space to play, arrows to step, Shift with arrows to jump ten frames and +/− to zoom. Drag a clip to move it to another place in the cut (⌥← and ⌥→ move the selected clip one place). B splits at the playhead. J joins the selected clip to an adjacent previous clip. Q or W trims the current clip up to or after the playhead. Drag the edge handles, or adjust source in/out one frame at a time. Delete closes the gap. Undo and redo are ⌘Z and ⇧⌘Z. **Export MP4** downloads a new full-resolution cut from the board source. The board player keeps the original.

A timeline is one linked picture and audio track, with source frames in ascending order. Open **Text** for searchable captions and titles. Double-click lettering in the player to edit it, drag it to move it, or drag a block or its edges above the video to change timing. Frame fields count from the start of the source. The purple rows contain graphics and titles. Orange blocks are captions. Import each independently editable part as its own layer with its own bounds and timing. Changing custom lettering uses live type for that piece. Restore original lettering brings its artwork back. Drag a corner to resize or the rotation handle to turn. Hold Shift to rotate in 15° steps or Alt to skip center snapping. With a text layer selected, arrows nudge it, Shift moves ten pixels, ⌘D duplicates it and B, Q and W split or trim that layer. Escape returns to clip editing.

Existing text can be edited when the source has a matching clean plate and layer data. Plain MP4s accept additional text. For a layered project, prepare clean.mp4 and clean-preview.mp4 with identical framing and frame counts, layers.json with original source-frame layers, assets.json with fonts and graphic frame metadata, and art/ containing the referenced fonts and images in the timeline folder. Load the clean preview only after the files are ready. Keep this baseline immutable. Exports use Chrome and FFmpeg to composite changed ranges over the clean master and retain the board video elsewhere. Use constant-frame-rate reels up to ten minutes. The initial import is a single clip unless the edit points have been supplied. The first preview takes longer while the proxy is built.

### Agent handoff

1. Run `bin/studio timeline "<board>"` for video IDs and editor links.
2. Run `bin/studio timeline "<board>" "<id>" > /tmp/edit.json` to read the newest saved cuts. Read this before refining or replacing a board video. The JSON includes frame rate and a project with original frame intervals. Each start is inclusive and each end exclusive.
3. Change `project.clips` or `project.layers` in that copy and run `bin/studio timeline "<board>" "<id>" --apply /tmp/edit.json`. Preserve the user's edits. If the revision is stale, reread the timeline and reconcile before saving. An idle editor picks up changes within a few seconds.

The local board state folder contains timelines/<source-key>/project.json and history.jsonl. The key depends on board item ID, source path, size and modification time. A new source gets a separate timeline. Replacing media does not transfer cuts to a different render. Keep old assets when revising. Undo and redo stacks live in the browser for the matching saved revision. User and agent saves are serialized by revision on the server.
