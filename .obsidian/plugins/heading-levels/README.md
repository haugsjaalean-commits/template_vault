# Heading Levels

Writes the level of every heading — `H1`, `H2`, … `H6` — in the margin to its left,
in editing mode and in reading mode, without touching the note.

```
        H1   The first level
             Body text under it.
        H2   The second level
        H3   The third level
```

## What it is

One `<style>` element, rebuilt from the settings. Nothing else.

Both of Obsidian's renderers already say what level a heading is: the editor puts
`HyperMD-header-N` on the `.cm-line`, and the reading renderer emits a real `hN`.
So the marker is a `::before` on those selectors — which means it is **not text**:
it cannot be selected, copied, clicked through, or written into the file, and the
plugin never touches the document, the editor state or the markdown pipeline.

A CodeMirror extension would have been a second answer to a question the DOM has
already answered — and an editor extension that throws cannot be unregistered,
not even by disabling the plugin.

The rules go in a runtime `<style>` rather than a CSS snippet so that they cannot
be left sitting in the snippets folder switched off.

## Settings

| | |
|---|---|
| **Show the markers** | Master switch. The command *Toggle heading level markers* throws the same one. |
| **Label** | `H1, H2, H3 …` · `1, 2, 3 …` · `#, ##, ### …` · `•, ••, ••• …` |
| **Appearance** | Plain text, or a small pill on the faint background. |
| **Colour each marker like its heading** | Uses `--h1-color` … `--h6-color`, so a marker matches the heading it names. Off, everything is `--text-faint`. |
| **Size**, **Strength** | Font size in pixels; opacity as a percentage. |
| **Where the marker sits** | *In the margin* (default) or *Indented*. See below. |
| **Stack height** | How many marks tall a run may be before it starts another column. 1 keeps them on one row; the default is 2. Only shown for `#` and `•`, the styles that are a mark repeated. |
| **Alignment** | *Right* (default) — every marker ends the same distance from the text. *Left* — every marker starts on the same column. |
| **Gap** | Pixels between marker and heading. |
| **Editing mode**, **Reading mode** | Which renderers draw markers at all. |
| **Levels** | Six toggles, one per level. |

## Labels of unequal length

`H1`…`H6` are all two characters wide. Hashes and dots are not, and a style
table (`LABEL_STYLES`) carries what each spelling costs: the label itself, an
em-per-character **width** used to size the indent slot, and a **letter-spacing**,
because a run of marks is *counted* where a word is *read* and marks need air
between them to be countable.

Two consequences, both of which the tests pin down:

- The slot is sized from the style's own width, so six dots are given the room
  six dots need — not the room six letters would need, which would clip the
  outermost one.
- `letter-spacing` is added after the **last** character too, so it would sit
  between the marker and the heading and quietly widen the gap. Every marker
  carries `margin-inline-end` of exactly minus its own letter-spacing, which is
  why *Gap* means the same number for every label style.

## Stacking

Six dots in a row are six marks wide. **Stack height** says how many rows the
block may occupy, and the width is what gives:

```
height 1   •   ••   •••   ••••   •••••   ••••••
height 2   •   •    ••    ••     •••     •••
               •    •     ••     ••      •••
height 3   •   •    •     ••     ••      ••
               •    •     ••     ••      ••
                    •            •       ••
```

The count is fixed and the height is the constraint, so `columns =
ceil(marks / height)`, filled row by row. That keeps the block a rectangle with
at most one short row; filling column by column instead would leave a ragged
edge down the side of every level that does not divide.

Measured at 11px, the H6 marker is **39px** wide on one row, **20px** at height 2,
**13px** at 3 and **7px** at 6 — and the gap to the text stays exactly what
*Gap* says at every level and every height.

The cost is vertical: a block is `rows × leading` tall, and for dots that is
0.7em a row, so three rows come to ~23px against an H6 line of ~19px and reach
a little into the lines around it. Two rows fit inside every heading line, which
is why that is the default.

Two things are per style. **A word is never arranged** — `H4` split over two
rows is not four of anything — so the setting is only drawn for `#` and `•`.
And the **leading** is the glyph's: a dot is a speck in the middle of its em box
and packs tightly (0.7em); a hash nearly fills it and needs more (0.95em).

Rows are real line breaks in `content`, which means `\A` — the only line break a
CSS string has — and `white-space: pre` to keep them.

## Placement and alignment are two questions

**Placement** says where the label column is; **Alignment** says where a label
sits inside it. Four combinations, each one offset:

|  | right | left |
|---|---|---|
| **margin** | `right: calc(100% + gap)` | `left: calc(0px - slot)` |
| **indent** | `right: calc(100% - slot + gap)` | `left: 0` |

A marker is hung by exactly one edge and the other stays `auto` — set both and
it is stretched to the column's width, which takes a pill's background with it.

Two numbers make all four expressible: `--hl-label` is the column the labels
occupy (the longest one in use, plus a pill's padding when there is one), and
`--hl-slot` is that plus the gap. Because the slot is *label + gap*, an indented
left-aligned marker needs no offset at all — `left: 0` is already the column's
left edge, which is exactly where the heading's own padding begins.

Measured, with dots, at every level in both placements:

- right-aligned, the ink ends **16px** before the text — the *Gap* setting, exactly;
- left-aligned, the ink starts **61px** before it — the slot, exactly — so the
  labels begin together and the longer ones reach nearer the heading.

One trap worth knowing: **left-aligned in the margin, even a one-dot label sits
out at the far edge**, so short labels become as clip-prone as the longest.
Right-aligned, only the longest is ever at risk.

(v1.0.0 hung the indented marker at `left: 0` with no way to say otherwise;
v1.1.0 made it right-aligned with no way to say otherwise. This is the setting
both of those were silently choosing for you.)

## The one thing to know about placement

A marker is absolutely positioned against its own heading, which is why every
decorated heading is given `position: relative` — the claim is made explicit
rather than resolved against whatever ancestor happens to be positioned.

*In the margin*, it hangs off `right: 100%`: outside the text column, nothing
moves, nothing reflows. That space exists only while the text column is narrower
than the pane — so **with *Readable line length* switched off, the marker is
clipped**. *Indented* is the answer to that: the heading takes a padding the
width of the widest label in use, and the marker sits in the room that makes.

Two smaller consequences of the same mechanism:

- A heading that **wraps** onto two lines gets its marker centred on the block
  rather than on the first line, because a pseudo-element has no way to ask how
  tall one line of its parent is.
- In reading mode the margin is also where Obsidian draws its own heading fold
  arrow while a heading is hovered. A small **Gap** puts the two on top of each
  other; the default of 16px clears it.

## Tests

`claude_vault/tools/heading-levels-tests/run.js` — 225 assertions over the real
`buildCss`, with `obsidian` stubbed, all twenty-nine mutations red. It asserts the
claims the drawing rests on rather than how it looks: every decorated heading is
positioned, every selector is scoped to a markdown renderer (an unscoped
`h1::before` would decorate the settings dialog and every plugin panel), a switch
turned off leaves nothing behind, and a marker is hung by exactly one edge.

One of them is worth knowing about if you edit `buildCss`: **no rule may declare
the same property twice**, checked over all 96 combinations of the settings. A
repeat is never an error and never a warning — the last one silently wins — and
the only symptom is that what you asked for is not what you see. It is how
stacking first shipped with every label on one row, under a `white-space: nowrap`
written eleven lines below the `white-space: pre` that was meant to keep the
line breaks.

How it looks was measured in a browser against a mock of Obsidian's own heading
metrics — including the clipped case and the indent that cures it.

Written by Claude for Leander.
