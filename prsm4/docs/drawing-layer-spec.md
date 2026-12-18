# PRSM 4 Drawing Layer — Implementation Specification

**Audience:** an implementing agent (possibly a weaker model). Follow this document literally. Do **not** invent product behaviour. If something is marked **OPEN** or is missing, stop and ask the human.

**Status:** implemented in PRSM 4. Decisions made during implementation are recorded in §0 and incorporated below; they supersede the original defaults.

**Related sources (read-only references):**

- User behaviour (legacy manual): `doc/help/docs/manual/Drawing.mdx` and draft `prsm4/doc/help4/docs/manual/Drawing.mdx`
- Legacy implementation (Fabric): `js/background.js` (~2558 lines) — **behaviour and data only**, do not port structure
- Legacy file I/O of drawings: `js/files.js` (`loadPRSMfile` background / underlay; save path that writes `background`)
- PRSM 4 design notes: `doc/cytoscape-data-model.md` §7 and decision 7 (Fabric → regions; freehand dropped)
- PRSM 4 store: `prsm4/src/graph/store.js` (`MapStore`)
- PRSM 4 file I/O: `prsm4/src/app/map-file.js` (converts legacy backgrounds and retains the original)
- UI toggle: `#drawing` in `prsm4/html/prsm4.html` (“Switch to drawing layer”)
- Project rules: `AGENTS.md` (vanilla JS, Prettier, ESLint, JSDoc, small functions)

---

## 0. Locked product decisions

| #   | Decision                                 | Value                                                                                                                                                                                                                                                                                                                                                |
| --- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Target codebase                          | **prsm4 only** (`prsm4/`)                                                                                                                                                                                                                                                                                                                            |
| D2  | Rendering engine                         | **Cytoscape.js** already used by PRSM 4 — background shapes are Cytoscape elements driven from shared store data. **No Fabric.**                                                                                                                                                                                                                     |
| D3  | Freehand                                 | **Out of scope.** Do not implement Pencil or Marker tools.                                                                                                                                                                                                                                                                                           |
| D4  | Legacy freehand on import                | Skip Fabric `path` / `Path` objects; show an **info** status-line message (see §9).                                                                                                                                                                                                                                                                  |
| D5  | V1 underlay upgrade                      | **Do not** port `upgradeFromV1` / eraser simulation from `js/background.js`. Maps are assumed already on Fabric/v2 drawing data.                                                                                                                                                                                                                     |
| D6  | Member-bound regions (auto-fit factors)  | **Not in this release.** Data model must **reserve** fields so they can be added later without breaking files.                                                                                                                                                                                                                                       |
| D7  | Undo / redo                              | **One shared stack** with factor/link/style edits (`Y.UndoManager` on the store). Drawing must not use a separate undo system.                                                                                                                                                                                                                       |
| D8  | Geometry fidelity on conversion          | **Best-effort** visual match. Small position/size differences vs Fabric are acceptable.                                                                                                                                                                                                                                                              |
| D9  | Required tools / behaviours (first ship) | Line, Rectangle (incl. rounded), Circle/ellipse, Text, Image, permanent Group/Ungroup, temporary multi-select transform, alignment snap guides, z-order context menu, copy/paste of drawing objects, arrow-key nudge                                                                                                                                 |
| D10 | Spec location                            | This file: `prsm4/docs/drawing-layer-spec.md`                                                                                                                                                                                                                                                                                                        |
| D11 | Merge                                    | Do not merge drawing regions; warn the user when they are skipped.                                                                                                                                                                                                                                                                                   |
| D12 | File schema version                      | Keep `schemaVersion` at **2**.                                                                                                                                                                                                                                                                                                                       |
| D13 | Drawing-mode fill                        | Use **70%** fill opacity in drawing mode, controlled by one constant.                                                                                                                                                                                                                                                                                |
| D14 | Empty text                               | Delete a text object if its text is empty when editing is committed.                                                                                                                                                                                                                                                                                 |
| D15 | Nested legacy groups                     | Flatten nested groups into a single level during conversion, with a warning.                                                                                                                                                                                                                                                                         |
| D16 | Original legacy data                     | Retain the original legacy background for recovery, including skipped freehand; do not rely on it for display after conversion.                                                                                                                                                                                                                      |
| D17 | Rotation                                 | Defer rotation controls and display of imported rotation. Preserve imported angles and warn when rotation is not displayed.                                                                                                                                                                                                                          |
| D18 | Lines                                    | SVG inside Cytoscape nodes is approved **for lines only**; it does not authorize rotation controls or a separate live drawing canvas.                                                                                                                                                                                                                |
| D19 | Legacy online rooms                      | Automatically migrate the entire legacy map with the same room ID on first PRSM 4 open, using a PRSM 4-specific WebSocket server copy with safe migration. Leave the legacy server and room unchanged.                                                                                                                                               |
| D20 | Toolbox options                          | Use legacy-style icon buttons with tooltips and a contextual options panel for line, rectangle, ellipse and text. Show it for the active creation tool or one selected region, but not for multiple selections or action buttons. Options affect new objects or immediately update the selected object. Ellipse options include a circle constraint. |

