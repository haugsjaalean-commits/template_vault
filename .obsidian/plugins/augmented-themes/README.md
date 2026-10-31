# Augmented Themes

Augments a theme from outside it, one theme at a time.

Style Settings reads a theme's own `@settings` block, so it can only ever offer
what the theme's author thought to offer. Nothing in a theme declares its
caret, and very few declare their fonts. This edits whatever the theme did not
think to expose — and it does it **per theme**, because a font, a caret and a
heading marker are choices about how one theme looks.

It is three plugins in one: **Font Panel**, **Caret Style** and **Heading
Levels**, which were written separately and merged on 2026-09-20.

---

## What is in it

| Module | What it does |
|---|---|
| **Fonts** | Gives each kind of text — body, headings, the note title, code, tables, tags, math, footnotes, properties, bases — to a font. The panel lists every family Obsidian can really match, each set in itself: the places no font owns sit above the list and are dragged onto a font; the fonts in use come first with their places, then starred fonts. The gear beside a font opens its settings (a slider per variation axis, size, size-adjust, small caps, erosion, fade), which belong to the font and are shared across themes — and a font's size reaches only the places it holds. The body text's font can keep list markers steady — bullets, numbers and indentation stay at the theme's size while the characters grow (on by default). |
| **Caret** | The shape of the text cursor — including stylised ones the browser has never heard of — its colour, its blinking, a different shape inside code blocks or headings, and a glide between positions. |
| **Headings** | Underlines H1 — under its words or with a rule across the page, at the thickness and strength you choose — so it cannot be mistaken for the note’s title, and on a page of its own — **Heading levels** — writes `H1`…`H6` (or a run of marks) beside every heading, in editing and in reading mode, without touching the note. |

## The panel

All three live in a panel in the right sidebar — the ribbon icon, or the
command *Open the panel*. One tab per module, about **the theme you have on**,
with the note you are reading behind it rather than a settings dialog laid over
the page.

That is the whole reason it is a panel: a font, a caret and a marker in the
margin are judged by **looking** at them. The fonts half already worked this
way; the other two were in the settings tab only because that is where they
began life as separate plugins.

Each tab leads with the module's own switch for this theme, then its controls,
then anything it keeps outside every theme. A dot on a tab means that module
runs under this theme. The gear goes to the settings, which is where every
*other* theme lives.

It edits the theme in use and only that one — a specimen rendered under a
theme you are not using is a specimen of nothing, and neither is a caret you
cannot see blink.

## The settings

**Settings → Augmented Themes** lists every theme the vault holds, Obsidian's
own included, read live rather than stored.

1. Switch a theme on.
2. Choose which of the modules run under it.
3. Open a module to set it for that theme.

Switching themes swaps all of it at once. A theme you have said nothing about
is left exactly as its author wrote it, so **a theme you install tomorrow is
off** with nothing needing to be changed.

Two things this screen keeps for good, because the panel cannot do them: a
theme you are **not** using, and forgetting a theme altogether.

Below the themes is one section for the settings that are **not** about any
theme — for fonts: every font's settings, the starred fonts, whether the specimen comes from the
note you have open, and whether fonts the browser cannot yet see are loaded
from disk. Registering a font is an act on the whole application, so filing it
under a theme would file it under something it has nothing to do with. They are
on the fonts tab of the panel as well, beside the specimen they change.

## Adding a fourth module

One object in one array. A module declares its id, its name, its defaults, how
to sanitise a stored record, what CSS it produces and how to draw its controls;
the host does the rest — per-theme storage, the settings screen, **its tab in
the panel**, one `<style>` element, and the repaint when the theme changes. The
contract is written out at the top of `main.js`, beside `MODULES`.

A module that wants a panel of its own rather than a list of setting rows
declares `mount` as well, and is handed the element under its tab. Only fonts
does, because only fonts needs three hundred families each set in itself.

## How it applies

One runtime `<style>` element per module, not a CSS snippet. A snippet has to
be enabled in Appearance, and the commonest failure in this vault is a snippet
sitting there disabled doing nothing; a style element cannot be in that state.
The cost is honest — disable the plugin and everything goes back — and the
settings live in `data.json` either way.

Nothing is ever written into a note.

## Tests

`claude_vault/tools/augmented-themes-tests/` — `node run.js` runs all five:
the host's own suite, the three modules' suites carried over from the plugins
they came from, and an equivalence check asserting that for every theme the CSS
each module writes is byte-identical to what the plugin it replaced wrote from
its own settings. `node mutate.js` breaks one claim at a time and checks that a
suite notices.

The three plugins as they stood at the merge are kept in
`plugin_backups/merged_into_augmented_themes_2026-09-20/`, both
so the removal is reversible and because the equivalence check needs the other
side of its comparison.