---

## 1. Goal

Re-introduce the PRSM **drawing layer** in PRSM 4 so users can place decorative shapes, text, and images on the map background, edit them collaboratively, save/load them in native PRSM files, and convert existing legacy Fabric backgrounds from files and online rooms.

The drawing layer is **map decoration**, not analysis graph content. Drawing objects must not appear in the Factors/Links table, clustering, path analysis, or style palettes as ordinary factors/links.

---

## 2. Non-goals (explicit)

Do **not** implement:

1. Pencil / Marker / any freehand path drawing.
2. `upgradeFromV1` conversion from `underlay` / `yPointsArray` instruction lists.
3. Member-bound regions that auto-size to contained factors (compound-parent-of-factors) — reserve only.
4. Fabric.js dependency or a second canvas engine for the live editor.
5. Co-editing the same room with the legacy (vis-network + Fabric) client.
6. Perfect pixel parity with Fabric transforms (best-effort only).
7. Changing map **background colour** semantics (that remains `meta.settings.background` / Network panel colour). Drawing objects sit _on_ that colour.
8. Rotation controls or display of rotated imported drawing objects in this release (D17).

---

## 3. Glossary

| Term                  | Meaning                                                                                                                                                |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Factor**            | Ordinary map node (system factor). Stored in `nodes`.                                                                                                  |
| **Link**              | Ordinary map edge. Stored in `edges`.                                                                                                                  |
| **Region**            | One background drawing object (or permanent group). Stored in `regions`. Rendered as a Cytoscape node with class `region`.                             |
| **Drawing mode**      | UI mode when Network panel control “Switch to drawing layer” (`#drawing`) is ON.                                                                       |
| **Map mode**          | Drawing switch OFF. Factors/links editable as today; regions visible but not editable (see §6).                                                        |
| **Legacy background** | Fabric-era drawing payload: object map keyed by id (file field `background`, Yjs map `drawing`, or `meta.legacyBackground` already stashed by PRSM 4). |
| **Status line**       | Existing PRSM status message UI (`statusMsg` pattern in the app).                                                                                      |

---

## 4. Architecture (mandatory shape)

### 4.1 Data flow (same as the rest of PRSM 4)

```text
User gesture / file load
        │
        ▼
  MapStore mutations (Yjs)
        │
        ▼
  binding (store → Cytoscape)
        │
        ▼
  Cytoscape render
```

Rules:

1. **All durable drawing state** lives in the Yjs document via `MapStore`.
2. Cytoscape is a **view**. Do not treat Cytoscape as source of truth except transient drag geometry before commit (same pattern as factor drag → `moveNodes` on `dragfree`).
3. Remote peers and undo must go through the store → binding path, not by mutating only local Cytoscape.

### 4.2 Suggested modules (names may vary; responsibilities must not)

| Module                                                 | Responsibility                                                                                |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `prsm4/src/graph/regions-model.js` (or similar)        | Pure helpers: validate region records, defaults, z-order helpers, group membership invariants |
| `prsm4/src/graph/legacy-drawing.js`                    | Pure: `legacyDrawingToRegions(legacyBackground) → { regions, warnings }`                      |
| `prsm4/src/graph/store.js`                             | Extend `MapStore`: `regions` Y.Map; CRUD; include in `toFile` / `loadFile`; UndoManager       |
| `prsm4/src/graph/binding.js` (or `regions-binding.js`) | Sync `regions` ↔ Cytoscape nodes                                                              |
| `prsm4/src/app/drawing-mode.js`                        | Mode toggle, toolbox, tools, selection chrome, guides, context menu, keyboard                 |
| `prsm4/src/app/map-file.js`                            | On read: convert legacy → regions; on write: persist `regions` (not only `legacyBackground`)  |
| Unit tests under `prsm4/tests/`                        | Conversion + model invariants (no browser required for pure functions)                        |

Follow existing PRSM 4 style: small functions, JSDoc on non-anonymous functions, no frameworks, CSS classes not inline styles where practical.

### 4.3 Cytoscape representation

- Each region is a **node** with:
  - `data.id` = region id
  - `data.kind` = region kind (see §5)
  - class `region` (always)
  - optional class `region-group` for permanent groups
  - **not** classed as ordinary factors; stylesheet must exclude `.region` from factor styling rules that would make them look like factors
- Regions must be **non-targetable for edgehandles** (cannot be link endpoints).
- Regions must be ignored by analysis, table view, search-as-factor, clustering, sizing metrics.
- Z-order among regions: Cytoscape style `z-index` from the record’s `zIndex` field (integer).
- Factors and links must paint **above** regions when **not** in drawing mode (see §6.3). Prefer stylesheet rules using mode class on the container or cy root (e.g. body/map class `drawing-mode`) rather than rewriting every factor on toggle if possible.

**Implementation note for lines:** Cytoscape has no first-class “line segment” node. Use an SVG inside a region node to draw the line from its endpoints (D18). Do not introduce dummy factor nodes solely to hold edges for lines.

---

## 5. Data model

### 5.1 Yjs / file schema

Add a top-level Yjs map:

```text
doc.getMap('regions')   // key: region id (string UUID), value: region record (object, no id field inside value — id is the map key; files include id on each record)
```

Native file (`MapStore.toFile()`):

```json
{
  "format": "prsm",
  "schemaVersion": 2,
  "saved": "...",
  "meta": {},
  "styles": {},
  "nodes": [],
  "edges": [],
  "regions": [{ "id": "...", "...": "..." }],
  "history": []
}
```

Rules:

1. `regions` may be omitted when empty; load must treat missing as `[]`.
2. Convert legacy drawing data into `regions` once; retain the original legacy background and underlay in metadata for recovery (D16), including when conversion yields zero regions. Use a conversion marker so deleted regions are not recreated on reopening.
3. Fabric data retained for recovery is archival only; new drawings use `regions`, not Fabric JSON.
4. `schemaVersion` stays **2** unless the human explicitly asks to bump it. Adding `regions` is backward compatible for older PRSM 4 builds only in the sense that unknown keys are ignored; older builds will not show drawings (acceptable). Document in release notes.

### 5.2 Common fields (every region record)

```ts
{
  // Identity is map key / file id
  kind: 'rect' | 'ellipse' | 'line' | 'text' | 'image' | 'group',

  // Position in **Cytoscape model coordinates** (same space as factor x/y).
  // For rect/ellipse/text/image/group: centre of the object.
  // For line: centre = midpoint of endpoints (still store endpoints explicitly).
  x: number,
  y: number,

  // Size in model coordinates (axis-aligned bounding box before rotation), where applicable
  width?: number,   // required for rect, image, group bbox; ellipse uses width/height as diameters
  height?: number,

  rotation: number, // imported angle retained for recovery; display/editing deferred (D17)

  zIndex: number,   // integer; higher = further front among regions

  // Style
  fill?: string,           // CSS colour; see white→transparent rule §7
  stroke?: string,         // CSS colour
  strokeWidth?: number,    // model px
  strokeDashed?: boolean,  // default false

  // Kind-specific (see below)
  ...kindFields,

  // Reserved for future member-bound regions (D6) — do not use yet
  // bindMembers?: string[]  // factor ids
  // bindingMode?: 'free' | 'members'

  created?: { time: number, user: string },
  modified?: { time: number, user: string }
}
```

**White fill rule (parity with legacy):** when the user picks pure white fill `rgb(255,255,255)` / `#ffffff` / `#fff`, store fill as fully transparent (`rgba(0,0,0,0)` or equivalent). Near-white remains opaque white. Document this in the options UI if practical.

### 5.3 Kind-specific fields

#### `rect`

```ts
{
  kind: 'rect',
  width: number,   // > 0
  height: number,  // > 0
  cornerRadius: number, // 0 = sharp; legacy used 10 when “rounded” checked
  fill, stroke, strokeWidth
}
```

#### `ellipse` (circle tool)

```ts
{
  kind: 'ellipse',
  width: number,   // diameter X (circle ⇒ width === height)
  height: number,  // diameter Y
  fill, stroke, strokeWidth
}
```

Legacy Fabric `circle` with `radius` converts to `width = height = 2 * radius * scale` (apply Fabric scaleX/scaleY if present).

#### `line`

```ts
{
  kind: 'line',
  x1: number, y1: number, x2: number, y2: number, // endpoints in model coords
  // x,y should equal midpoint; width/height optional cached bbox
  stroke, strokeWidth,
  strokeDashed: boolean,
  axisLocked: boolean  // legacy "Vert/Horiz" / axes: if true, keep horizontal or vertical
}
```

No fill for lines.

#### `text`

```ts
{
  kind: 'text',
  text: string,          // plain text; may contain \n for multiple lines
  fontSize: number,      // default 32
  fontFamily: string,    // default 'Oxygen' (match app)
  fill: string,          // text colour (not background)
  width?: number,        // optional wrap width if implemented; else auto
  height?: number
}
```

#### `image`

```ts
{
  kind: 'image',
  width: number,
  height: number,
  src: string   // data URL (image/png, image/jpeg, image/gif) as legacy did via FileReader.readAsDataURL
}
```

Do not depend on external http(s) image hosts for saved maps.

#### `group` (permanent group)

```ts
{
  kind: 'group',
  memberIds: string[],  // region ids; must exist; no factors
  // x,y,width,height,rotation describe the group transform/bbox in model space
}
```

Invariants:

1. A region is in at most one group’s `memberIds`.
2. Groups cannot nest in v1 of this feature (if legacy has nested groups, flatten or one-level best-effort and warn).
3. Deleting a group **ungroups** (members remain) **or** deletes members — **choose ungroup-on-delete-of-group-node only when deleting the group object via “ungroup”; Delete key on a selected group deletes the group and its members** (legacy deleted group members’ visibility). Match legacy: deleting a selected group removes the group and treats members as deleted too. Implement explicitly and test.
4. Rendering: either Cytoscape compound node (`parent` = group id on members) **or** flat nodes with joint transform. Prefer **compound parent** if it does not break map mode picking; if compound interactions conflict with clustering compounds, use flat + joint transform. Clustering already uses compound parents for clusters — **verify no id/class clash**. Region groups must not use `cluster` fields.

### 5.4 What is _not_ stored

- Temporary multi-selection
- Toolbox position
- Drawing mode on/off (session UI only; do not persist drawing mode in the file unless already a shared setting — default **do not persist**)
- Undo stacks (Y.UndoManager handles this; do **not** port Fabric’s `undos`/`redos` arrays into Yjs)
- Fabric `sequence` array as opaque Fabric dump — replace with `zIndex` on each region
- Freehand path point arrays

---

## 6. Drawing mode vs map mode

### 6.1 Entering drawing mode

Trigger: user checks `#drawing` (“Switch to drawing layer”) on Network tab (wire this; today it is inert markup).

On enter:

1. Set an app/cy/container class e.g. `drawing-mode`.
2. Show drawing toolbox (see §8).
3. Show faint square **grid** over the map viewport (visual only; not saved). Legacy grid spacing ~25 CSS px on the viewport — match approximately.
4. Disable factor/link editing gestures that conflict:
   - Add factor click-on-background
   - Edgehandles / add link
   - Factor drag (ungrabify factors) **or** ignore factor grabs
   - Factor label edit / element dialog from background double-click as factor action — double-click background should **fit** map (legacy drawing canvas dblclick called `fit()`; PRSM 4 already fits on background dblclick — keep fit, do not create factors)
5. Enable region selection, drawing tools, region drag and resize.
6. While drawing mode is on, use **70%** fill opacity so factors remain visible underneath for positioning (D13). Stroke remains visible.

### 6.2 Exiting drawing mode

1. Clear tool selection, close options dialogs, clear region selection chrome.
2. Hide toolbox and grid.
3. Restore factor/link editing.
4. Regions render at **full** opacity.
5. Factors/links are interactively and visually **in front of** regions.

### 6.3 Hit-testing / pointer ownership

| Mode    | Background empty click                                                | Click on region                                                                         | Click on factor                                                                                |
| ------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Map     | existing behaviour (e.g. clear selection / add factor if tool active) | Prefer **pass through or ignore region** for selection of factors; regions not editable | factor selection as now                                                                        |
| Drawing | pan (if no tool) or start tool; clear selection                       | select/transform region                                                                 | **do not** edit factors; optionally ignore factor hits so drawing is easy on top of dense maps |

**Required:** In drawing mode, user can pan by dragging empty background when no drawing tool is active (legacy). Zoom slider and wheel zoom remain available. Network/map pan/zoom must stay **one shared viewport** (regions use same Cytoscape zoom/pan as factors — this is a major simplification vs Fabric’s parallel viewport).

### 6.4 View-only maps

If `meta.viewOnly` is set, drawing mode must not mutate regions (same `MapStore.transact` guard). Optionally hide toolbox or show tools disabled.

---

## 7. Tools and editing behaviours

Toolbox: vertical tool strip, **draggable by a handle** so it can move (legacy). Place initially left side. Use CSS classes; reuse legacy markup/CSS from `html/prsm.html` / `css` if still present, or recreate simply in prsm4 HTML/CSS.

### 7.1 Tool list (top → bottom)

| Tool             | id (suggested) | Notes                                                                                                                         |
| ---------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Line             | `line`         | Options: width, colour, dashed, axis-locked (horiz/vert)                                                                      |
| Rectangle        | `rect`         | Options: border width, border colour, fill, rounded checkbox                                                                  |
| Circle / ellipse | `ellipse`      | Options: border width, border colour, fill, circle. Draw by click-drag; the circle option constrains both dimensions equally. |
| Text             | `text`         | Options: font size, colour. Click places text; edit inline or small editor; default content `"Text"`                          |
| Image            | `image`        | Immediate file picker; accept `image/png,image/jpeg,image/gif,image/*`                                                        |
| Group            | `group`        | Toggle group/ungroup for current selection                                                                                    |
| Delete           | `bin`          | Deletes selection                                                                                                             |
| Undo             | `undotool`     | Calls store/app undo (shared)                                                                                                 |
| Redo             | `redotool`     | Calls store/app redo (shared)                                                                                                 |

**Removed:** Pencil, Marker.

Second click on the same active creation tool deselects it (legacy).

### 7.2 Creation gestures

- **Line / rect / ellipse:** pointer down → drag → pointer up. Zero-size creation discards the object.
- **Text:** click centres an unselected editor on the placement point with its text selected; commit on blur / click outside and select the finished object; delete empty text (D14).
- **Image:** after file chosen, place centred on current viewport centre in model coords; initial max dimension ~300 model px on the longer side (legacy). Select after insert.

All creations: single `MapStore` transaction (one undo step), with `created`/`modified` stamps.

### 7.3 Selection

- Click region → select.
- Shift+click → add/remove from multi-selection (temporary).
- Click empty background → clear selection.
- Selected region shows transform handles:
  - Resize from corners/edges as appropriate
- Cursor feedback when selected/movable.

### 7.4 Transform

- Move by dragging selection.
- Resize updating `width`/`height` (and line endpoints for lines).
- Rotation is deferred (D17).
- **Arrow keys** nudge selection by 1 model unit per keypress (legacy `ARROWINCR = 1`). Hold-repeat ok via key repeat.
- Commit transforms on gesture end in **one** transaction (merge rapid nudges if UndoManager `captureTimeout` already merges — OK).

### 7.5 Alignment snap guides

While moving a selection in drawing mode:

1. Compare relevant edges/centres of the moving bbox to other **regions** (not necessarily factors).
2. When within a small threshold (legacy ~4 px _screen_ with guides), snap and show red guides: dashed for centre-to-centre alignment and dotted otherwise.
3. Each guide spans the moving and matching object, extending 5 screen pixels beyond their furthest edges. Guides are ephemeral overlays; not saved.

### 7.6 Permanent group / ungroup

- Multi-select ≥2 regions, click Group → create `kind:'group'` with `memberIds`, one undo step.
- Select a group, click Group → ungroup (remove group record, members remain), one undo step.
- If selection invalid, status/warning: e.g. “Select multiple objects before grouping”.

### 7.7 Delete

- Delete tool or `Delete` / `Backspace` key in drawing mode when not editing text.
- Deletes selected regions in one transaction.
- Do not delete factors from drawing-mode delete.

### 7.8 Z-order

- Right-click region → context menu: **Send to back**, **Bring to front**.
- Implementation: set `zIndex` to min-1 or max+1 among regions (or compact 0..n-1). One undoable update (may update multiple zIndex values in one transaction).

### 7.9 Copy / paste

- Support copy/paste of selected regions within the app (clipboard JSON of region records without ids, or internal clipboard).
- Paste creates new ids, slight position offset, one transaction.
- If clipboard APIs unavailable, fail with status error (legacy message pattern).
- Do not paste freehand legacy path data.

### 7.10 Options dialogs

Small floating options panel next to the active tool or the button corresponding to a single selected object (D20). Hide it when the object is deselected or multiple objects are selected. Colour wells must use the **same colour picker** PRSM 4 already uses (`colorwell` / iro), not a one-off.

Changing options on an existing selection updates the region record (undoable).

### 7.11 Shared Undo / Redo

- Extend `Y.UndoManager` tracked collections to include `this.regions`.
- Toolbar Undo/Redo and ⌘/Ctrl+Z and ⌘/Ctrl+Y (and Shift+Z if that is the app’s redo) must undo drawing and graph edits in one timeline.
- **Do not** reimplement Fabric’s custom undo stack in `yDrawingMap`.
- Loading a file clears undo (existing `loadFile` behaviour).

---

## 8. UI wiring checklist

1. Wire `#drawing` checkbox in `prsm4/html/prsm4.html` / `netsettings.js` to drawing mode module.
2. Add toolbox DOM (if missing in prsm4 HTML).
3. Ensure drawing UI hidden in view-only as appropriate.
4. Status messages via existing `statusMsg` / equivalent — not `alert` for routine info.
5. Help text: later; not required to update `Drawing.mdx` unless human asks (note draft warning already exists).

---

## 9. Legacy conversion

### 9.1 Inputs that must convert

Implement a pure function roughly:

```js
/**
 * @param {object|string|Map|Array} legacy
 *   Fabric-era background: plain object id→params, or JSON string, or iterable of [id, params]
 * @returns {{ regions: Array<object>, warnings: string[] }}
 */
export function legacyDrawingToRegions(legacy)
```

Call sites:

1. **File open** (`readMapFile` / load path): if `meta.legacyBackground` or top-level legacy `background` after `legacyToV2`, convert to `regions` before/during `store.loadFile`.
2. **Online room**: on first PRSM 4 open, the PRSM 4-specific server safely migrates the whole legacy room with the same room ID before clients synchronize (D19). Convert its `drawing` data and retain the original; do not overwrite an existing PRSM 4 room or modify the legacy room. Migration can find only legacy rooms available in that server's database; see `README.md` for database separation and LevelDB precautions.
3. **Do not** call `upgradeFromV1`. If `meta.legacyUnderlay` / `underlay` exists and there is **no** convertible `background`/`drawing`, add warning: v1 underlay is not supported; leave regions empty.

### 9.2 Legacy object map shape (Fabric / yDrawingMap)

Keys:

- Object ids → param objects with `type` (or `Type`) and Fabric fields from `toObject()`-like dumps
- Special keys to **ignore**: `undos`, `redos`, `sequence`, `activeSelection`, `ActiveSelection`

Types to convert:

| Legacy `type` (any casing)                              | Region `kind`                          |
| ------------------------------------------------------- | -------------------------------------- |
| `rect`, `Rect`                                          | `rect`                                 |
| `circle`, `Circle`                                      | `ellipse`                              |
| `line`, `Line`                                          | `line`                                 |
| `text`, `Text`, `i-text`, `IText`, `textbox`, `Textbox` | `text`                                 |
| `image`, `Image`                                        | `image` (from `imageObj` / src fields) |
| `group`, `Group`                                        | `group`                                |
| `path`, `Path`                                          | **SKIP** (freehand)                    |
| `ungroup`                                               | ignore as object type                  |

Also skip objects with `visible: false` (legacy soft-delete) — do not create regions for them.

### 9.3 Field mapping (best-effort)

Fabric objects commonly include: `left`, `top`, `width`, `height`, `scaleX`, `scaleY`, `angle`, `fill`, `stroke`, `strokeWidth`, `strokeDashArray`, `rx`, `ry`, `text`, `fontSize`, `fontFamily`, `x1`, `y1`, `x2`, `y2`, `axes`, `src` / `imageObj.src`, `objects` + `members` for groups.

Conversion rules:

1. Effective size: `width * scaleX`, `height * scaleY` (if scale present).
2. Position: Fabric’s `left`/`top` are often top-left **or** centre depending on origin; legacy drawing code frequently treated positions as centre during creation. **Detect/use:** if `originX/originY` present, honour them; else assume **centre** for converted objects when that matches sample maps better — best-effort (D8). Document assumption in converter comments.
3. Preserve `angle` as `rotation`, but do not display the rotation yet; warn when it is not displayed (D17).
4. `strokeDashArray` truthy → `strokeDashed: true`.
5. `axes` → `axisLocked`.
6. White fill → transparent (same rule as §5.2).
7. Image: read data URL from `imageObj.src` or equivalent; if missing, skip + warning.
8. Group: use `members` array of ids; convert members first; compute group bbox if needed. Flatten nested groups and warn (D15).
9. Z-order: if legacy `sequence` array of ids exists, assign `zIndex` as index in sequence; else insertion order.

### 9.4 Freehand warning (required)

When one or more `path` objects are skipped:

- Add a warnings string and show **info** on the status line, e.g.  
  `Ignored N freehand drawing stroke(s) from the legacy background`
- Do not use a modal for this.

### 9.5 Coordinates vs network

Legacy Fabric canvas used a parallel viewport synced to vis-network. PRSM 4 regions live in **Cytoscape model space** with factors. Converter should place geometry so drawings appear in roughly the same place relative to factors on typical maps. If a global offset is required, prefer identity first; adjust only if samples show systematic drift. Best-effort (D8).

---

## 10. Save / load / collab

### 10.1 Save

`MapStore.toFile()` must include `regions: toRecords(this.regions)`.

`writeMapFile` already uses `toFile()` — ensure no code strips unknown keys.

### 10.2 Load native v2 with regions

`loadFile` must:

1. Clear `regions` with nodes/edges/styles.
2. Load region records.
3. Not leave stale regions from the previous map.

### 10.3 Load legacy file

Pipeline:

1. Existing `normaliseLegacy` + `legacyToV2`.
2. Extract background from original JSON / `meta.legacyBackground`.
3. `legacyDrawingToRegions(...)`.
4. Put resulting regions into the file object as `regions`.
5. Retain the original legacy background and underlay in metadata for recovery, with a conversion marker (D16).
6. Surface warnings through the same channel as other open-map warnings (status line / open summary).

### 10.4 Collaboration

- `regions` is shared like `nodes`.
- Binding must handle remote add/update/delete.
- Awareness cursors: no requirement to show special “drawing cursors” beyond existing pointer sharing.
- Conflict model: whole-record last-write-wins (same as nodes).

### 10.5 Merge

Do not merge source regions; show an explicit warning that they were skipped (D11).

### 10.6 PNG export / notes export

- PNG export should **include** regions in the image if feasible in the offscreen Cytoscape export path (currently notes that legacy background is omitted). Treat “regions appear in PNG export” as **should-have**; if export architecture makes it hard, leave a clear TODO and status warning on export — but prefer including them.
- Notes export: unchanged (no region notes).

### 10.7 Clone / share room

Snapshot already dumps store → must include regions automatically once `toFile` has them.

---

## 11. Stylesheet requirements

Add fixed stylesheet rules (not user style entries) roughly:

- `node.region` — base shape from `data(kind)`, low default z, not selectable in map mode (use `events: no` on regions in map mode if needed).
- `node.region[kind = 'rect']` → `shape: round-rectangle` or `rectangle` depending on cornerRadius.
- `node.region[kind = 'ellipse']` → `ellipse`.
- `node.region[kind = 'text']` → transparent body, label from `data(text)`, multiline wrap.
- `node.region[kind = 'image']` → `background-image` from data, `background-fit: cover` / contain as appropriate.
- `node.region[kind = 'line']` → thin body / custom; label none.
- `node.region[kind = 'group']` → optional dashed border when selected in drawing mode.
- Exclude `.region` from sizing `mapData`, badges, voting hit targets, etc.

---

## 12. MapStore API additions (normative intent)

Implement methods parallel to nodes, for example:

- `addRegion(rec) → id`
- `updateRegion(id, patch)`
- `moveRegions(positionsOrPatches)`
- `removeRegions(ids)` (honour group rules)
- `setRegionZOrder(id, 'front' | 'back')`
- `groupRegions(memberIds) → groupId`
- `ungroupRegion(groupId)`
- `loadFile` / `toFile` / constructor UndoManager include `regions`
- Clear regions on load

All mutation goes through `transact` with `LOCAL` origin except `LOAD`.

---

## 13. Testing requirements

### 13.1 Pure unit tests (required)

1. `legacyDrawingToRegions`:
   - empty input → empty regions
   - rect, ellipse, line, text, image fixtures (hand-written minimal Fabric-like objects)
   - path objects skipped + warning count
   - visible:false skipped
   - special keys ignored
   - group with members
2. White fill → transparent
3. `toFile`/`loadFile` round-trip regions (store test with Y.Doc)
4. Group invariants (optional but recommended)

### 13.2 Manual browser checklist (required before calling done)

- [ ] Toggle drawing mode on/off; grid and toolbox show/hide
- [ ] Create each tool type; reload page / re-open file; objects remain
- [ ] Undo/redo drawing then factor edit in one stack
- [ ] Multi-select, group, ungroup, delete
- [ ] Alignment guides appear when dragging near another region
- [ ] Right-click z-order
- [ ] Copy/paste
- [ ] Arrow nudge
- [ ] Image import PNG/JPEG/GIF
- [ ] Two clients: create/move region syncs
- [ ] Open a legacy `.prsm` with background; shapes appear; freehand warning if applicable
- [ ] Open map with only freehand: info message; no crash
- [ ] PNG export includes or explicitly warns about regions
- [ ] View-only: cannot draw
- [ ] Factors cannot link to regions

---

## 14. Implementation order (for the agent)

Execute in order. Do not skip to UI before model/conversion.

1. **Region record helpers + `legacyDrawingToRegions` + unit tests**
2. **Extend `MapStore`** (`regions`, undo, toFile, loadFile) + unit tests
3. **Binding + stylesheet** so loading regions displays on cy (read-only visible in map mode)
4. **map-file / open path** converts legacy backgrounds; remove “preserved but not displayed” dead-end
5. **Drawing mode shell**: toggle, grid, grabify rules, toolbox chrome
6. **Create tools**: rect, ellipse, line, text, image
7. **Select / move / resize / nudge** (rotation deferred)
8. **Options dialogs + colour wells**
9. **Group/ungroup, delete, z-order menu**
10. **Snap guides**
11. **Copy/paste**
12. **PNG export inclusion**
13. **Collab smoke test**
14. **Cleanup**: ensure no Fabric imports in prsm4; leave legacy `js/background.js` untouched

---

## 15. Definition of done

The feature is done when:

1. All D9 behaviours work in prsm4 without Fabric.
2. Native save/load preserves regions.
3. Legacy file and stashed `legacyBackground` convert with freehand skipped + status info.
4. No `upgradeFromV1` code path in prsm4.
5. Shared undo includes regions.
6. Unit tests for conversion and store round-trip pass.
7. Manual checklist §13.2 completed (agent notes results in the PR/summary).
8. Lint/format per `AGENTS.md`.

---

## 16. Resolved implementation questions

The six questions originally listed here are resolved by D11–D16 in §0. Rotation, line rendering, legacy online-room migration and toolbox options were subsequently clarified in D17–D20. Ask the human about any new unresolved product decisions rather than silently choosing surprising behaviour.

---

## 17. Quick reference — legacy code map (read only)

| Concern                  | Legacy location                                                                     |
| ------------------------ | ----------------------------------------------------------------------------------- |
| Canvas / toolbox / tools | `js/background.js`                                                                  |
| Remote sync via Yjs      | `yDrawingMap` in `js/prsm.js`; `updateFromRemote` / `saveChange` in `background.js` |
| File load background     | `js/files.js` `loadPRSMfile`                                                        |
| V1 upgrade (do not port) | `upgradeFromV1`, `eraser`, `intersect` in `background.js`                           |
| PRSM 4 file conversion   | `prsm4/src/app/map-file.js`                                                         |
| Design intent            | `doc/cytoscape-data-model.md` §7, decision 7                                        |

---

## 18. Agent anti-patterns

- Do not copy Fabric classes or `yDrawingMap` undo arrays into PRSM 4.
- Do not store drawings only in Cytoscape without Yjs.
- Do not implement freehand “because Cytoscape extensions exist”.
- Do not block the UI on large image loads without feedback.
- Do not put region ids into `nodes` without a separate `regions` map unless the human revises D-model (this spec requires `regions`).
- Do not teach analysis/table code to iterate all `cy.nodes()` without filtering `.region`.
