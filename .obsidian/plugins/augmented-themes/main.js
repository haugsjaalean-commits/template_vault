/*
 * Augmented Themes — written entirely by Claude for Leander.
 * Nothing in this folder is Leander's code, so the usual per-line "# Claude"
 * marking does not apply; the whole file is mine.
 *
 * Built 2026-09-20 from his note `Augmented Themes`, which regroups three
 * plugins that were already written — Font Panel, Caret Style and Heading
 * Levels — into one, because they were three answers to one question.
 *
 * WHAT IT IS, IN HIS WORDS
 *   "Style settings only exposes what the theme was built to expose, whereas
 *   Augmented Themes allows me to edit whatever theme I want in whatever way
 *   I want."
 *
 *   That sentence is the whole design, and it is also a correction of
 *   something I argued while building Font Panel — that a font chooser should
 *   not be a theme plugin, since Style Settings already configures themes. He
 *   is right and I was wrong, and the distinction is exact: Style Settings
 *   reads a theme's own @settings block, so it can only ever offer what the
 *   theme's author thought to offer. Nothing in a theme declares its caret, and
 *   very few declare their fonts. Augmentation is what you do to a theme from
 *   outside it.
 *
 * WHY EVERY SETTING IS PER THEME
 *   A font, a caret and a heading marker are choices about how a theme looks,
 *   and they are only good choices under that theme: eleven-pixel dots in the
 *   margin read beautifully under one theme and are invisible under another,
 *   which is exactly what the `themesOff` lists in the two old plugins were
 *   already saying, one theme at a time. So the theme is not a filter laid over
 *   a global setting any more — it is the thing the setting belongs to.
 *
 * WHAT A MODULE IS
 *   The three are not special. Each is an entry in MODULES declaring what it
 *   is called, what its settings are, how to sanitise a stored record, what CSS
 *   it produces, and how to draw its controls. The host owns everything else:
 *   which themes are augmented, which modules each of them runs, one <style>
 *   element per module, and the repaint when the theme changes.
 *
 *   That is the elegance his note names — "sometime down the road, it will be
 *   easy to add another sub-plugin" — and it is load-bearing rather than
 *   decorative: adding a fourth is one object in one array, and the settings
 *   screen, the per-theme storage and the repainting all reach it with no
 *   change at all.
 *
 *   A module may also declare settings that are NOT about any theme —
 *   `globals`. Fonts has two: whether the specimen comes from the open note,
 *   and whether fonts the browser cannot yet see are loaded from disk.
 *   Registering a FontFace is an act on the whole application; filing it under
 *   a theme would be filing it under something it has nothing to do with.
 *
 * A THEME NOBODY HAS SAID ANYTHING ABOUT IS NOT AUGMENTED
 *   Only the themes he has configured are stored, and an unheard-of name reads
 *   as off. That is the opposite of the rule Heading Levels used, and
 *   deliberately: there the feature was global and a theme was an exception to
 *   it, so absence had to mean on. Here the feature IS the theme's, so a theme
 *   that has never been augmented has not been augmented. The list of themes to
 *   choose from is read off `app.customCss.themes` every time the tab is drawn,
 *   never stored — so a theme installed tomorrow is in the list, switched off,
 *   with nothing here and nothing in his settings file needing to change.
 *
 * HOW IT APPLIES
 *   One runtime <style> element per module, not a snippet file. A snippet has
 *   to be enabled in Appearance, and the commonest failure in this vault is a
 *   snippet sitting there disabled doing nothing; a style element cannot be in
 *   that state. One element per module rather than one for all three, so that
 *   a module can be repainted without the others being rebuilt, and so that the
 *   order they land in is fixed rather than a consequence of how a string was
 *   concatenated.
 *
 * WHAT CAME FROM WHERE
 *   The three modules are the three plugins, near enough line for line — the
 *   point of the merge was the settings model, not a rewrite of work that was
 *   measured and tested. What changed in each is the same three things: the
 *   master switch and the `themesOff` list are gone (the host answers both),
 *   the settings arrive as an argument rather than being read off the plugin,
 *   and the settings tab became a function that draws into whatever element it
 *   is handed. Their build records still describe how each one works:
 *   `claude_vault/guides/font panel plugin.md`, `caret style plugin.md` and
 *   `heading levels plugin.md`.
 */

'use strict';

const obsidian = require('obsidian');
const { Plugin, ItemView, PluginSettingTab, Setting, Notice, setIcon } = obsidian;

const fs = require('fs');
const path = require('path');
const os = require('os');

/*
 * CodeMirror is handed to plugins as an external module. It is required
 * defensively because everything else here works without it: a module that is
 * missing should cost the drawn caret, not the plugin.
 */
let cmView = null;
try {
	cmView = require('@codemirror/view');
} catch (e) {
	cmView = null;
}

/* The same, for the half of CodeMirror that holds state. Only the letters
 * module needs it — a StateField is the one place a decoration can be kept
 * across transactions — so a missing one costs the animation and nothing else. */
let cmState = null;
try {
	cmState = require('@codemirror/state');
} catch (e) {
	cmState = null;
}

/* Obsidian's own theme is the empty name, which is how `cssTheme` spells it —
 * read off the asar, where its own debug-info code says `customCss.theme ||
 * "none"`. The empty string is our key for it too, because a sentinel of my
 * own could collide with a theme's name and an empty manifest name cannot. */
const DEFAULT_THEME = '';

/** The name `cssTheme` stores, never undefined. */
function themeKey(name) {
	return typeof name === 'string' ? name : DEFAULT_THEME;
}

/*
 * The two colour schemes Obsidian draws a theme in, and the names this plugin
 * files a theme's settings under when they are kept apart — his ask: a switch
 * asking whether he wants to edit light and dark individually, and a tab each
 * once it is on.
 *
 * Which one is in force is read off `document.body`, because that is where
 * Obsidian's own `updateTheme` puts the answer: it resolves *system* against
 * `prefers-color-scheme` itself and then toggles `theme-light`/`theme-dark`.
 * Reading the stored `theme` config instead would leave us resolving *system*
 * a second time, which is a second answer free to disagree with the app's.
 *
 * And that same function fires `css-change` whenever either class moves, which
 * the host already repaints on — so a mode switch repaints with no listener of
 * our own, and the stylesheet is always the one for the scheme on the screen.
 * That is why the two records are PAINTED ONE AT A TIME rather than written
 * out together under `.theme-dark` and `.theme-light`: scoping every rule a
 * module writes would mean this file rewriting selectors it does not own.
 */
const MODES = ['light', 'dark'];
const DEFAULT_MODE = 'light';
const MODE_LABELS = { light: 'Light', dark: 'Dark' };
const MODE_ICONS = { light: 'sun', dark: 'moon' };

/** A number that came off disk, clamped, or the fallback when it is not one. */
function clamp(value, min, max, fallback) {
	const n = Number(value);
	if (!isFinite(n)) return fallback;
	return Math.min(max, Math.max(min, n));
}

/** One of a known set of words, or the fallback — never a word nobody meant. */
function oneOf(value, allowed, fallback) {
	return allowed.indexOf(value) >= 0 ? value : fallback;
}

/**
 * A CSS rule from a selector and a list of declarations.
 *
 * Declarations arrive as a list rather than as one string because of the
 * invariant every generator here has to keep: a rule that declares the same
 * property twice silently keeps only the last, which is how a `white-space`
 * written eleven lines above another one shipped a bug in Heading Levels. The
 * suite asserts that no generated rule ever repeats a property, and this is the
 * shape that makes that assertion possible.
 */
function cssRule(selector, decls) {
	const body = decls.filter(Boolean).map((d) => '\t' + d + ';').join('\n');
	return selector + ' {\n' + body + '\n}';
}

/**
 * The modules, in the order they are drawn and in the order their stylesheets
 * land in the document. Each one is pushed by its own section below, so a
 * module is one object in one place rather than an entry in a table plus code
 * somewhere else that has to agree with it.
 *
 * A module declares:
 *
 *   id          the key its settings are stored under; never changes
 *   name        what it is called on the screen
 *   icon        a Lucide id, for its row in the settings tab
 *   desc        one sentence, shown beside its switch
 *   defaults    the per-theme settings, as an object
 *   globals     settings that are about the plugin rather than about any
 *               theme — optional, and only fonts has any
 *   normalise   one theme's stored record, sanitised; every value that could
 *               have come off disk wrong is answered here rather than in the
 *               generator, so a word nobody meant never reaches a stylesheet
 *   css         (settings, host) -> the module's stylesheet for one theme
 *   draw        (el, api) -> the controls for one theme's record, as rows.
 *               Both surfaces use this; it is the only one that is required
 *   mount       (el, api) -> optional. A panel of its own instead of rows,
 *               returning a controller with `render()` that the panel keeps
 *               across repaints. Only fonts has one, because only fonts needs
 *               three hundred families each set in itself
 *   drawGlobals (el, api) -> the controls for the plugin-wide settings
 *   onload      (host) -> anything that must be registered once and for good:
 *               an editor extension. Called whether or not any theme runs the
 *               module, because an editor extension cannot be unregistered
 *               once a live editor holds it
 *   onPaint     (host, settings) -> called after the stylesheet is written,
 *               with null where the module is not live under this theme
 */
const MODULES = [];

/* ================================================================== fonts ==
 *
 * Font Panel, near enough line for line. Its own header explains why it exists
 * at all — four walls hit over a week of choosing fonts by hand — and the only
 * one worth repeating here is the third, because it is the invariant that
 * decides the shape of the generator: `font-variation-settings` REPLACES, it
 * does not merge, so every axis this module knows about is emitted in ONE
 * declaration per element, built from all slots at once.
 *
 * What changed for the merge: the settings arrive as one theme's record rather
 * than as the plugin's, the two that are not about any theme moved into
 * `globals`, and the panel's collaborator is the module rather than the plugin.
 */

const FONT_STYLE_ID = 'augmented-themes-fonts-style';
const FONT_PREVIEW_STYLE_ID = 'augmented-themes-fonts-preview';

/* ----------------------------------------------------------------- places --
 *
 * A place is one kind of text in Obsidian that a font can OWN. This replaced
 * the three slots on 2026-10-02, from his note `Restructure & restructure font
 * menue` and the draft it is built on, `Better manage fonts`:
 *
 *   "Editing still happens on a per-font basis. But edits to a font should
 *   only ever effect the parts of text that hold that font - nohting more."
 *
 * A slot carried a family AND that family's settings, and every report about
 * fonts in the week before this was the same report: something the slot did
 * reached text that was not the slot's. Bold, then base columns, then
 * properties, each patched by widening the body slot a little more. So the two
 * halves are pulled apart. A theme says which font owns which place
 * (`places`, per theme, like everything else here), and a font's settings
 * belong to the FONT (`library`, shared across every theme — his words: "these
 * settings are shared across themes"). Editing a font changes every place that
 * font holds and nothing else, which is the sentence above made structural.
 *
 * The list is a compression, as his draft expected it would be: the kinds of
 * text he has actually had to chase, each one a thing a theme can name a font
 * on separately. A place nobody owns is the theme's, and inherits whatever is
 * around it — an embedded base in a note takes the body's font unless Bases
 * has one of its own, exactly as it would with no plugin at all.
 *
 *   type    the place's own elements: they get the whole typeface — family,
 *           axes, caps, the erosion and the fade
 *   inner   elements inside it that name a font-family of their own and so do
 *           not inherit one (an input, a pill): they get the family, axes and
 *           caps, which is what makes them the same text
 *
 * Specificity does the rest. The places nest — a heading is inside the body's
 * container, a base cell inside a base — and each inner one either targets its
 * element directly (which beats inheritance from any container) or is written
 * with more classes than the outer one, so no `:not()` decides anything. The
 * one exception is the body's `.markdown-rendered`, which would otherwise
 * claim a base's cells; it steps aside with `:not(:where(…))`, whose
 * specificity is zero, so it costs the body nothing against a theme.
 */
const PLACES = [
	{
		id: 'body',
		name: 'Body text',
		hint: 'Paragraphs, lists and quotes — the text of a note.',
		type: [
			'.markdown-source-view .cm-content',
			'.markdown-preview-view',
			'.markdown-rendered:not(:where(.bases-view *))',
		],
	},
	{
		id: 'headings',
		name: 'Headings',
		hint: 'H1–H6, in editing and in reading mode.',
		type: [
			'.markdown-source-view .cm-content :is(h1,h2,h3,h4,h5,h6)',
			'.markdown-preview-view :is(h1,h2,h3,h4,h5,h6)',
			'.markdown-rendered :is(h1,h2,h3,h4,h5,h6)',
			'.HyperMD-header-1', '.HyperMD-header-2', '.HyperMD-header-3',
			'.HyperMD-header-4', '.HyperMD-header-5', '.HyperMD-header-6',
		],
	},
	{
		id: 'title',
		name: 'Note title',
		hint: 'The title shown above a note.',
		type: ['.inline-title'],
	},
	{
		id: 'code',
		name: 'Code',
		hint: 'Fenced blocks and inline code.',
		type: [
			'.markdown-source-view .cm-content :is(pre, code, .cm-inline-code)',
			'.markdown-preview-view :is(pre, code)',
			'.markdown-rendered :is(pre, code)',
			'.HyperMD-codeblock',
		],
	},
	{
		id: 'tables',
		name: 'Tables',
		hint: 'Markdown tables — their cells and their headers.',
		type: [
			'.markdown-source-view .cm-content :is(table, th, td)',
			'.markdown-preview-view :is(table, th, td)',
			'.markdown-rendered :is(table, th, td)',
		],
	},
	{
		/* His ask (2026-10-02), after the caps rule: text a theme draws in a
		 * font of its own inside the body should be a place, so the body's
		 * settings stop at its edge. In editing a tag is `.cm-hashtag` spans;
		 * in reading it is `a.tag`, written `body …` because the emphasis rule
		 * makes every `a` inherit at two classes and an element, and a tag
		 * must out-rank that to wear a font of its own. */
		id: 'tags',
		name: 'Tags',
		hint: 'Tags in the text of a note, editing and reading.',
		type: [
			'.markdown-source-view .cm-content .cm-hashtag',
			'body .markdown-preview-view a.tag',
			'body .markdown-rendered a.tag',
		],
	},
	{
		/* Rendered math is MathJax inside `.math`, and the source is `.cm-math`.
		 * MathJax draws its symbols in fonts of its own, set on its own
		 * elements, so a font given here reaches the source and any plain text
		 * in a formula; what it always does is stop the body's settings at
		 * the formula's edge. */
		id: 'math',
		name: 'Math',
		hint: 'LaTeX, rendered and as source.',
		type: [
			'.markdown-source-view .cm-content :is(.math, .cm-math)',
			'.markdown-preview-view .math',
			'.markdown-rendered .math',
		],
	},
	{
		/* His ask, the same afternoon as tags and math. In editing a footnote
		 * is its `[^1]` reference (`.cm-footref`) and its definition line
		 * (`.HyperMD-footnote`); in reading it is the superscript reference,
		 * whose link is an `a.footnote-link`, the section the definitions are
		 * gathered into at the bottom (`.footnotes`), and the back-links in it.
		 * The links are `a`s, and the emphasis rule makes every `a` inherit at
		 * (0,2,1) — so the `:is()` names the element as well as the class, which
		 * raises it to its most specific argument, (0,1,1), and the whole
		 * selector to (0,2,2). With classes alone it TIED the emphasis rule, and
		 * a tie goes to the rule written later, which is the emphasis rule. */
		id: 'footnotes',
		name: 'Footnotes',
		hint: 'Footnote references and the footnotes themselves.',
		type: [
			'.markdown-source-view .cm-content .cm-footref',
			'.markdown-source-view .cm-content .HyperMD-footnote',
			'body .markdown-preview-view :is(sup.footnote-ref, a.footnote-link, .footnotes, a.footnote-backref)',
			'body .markdown-rendered :is(sup.footnote-ref, a.footnote-link, .footnotes, a.footnote-backref)',
		],
	},
	{
		id: 'properties',
		name: 'Properties',
		hint: 'The properties above a note — keys, values and the section title.',
		type: ['.metadata-container'],
		/* Every key and value is an input or a field that names its own
		 * font-family, and so does the section's own title — measured under
		 * Blue Topaz on 2026-09-26, when these stayed in the interface font. */
		inner: [
			'.metadata-container :is(input, textarea, [contenteditable], .metadata-properties-title, .metadata-property-key, .metadata-property-value, .multi-select-pill, .multi-select-pill-content)',
		],
	},
	{
		id: 'bases',
		name: 'Bases',
		hint: 'Bases, opened as their own file or embedded in a note.',
		type: ['.bases-view'],
		/* Unheld, only an EMBEDDED base is handed the theme's text font back:
		 * one opened as its own file never inherited the body's. */
		reset: [
			'.markdown-source-view .cm-content .bases-view',
			'.markdown-preview-view .bases-view',
		],
		/* The fields one can type into, the pills, the pill's FRAME (a link
		 * pill inherits from it, and Obsidian draws it in the interface font),
		 * and the rendered cells, which are `.markdown-rendered`. */
		inner: [
			'.bases-view :is(input, textarea, [contenteditable], .multi-select-pill, .multi-select-pill-content, .markdown-rendered)',
		],
	},
];

const PLACE_IDS = PLACES.map((p) => p.id);

/** A place by id, or null. */
function placeOf(id) {
	return PLACES.find((p) => p.id === id) || null;
}

/* A font's settings with nothing set. No family: a font's settings are filed
 * UNDER its family name, so the name is the key and not a field. */
const EMPTY_FONT = () => ({ axes: {}, scale: 100, sizeAdjust: 100, smallCaps: false, erode: 0, erodeColor: '', dim: 0, steadyMarkers: true });

/** One font's settings, every value that could have come off disk answered. */
function normaliseFont(cfg) {
	const held = (cfg && typeof cfg === 'object') ? cfg : {};
	const out = EMPTY_FONT();
	if (held.axes && typeof held.axes === 'object') {
		for (const [tag, v] of Object.entries(held.axes)) {
			const n = Number(v);
			if (typeof tag === 'string' && tag && isFinite(n)) out.axes[tag] = n;
		}
	}
	out.scale = Math.round(clamp(held.scale, 50, 200, 100));
	out.sizeAdjust = Math.round(clamp(held.sizeAdjust, 40, 150, 100));
	out.smallCaps = held.smallCaps === true;
	out.erode = clamp(held.erode, 0, 1.5, 0);
	out.erodeColor = typeof held.erodeColor === 'string' ? held.erodeColor : '';
	out.dim = clamp(held.dim, 0, 60, 0);
	/* On unless said otherwise: a record from before the switch existed is
	 * read as wanting it, which is what his note asked for. */
	out.steadyMarkers = held.steadyMarkers !== false;
	return out;
}

/** Which font owns which place — only places this version knows, only names. */
function normalisePlaces(raw) {
	const held = (raw && typeof raw === 'object') ? raw : {};
	const out = {};
	for (const id of PLACE_IDS) {
		const family = held[id];
		if (typeof family === 'string' && family.trim()) out[id] = family;
	}
	return out;
}

/**
 * The three slots of a record from before places existed, as places — and
 * their settings filed into the library on the way.
 *
 * Faithful rather than clever, the rule every migration here has followed: the
 * morning after, the screen should look as it did. So the body's font keeps
 * the properties and the bases it was reaching by then (the body slot's
 * family-only list), and the headings' font keeps the note title, which the
 * headings slot covered. The one thing that cannot survive is the body's
 * ZOOM — a size that also moved the headings and the code, which is precisely
 * the leak the restructure exists to end — so it is folded into the body
 * font's own size.
 *
 * A family met twice keeps the settings it was met with first, the body's
 * before the headings'. `library` is written into; the places are returned.
 */
function migrateSlots(slots, library) {
	const places = {};
	const held = (slots && typeof slots === 'object') ? slots : {};
	const take = (slotId, placeIds, settings) => {
		const cfg = held[slotId];
		if (!cfg || typeof cfg !== 'object') return;
		if (typeof cfg.family !== 'string' || !cfg.family.trim()) return;
		for (const id of placeIds) places[id] = cfg.family;
		if (!library[cfg.family]) library[cfg.family] = normaliseFont(settings(cfg));
	};
	take('body', ['body', 'properties', 'bases'], (c) => Object.assign({}, c, {
		scale: clamp(c.scale, 50, 200, 100) * clamp(c.textScale, 50, 200, 100) / 100,
	}));
	take('headings', ['headings', 'title'], (c) => c);
	take('code', ['code'], (c) => c);
	return places;
}

/* Can an erosion work on this surface at all?
 *
 * It cannot, and the reason is worth stating because it is invisible: eroding
 * by over-stroking needs an OPAQUE, KNOWN background to paint. Leander's editor
 * has neither — Blue Topaz sets `--background-primary: transparent` on
 * `.cm-content` so his background photograph shows through the note. The stroke
 * was therefore being painted in `rgba(0,0,0,0)`: width applied, colour
 * transparent, nothing drawn, and the control silently did nothing.
 *
 * There is no better colour to pick. Over a photograph there IS no single
 * colour that erases. So the panel says so rather than pretending, and points
 * at the dim control, which needs no ground.
 *
 * Returns the colour to paint with and whether it can actually cover. */
function erosionGround(el) {
	if (!el || typeof getComputedStyle !== 'function') return { color: 'transparent', usable: false };
	const raw = getComputedStyle(el).getPropertyValue('--background-primary').trim();
	if (!raw || raw === 'transparent') return { color: raw || 'transparent', usable: false };
	/* An 8-digit hex or an rgba() with alpha under 1 only tints — it thins the
	 * glyph by a fraction of the way, which reads as a smudge rather than a
	 * lighter weight. */
	const hexAlpha = /^#[0-9a-f]{8}$/i.test(raw) ? parseInt(raw.slice(7, 9), 16) / 255 : null;
	const rgbaAlpha = /rgba?\([^)]*,\s*([\d.]+)\s*\)/i.exec(raw);
	const alpha = hexAlpha !== null ? hexAlpha : (rgbaAlpha ? Number(rgbaAlpha[1]) : 1);
	return { color: raw, usable: alpha > 0.99, alpha };
}

/* Is a font found on disk genuinely invisible to CSS?
 *
 * The first version answered by NAME: if the family was not among the families
 * `queryLocalFonts()` reported, it was called unseen. Driving the real panel
 * showed that flagging **83 fonts** on a machine where exactly zero had been
 * installed since startup — `Bodoni MT Black`, `Sour Gummy Light`,
 * `Space Grotesk Light`, most of Windows' own shipped set.
 *
 * Two things were wrong with the proxy. A file's nameID 1 is often a
 * weight-suffixed GDI family (`Bodoni MT Black`) where Chromium lists the
 * typographic one (`Bodoni MT`) — accepting nameID 16 too took 83 down to 32.
 * And the remaining 32, like `Cooper Black`, carry no nameID 16 at all and were
 * still matchable.
 *
 * So the name bookkeeping is abandoned rather than patched. **The question is
 * whether CSS can match the family, and that is measurable directly**, with the
 * same probe the panel already uses to tell you a font is not painting. A name
 * is evidence about that question; the render is the answer.
 *
 * `canResolve` is injected so this stays a pure decision and can be tested
 * without a browser. */
function isUnseen(family, chromiumFamilies, typoFamily, canResolve) {
	if (chromiumFamilies.has(family)) return false;
	/* `typoFamily` is deliberately NOT consulted, and that is a fix rather than
	 * an omission (2026-09-16, found by `Ndot 55` staying serif after install).
	 *
	 * The line that used to sit here read
	 *
	 *     if (typoFamily && chromiumFamilies.has(typoFamily)) return false;
	 *
	 * on the reasoning that a font whose GDI family is absent is still reachable
	 * under the typographic one Chromium does list. Reachable - but not under
	 * THE NAME THIS PLUGIN WRITES, which is `family`. `Segoe UI Semibold` is
	 * `Segoe UI` at weight 600; the rule says `font-family: "Segoe UI Semibold"`
	 * and matches nothing. So the shortcut answered a question nobody asked and
	 * suppressed the very load that would have made the real name matchable.
	 *
	 * Measured on this machine: it fired for eight families - weight variants
	 * under `Segoe UI`, `Nirmala UI`, `Leelawadee UI`, `Malgun Gothic`,
	 * `Bodoni MT` and `Montserrat Alternates`, plus `Ndot 55`, whose three
	 * installed siblings all share the typographic family `Ndot`. SEVEN of the
	 * eight do not render under their own name, so the shortcut was suppressing
	 * the load that would have fixed them.
	 *
	 * The eighth, `Segoe UI Semibold`, does render - and is worth keeping in
	 * mind, because the shortcut got it right for a reason it did not hold: it
	 * concluded "visible" from the name `Segoe UI` being listed, when what is
	 * actually true is that the full name matches. `resolves()` now says so on
	 * evidence, so the right answer survives without the guess.
	 *
	 * Which is what the comment above already says: a name is evidence, the
	 * render is the answer. This was the last name still being taken as one. */
	return !canResolve(family);
}

/* Seed every axis at the value the font's designer chose, not at zero and not
 * at the minimum. A slider that opens somewhere nobody picked makes the font
 * look broken before you have touched anything — and for an axis like SCAN,
 * whose range runs from -53, zero is not even the middle. Pulled out of the
 * click handler so it can be asserted: it is a claim about behaviour, and a
 * claim buried in a listener is a claim nothing tests. */
function seedAxes(axes) {
	const out = {};
	for (const ax of axes || []) out[ax.tag] = ax.def;
	return out;
}

/* The fallback specimen. Bilingual and accented on purpose: this vault is
 * French and English throughout, and a pixel font that has no `é` fails in a
 * way you will not notice on `The quick brown fox`. */
const FALLBACK_SPECIMEN =
	"Une note n'a pas de dossier — elle a des attributs. On descend l'arbre " +
	"plutôt que de fouiller les répertoires. The 1,817 notes are nearly flat " +
	'on purpose: structure lives in the metadata. Œuvre, français, «citation», 1,817.';

/* ================================================================ font file =
 *
 * Just enough OpenType to answer three questions: what is this family called,
 * what axes does it have, and is it missing lowercase. Everything is read from
 * bytes we already hold, so none of it needs the font to be installed.
 */

function readTables(buf) {
	const tables = {};
	const num = buf.readUInt16BE(4);
	for (let i = 0; i < num; i++) {
		const o = 12 + i * 16;
		tables[buf.toString('latin1', o, o + 4).trim()] = {
			off: buf.readUInt32BE(o + 8),
			len: buf.readUInt32BE(o + 12),
		};
	}
	return tables;
}

/* Windows-platform English strings only. That is not laziness: nameID 1 read
 * from the Windows platform record is precisely the GDI family, which is the
 * name CSS will match on this OS. Reading the Mac record would hand back the
 * typographic family and put us straight back into bug #1. */
function nameString(buf, tables, id) {
	const t = tables['name'];
	if (!t) return null;
	const base = t.off;
	const count = buf.readUInt16BE(base + 2);
	const strOff = base + buf.readUInt16BE(base + 4);
	for (let i = 0; i < count; i++) {
		const r = base + 6 + i * 12;
		if (buf.readUInt16BE(r) !== 3) continue;
		if (buf.readUInt16BE(r + 2) !== 1) continue;
		if (buf.readUInt16BE(r + 6) !== id) continue;
		const len = buf.readUInt16BE(r + 8);
		const off = buf.readUInt16BE(r + 10);
		return Buffer.from(buf.subarray(strOff + off, strOff + off + len))
			.swap16().toString('utf16le');
	}
	return null;
}

/* fvar's layout is easy to get wrong — axisCount is at +8, not +4, and the axes
 * array offset is at +4, not +2. Getting that backwards produces axis tags made
 * of control characters and ranges in the tens of thousands, which is exactly
 * what the first hand-written version of this printed. */
function readAxes(buf, tables) {
	const f = tables['fvar'];
	if (!f) return [];
	const axesOff = f.off + buf.readUInt16BE(f.off + 4);
	const axisCount = buf.readUInt16BE(f.off + 8);
	const axisSize = buf.readUInt16BE(f.off + 10);
	const fixed = (o) => buf.readInt32BE(o) / 65536;

	const axes = [];
	for (let i = 0; i < axisCount; i++) {
		const o = axesOff + i * axisSize;
		axes.push({
			tag: buf.toString('latin1', o, o + 4),
			min: fixed(o + 4),
			def: fixed(o + 8),
			max: fixed(o + 12),
			name: nameString(buf, tables, buf.readUInt16BE(o + 18)) || buf.toString('latin1', o, o + 4),
		});
	}
	return axes;
}

function describeFontBytes(buf) {
	const tables = readTables(buf);
	const gdiFamily = nameString(buf, tables, 1);
	const typoFamily = nameString(buf, tables, 16);
	return {
		/* The name CSS matches. */
		family: gdiFamily,
		/* Present and different means Windows has split this font. Worth saying
		 * out loud, because the typographic name is the one written on the tin
		 * and the one you will try first. */
		typoFamily: typoFamily && typoFamily !== gdiFamily ? typoFamily : null,
		subfamily: nameString(buf, tables, 2),
		axes: readAxes(buf, tables),
	};
}

/* ============================================================== discovery ==
 *
 * Two sources, deliberately kept apart so the panel can say which is which.
 */

function fontDirs() {
	const home = os.homedir();
	if (process.platform === 'win32') {
		const root = process.env.SystemRoot || 'C:\\Windows';
		const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
		return [path.join(root, 'Fonts'), path.join(local, 'Microsoft', 'Windows', 'Fonts')];
	}
	if (process.platform === 'darwin') {
		return ['/System/Library/Fonts', '/Library/Fonts', path.join(home, 'Library', 'Fonts')];
	}
	return ['/usr/share/fonts', '/usr/local/share/fonts', path.join(home, '.local', 'share', 'fonts')];
}

const FONT_EXT = /\.(ttf|otf|ttc|woff2?)$/i;

function scanDisk() {
	const out = [];
	for (const dir of fontDirs()) {
		let entries;
		try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { continue; }
		for (const e of entries) {
			if (!e.isFile() || !FONT_EXT.test(e.name)) continue;
			/* .ttc holds several fonts in one file and needs a different header
			 * walk; skipping it is honest rather than reporting it wrongly. */
			if (/\.ttc$/i.test(e.name)) continue;
			const full = path.join(dir, e.name);
			try {
				const buf = fs.readFileSync(full);
				const d = describeFontBytes(buf);
				if (!d.family) continue;
				out.push({ ...d, file: full, mtime: fs.statSync(full).mtimeMs });
			} catch (err) { /* unreadable or a format we do not parse — skip quietly */ }
		}
	}
	return out;
}

/* ============================================================ the catalogue */

/* A face for one window, from the font's own bytes, or null when the format
 * is one FontFace refuses. The file is read again for every window. */
async function faceFromFile(win, family, file) {
	try {
		const buf = fs.readFileSync(file);
		const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
		const face = new win.FontFace(family, ab);
		await face.load();
		win.document.fonts.add(face);
		return face;
	} catch (e) { return null; }
}

class Catalogue {
	constructor(owner) {
		this.owner = owner;
		this.families = new Map();   // family -> record
		this.loaded = new Map();     // family -> FontFace we registered
		this.windows = new Map();    // pop-out window -> (family -> its own FontFace)
		this.scanError = null;
		this.needsRetry = false;     // source A was refused; rebuild when visible
		this.building = null;        // a build in flight, shared by every caller
	}

	/**
	 * The catalogue, built once however many people ask for it at once.
	 *
	 * Two builds at once is an ordinary thing to happen and was not
	 * survivable: the layout becoming ready starts one, opening the panel
	 * starts another, and the old version emptied `families` at the top of
	 * each — so a render landing between one build's clear and the other's
	 * refill drew an empty list. Measured: the panel opened straight after
	 * a plugin reload said `No font matches that` over a catalogue of 295.
	 *
	 * Two things fix it and both are needed. A build in flight is SHARED
	 * rather than started again, and the map is swapped in WHOLE at the end
	 * rather than emptied and refilled — so there is no moment at which
	 * `families` is a half-built answer, whoever asks.
	 */
	build() {
		if (!this.building) {
			this.building = this.buildOnce()
				.finally(() => { this.building = null; });
		}
		return this.building;
	}

	async buildOnce() {
		/* Source A: what Chromium will actually match in CSS right now. */
		let seen = [];
		let lostSourceA = false;
		const haveApi = typeof window.queryLocalFonts === 'function';
		try {
			if (haveApi) seen = await window.queryLocalFonts();
		} catch (e) {
			this.scanError = String(e && e.message ? e.message : e);
			lostSourceA = true;
		}

		/* A REFUSAL IS NOT AN EMPTY LIST, and treating it as one was a real bug
		 * (2026-09-16). `queryLocalFonts()` throws `Page needs to be visible.`
		 * whenever the window is hidden - which includes Obsidian starting
		 * minimised, since `onLayoutReady` fires either way. The old code caught
		 * that, left `seen` empty, and carried on: every font on disk was then
		 * missing from a list that had simply never been fetched, so the whole
		 * disk was reclassified against the probe and `loadUnseen()` registered
		 * dozens of faces for fonts that were never invisible.
		 *
		 * There is nothing to decide without source A, so nothing is decided. The
		 * previous catalogue stands, untouched, and the retry is armed - the
		 * plugin rebuilds on `visibilitychange`. `scanError` is left set so the
		 * panel says why it is showing what it is showing.
		 *
		 * A platform with no `queryLocalFonts` AT ALL is a different thing and
		 * keeps the old disk-only path: that is not a transient refusal, and a
		 * probe-only catalogue is the best answer available there. */
		if (lostSourceA) {
			this.needsRetry = true;
			return this.families;
		}
		/* Source A answered, so whatever it said last time is history. Without
		 * this the panel goes on reporting `Page needs to be visible.` after the
		 * rebuild that cured it - an error message outliving its error. */
		this.needsRetry = false;
		this.scanError = null;
		const families = new Map();
		for (const f of seen) {
			let rec = families.get(f.family);
			if (!rec) {
				rec = { family: f.family, visible: true, faces: [], file: null, axes: null, typoFamily: null };
				families.set(f.family, rec);
			}
			rec.faces.push(f);
		}

		/* Source B: what is on disk. Anything here whose family is not in A was
		 * installed after this browser process started — the invisible case. */
		let disk = [];
		try { disk = scanDisk(); } catch (e) { this.scanError = String(e); }

		const chromiumFamilies = new Set(families.keys());

		for (const d of disk) {
			const rec = families.get(d.family);
			if (rec) {
				/* Same family from both sources: keep the file, because the file
				 * is where the axes come from and reading it needs no blob(). */
				if (!rec.file) { rec.file = d.file; rec.axes = d.axes; rec.typoFamily = d.typoFamily; }
				continue;
			}
			/* Measured, not inferred — see isUnseen. A font whose GDI family is
			 * absent from Chromium's list may still be perfectly matchable under
			 * it, and on this machine most of them were. */
			/* A font WE registered resolves — because of us. Counting that as
			 * "visible" would make the classification order-dependent: the first
			 * scan finds it unseen and loads it, the second finds it resolvable
			 * and quietly stops reporting it, so the diagnostic forgets the one
			 * font it exists to talk about. Our own registrations are excluded
			 * from the probe, so a rescan gives the same answer as the first. */
			const canResolve = (fam) => !this.loaded.has(fam) && resolves(fam);
			const unseen = isUnseen(d.family, chromiumFamilies, d.typoFamily, canResolve);
			families.set(d.family, {
				family: d.family,
				visible: !unseen,
				faces: [],
				file: d.file,
				axes: d.axes,
				typoFamily: d.typoFamily,
			});
		}

		/* One assignment, after everything is known. `loadUnseen` reads
		 * `this.unseen`, so it has to come after this and not before. */
		this.families = families;

		if (this.owner.globals.autoLoadUnseen !== false) await this.loadUnseen();
		return this.families;
	}

	get unseen() {
		return [...this.families.values()].filter((r) => !r.visible);
	}

	/* The restart-killer. A font Chromium cannot see is registered from its own
	 * bytes under its real family name, so every rule this plugin writes — and
	 * anything you have typed into Style Settings — starts matching at once. */
	async loadUnseen() {
		for (const rec of this.unseen) {
			if (this.loaded.has(rec.family)) continue;
			if (!rec.file) continue;
			const face = await faceFromFile(window, rec.family, rec.file);
			if (!face) continue;
			this.loaded.set(rec.family, face);
			for (const win of this.windows.keys()) await this.copyInto(win, rec.family);
		}
	}

	/* A pop-out window has a font list of its own, so a face registered in the
	 * main window is not there: the rules reach it and the font does not, and
	 * it falls back. Each window gets a face of its own, built by its own
	 * FontFace from the file, since one window's face cannot join another's
	 * list. Measured before: 42 faces in the main window, 14 in the pop-out,
	 * the 28 missing being exactly the ones registered here. */
	async addWindow(win) {
		if (!win || win === window || this.windows.has(win)) return;
		this.windows.set(win, new Map());
		for (const family of [...this.loaded.keys()]) await this.copyInto(win, family);
	}

	async copyInto(win, family) {
		const faces = this.windows.get(win);
		const rec = this.families.get(family);
		if (!faces || faces.has(family) || !rec || !rec.file) return;
		const face = await faceFromFile(win, family, rec.file);
		/* The window may have closed, or everything been unloaded, meanwhile. */
		if (face && this.windows.get(win) === faces) faces.set(family, face);
		else if (face) { try { win.document.fonts.delete(face); } catch (e) { /* gone */ } }
	}

	removeWindow(win) {
		const faces = this.windows.get(win);
		if (!faces) return;
		for (const face of faces.values()) {
			try { win.document.fonts.delete(face); } catch (e) { /* already gone */ }
		}
		this.windows.delete(win);
	}

	unloadAll() {
		for (const face of this.loaded.values()) {
			try { document.fonts.delete(face); } catch (e) { /* already gone */ }
		}
		this.loaded.clear();
		for (const [win, faces] of this.windows) {
			for (const face of faces.values()) {
				try { win.document.fonts.delete(face); } catch (e) { /* already gone */ }
			}
			/* A new map, so a copy still loading finds it is no longer wanted. */
			this.windows.set(win, new Map());
		}
	}

	/* Axes come from the file where we have one. Where we only have what
	 * queryLocalFonts gave us, FontData.blob() hands over the bytes. */
	async axesFor(family) {
		const rec = this.families.get(family);
		if (!rec) return [];
		if (rec.axes) return rec.axes;
		try {
			if (rec.file) {
				rec.axes = describeFontBytes(fs.readFileSync(rec.file)).axes;
			} else if (rec.faces.length) {
				const blob = await rec.faces[0].blob();
				const buf = Buffer.from(await blob.arrayBuffer());
				const d = describeFontBytes(buf);
				rec.axes = d.axes;
				rec.typoFamily = d.typoFamily;
			} else {
				rec.axes = [];
			}
		} catch (e) { rec.axes = []; }
		return rec.axes;
	}
}

/* ============================================================ measurements =
 *
 * Everything the panel claims about a font is measured rather than assumed.
 * That rule is the whole reason this plugin exists.
 */

const probeCanvas = document.createElement('canvas');
const probe = probeCanvas.getContext('2d');

/* Does this family resolve at all, or is the browser quietly handing back a
 * fallback?
 *
 * `"F", g` renders F where F matched, and renders g where it did not. So the
 * measurement against the bare generic answers exactly one question: did the
 * first name in the list win?
 *
 * SOME, not EVERY (fixed 2026-09-16). The original required a difference from
 * all three generics, guarding against "a font that happens to match one of
 * them on width". The guard was aimed the wrong way round. A family that does
 * NOT match falls back to g and measures *exactly* w(g) - a difference of
 * zero, never 0.4px - so a false POSITIVE is not reachable here. What the
 * threshold does reach is a false NEGATIVE, and `every` fails on the weakest
 * of three signals rather than the strongest.
 *
 * Both ways it misfired, measured on this machine:
 *
 *   `Segoe UI Semibold` renders, and measures 486.39 against serif's 486.25 -
 *   a 0.141px collision, under the 0.5px threshold. One near-miss and `every`
 *   called a font that paints perfectly well absent. `some` has 24.0px and
 *   29.0px from the other two generics to go on.
 *
 *   And a font which IS one of Chromium's generic defaults can never differ
 *   from that generic at all, because it is what the fallback resolves to.
 *
 * On this machine the three defaults are Arial, Times New Roman and Consolas.
 * `"Arial", sans-serif` measures identically to `sans-serif` BECAUSE Arial won,
 * so `every` read the one font it is impossible to fall back from as absent.
 * Measured: Arial 510.44 = sans-serif, Times New Roman 486.25 = serif,
 * Consolas 457.44 = monospace, each differing from the other two generics.
 *
 * A matched family can equal at most one of three distinct defaults, so it
 * differs from at least one; an unmatched one differs from none. `some` is
 * therefore exact rather than merely more permissive. The single degenerate
 * case is a machine mapping all three generics to one font AND asking about
 * that font - where the answer would be wrong, and where the font is the
 * fallback anyway, so nothing is gained by loading it.
 *
 * This mattered beyond the probe: with the family list unavailable (see
 * `build`), every font is classified by this function alone, and the three
 * fonts it cannot see are the three most important ones on the machine. */
function resolves(family) {
	const S = 'HAMBURGEFONTSIV 0123456789';
	const w = (f) => { probe.font = '32px ' + f; return probe.measureText(S).width; };
	return ['serif', 'sans-serif', 'monospace'].some(
		(g) => Math.abs(w(`"${family}", ${g}`) - w(g)) > 0.5
	);
}

/* Width relative to the interface font, which is what decides whether a font
 * can be body text at all. Sixtyfour measures 2.10× and no amount of tuning
 * changes it; that number should have ended the argument on day one. */
function widthRatio(family) {
	const S = 'The quick brown fox jumps over the lazy dog';
	probe.font = '16px "Segoe UI", ui-sans-serif, sans-serif';
	const base = probe.measureText(S).width;
	probe.font = `16px "${family}", ui-sans-serif, sans-serif`;
	return base ? probe.measureText(S).width / base : 1;
}

/* Caps-only detection, by rendering rather than by reading cmap. NDot 57
 * maps a–z onto the capital glyphs, so body text in it arrives SHOUTING and the
 * cure is font-variant-caps: small-caps. Comparing the two bitmaps answers it
 * exactly, and needs no table walk. */
function isCapsOnly(family) {
	const size = 48;
	const c = document.createElement('canvas');
	c.width = size * 2; c.height = size * 2;
	const g = c.getContext('2d');
	const shot = (ch) => {
		g.clearRect(0, 0, c.width, c.height);
		g.fillStyle = '#000';
		g.font = `${size}px "${family}"`;
		g.textBaseline = 'middle';
		g.fillText(ch, 4, size);
		return g.getImageData(0, 0, c.width, c.height).data;
	};
	const a = shot('a');
	const A = shot('A');
	if (a.length !== A.length) return false;
	let diff = 0;
	for (let i = 3; i < a.length; i += 4) if (a[i] !== A[i]) diff++;
	return diff === 0;
}

/* How much ink survives an erosion, as a percentage of the un-eroded glyphs.
 *
 * This exists because the erosion slider is otherwise a trap: the stroke is in
 * absolute pixels and the letterforms are not, so the same value is a gentle
 * thinning at heading size and total destruction at body size. Rather than
 * warn in the abstract, the panel measures the actual font at the actual size
 * and puts the number on the control. Below ~40% the text is coming apart. */
function inkRatio(family, size, stroke, smallCaps) {
	const W = 460, H = Math.max(40, Math.ceil(size * 2.2));
	const c = document.createElement('canvas');
	c.width = W; c.height = H;
	const g = c.getContext('2d');
	const SAMPLE = 'Bonjour attributs 64';

	const count = (s) => {
		g.clearRect(0, 0, W, H);
		g.font = `${size}px "${family}"`;
		g.fontVariantCaps = smallCaps ? 'small-caps' : 'normal';
		g.textBaseline = 'middle';
		g.fillStyle = '#fff';
		g.fillText(SAMPLE, 4, H / 2);
		if (s > 0) {
			/* Erase rather than paint the theme colour: alpha is what is being
			 * counted, so the eraser has to remove alpha, not cover it. */
			g.globalCompositeOperation = 'destination-out';
			g.lineWidth = s;
			g.lineJoin = 'round';
			g.strokeStyle = '#000';
			g.strokeText(SAMPLE, 4, H / 2);
			g.globalCompositeOperation = 'source-over';
		}
		const d = g.getImageData(0, 0, W, H).data;
		let n = 0;
		for (let i = 3; i < d.length; i += 4) if (d[i] > 60) n++;
		return n;
	};

	const base = count(0);
	if (!base) return null;
	return Math.round((count(stroke) / base) * 100);
}

/* How much bigger a REAL capital is than a MANUFACTURED one.
 *
 * This is the number that says whether manufacturing case is doing anything at
 * all. Chromium draws a manufactured small cap at 0.7 × the font-size and
 * applies no size-adjust to it, while a real capital is drawn at the adjusted
 * size — so the whole distinction between the two cases is scaled by
 * size-adjust alone, and somewhere around 70% it disappears. Measured on NDot
 * at 16px: at 100% a capital is 12px against 8px, at 69% it is 8px against 8px,
 * and at 50% it is 6px against 8px — lowercase drawing LARGER than capitals.
 *
 * The 0.7 is measured rather than assumed, because a font is free to have a
 * cap height of its own; `breakEven` is the size-adjust at which the two meet,
 * which is the number worth putting on the screen.
 */
function capsRatio(family, sizeAdjust) {
	try {
		const c = document.createElement('canvas');
		const g = c.getContext('2d');
		if (!g) return null;
		g.font = `100px "${family}"`;
		g.fontVariantCaps = 'small-caps';
		const cap = g.measureText('H').actualBoundingBoxAscent;
		const small = g.measureText('h').actualBoundingBoxAscent;
		if (!cap || !small) return null;
		return {
			ratio: (cap * ((Number(sizeAdjust) || 100) / 100)) / small,
			breakEven: Math.round((small / cap) * 100),
		};
	} catch (e) { return null; }
}


/* The heading LADDER, for the sizes below.
 *
 * A font-size REPLACES whatever the theme set on that element — so one
 * declaration across h1…h6 would draw all six at one size. Each level
 * therefore multiplies the theme's own variable for that level, which scales
 * what the theme chose instead of overwriting it. The fallbacks are Obsidian's
 * own defaults, so a theme that defines none of them still gets its ladder
 * back rather than a silently invalid declaration.
 *
 * The note title used to be a seventh rung. It is a place of its own now, so
 * it has rules of its own below.
 */
const HEADING_SIZE_LEVELS = [
	['1.802em', 1], ['1.602em', 2], ['1.424em', 3],
	['1.266em', 4], ['1.125em', 5], ['1em', 6],
].map(([dflt, n]) => ({
	size: `var(--h${n}-size, ${dflt})`,
	sels: [
		`.markdown-source-view .cm-content h${n}`,
		`.markdown-preview-view h${n}`,
		`.markdown-rendered h${n}`,
		`.HyperMD-header-${n}`,
	],
}));

const TITLE_SIZE = 'var(--inline-title-size, var(--h1-size, 1.802em))';

/* Inline code inside a HEADING, and inside a TABLE CELL — the two places code
 * is sized against something other than the body's container.
 *
 * `--code-size` is em, so a `code` span is sized against whatever line it sits
 * in. In a paragraph that is the container, which carries the body's factor
 * and has to have it handed back; in a heading the line carries the HEADINGS'
 * factor, and in a cell the TABLES' — so each needs its own division. Only
 * inline code: a fenced block cannot be inside a heading or a cell.
 */
const CODE_IN_HEADING = [
	'.markdown-source-view .cm-content :is(h1,h2,h3,h4,h5,h6) :is(code, .cm-inline-code)',
	'.markdown-source-view .cm-content :is(.HyperMD-header-1,.HyperMD-header-2,.HyperMD-header-3,.HyperMD-header-4,.HyperMD-header-5,.HyperMD-header-6) :is(code, .cm-inline-code)',
	'.markdown-preview-view :is(h1,h2,h3,h4,h5,h6) code',
	'.markdown-rendered :is(h1,h2,h3,h4,h5,h6) code',
];
const CODE_IN_TABLE = [
	'.markdown-source-view .cm-content :is(td, th) :is(code, .cm-inline-code)',
	'.markdown-preview-view :is(td, th) code',
	'.markdown-rendered :is(td, th) code',
];

/* The body's size goes on the note's two view containers and nowhere else —
 * not on `.markdown-rendered`, which is also every cell of a base, so a body
 * size written there sized a base's file names and not the rest of its row
 * (24px against 13px, measured 2026-09-26). Hover popovers, embeds and canvas
 * cards all hold a `.markdown-preview-view`, so they are reached anyway. */
const BODY_SIZE = ['.markdown-source-view .cm-content', '.markdown-preview-view'];
const IN_NOTE = ['.markdown-source-view .cm-content', '.markdown-preview-view'];

/* The inline places other than code and tags — math and footnotes — sized the
 * way code is (tags go through their variables instead; see tagSizeRules):
 * each is em against the line it sits on, so a body factor is handed back in
 * running text, a heading's in a heading and a table's in a cell. `native` is
 * what the place is drawn at with no plugin: a rendered tag is `--tag-size`,
 * LaTeX source is `--code-size`, and a `.cm-hashtag` span or a `.math` wrapper
 * is not sized by Obsidian at all. Only the two note roots are named: a tag in
 * a base cell is inside `.bases-view`, which has its own size rule. */
const HEADINGS_IN_SOURCE = ':is(.HyperMD-header-1,.HyperMD-header-2,.HyperMD-header-3,.HyperMD-header-4,.HyperMD-header-5,.HyperMD-header-6)';
const INLINE_SIZES = [
	{ id: 'math', root: 0, sel: '.cm-math', native: 'var(--code-size, 1em)' },
	{ id: 'math', root: 0, sel: '.math', native: '1em' },
	{ id: 'math', root: 1, sel: '.math', native: '1em' },
	/* A footnote's reference sits in a line like a tag does. Its definition
	 * — a line of its own while editing, the gathered section while reading —
	 * is never inside a heading or a cell, so `block` asks only for the
	 * running-text rule. The rendered reference is sized on its link, because
	 * the `sup` around it is sized by the browser's own `smaller`, which a
	 * calc() cannot multiply. */
	{ id: 'footnotes', root: 0, sel: '.cm-footref', native: 'var(--font-smallest, 0.8em)' },
	{ id: 'footnotes', root: 1, sel: '.footnote-link', native: '1em' },
	{ id: 'footnotes', root: 0, sel: '.HyperMD-footnote', native: '1em', block: true },
	{ id: 'footnotes', root: 1, sel: '.footnotes', native: 'var(--footnote-size, 0.875em)', block: true },
];
/** An inline size's selector in running text, in a heading, or in a cell. */
function inlineSel(entry, where) {
	const root = IN_NOTE[entry.root];
	const ctx = where === 'heading'
		? (entry.root === 0 ? HEADINGS_IN_SOURCE : ':is(h1,h2,h3,h4,h5,h6)')
		: where === 'cell' ? ':is(td, th)' : '';
	return root + ' ' + (ctx ? ctx + ' ' : '') + entry.sel;
}

/** The family that owns a place, or ''. */
function ownerOf(places, id) {
	const family = places && places[id];
	return typeof family === 'string' ? family : '';
}

/**
 * The factor a place's text is drawn at: its owner's size, or 1 for a place
 * the theme still owns.
 */
function placeFactor(places, library, id) {
	const family = ownerOf(places, id);
	if (!family) return 1;
	return normaliseFont((library || {})[family]).scale / 100;
}

/* ---------------------------------------------------------------- sizes --
 *
 * Every font-size this module writes, built in one place, because one place's
 * right value depends on what another was told.
 *
 * THE INVARIANT: a place is drawn at its theme size times ITS OWN font's size,
 * whatever any other place's font is set to. That is his draft's sentence —
 * "changing the size of a font that only belongs to body text should
 * absolutely never effect something like the size of properties" — and it is
 * what the suite asserts, as a product of the factors on the way down.
 *
 * The difficulty is the one the slots had, and it is in the DOM: the body's
 * selectors are the note's CONTAINER, and Obsidian and every theme size the
 * rest in `em` against it — headings 1.8em, code and properties and a base's
 * cells 0.875em. So a font-size on the container is inherited as a MULTIPLIER
 * by everything inside, and each place that lives inside it hands the body's
 * factor straight back: written `native × own / B`, it lands at `native × own`
 * because B cancels, and it cancels exactly because the unit is em.
 *
 * Where a place is NOT inside the container — the title and the properties in
 * editing mode sit beside `.cm-content`, a base opened as its own file is in
 * no note at all — there is nothing to hand back, so that half of its rule is
 * written without the division. And a table cell is sized by Obsidian against
 * `--table-text-size`, an absolute length, so it is pinned to that rather than
 * corrected; pinned whenever the body moves, too, in case a theme's cell is not.
 *
 * Nothing is written for a factor of 1 that has nothing to correct, so with
 * no sizes set the theme owns every size in the note.
 */
function fontSizeRules(places, library) {
	const S = (id) => placeFactor(places, library, id);
	const f = (n) => Number(n.toFixed(4));
	const rule = (sels, expr) => cssRule(sels.join(',\n'), [`font-size: calc(${expr}) !important`]);

	const B = S('body');
	const H = S('headings');
	const T = S('title');
	const C = S('code');
	const Tb = S('tables');
	const P = S('properties');
	const Bs = S('bases');

	const out = [];

	/* Anchored on the theme's own text size rather than on `1em`: the parent of
	 * the content element is not necessarily at the text size, and because the
	 * result is an absolute length it does not compound when a preview view is
	 * embedded in another one. */
	if (B !== 1) out.push(rule(BODY_SIZE, `var(--font-text-size, 16px) * ${f(B)}`));

	if (H !== 1 || B !== 1) {
		for (const lvl of HEADING_SIZE_LEVELS) out.push(rule(lvl.sels, `${lvl.size} * ${f(H / B)}`));
	}

	/* The title is beside the container in editing mode and inside it in
	 * reading mode — two selectors, disjoint, one division between them. */
	if (T !== 1) out.push(rule(['.markdown-source-view .inline-title'], `${TITLE_SIZE} * ${f(T)}`));
	if (T !== 1 || B !== 1) out.push(rule(['.markdown-preview-view .inline-title'], `${TITLE_SIZE} * ${f(T / B)}`));

	/* Sized on `code` and never on `pre`, which is how Obsidian sizes it
	 * (`.markdown-rendered code { font-size: var(--code-size) }`, with `pre`
	 * left alone). The type list names both, for the family; written here too,
	 * a code BLOCK's `code` was sized against a `pre` already carrying the same
	 * factor and came out at --code-size squared — about half its size, his
	 * "minuscule" in reading mode (v1.37.1). Editing mode has no `pre`. */
	const codeSels = [
		'.markdown-source-view .cm-content :is(code, .cm-inline-code)',
		'.markdown-preview-view code',
		'.markdown-rendered code',
		'.HyperMD-codeblock',
	];
	if (C !== 1 || B !== 1) out.push(rule(codeSels, `var(--code-size, 1em) * ${f(C / B)}`));
	/* Only where the line it sits in carries a different factor from the
	 * container — otherwise the general rule above already says this. */
	if (H !== B) out.push(rule(CODE_IN_HEADING, `var(--code-size, 1em) * ${f(C / H)}`));

	if (Tb !== 1 || B !== 1) {
		out.push(rule(IN_NOTE.map((s) => s + ' td').concat(['.markdown-rendered td']),
			`var(--table-text-size, var(--font-text-size, 16px)) * ${f(Tb)}`));
		out.push(rule(IN_NOTE.map((s) => s + ' th').concat(['.markdown-rendered th']),
			`var(--table-header-size, var(--table-text-size, var(--font-text-size, 16px))) * ${f(Tb)}`));
	}
	if (Tb !== B) out.push(rule(CODE_IN_TABLE, `var(--code-size, 1em) * ${f(C / Tb)}`));

	for (const entry of INLINE_SIZES) {
		const own = S(entry.id);
		if (own !== 1 || B !== 1) out.push(rule([inlineSel(entry, 'text')], `${entry.native} * ${f(own / B)}`));
		if (entry.block) continue;
		if (H !== B) out.push(rule([inlineSel(entry, 'heading')], `${entry.native} * ${f(own / H)}`));
		if (Tb !== B) out.push(rule([inlineSel(entry, 'cell')], `${entry.native} * ${f(own / Tb)}`));
	}

	for (const r of tagSizeRules(S('tags'), B, H, Tb)) out.push(r);

	if (P !== 1) out.push(rule(['.markdown-source-view .metadata-container'], `1em * ${f(P)}`));
	if (P !== 1 || B !== 1) out.push(rule(['.markdown-preview-view .metadata-container'], `1em * ${f(P / B)}`));

	if (Bs !== 1) out.push(rule(['.bases-view'], `1em * ${f(Bs)}`));
	if (Bs !== 1 || B !== 1) out.push(rule(IN_NOTE.map((s) => s + ' .bases-view'), `1em * ${f(Bs / B)}`));

	const bodyFont = ownerOf(places, 'body');
	if (B !== 1 && bodyFont && normaliseFont(library[bodyFont]).steadyMarkers) {
		for (const r of steadyMarkerRules(B)) out.push(r);
	}

	return out;
}

/* ---------------------------------------------------------- tag sizes --
 *
 * A tag is sized by a VARIABLE, not by a rule this plugin can count on
 * out-ranking: Obsidian draws a rendered tag at `var(--tag-size)`, and Blue
 * Topaz draws an editing tag at `var(--font-size-tag) !important` with a
 * selector of (0,3,2) — measured in a reproduction of his window (v1.37.2),
 * where the editing tag came out at 20.4px against the theme's own 13.6
 * because that rule beat the hand-back and was sized against Ndot's 150%.
 *
 * So the factor is handed back through the variables themselves, the way the
 * list indent is: each is read off `body` into a property of ours (a custom
 * property cannot be divided by itself), then redefined, divided, wherever a
 * tag can sit — the note's containers by the body's factor, a heading by the
 * headings', a cell by the tables'. Whatever rule a theme writes with either
 * variable, at whatever specificity and importance, then lands where the
 * theme meant. Obsidian's own editing tag is `.cm-hashtag { font-size:
 * var(--tag-size) }` (read off app.css), so no rule of ours sizes a tag at
 * all any more: a first version also wrote `1em` on `.cm-hashtag`, a guess at
 * Obsidian's native that was wrong (14px, not 16, measured under its default
 * theme) and overrode the variable it should have left to work.
 */
const TAG_VARS = [
	['--tag-size', '--augmented-tag-size', 'var(--tag-size, 0.875em)'],
	['--font-size-tag', '--augmented-font-size-tag', 'var(--font-size-tag, var(--tag-size, 0.875em))'],
];
const TAG_HEADINGS = [
	'.markdown-source-view .cm-content ' + ':is(.HyperMD-header-1,.HyperMD-header-2,.HyperMD-header-3,.HyperMD-header-4,.HyperMD-header-5,.HyperMD-header-6)',
	'.markdown-preview-view :is(h1,h2,h3,h4,h5,h6)',
];
const TAG_CELLS = ['.markdown-source-view .cm-content :is(td, th)', '.markdown-preview-view :is(td, th)'];

function tagSizeRules(Tg, B, H, Tb) {
	const f = (n) => Number(n.toFixed(4));
	const set = (sels, k) => cssRule(sels.join(',\n'),
		TAG_VARS.map(([name, mine]) => `${name}: calc(var(${mine}) * ${f(k)}) !important`));
	const out = [];
	/* The containers inherit the body's factor, a heading inherits the
	 * container's and a cell the container's, so each is redefined only
	 * where what it would inherit is not already right. */
	if (Tg / B !== 1) out.push(set(IN_NOTE, Tg / B));
	if (H !== B) out.push(set(TAG_HEADINGS, Tg / H));
	if (Tb !== B) out.push(set(TAG_CELLS, Tg / Tb));
	if (out.length) out.unshift(cssRule('body', TAG_VARS.map(([, mine, from]) => `${mine}: ${from}`)));
	return out;
}

/* ------------------------------------------------------- list markers --
 *
 * His note `Bullet point size mutation`: "When I change the size of the body
 * text, the bullet points and other related things should not change. The
 * only thing that I want changing are the characters themselves."
 *
 * Obsidian draws every part of a list in `em` against the line it sits on —
 * a bullet is `--list-bullet-size: 0.3em`, a level of indent is
 * `--list-indent` (`0.5625em` four times over), the space after a marker
 * `0.75em` — so a body size is inherited by all of them. Two ways of handing
 * the factor back, each where it is exact:
 *
 *   THE MARKER ITSELF is an element (CodeMirror's `.cm-formatting-list`, which
 *   holds the bullet or the number; reading mode's `.list-bullet`, an ordered
 *   list's `::marker`, a fold arrow), so its own font-size is divided by the
 *   body factor and everything it draws in em lands at the theme's size.
 *   NOT a checkbox: it is an input, which does not inherit a font-size, so it
 *   never grew — handing a factor back to it made its margin wrong instead
 *   (measured under Ukiyo, 8px → 9.6px).
 *
 *   THE INDENT is not an element of its own — it is tab stops on the line, a
 *   `min-width` on a spacer and a margin on each nested item, all reading
 *   `--list-indent`. So that property is redefined on the body's containers,
 *   divided by the factor. It is read off `body` first into a property of
 *   ours, because a custom property cannot be divided by itself — and because
 *   it is carried as tokens, the `em` in it resolves on the element that uses
 *   it, which is exactly where the division cancels. It has to be
 *   `--list-indent` and not the `--indent-unit` Obsidian builds it from:
 *   Ukiyo sets `--list-indent` outright, and a redefined unit reached nothing
 *   there (measured, 22.4px → 33.6px either way).
 *
 * Code blocks are left out: Obsidian sizes a list marker there absolutely.
 * And a base's list items size their own bullets, so they are left out too.
 */
const MARKER_SELECTORS = [
	'.markdown-source-view .cm-content .cm-line:not(.HyperMD-codeblock) .cm-formatting-list',
	'.markdown-preview-view .list-bullet:not(:where(.bases-view *))',
	'.markdown-preview-view .list-collapse-indicator',
	'.markdown-preview-view ol > li::marker',
];
const LIST_INDENT = '--augmented-list-indent';

function steadyMarkerRules(B) {
	const k = Number((1 / B).toFixed(4));
	return [
		cssRule('body', [`${LIST_INDENT}: var(--list-indent, 2.25em)`]),
		cssRule(BODY_SIZE.join(',\n'), [`--list-indent: calc(var(${LIST_INDENT}) * ${k}) !important`]),
		cssRule(MARKER_SELECTORS.join(',\n'), [`font-size: calc(1em * ${k}) !important`]),
	];
}

/* ================================================================== styles =
 *
 * One declaration per element per property, built from every place at once.
 * This function is the only place CSS text is produced.
 *
 * `places` is one theme's answer to who owns what; `library` is every font's
 * settings, shared across themes. A place owned by a font the library has
 * never heard of is drawn with that font's defaults — choosing a font is not
 * the same as configuring it, and the first must not wait on the second.
 */
function fontCss(places, library) {
	places = places || {};
	library = library || {};
	const out = [];
	const aliased = new Set();

	for (const place of PLACES) {
		const family = ownerOf(places, place.id);
		if (!family) continue;
		const cfg = normaliseFont(library[family]);

		/* size-adjust is a @font-face descriptor and cannot be a variable or a
		 * property, so a scaled copy of the family is declared under its own
		 * name — once per font, however many places it holds. */
		let face = `"${family}"`;
		if (cfg.sizeAdjust !== 100) {
			const alias = `FP ${family} ${cfg.sizeAdjust}`;
			if (!aliased.has(alias)) {
				aliased.add(alias);
				out.push(`@font-face {\n\tfont-family: "${alias}";\n\tsrc: local("${family}");\n` +
					`\tsize-adjust: ${cfg.sizeAdjust}%;\n}`);
			}
			face = `"${alias}", "${family}"`;
		}

		/* What makes it look like the same text: the family, the axes, the
		 * caps. All of a font's axes go in ONE value — a second
		 * font-variation-settings anywhere replaces the whole list rather than
		 * adding to it, which is the failure this module was first written
		 * against. With no axes it is stated `normal` rather than left out:
		 * the place may be inheriting another font's axes from around it, and
		 * another typeface's axes mean nothing here. */
		const axes = Object.entries(cfg.axes);
		const typeface = [
			`font-family: ${face}, var(--font-interface) !important`,
			axes.length
				? 'font-variation-settings: ' + axes.map(([tag, v]) => `"${tag}" ${v}`).join(', ') + ' !important'
				: 'font-variation-settings: normal !important',
			`font-variant-caps: ${cfg.smallCaps ? 'small-caps' : 'normal'} !important`,
		];

		/* EROSION — the only weight control a static font has. A stroke
		 * centred on the outline and painted over the fill, in the ground's
		 * colour, eats half its width off every edge. Stated even at 0, like
		 * the axes: the property INHERITS, so a body eroding its text would
		 * otherwise erode every place inside it. Its colour can be named,
		 * because a transparent ground (his background photograph) has none. */
		const stroke = `-webkit-text-stroke: ${cfg.erode}px ${cfg.erodeColor || 'var(--background-primary)'}`;

		/* DIM — the ink faded toward transparent, which works over any ground.
		 * Written only when set: `color` is something the theme legitimately
		 * owns, and restating it at 0% would flatten heading colours and links. */
		const dim = cfg.dim > 0
			? `color: color-mix(in srgb, var(--text-normal), transparent ${cfg.dim}%) !important`
			: '';

		out.push(cssRule(place.type.join(',\n'), typeface.concat([stroke, dim])));
		if (place.inner && place.inner.length) out.push(cssRule(place.inner.join(',\n'), typeface));
	}

	const unheld = unheldResetRule(places, library);
	if (unheld) out.push(unheld);

	for (const rule of fontSizeRules(places, library)) out.push(rule);

	const emphasis = emphasisRule(places);
	if (emphasis) out.push(emphasis);

	return out.join('\n\n');
}

/* A place no font holds does not take the body font's settings.
 *
 * His report the day places shipped: code, given no font under Blue Topaz,
 * still came out in Ndot 55's small caps. The body's rule is on the note's
 * CONTAINER, and `font-variant-caps`, `font-variation-settings` and
 * `-webkit-text-stroke` all INHERIT, so every place inside it that nothing
 * claims picked them up — the leak the sizes were already guarded against,
 * met in three other properties.
 *
 * So each place inside the body that no font holds is handed each of those
 * back, and only the ones the body's font actually changed: small caps if it
 * manufactures case, `normal` axes if it set any, no stroke if it erodes. A
 * place that IS held states all three itself and needs nothing here.
 *
 * Wrapped in `:where()`, so the reset has no specificity at all: it only has
 * to beat INHERITANCE, which any declaration on the element does, and a theme
 * that sets small caps on its own headings or code must still win.
 *
 * The FAMILY is reset too, since v1.37.1 (his report: tags in reading mode
 * were in Ndot). I had written that there was no theme value to restore a
 * family to, and that was wrong: `--font-text` is Obsidian's own variable
 * for the theme's text font, which is exactly what an unclaimed place inside
 * a note draws in with no plugin. Where a theme names a font on the element
 * itself — code, Blue Topaz's `.cm-hashtag`, heading fonts — that rule has
 * specificity and this has none, so the theme still wins; only places that
 * would otherwise have inherited the body's font are reached. A place may
 * name `reset` selectors of its own where its `type` reaches outside a note:
 * a base opened as its own file never inherited the body font, and is drawn
 * in the interface font, which this must not replace.
 */
function unheldResetRule(places, library) {
	const body = ownerOf(places, 'body');
	if (!body) return '';
	const cfg = normaliseFont((library || {})[body]);
	const decls = ['font-family: var(--font-text)'];
	if (cfg.smallCaps) decls.push('font-variant-caps: normal');
	if (Object.keys(cfg.axes).length) decls.push('font-variation-settings: normal');
	if (cfg.erode > 0) decls.push('-webkit-text-stroke: 0px transparent');
	const sels = [];
	for (const place of PLACES) {
		if (place.id === 'body' || ownerOf(places, place.id)) continue;
		/* The place's own elements, not its `inner` ones: those are listed
		 * because they name a font of their own, so they never inherited the
		 * body's, and an author rule here would outrank a user-agent one. */
		for (const s of place.reset || place.type) sels.push(s);
	}
	if (!sels.length) return '';
	return cssRule(':where(' + sels.join(',\n') + ')', decls);
}

/* Bold, italic and links take the font of the text they sit in.
 *
 * The places name containers and let everything inside inherit, which works
 * until a theme names the emphasis itself: Blue Topaz writes
 * `font-family: var(--font-family-strong) !important` on every `strong` and
 * `.cm-strong`, and the same on `em` and on links. A rule on the element beats
 * inheritance from any container, so bold body text came out in Bookerly.
 *
 * `inherit` rather than the family again, so bold inside a heading keeps the
 * heading's font and bold inside body text keeps the body's — one rule for
 * all of them, with no specificity race between the places. Every
 * rendered-side selector is prefixed `body`, because Blue Topaz's link rule is
 * two classes and a tie would be decided by document order, which is not ours.
 *
 * Written only for places that have a font: where nothing here was asked about
 * the text, the theme's own bold font stands. The body's selectors reach
 * everything inside a note, so with a body font the others add nothing.
 */
/* A tag and a footnote's links are `a`s too, and they are places of their own:
 * held, their rule out-ranks this one; unheld, they must not be told to
 * inherit the body's font either (his report, v1.37.1 — tags in Ndot in
 * reading mode). The exclusion is `:where()`, so it adds no specificity. */
const INLINE_RENDERED = 'strong, em, b, i, a:not(:where(.tag, .footnote-link, .footnote-backref)), .internal-link, .external-link';
const EMPHASIS = {
	body: [
		'.markdown-source-view .cm-content :is(.cm-strong, .cm-em)',
		`body .markdown-preview-view :is(${INLINE_RENDERED})`,
		`body .markdown-rendered :is(${INLINE_RENDERED})`,
	],
	headings: [
		'.markdown-source-view .cm-content :is(.HyperMD-header-1, .HyperMD-header-2, .HyperMD-header-3, .HyperMD-header-4, .HyperMD-header-5, .HyperMD-header-6) :is(.cm-strong, .cm-em)',
		`body .markdown-preview-view :is(h1, h2, h3, h4, h5, h6) :is(${INLINE_RENDERED})`,
		`body .markdown-rendered :is(h1, h2, h3, h4, h5, h6) :is(${INLINE_RENDERED})`,
	],
	tables: [
		'.markdown-source-view .cm-content :is(td, th) :is(.cm-strong, .cm-em)',
		`body .markdown-preview-view :is(td, th) :is(${INLINE_RENDERED})`,
		`body .markdown-rendered :is(td, th) :is(${INLINE_RENDERED})`,
	],
	bases: [
		`body .bases-view :is(${INLINE_RENDERED})`,
	],
};
const EMPHASIS_MARK = '/* Bold and italic take the font of the text they sit in. */';

function emphasisRule(places) {
	const owned = (id) => !!ownerOf(places, id);
	let selectors = [];
	if (owned('body')) selectors = EMPHASIS.body;
	else {
		for (const id of ['headings', 'tables', 'bases']) {
			if (owned(id)) selectors = selectors.concat(EMPHASIS[id]);
		}
	}
	if (!selectors.length) return '';
	return EMPHASIS_MARK + '\n' + cssRule(selectors.join(',\n'), ['font-family: inherit !important']);
}

/* ==================================================================== view =*/

/**
 * The font half of the panel — redrawn on 2026-10-02 from his note
 * `Restructure & restructure font menue`.
 *
 * TWO SCREENS, NEVER BOTH
 *   The overview is one searchable list of every family, with the places no
 *   font owns above it. The fonts that own places come first, carrying their
 *   places as chips; then the starred ones; then everything else — and the
 *   search narrows all three alike, his "the fonts I just mentioned will only
 *   show up if they satisfy the search query". A place is given to a font by
 *   dragging it onto the font, moved by dragging it from one font to another,
 *   and handed back to the theme by dragging it back to the strip it came
 *   from (or by its ×). A right-click on a font says the same things as a
 *   menu, for when dragging is the wrong gesture.
 *
 *   The gear beside a font opens that font's settings INSTEAD of the list —
 *   "the previous view is no longer visible" — with a way back. A font's
 *   settings belong to the font and are the same under every theme, and the
 *   screen says so, because nothing else on it is shared.
 *
 * It is kept alive across repaints rather than rebuilt, because it holds what
 * is nowhere in the settings: which screen is open, what was typed in the
 * search box, the specimen read off the open note, and the list's scroll.
 */
class FontPanelBody {
	constructor(el, fonts) {
		this.fonts = fonts;
		this.app = fonts.app;
		/* The family whose settings are open, or null for the list. */
		this.editing = null;
		this.query = '';
		/* A place being dragged: { place, from }. Read on drop rather than out
		 * of the DataTransfer, which a page may only read during the drop and
		 * which another plugin's drop handler may have consumed. */
		this.dragging = null;
		this.listScroll = 0;
		this.specimenText = FALLBACK_SPECIMEN;
		this.rootEl = el;
		el.addClass('fp-root');
		this.topEl = el.createDiv('fp-top');
		this.bodyEl = el.createDiv('fp-body');
		this.readSpecimen();
	}

	/**
	 * The catalogue re-read and the panel drawn again. Separate from the
	 * constructor because it is asynchronous and the panel must not wait on a
	 * disk scan to put something on the screen.
	 */
	async load() {
		try {
			await this.fonts.refresh();
		} catch (e) {
			console.error('Augmented Themes: the font catalogue could not be refreshed', e);
		}
		this.readSpecimen();
		this.render();
	}

	readSpecimen() {
		this.specimenText = FALLBACK_SPECIMEN;
		if (!this.fonts.globals.specimenFromNote) return;
		const file = this.app.workspace.getActiveFile();
		if (!file || file.extension !== 'md') return;
		const editor = this.app.workspace.activeEditor;
		let text = editor && editor.editor ? editor.editor.getValue() : '';
		if (!text) return;
		/* Frontmatter is machinery, not prose — judging a font on YAML keys
		 * tells you nothing about reading it. */
		const info = obsidian.getFrontMatterInfo ? obsidian.getFrontMatterInfo(text) : null;
		if (info && info.exists) text = text.slice(info.contentStart);
		text = text.replace(/^#+\s.*$/gm, '').replace(/```[\s\S]*?```/g, '').trim();
		if (text.length > 40) this.specimenText = text.slice(0, 420);
	}

	render() {
		/* The panel is about the theme in use, so it has to be able to say that
		 * fonts are not augmented under it — and must not let a place be given
		 * a font for a theme that will not wear it. */
		if (!this.fonts.live) { this.renderOff(); return; }
		const list = this.bodyEl.querySelector('.fp-list');
		if (list) this.listScroll = list.scrollTop;
		if (this.editing) this.renderEditor(this.editing);
		else this.renderOverview();
	}

	/**
	 * Fonts are not augmented under the theme in use. The guard is
	 * load-bearing: `places` hands back a throwaway while the module is off, so
	 * a render that reached it would write into nothing and look as though it
	 * had worked.
	 */
	renderOff() {
		this.topEl.empty();
		const el = this.bodyEl;
		el.empty();
		el.createDiv({ cls: 'fp-hint', text: 'Fonts are not augmented under '
			+ this.fonts.host.themeLabel(this.fonts.theme) + '.' });
	}

	/* ------------------------------------------------------ the overview */

	renderOverview() {
		this.renderPlaces();
		const el = this.bodyEl;
		el.empty();
		this.renderUnseen(el);

		const wrap = el.createDiv('fp-list-wrap');
		const search = wrap.createEl('input', { cls: 'fp-search', type: 'text' });
		search.placeholder = 'Search fonts…';
		search.value = this.query;
		const listEl = wrap.createDiv('fp-list');
		search.addEventListener('input', () => {
			this.query = search.value;
			this.paintList(listEl);
			listEl.scrollTop = 0;
		});
		this.paintList(listEl);
		listEl.scrollTop = this.listScroll;
	}

	/**
	 * The places no font owns, above the list. The strip is also where an owned
	 * place is dropped to hand it back to the theme, so it is drawn — and is a
	 * target — even when every place is taken.
	 */
	renderPlaces() {
		const top = this.topEl;
		top.empty();
		const places = this.fonts.places;
		const strip = top.createDiv('fp-places');
		const head = strip.createDiv('fp-places-head');
		head.createSpan({ cls: 'fp-places-title', text: 'Places without a font' });
		head.createSpan({ cls: 'fp-places-theme', text: this.fonts.host.themeLabel(this.fonts.theme) });
		const chips = strip.createDiv('fp-chips');
		const free = PLACES.filter((p) => !ownerOf(places, p.id));
		for (const place of free) this.chip(chips, place, null);
		strip.createDiv({
			cls: 'fp-places-hint',
			text: free.length
				? 'Drag a place onto a font to give it that font. Drag one back here to hand it back to the theme.'
				: 'Every place has a font. Drag one back here to hand it back to the theme.',
		});
		this.dropTarget(strip, null);
	}

	/** A place as a draggable chip. `family` is the font holding it, or null. */
	chip(parent, place, family) {
		const c = parent.createDiv({ cls: 'fp-chip' });
		c.createSpan({ cls: 'fp-chip-name', text: place.name });
		c.setAttr('title', place.hint);
		c.setAttr('draggable', 'true');
		c.dataset.place = place.id;
		c.addEventListener('dragstart', (e) => {
			this.dragging = { place: place.id, from: family };
			if (e.dataTransfer) {
				e.dataTransfer.effectAllowed = 'move';
				e.dataTransfer.setData('text/plain', place.name);
			}
			c.addClass('is-dragging');
			this.rootEl.addClass('is-dragging-place');
		});
		c.addEventListener('dragend', () => {
			c.removeClass('is-dragging');
			this.endDrag();
		});
		if (family) {
			const x = c.createSpan({ cls: 'fp-chip-x' });
			setIcon(x, 'x');
			x.setAttr('aria-label', 'Hand ' + place.name.toLowerCase() + ' back to the theme');
			x.addEventListener('click', (e) => {
				e.stopPropagation();
				this.release(place.id);
			});
		}
		return c;
	}

	endDrag() {
		this.dragging = null;
		this.rootEl.removeClass('is-dragging-place');
		for (const t of this.rootEl.querySelectorAll('.is-drop-target')) t.removeClass('is-drop-target');
	}

	/** An element a place can be dropped on: a font, or the strip (null). */
	dropTarget(el, family) {
		el.addEventListener('dragover', (e) => {
			if (!this.dragging) return;
			e.preventDefault();
			if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
			el.addClass('is-drop-target');
		});
		el.addEventListener('dragleave', (e) => {
			/* Leaving for one of its own children is not leaving. */
			if (e.relatedTarget && el.contains(e.relatedTarget)) return;
			el.removeClass('is-drop-target');
		});
		el.addEventListener('drop', (e) => {
			const drag = this.dragging;
			if (!drag) return;
			e.preventDefault();
			e.stopPropagation();
			this.endDrag();
			if (family) this.assign(drag.place, family);
			else if (drag.from) this.release(drag.place);
		});
	}

	async assign(placeId, family) {
		if (ownerOf(this.fonts.places, placeId) === family) return;
		await this.fonts.assign(placeId, family);
		this.fonts.repaint();
		this.render();
	}

	async release(placeId) {
		if (!ownerOf(this.fonts.places, placeId)) return;
		await this.fonts.release(placeId);
		this.fonts.repaint();
		this.render();
	}

	/* What could not be found or rendered, said before he can trip over it. */
	renderUnseen(el) {
		const cat = this.fonts.catalogue;
		const unseen = cat.unseen;
		if (!unseen.length) return;
		const box = el.createDiv('fp-note fp-note-warn');
		const loaded = unseen.filter((r) => cat.loaded.has(r.family));
		/* The wording is exactly what is measured and no more: the SYMPTOM,
		 * since two causes produce it and both are cured the same way. */
		box.createDiv({
			cls: 'fp-note-title',
			text: `${unseen.length} font${unseen.length === 1 ? '' : 's'} on disk that CSS cannot match by name`,
		});
		box.createDiv({
			cls: 'fp-note-text',
			text: loaded.length
				? `${loaded.length} of them ${loaded.length === 1 ? 'has' : 'have'} been loaded here straight ` +
				  `from the file, so ${loaded.length === 1 ? 'it is' : 'they are'} usable now.`
				: 'They are listed but will not render until loaded.',
		});
		/* The names and the causes folded away: with the list as the screen,
		 * a paragraph of thirty names above it pushed every font off it. */
		const more = box.createEl('details', { cls: 'fp-note-more' });
		more.createEl('summary', { text: 'Which, and why' });
		more.createDiv({
			cls: 'fp-note-text',
			text: (loaded.length ? 'Loaded: ' + loaded.map((r) => r.family).join(', ') + '. ' : '') +
				'Two things cause this and both are cured the same way: a font installed since ' +
				'Obsidian started (its font list is frozen until a full quit — closing the window ' +
				'is not enough), or a font whose file names a family the system files differently.',
		});
	}

	/**
	 * The three groups, in his order, each narrowed by the search.
	 *
	 * The fonts that own places come in the order of the first place they own,
	 * so the body's font is always first when it has one. A font that owns a
	 * place but is not in the catalogue — uninstalled since, or never visible —
	 * is still listed, because its chips are the only way to take the place
	 * back from it.
	 */
	listGroups(query) {
		const q = (query || '').trim().toLowerCase();
		const matches = (family) => !q || family.toLowerCase().includes(q);
		const places = this.fonts.places;
		const owned = new Map();
		for (const place of PLACES) {
			const family = ownerOf(places, place.id);
			if (!family) continue;
			if (!owned.has(family)) owned.set(family, []);
			owned.get(family).push(place.id);
		}
		const starred = new Set(this.fonts.favorites);
		const byName = (a, b) => a.localeCompare(b);
		const inUse = [...owned.keys()].filter(matches);
		const stars = [...starred].filter((f) => !owned.has(f) && matches(f)).sort(byName);
		const rest = [...this.fonts.catalogue.families.keys()]
			.filter((f) => !owned.has(f) && !starred.has(f) && matches(f))
			.sort(byName)
			.slice(0, 400);
		return { owned, inUse, stars, rest };
	}

	paintList(listEl) {
		listEl.empty();
		const { owned, inUse, stars, rest } = this.listGroups(this.query);
		const section = (label, families) => {
			if (!families.length) return;
			listEl.createDiv({ cls: 'fp-section', text: label });
			for (const family of families) this.row(listEl, family, owned.get(family) || []);
		};
		section('In use', inUse);
		section('Starred', stars);
		section(inUse.length || stars.length ? 'Every font' : '', rest);
		if (!inUse.length && !stars.length && !rest.length) {
			listEl.createDiv({ cls: 'fp-hint', text: 'No font matches that.' });
		}
	}

	row(listEl, family, owned) {
		const rec = this.fonts.catalogue.families.get(family);
		const starred = this.fonts.favorites.indexOf(family) >= 0;
		const row = listEl.createDiv('fp-item');
		row.dataset.family = family;
		row.toggleClass('is-active', owned.length > 0);
		this.dropTarget(row, family);

		const line = row.createDiv('fp-item-line');
		const star = line.createEl('button', { cls: 'fp-icon-btn fp-star' });
		star.toggleClass('is-on', starred);
		setIcon(star, 'star');
		star.setAttr('aria-label', starred ? 'Unstar' : 'Star — keep it at the top');
		star.addEventListener('click', (e) => { e.stopPropagation(); this.toggleFavorite(family); });

		const text = line.createDiv('fp-item-text');
		text.createDiv({ cls: 'fp-item-name', text: family });
		const prev = text.createDiv('fp-item-preview');
		prev.style.fontFamily = `"${family}", var(--font-interface)`;
		prev.setText('Bonjour 64 — Aa');

		if (!rec) {
			const tag = line.createSpan({ cls: 'fp-badge fp-badge-missing', text: 'not found' });
			tag.setAttr('title', 'Not among the fonts this machine has — it falls back until it is installed.');
		} else {
			if (!rec.visible) {
				const tag = line.createSpan({ cls: 'fp-badge', text: 'new' });
				tag.setAttr('title', 'Installed since Obsidian started; loaded here from the file.');
			}
			if (rec.axes && rec.axes.length) {
				line.createSpan({ cls: 'fp-badge fp-badge-var', text: rec.axes.length + ' axes' });
			}
		}

		const gear = line.createEl('button', { cls: 'fp-icon-btn fp-gear' });
		setIcon(gear, 'settings');
		gear.setAttr('aria-label', 'Its settings');
		gear.addEventListener('click', (e) => { e.stopPropagation(); this.edit(family); });

		if (owned.length) {
			const chips = row.createDiv('fp-chips fp-item-places');
			for (const id of owned) this.chip(chips, placeOf(id), family);
		}

		row.addEventListener('contextmenu', (e) => this.placeMenu(e, family));
	}

	/**
	 * The same things the drag says, as a menu — every place, ticked where this
	 * font holds it and naming the font that holds it otherwise.
	 */
	placeMenu(e, family) {
		if (!obsidian.Menu) return;
		e.preventDefault();
		const menu = new obsidian.Menu();
		const places = this.fonts.places;
		for (const place of PLACES) {
			const holder = ownerOf(places, place.id);
			menu.addItem((item) => {
				item.setTitle(holder && holder !== family ? `${place.name} — from ${holder}` : place.name);
				item.setChecked(holder === family);
				item.onClick(() => {
					if (holder === family) this.release(place.id);
					else this.assign(place.id, family);
				});
			});
		}
		menu.addSeparator();
		menu.addItem((item) => item.setTitle('Its settings').setIcon('settings')
			.onClick(() => this.edit(family)));
		const starred = this.fonts.favorites.indexOf(family) >= 0;
		menu.addItem((item) => item.setTitle(starred ? 'Unstar' : 'Star').setIcon('star')
			.onClick(() => this.toggleFavorite(family)));
		menu.showAtMouseEvent(e);
	}

	async toggleFavorite(family) {
		await this.fonts.toggleFavorite(family);
		this.render();
	}

	async edit(family) {
		this.editing = family;
		if (!this.fonts.axesCache.has(family)) {
			this.fonts.axesCache.set(family, await this.fonts.catalogue.axesFor(family));
		}
		this.render();
	}

	/* ------------------------------------------------------- one font */

	renderEditor(family) {
		const cfg = this.fonts.fontFor(family);
		const owned = PLACES.filter((p) => ownerOf(this.fonts.places, p.id) === family);

		const top = this.topEl;
		top.empty();
		const head = top.createDiv('fp-editor-head');
		const back = head.createEl('button', { cls: 'fp-icon-btn fp-back' });
		setIcon(back, 'arrow-left');
		back.setAttr('aria-label', 'Back to every font');
		back.addEventListener('click', () => { this.editing = null; this.render(); });
		head.createDiv({ cls: 'fp-editor-name', text: family });
		const starred = this.fonts.favorites.indexOf(family) >= 0;
		const star = head.createEl('button', { cls: 'fp-icon-btn fp-star' });
		star.toggleClass('is-on', starred);
		setIcon(star, 'star');
		star.setAttr('aria-label', starred ? 'Unstar' : 'Star');
		star.addEventListener('click', () => this.toggleFavorite(family));

		const el = this.bodyEl;
		el.empty();
		const shared = el.createDiv('fp-shared');
		shared.createDiv({
			cls: 'fp-hint',
			text: 'These settings belong to the font, so they are the same under every theme, ' +
				'and they reach only the places this font holds.',
		});
		const holds = shared.createDiv('fp-chips');
		if (owned.length) {
			for (const place of owned) holds.createSpan({ cls: 'fp-chip is-static', text: place.name });
		} else {
			holds.createSpan({ cls: 'fp-hint', text: 'It holds no place under ' +
				this.fonts.host.themeLabel(this.fonts.theme) + ' — go back and drag one onto it.' });
		}

		this.renderFontNotes(el, family);
		this.renderSpecimen(el, family, cfg);
		this.renderControls(el, family, cfg, owned);
	}

	/* What is true of this one font and would otherwise be found by tripping. */
	renderFontNotes(el, family) {
		const rec = this.fonts.catalogue.families.get(family);
		if (rec && rec.typoFamily) {
			const box = el.createDiv('fp-note');
			box.createDiv({ cls: 'fp-note-title', text: 'This family is a split instance' });
			box.createDiv({
				cls: 'fp-note-text',
				text: `The font calls itself "${rec.typoFamily}", but the system files it as ` +
					`"${rec.family}" because its style name is not Regular, Bold, Italic or Bold Italic. ` +
					`CSS matches the second one — which is what this panel writes.`,
			});
		}
		if (!resolves(family)) {
			const box = el.createDiv('fp-note fp-note-bad');
			box.createDiv({ cls: 'fp-note-title', text: 'Not painting' });
			box.createDiv({
				cls: 'fp-note-text',
				text: 'Measured against all three generic families and it is falling back. ' +
					'The rule is written but nothing is rendering in it.',
			});
		}
	}

	/* One aliased @font-face for the specimen, kept in a style element of its
	 * own so it can never collide with the rules applied to the vault. Returns
	 * the alias name, or '' at 100% where there is nothing to adjust. */
	previewFace(family, sizeAdjust) {
		let el = document.getElementById(FONT_PREVIEW_STYLE_ID);
		if (!el) {
			el = document.createElement('style');
			el.id = FONT_PREVIEW_STYLE_ID;
			document.head.appendChild(el);
		}
		if (!family || Number(sizeAdjust) === 100) { el.textContent = ''; return ''; }
		const alias = `FP preview ${family} ${sizeAdjust}`;
		el.textContent = `@font-face { font-family: "${alias}"; ` +
			`src: local("${family}"); size-adjust: ${sizeAdjust}%; }`;
		return alias;
	}

	/* The specimen, drawn at the size this font's own text will be. */
	paintSample(sample, family, cfg) {
		/* size-adjust through a real aliased face rather than a font-size,
		 * because telling those two apart is exactly what this panel has to be
		 * able to do: a font-size scales manufactured small caps, size-adjust
		 * does not. */
		const alias = this.previewFace(family, cfg.sizeAdjust);
		sample.style.fontFamily = (alias ? `"${alias}", ` : '') + `"${family}", var(--font-interface)`;
		const axes = Object.entries(cfg.axes);
		sample.style.fontVariationSettings = axes.length
			? axes.map(([t, v]) => `"${t}" ${v}`).join(', ') : 'normal';
		sample.style.fontVariantCaps = cfg.smallCaps ? 'small-caps' : 'normal';
		sample.style.webkitTextStroke = `${cfg.erode}px ${cfg.erodeColor || 'var(--background-primary)'}`;
		sample.style.color = cfg.dim
			? `color-mix(in srgb, var(--text-normal), transparent ${cfg.dim}%)` : '';
		sample.style.fontSize = `calc(var(--font-text-size, 16px) * ${cfg.scale / 100})`;
	}

	renderSpecimen(el, family, cfg) {
		const box = el.createDiv('fp-specimen');
		const head = box.createDiv('fp-specimen-head');
		head.createSpan({ text: family });
		head.createSpan({ cls: 'fp-ratio', text: widthRatio(family).toFixed(2) + '× wide' });
		const sample = box.createDiv('fp-sample');
		this.paintSample(sample, family, cfg);
		sample.setText(this.specimenText);

		const foot = box.createDiv('fp-specimen-foot');
		const b = foot.createEl('button', { text: 'Use the open note', cls: 'fp-mini' });
		b.addEventListener('click', () => {
			this.fonts.globals.specimenFromNote = true;
			this.readSpecimen();
			this.render();
		});
		const b2 = foot.createEl('button', { text: 'Standard sample', cls: 'fp-mini' });
		b2.addEventListener('click', () => {
			this.fonts.globals.specimenFromNote = false;
			this.specimenText = FALLBACK_SPECIMEN;
			this.render();
		});
	}

	/* Stored only on a change: opening a font's settings must not file a record
	 * for it, or merely looking would fill the library with fonts nobody set. */
	async commit(family, cfg) {
		await this.fonts.saveFont(family, cfg);
		this.fonts.repaint();
		this.render();
	}

	/**
	 * A folding group of a font's controls, in the panel's own markup rather
	 * than a Setting header, because nothing else on this screen is one. Its
	 * open/closed state is the host's, shared with every other option group.
	 */
	fontGroup(parent, id, name, open) {
		const host = this.fonts.host;
		const isOpen = host && typeof host.isSectionOpen === 'function'
			? host.isSectionOpen(id, open) : open;
		const wrap = parent.createDiv('fp-group');
		wrap.toggleClass('is-collapsed', !isOpen);
		const head = wrap.createDiv('fp-group-head');
		const chevron = head.createSpan({ cls: 'fp-group-chevron' });
		setIcon(chevron, 'chevron-down');
		head.createSpan({ cls: 'fp-group-name', text: name });
		head.addEventListener('click', () => {
			const collapse = !wrap.hasClass('is-collapsed');
			wrap.toggleClass('is-collapsed', collapse);
			if (host && typeof host.setSectionOpen === 'function') host.setSectionOpen(id, !collapse);
		});
		return wrap.createDiv('fp-group-body');
	}

	renderControls(el, family, cfg, owned) {
		const controls = el.createDiv('fp-controls');
		/* The group the next rows are drawn into; `slider` below reads it at
		 * call time, so reassigning it moves where the next one lands. */
		let box = this.fontGroup(controls, 'fonts.axes', 'Variation axes', true);
		/* Live preview while a slider moves, without re-rendering the panel on
		 * every frame of a drag — that would destroy the slider under the
		 * pointer. The stored record is written on `change`. */
		const live = () => {
			const sample = this.bodyEl.querySelector('.fp-sample');
			if (sample) this.paintSample(sample, family, cfg);
		};

		/* Axes, one slider each, straight off the font's own fvar table. There
		 * is no list of known axis names anywhere in this plugin. */
		const axes = this.fonts.axesCache.get(family) || [];
		for (const ax of axes) {
			const row = box.createDiv('fp-row');
			const label = row.createDiv('fp-row-head');
			label.createSpan({ cls: 'fp-axis-tag', text: ax.tag });
			label.createSpan({ cls: 'fp-axis-name', text: ax.name });
			const val = label.createSpan({ cls: 'fp-axis-val' });
			const cur = cfg.axes[ax.tag] !== undefined ? cfg.axes[ax.tag] : ax.def;
			val.setText(String(cur));
			const input = row.createEl('input', { type: 'range' });
			input.min = String(ax.min);
			input.max = String(ax.max);
			input.step = String((ax.max - ax.min) > 20 ? 1 : 0.1);
			input.value = String(cur);
			input.addEventListener('input', () => {
				cfg.axes[ax.tag] = Number(input.value);
				val.setText(input.value);
				live();
			});
			input.addEventListener('change', () => this.commit(family, cfg));
			row.createDiv({ cls: 'fp-row-range', text: `${ax.min} — ${ax.max}` });
		}
		if (!axes.length) {
			box.createDiv({ cls: 'fp-hint', text: 'This font is static — no variation axes to adjust.' });
		}

		/* SIZE — one, because there is one font. It reaches every place this
		 * font holds and nothing else: `fontSizeRules` hands it back from every
		 * place inside one this font holds. A font-size takes manufactured
		 * small caps with it, which size-adjust does not. */
		const capsNote = cfg.smallCaps ? ' · and the manufactured caps with it' : '';
		box = this.fontGroup(controls, 'fonts.size', 'Size', false);
		const slider = (tag, name, key, min, max, step, unit, note) => {
			const row = box.createDiv('fp-row');
			const head = row.createDiv('fp-row-head');
			head.createSpan({ cls: 'fp-axis-tag', text: tag });
			head.createSpan({ cls: 'fp-axis-name', text: name });
			const val = head.createSpan({ cls: 'fp-axis-val', text: cfg[key] + unit });
			const input = row.createEl('input', { type: 'range' });
			input.min = String(min); input.max = String(max); input.step = String(step);
			input.value = String(cfg[key]);
			input.addEventListener('input', () => {
				cfg[key] = Number(input.value);
				val.setText(cfg[key] + unit);
				live();
				if (row.onLive) row.onLive();
			});
			input.addEventListener('change', () => this.commit(family, cfg));
			const foot = row.createDiv({ cls: 'fp-row-range', text: note });
			row.foot = foot;
			return row;
		};

		slider('SIZE', 'Size — wherever this font is used', 'scale', 50, 200, 1, '%',
			'50% — 200% · every place this font holds, and nothing else' + capsNote);

		/* size-adjust. The only lever on measure: a display face at 100% can
		 * run twice as long a line as the font it replaced. */
		slider('FIT', 'size-adjust — the glyphs only', 'sizeAdjust', 40, 150, 1, '%',
			cfg.smallCaps
				? 'Measured: this does not reach manufactured caps — Chromium draws those at 70% ' +
				  'of the font-size and applies no size-adjust to them. Use Size above.'
				: '40% — 150% · the glyphs, inside an unchanged line box — the only lever on measure')
			.foot.toggleClass('fp-suggest', cfg.smallCaps);

		/* Small caps, offered loudly where the font has no lowercase at all. */
		box = this.fontGroup(controls, 'fonts.case', 'Case', false);
		const capsRow = box.createDiv('fp-row fp-row-toggle');
		const capsLabel = capsRow.createDiv('fp-row-head');
		capsLabel.createSpan({ cls: 'fp-axis-tag', text: 'CAPS' });
		capsLabel.createSpan({ cls: 'fp-axis-name', text: 'Manufacture case (small caps)' });
		const toggle = capsRow.createEl('input', { type: 'checkbox' });
		toggle.checked = cfg.smallCaps;
		toggle.addEventListener('change', () => { cfg.smallCaps = toggle.checked; this.commit(family, cfg); });

		/* What manufacturing case actually bought, at this size-adjust — a
		 * control whose effect another can cancel has to say so. */
		const caps = cfg.smallCaps ? capsRatio(family, cfg.sizeAdjust) : null;
		if (caps) {
			const r = caps.ratio;
			capsRow.createDiv({
				cls: 'fp-row-range' + (r <= 1.05 ? ' fp-suggest' : ''),
				text: r < 0.98
					? `Inverted: a capital is only ${r.toFixed(2)}× a manufactured one, so ` +
					  `lowercase draws LARGER than uppercase. Manufactured caps ignore ` +
					  `size-adjust — they meet at ${caps.breakEven}%.`
					: r <= 1.05
						? `No case at this size-adjust: capitals and manufactured ones are the ` +
						  `same height. They separate above ${caps.breakEven}%.`
						: `Capitals are ${r.toFixed(2)}× the manufactured ones.`,
			});
		}
		if (isCapsOnly(family)) {
			capsRow.createDiv({
				cls: 'fp-row-range fp-suggest',
				text: 'This font has no lowercase — a and A draw the same glyph. ' +
					'Small caps draws capitals full height and lowercase at 70%, which gives it case back.',
			});
		}

		/* ERODE, with the ink it leaves measured beside it — the number is the
		 * difference between thinning the text and deleting it. Measured at the
		 * size this font's text will be: body-sized where it holds the body or
		 * nothing, heading-sized where it holds only headings or the title. */
		box = this.fontGroup(controls, 'fonts.weight', 'Weight', false);
		const erRow = slider('ERODE', 'Thin the letterforms', 'erode', 0, 1.5, 0.05, 'px', '');
		const headingOnly = owned.length > 0 &&
			owned.every((p) => p.id === 'headings' || p.id === 'title');
		const px = () => Math.round((headingOnly ? 28 : 16) * (cfg.sizeAdjust / 100) * (cfg.scale / 100));
		const target = document.querySelector('.markdown-source-view .cm-content')
			|| document.querySelector('.markdown-preview-view');
		const ground = erosionGround(target);
		const sayInk = () => {
			const note = erRow.foot;
			/* Explained, never disabled: the colour field below is the way to
			 * make it work anyway. */
			if (!ground.usable && !cfg.erodeColor) {
				note.setText(
					(ground.alpha > 0
						? `Your note surface is only ${Math.round(ground.alpha * 100)}% opaque, so an ` +
						  'erosion tints rather than thins. '
						: 'Your note surface is transparent — the theme lets your background image ' +
						  'through — so the stroke has no colour to paint and this will do nothing. ') +
					'Name a colour below to erode anyway, or use Fade the ink, which needs no ground.');
				note.addClass('fp-suggest');
				return;
			}
			note.removeClass('fp-suggest');
			const size = px();
			const pct = inkRatio(family, size, cfg.erode, cfg.smallCaps);
			if (pct === null) { note.setText('0 — 1.5px'); return; }
			note.setText(`${pct}% of the ink left at ${size}px` +
				(pct < 40 ? ' — coming apart' : pct < 70 ? ' — noticeably thinner' : ''));
			note.toggleClass('fp-suggest', pct < 40);
		};
		erRow.onLive = sayInk;
		sayInk();

		const colRow = erRow.createDiv('fp-erode-colour');
		colRow.createSpan({ cls: 'fp-axis-name', text: 'erode with' });
		const colInput = colRow.createEl('input', { type: 'text', cls: 'fp-colour-input' });
		colInput.placeholder = ground.usable ? `theme (${ground.color})` : 'theme — transparent here';
		colInput.value = cfg.erodeColor;
		const swatch = colRow.createDiv('fp-swatch');
		/* backgroundCOLOR, not background: the shorthand would wipe the
		 * checkerboard that makes a transparent colour look transparent. */
		swatch.style.backgroundColor = cfg.erodeColor || 'var(--background-primary)';
		colInput.addEventListener('change', () => {
			const v = colInput.value.trim();
			if (v && !CSS.supports('color', v)) {
				new Notice(`Augmented Themes: "${v}" is not a colour CSS understands.`);
				colInput.value = cfg.erodeColor;
				return;
			}
			cfg.erodeColor = v;
			this.commit(family, cfg);
		});

		/* DIM, the one that works on any surface. */
		slider('DIM', 'Fade the ink', 'dim', 0, 60, 1, '%',
			'Takes weight out without removing anything — works over any background, including an image.');

		/* LIST MARKERS — only meaningful where this font holds the body text,
		 * whose size is the one lists inherit, so only offered there. */
		if (owned.some((p) => p.id === 'body')) {
			box = this.fontGroup(controls, 'fonts.lists', 'Lists', false);
			const mRow = box.createDiv('fp-row fp-row-toggle');
			const mHead = mRow.createDiv('fp-row-head');
			mHead.createSpan({ cls: 'fp-axis-tag', text: 'LIST' });
			mHead.createSpan({ cls: 'fp-axis-name', text: 'Keep list markers steady' });
			const mToggle = mRow.createEl('input', { type: 'checkbox' });
			mToggle.checked = cfg.steadyMarkers;
			mToggle.addEventListener('change', () => { cfg.steadyMarkers = mToggle.checked; this.commit(family, cfg); });
			mRow.createDiv({
				cls: 'fp-row-range',
				text: 'Bullets, numbers and list indentation stay at the theme’s size when ' +
					'this font’s Size moves — only the characters grow. Off, they grow with the text.',
			});
		}

		const reset = controls.createEl('button', { cls: 'fp-mini fp-clear', text: 'Reset this font’s settings' });
		reset.addEventListener('click', async () => {
			await this.fonts.resetFont(family);
			this.fonts.repaint();
			this.render();
		});
	}
}

/* ------------------------------------------------------------ the module --
 *
 * The runtime the panel talks to. It answers about the ACTIVE theme for the
 * places, because choosing a font by looking at it is the point of the panel
 * and you can only look under the theme you have on — and about no theme at
 * all for a font's settings, which belong to the font.
 */
class FontsRuntime {
	constructor(host) {
		this.host = host;
		this.app = host.app;
		this.catalogue = new Catalogue(this);
		this.axesCache = new Map();
	}

	/** The plugin-wide settings: the specimen, loading unseen fonts, every
	 *  font's settings and the starred fonts. */
	get globals() {
		return this.host.globalsFor('fonts');
	}

	/** The theme the panel is about. */
	get theme() {
		return this.host.activeTheme();
	}

	/** Whether fonts are augmented under that theme at all. */
	get live() {
		return this.host.isModuleOn(this.theme, 'fonts');
	}

	/**
	 * Which font owns which place under the theme in use.
	 *
	 * While the module is NOT live this answers with a throwaway, and that is
	 * the point rather than a shortcut: opening the panel under a theme nobody
	 * has augmented must not conjure a record for it, or merely looking would
	 * augment it.
	 */
	get places() {
		if (!this.live) return {};
		const record = this.host.ensureModule(this.theme, 'fonts');
		if (!record.places || typeof record.places !== 'object') record.places = {};
		return record.places;
	}

	/** Every font's settings, by family. Shared across themes. */
	get library() {
		const g = this.globals;
		if (!g.library || typeof g.library !== 'object') g.library = {};
		return g.library;
	}

	/** The starred families. */
	get favorites() {
		const g = this.globals;
		if (!Array.isArray(g.favorites)) g.favorites = [];
		return g.favorites;
	}

	/**
	 * A font's settings to edit: the stored record where there is one, and a
	 * fresh one where there is not — handed out but NOT filed, so looking at a
	 * font's settings files nothing. `saveFont` files it.
	 */
	fontFor(family) {
		const held = this.library[family];
		/* Filled out rather than trusted: every control reads every key, and a
		 * record from anywhere but a fresh load may be missing one. Values it
		 * already holds normalise to themselves. */
		if (held && typeof held === 'object') return Object.assign(held, normaliseFont(held));
		if (!this.drafts) this.drafts = new Map();
		if (!this.drafts.has(family)) this.drafts.set(family, EMPTY_FONT());
		return this.drafts.get(family);
	}

	async saveFont(family, cfg) {
		this.library[family] = normaliseFont(cfg);
		if (this.drafts) this.drafts.delete(family);
		await this.save();
	}

	async resetFont(family) {
		delete this.library[family];
		if (this.drafts) this.drafts.delete(family);
		await this.save();
	}

	async assign(placeId, family) {
		if (!this.live || PLACE_IDS.indexOf(placeId) < 0) return;
		if (typeof family !== 'string' || !family) return;
		this.places[placeId] = family;
		await this.save();
	}

	async release(placeId) {
		if (!this.live) return;
		delete this.places[placeId];
		await this.save();
	}

	async toggleFavorite(family) {
		const favs = this.favorites;
		const at = favs.indexOf(family);
		if (at >= 0) favs.splice(at, 1);
		else favs.push(family);
		await this.save();
	}

	async save() {
		await this.host.saveSettings();
	}

	repaint() {
		this.host.paintModule('fonts');
	}

	async refresh() {
		await this.catalogue.build();
		const families = new Set(Object.values(this.places).concat(Object.keys(this.library)));
		for (const family of families) {
			if (family && !this.axesCache.has(family)) {
				this.axesCache.set(family, await this.catalogue.axesFor(family));
			}
		}
	}

	/** The panel, opened on the fonts tab. The view belongs to the host. */
	async reveal() {
		await this.host.openPanel('fonts');
	}

	/**
	 * Every open panel currently showing the fonts tab, redrawn — the body
	 * only, so the search box, the open screen and the scroll survive.
	 */
	repaintPanels() {
		for (const panel of this.host.panels()) {
			if (panel.mounted instanceof FontPanelBody) panel.mounted.render();
		}
	}
}

MODULES.push({
	id: 'fonts',
	name: 'Fonts',
	icon: 'type',
	desc: 'Give each kind of text — body, headings, the title, code, tables, tags, math, footnotes, properties, ' +
		'bases — a font, with a slider per variation axis and a specimen of the note you have open.',

	defaults: { places: {} },
	/* `library` and `favorites` are about fonts, not about any theme: his
	 * "these settings are shared across themes". */
	globals: { specimenFromNote: true, autoLoadUnseen: true, library: {}, favorites: [] },

	/**
	 * A settings file from before places existed, brought forward before
	 * anything reads it. Every bag that still says `slots` is rewritten as
	 * `places`, and the settings those slots carried are filed in the library.
	 * A bag already in the new shape is left exactly alone, so running this
	 * twice is running it once.
	 */
	migrate(stored) {
		if (!stored || typeof stored !== 'object') return;
		const themes = (stored.themes && typeof stored.themes === 'object') ? stored.themes : {};
		const bags = [];
		for (const name of Object.keys(themes)) {
			const theme = themes[name];
			if (!theme || typeof theme !== 'object') continue;
			if (theme.modules && typeof theme.modules === 'object') bags.push(theme.modules);
			if (theme.modes && typeof theme.modes === 'object') {
				for (const bag of Object.values(theme.modes)) {
					if (bag && typeof bag === 'object') bags.push(bag);
				}
			}
		}
		for (const bag of bags) {
			const record = bag.fonts;
			if (!record || typeof record !== 'object' || !('slots' in record)) continue;
			if (!stored.globals || typeof stored.globals !== 'object') stored.globals = {};
			const g = stored.globals;
			if (!g.fonts || typeof g.fonts !== 'object') g.fonts = {};
			if (!g.fonts.library || typeof g.fonts.library !== 'object') g.fonts.library = {};
			const places = migrateSlots(record.slots, g.fonts.library);
			if (!record.places) record.places = places;
			delete record.slots;
		}
	},

	normalise(record) {
		return { places: normalisePlaces(record && record.places) };
	},

	normaliseGlobals(g) {
		const library = {};
		const held = (g.library && typeof g.library === 'object') ? g.library : {};
		for (const family of Object.keys(held)) {
			if (family.trim()) library[family] = normaliseFont(held[family]);
		}
		const favorites = [];
		for (const family of Array.isArray(g.favorites) ? g.favorites : []) {
			if (typeof family === 'string' && family.trim() && favorites.indexOf(family) < 0) favorites.push(family);
		}
		return Object.assign({}, g, { library, favorites });
	},

	css(settings, host) {
		const library = host && typeof host.globalsFor === 'function'
			? host.globalsFor('fonts').library : {};
		return fontCss(settings.places, library);
	},

	/**
	 * The fonts tab of the panel. A font is chosen by LOOKING at it, so the
	 * control is a list of three hundred families each set in itself, which is
	 * not a thing a `Setting` row can be.
	 */
	mount(el, api) {
		const fonts = api.host.runtime.get('fonts');
		if (!fonts) return null;
		const body = new FontPanelBody(el, fonts);
		body.render();
		body.load();
		return body;
	},

	onload(host) {
		const fonts = new FontsRuntime(host);
		host.runtime.set('fonts', fonts);

		/* The catalogue is about the machine, not the theme, so it is built
		 * whether or not any theme runs this module. */
		host.app.workspace.onLayoutReady(() => {
			fonts.refresh();
			/* Pop-outs restored with the layout, which may have opened before
			 * the event below was listening. */
			const floating = host.app.workspace.floatingSplit;
			for (const child of (floating && floating.children) || []) {
				fonts.catalogue.addWindow(child.win);
			}
		});
		host.registerEvent(host.app.workspace.on('window-open', (ww, win) => {
			fonts.catalogue.addWindow(win);
		}));
		host.registerEvent(host.app.workspace.on('window-close', (ww, win) => {
			fonts.catalogue.removeWindow(win);
		}));

		/* A build that could not read the family list (a hidden window) asks to
		 * be run again, and being shown is the event that makes it possible. */
		host.registerDomEvent(document, 'visibilitychange', () => {
			if (document.visibilityState === 'visible' && fonts.catalogue.needsRetry) {
				fonts.refresh();
			}
		});

		host.register(() => {
			const pv = document.getElementById(FONT_PREVIEW_STYLE_ID);
			if (pv) pv.remove();
			fonts.catalogue.unloadAll();
		});
	},

	onPaint(host) {
		const fonts = host.runtime.get('fonts');
		if (fonts) fonts.repaintPanels();
	},

	drawGlobals(el, api) {
		const fonts = api.host.runtime.get('fonts');

		new Setting(el)
			.setName('Load fonts Obsidian cannot see yet')
			.setDesc('Obsidian reads the system font list once when it starts, so anything ' +
				'installed afterwards is invisible until a full restart. With this on, those ' +
				'fonts are read from disk and registered under their real family names, so ' +
				'they work immediately. It is about the machine rather than any one theme, ' +
				'which is why it is here and not in a theme.')
			.addToggle((t) => t
				.setValue(api.globals.autoLoadUnseen !== false)
				.onChange(async (v) => {
					api.globals.autoLoadUnseen = v;
					await api.save();
					if (!fonts) return;
					if (v) await fonts.catalogue.loadUnseen();
					else fonts.catalogue.unloadAll();
				}));

		new Setting(el)
			.setName('Specimen uses the open note')
			.setDesc('Judge a font on your own prose rather than on a pangram. Falls back to ' +
				'a bilingual sample.')
			.addToggle((t) => t
				.setValue(api.globals.specimenFromNote !== false)
				.onChange(async (v) => {
					api.globals.specimenFromNote = v;
					await api.save();
					if (fonts) fonts.repaintPanels();
				}));

		new Setting(el)
			.setName('Rescan fonts')
			.setDesc('Re-reads the font directories. Run this after installing something.')
			.addButton((b) => b.setButtonText('Rescan').onClick(async () => {
				if (!fonts) return;
				await fonts.refresh();
				fonts.repaintPanels();
				new Notice('Augmented Themes: ' + fonts.catalogue.families.size + ' families, ' +
					fonts.catalogue.unseen.length + ' not yet visible to Obsidian.');
			}));
	},

	/**
	 * The controls for one theme: which font owns each place, each with a way
	 * to hand it back to the theme. A theme that is not in use still says what
	 * it holds and can still be cleared — reading and undoing need no
	 * specimen; choosing does, so choosing is the panel's.
	 */
	draw(el, api) {
		const active = api.theme === api.host.activeTheme();
		const places = api.settings.places || {};

		for (const place of PLACES) {
			const family = ownerOf(places, place.id);
			const setting = new Setting(el)
				.setName(place.name)
				.setDesc(family || 'Nothing set — the theme’s own font');
			if (family) {
				setting.addExtraButton((b) => b
					.setIcon('rotate-ccw')
					.setTooltip('Hand it back to the theme')
					.onClick(async () => {
						delete api.settings.places[place.id];
						await api.save();
						api.redraw();
					}));
			}
		}

		new Setting(el)
			.setName('Choose fonts')
			.setDesc(active
				? 'Opens the panel in the right sidebar, on its fonts tab: every family Obsidian ' +
					'can really match, each set in itself. Drag a place onto a font to give it that ' +
					'font; the gear beside a font opens its settings, which are shared by every theme.'
				: 'The panel shows a specimen of the note you have open, so it can only be ' +
					'opened for the theme in use. Switch to ' + api.themeLabel + ' to choose ' +
					'its fonts; what is set above still applies the moment you do.')
			.addButton((b) => {
				b.setButtonText('Open the panel');
				b.setDisabled(!active);
				if (active) b.setCta();
				b.onClick(() => api.host.openPanel('fonts'));
			});
	},
});

/* ================================================================== caret ==
 *
 * Caret Style, near enough line for line. The finding the whole thing rests on
 * is worth keeping in view: the caret in an Obsidian note is THE BROWSER'S
 * OWN, not an element — `.cm-cursor` counts zero with an editor focused, and
 * Obsidian routes every caret in the app through one variable, `--caret-color`.
 * So a colour is set by redefining that variable and nothing else.
 *
 * Two engines, because they answer different questions. Chrome 150 has
 * `caret-shape` and `caret-animation` — both checked by RENDERING them rather
 * than by asking `CSS.supports` — so shape, colour and blinking are a
 * stylesheet reaching every caret in the app. What the native caret cannot be
 * is anywhere except where the browser puts it, instantly, so a glide, a glow,
 * a thickness and a stylised outline need the caret to be a THING: the second
 * engine registers a CodeMirror layer and paints a div, reaching the note
 * editor only.
 */

const LAYER_CLASS = 'caret-style-layer';
const CURSOR_CLASS = 'caret-style-cursor';

/* Two names for one animation, so that restarting the blink is a matter of
 * swapping which one is running — the caret is solid the instant it moves,
 * which is CodeMirror's own trick and the reason a caret never blinks out
 * from under the character you have just typed. */
const BLINK_A = 'caret-style-blink';
const BLINK_B = 'caret-style-blink-2';

/**
 * Half a stem's width, as a percentage of a box `w` pixels wide.
 *
 * A stem is a BAR — the upright of an I-beam, the shaft of a caret — so it
 * has to be the width a bar is, which is the thickness setting. A clip-path
 * is written in percentages (that is what lets the glide animate the box and
 * carry the outline with it), so the thickness has to be converted against
 * the width the box will actually have.
 */
function stemPct(w, thickness) {
	if (!(w > 0)) return 6;
	return Math.min(45, Math.max(2, (thickness / w) * 50));
}

/*
 * What a shape IS, rather than a word the rest of the code branches on.
 *
 * Three of these are the browser's own vocabulary. `caret-shape` takes
 * exactly `auto`, `bar`, `block` and `underscore` and there is no way to
 * extend it, so a shape carries `native` only where the browser can spell it.
 * The rest are shapes of our own, and they are possible for one reason: a
 * drawn caret is a div this plugin paints, so `clip-path` can cut it into any
 * outline at all. That makes them DRAWN-ONLY, and the settings tab offers
 * them only in that engine rather than listing a shape it would then quietly
 * ignore.
 *
 *   box     how the marker's rectangle is found —
 *             bar        thickness wide, straddling the boundary
 *             glyph      as wide as the character it stands on
 *             underscore under that character, thickness deep
 *             line       `width` of the size, full line height, centred on
 *                        the boundary
 *             below      the same, but only `depth` tall and sitting beneath
 *                        the text, which is where the proofreader's mark
 *                        belongs
 *   width   a multiple of the size setting. The ratios are what keep each
 *           shape at its own proportion under ONE slider, so "how big is my
 *           caret" stays one question with one control.
 *   depth   `below` only: how far down it hangs, as a multiple of the size.
 *   clip    a function of the box's width and the thickness, not a constant,
 *           because a stem must be as thick as a bar is.
 *   covers  whether it hides the character underneath, which is the whole
 *           question the invert setting answers.
 *   custom  the one shape whose outline he writes himself.
 */
const SHAPE_SPECS = [
	{ id: 'bar', label: 'Bar', native: 'bar', box: 'bar' },
	{ id: 'block', label: 'Block', native: 'block', box: 'glyph', covers: true },
	{ id: 'underscore', label: 'Underscore', native: 'underscore', box: 'underscore' },

	/* The proofreader's mark itself: a wedge under the line, pointing up at
	 * the boundary. Filled rather than hollow, because at eleven pixels a
	 * hollow one is mostly gap. */
	{
		id: 'caret', label: 'Caret', box: 'below', width: 1, depth: 0.72,
		clip: () => 'polygon(50% 0%, 100% 100%, 0% 100%)',
	},

	/* The same wedge with an upright rising out of it, which is what makes it
	 * findable while typing — a mark that lives only under the line is easy
	 * to lose in a paragraph. */
	{
		id: 'caret-stem', label: 'Caret with a stem', box: 'line', width: 1,
		clip: (w, thickness) => {
			const t = stemPct(w, thickness);
			return 'polygon(' + (50 - t) + '% 0%, ' + (50 + t) + '% 0%, ' +
				(50 + t) + '% 62%, 100% 100%, 0% 100%, ' + (50 - t) + '% 62%)';
		},
	},

	/* The hollow mark. */
	{
		id: 'chevron', label: 'Chevron', box: 'below', width: 1.1, depth: 0.9,
		clip: () => 'polygon(50% 0%, 100% 58%, 82% 100%, 50% 42%, 18% 100%, 0% 58%)',
	},

	/* The typographer's cursor: a bar with a serif at each end. */
	{
		id: 'ibeam', label: 'I-beam', box: 'line', width: 0.8,
		clip: (w, thickness) => {
			const t = stemPct(w, thickness);
			return 'polygon(0% 0%, 100% 0%, 100% 14%, ' + (50 + t) + '% 14%, ' +
				(50 + t) + '% 86%, 100% 86%, 100% 100%, 0% 100%, 0% 86%, ' +
				(50 - t) + '% 86%, ' + (50 - t) + '% 14%, 0% 14%)';
		},
	},

	/* A bar tapering to a point, like a pen held to the page. The quietest of
	 * them: it is the shape he already has, sharpened. */
	{
		id: 'nib', label: 'Nib', box: 'line', width: 0.36,
		clip: () => 'polygon(50% 0%, 100% 20%, 100% 100%, 0% 100%, 0% 20%)',
	},

	/* A rule under the whole character with the mark rising out of it. */
	{
		id: 'underline', label: 'Underline with a caret', box: 'line', width: 1,
		clip: () => 'polygon(0% 88%, 32% 88%, 50% 66%, 68% 88%, 100% 88%, ' +
			'100% 100%, 0% 100%)',
	},

	/*
	 * The classic text cursor: an upright whose serifs flare into curves
	 * instead of meeting at a corner, with round caps.
	 *
	 * These are STROKES, and that is the whole reason the caret had to be
	 * able to be an `<svg>`. A clip-path can only cut a silhouette, so a
	 * stroked outline would have to be traced as a filled polygon — which
	 * bakes the line weight into the shape, where a stroke takes it from the
	 * thickness setting like every other upright in this plugin. The curves
	 * are the second reason: a polygon has none.
	 */
	{
		id: 'ibeam-curved', label: 'Curved I-beam',
		box: 'line', width: 0.9, stroke: true,
	},
	{
		id: 'ibeam-barred', label: 'Curved I-beam with a crossbar',
		box: 'line', width: 0.9, stroke: true, crossbar: true,
	},

	/* His own outline. The list is a curation, not a limit. */
	{ id: 'custom', label: 'Custom…', box: 'line', width: 1, custom: true },
];

const SHAPES = SHAPE_SPECS.map((spec) => spec.id);
const NATIVE_SHAPES = SHAPE_SPECS.filter((spec) => spec.native).map((spec) => spec.id);
const DEFAULT_SHAPE = 'bar';

/** The spec behind a shape's name, never undefined. */
function specOf(shape) {
	for (const spec of SHAPE_SPECS) {
		if (spec.id === shape) return spec;
	}
	return SHAPE_SPECS[0];
}

/**
 * What the browser can be asked for when it is the browser drawing.
 *
 * A stylised shape has no native spelling, so it stands in as a bar — and the
 * settings tab SHOWS the bar rather than his stored choice, which is what
 * keeps this from being a value listed and quietly ignored. The stored choice
 * is left alone, so switching back to the drawn caret returns it.
 */
function nativeShapeOf(shape) {
	return specOf(shape).native || DEFAULT_SHAPE;
}

/** The `clip-path` functions a custom outline may be written with. */
const CLIP_FUNCTIONS = ['polygon', 'circle', 'ellipse', 'inset'];

/**
 * A `clip-path` value he typed, or null if it is not one.
 *
 * It is checked rather than trusted for a concrete reason: this string is
 * written into a stylesheet built by concatenation, so a stray closing brace
 * would not be a bad shape — it would end the rule early and leave every rule
 * after it meaning something else. The whitelist is therefore on the
 * characters as well as on the function name, and the parentheses have to
 * balance.
 */
function sanitiseClip(value) {
	if (typeof value !== 'string') return null;
	const text = value.trim();
	if (!text || text.length > 600) return null;
	if (!/^[-0-9a-zA-Z%., \t()]*$/.test(text)) return null;
	const head = text.match(/^([a-z]+)\(/);
	if (!head || CLIP_FUNCTIONS.indexOf(head[1]) < 0) return null;
	if (text.charAt(text.length - 1) !== ')') return null;
	let depth = 0;
	for (let i = 0; i < text.length; i++) {
		if (text.charAt(i) === '(') depth++;
		else if (text.charAt(i) === ')') {
			depth--;
			if (depth < 0) return null;
		}
	}
	return depth === 0 ? text : null;
}

/**
 * Where a caret of a given shape goes, in the layer's own coordinates.
 *
 * Split out of `markers` so it can be asked anything without standing up an
 * editor: every number it needs arrives as an argument.
 */
function geometryFor(spec, ctx) {
	const left = ctx.left;
	const top = ctx.top + (ctx.drop || 0);
	const lineHeight = ctx.lineHeight;

	if (spec.box === 'glyph') {
		return { left: left, top: top, width: ctx.glyph, height: lineHeight };
	}
	if (spec.box === 'underscore') {
		return {
			left: left, top: top + lineHeight - ctx.thickness,
			width: ctx.glyph, height: ctx.thickness,
		};
	}
	if (spec.box === 'below') {
		const w = ctx.size * spec.width;
		const h = Math.min(ctx.size * spec.depth, lineHeight);
		return { left: left - w / 2, top: top + lineHeight - h, width: w, height: h };
	}
	if (spec.box === 'line') {
		const w = ctx.size * spec.width;
		return { left: left - w / 2, top: top, width: w, height: lineHeight };
	}
	/* A bar straddles the boundary between two characters rather than sitting
	 * to the right of it, which is what CodeMirror's own -0.6px on a 1.2px
	 * border is doing. */
	return {
		left: left - ctx.thickness / 2, top: top,
		width: ctx.thickness, height: lineHeight,
	};
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * The `d` of a stroked caret, in the box's OWN pixels.
 *
 * Written in pixels rather than in fractions, and the viewBox is set to match
 * the box exactly, so nothing is ever scaled: a flare keeps its radius and a
 * stroke keeps its weight whatever the line height turns out to be. A path
 * authored once in fractions and stretched to fit would give a heading a
 * taller flare than a paragraph, for no reason anyone asked for.
 *
 * Everything is inset by half the stroke, because a stroke straddles its path
 * and a round cap reaches half a width past the end — so an arm drawn to the
 * very edge of the box would be shaved off by the viewport.
 */
function strokePath(spec, w, h, thickness) {
	/* A stroke thicker than the box would swallow the shape whole. */
	const t = Math.max(0.1, Math.min(thickness, Math.min(w, h) / 2));
	const x0 = t / 2;
	const x1 = w - t / 2;
	const y0 = t / 2;
	const y1 = h - t / 2;
	const cx = w / 2;
	const arm = Math.max(0, cx - x0);

	/* The flare, as two radii rather than one: in the shape he sent it is
	 * taller than it is wide, which a circular bend cannot say. */
	const rx = Math.max(0, Math.min(arm * 0.5, (x1 - x0) * 0.25));
	const ry = Math.max(0, Math.min(rx * 1.4, (y1 - y0) * 0.22));

	const n = (v) => String(Math.round(v * 100) / 100);

	const parts = [
		/* The left arm, down the upright, and out to the left again — one
		 * stroke, so the upright is drawn once rather than twice. */
		'M' + n(x0) + ',' + n(y0) +
			'H' + n(cx - rx) +
			'Q' + n(cx) + ',' + n(y0) + ' ' + n(cx) + ',' + n(y0 + ry) +
			'V' + n(y1 - ry) +
			'Q' + n(cx) + ',' + n(y1) + ' ' + n(cx - rx) + ',' + n(y1) +
			'H' + n(x0),
		/* The two right arms, which meet the upright the same way. */
		'M' + n(x1) + ',' + n(y0) +
			'H' + n(cx + rx) +
			'Q' + n(cx) + ',' + n(y0) + ' ' + n(cx) + ',' + n(y0 + ry),
		'M' + n(x1) + ',' + n(y1) +
			'H' + n(cx + rx) +
			'Q' + n(cx) + ',' + n(y1) + ' ' + n(cx) + ',' + n(y1 - ry),
	];

	if (spec.crossbar) {
		const bar = arm * 0.68;
		const ym = (y0 + y1) / 2;
		parts.push('M' + n(cx - bar) + ',' + n(ym) + 'H' + n(cx + bar));
	}

	return parts.join('');
}

/**
 * The `<svg>` a stroked caret is drawn with.
 *
 * It sits INSIDE the ordinary cursor div rather than replacing it, so the
 * position, the transition, the blink, the glow and the pixel snapping all go
 * on being the div's business and none of them had to learn about strokes.
 * The colour is `var(--caret-color)` in a presentation attribute, which
 * resolves — checked in his app, where it came back as his accent.
 */
function makeStrokeSvg() {
	const svg = document.createElementNS(SVG_NS, 'svg');
	svg.setAttribute('preserveAspectRatio', 'none');
	const path = document.createElementNS(SVG_NS, 'path');
	path.setAttribute('fill', 'none');
	path.setAttribute('stroke', 'var(--caret-color)');
	path.setAttribute('stroke-linecap', 'round');
	path.setAttribute('stroke-linejoin', 'round');
	svg.appendChild(path);
	return svg;
}

/**
 * A box moved onto the device pixel grid.
 *
 * Why this exists, measured rather than supposed: a caret one CSS pixel wide
 * is drawn wherever the text boundary falls, which is almost never a whole
 * pixel — the character advance here is 8.398px, so the caret's left edge
 * drifts across the grid by about a twelfth of a pixel per character. The
 * browser then spreads one pixel of ink over two columns, or three, and how
 * much lands in each is what the eye reads as WIDTH. Measured on his screen at
 * a ratio of 1.2: an empty line put the edge 0.40 of the way into a device
 * pixel — two columns lit about equally, which looks like a two-pixel bar —
 * where seven characters along it sat at 0.95 and read as one.
 *
 * So the width was never wrong. What was wrong is that nothing ever asked
 * where the box would land.
 *
 * The position goes onto the grid and the SIZE becomes a whole number of
 * device pixels. The first attempt rounded the four edges instead, which
 * sounds like the same thing and is not: a box 1.2 device pixels wide spans
 * either one grid cell or two depending on where its edges fall, so rounding
 * them independently left the caret alternating between one and two device
 * pixels — the very thing being fixed, arrived at from the other side. The
 * suite caught it. Rounding the size once makes it the same everywhere, and
 * with the left edge already on the grid the right edge lands on it too.
 *
 * Nothing moves far: at most half a device pixel, which is well under
 * anything visible, and the whole of the inconsistency.
 *
 * Two things it declines to do. The snap is computed in VIEWPORT space, by
 * adding the layer's own origin back on first: the layer's base is itself at
 * an arbitrary offset, so rounding a marker's coordinate on its own would be
 * rounding against the wrong grid. And where the editor carries a scale of its
 * own, the layer has a compensating transform and these numbers are not device
 * pixels at all, so the box is left exactly as it was rather than snapped to a
 * grid that is not there.
 */
function snapToDevicePixels(box, base, view) {
	const scale = (view && view.scaleX) || 1;
	const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
	if (!(dpr > 0) || Math.abs(scale - 1) > 1e-6) return box;

	const onGrid = (value, origin) => Math.round((value + origin) * dpr) / dpr - origin;
	/* Never nothing: a caret rounded out of existence is worse than one a
	 * third of a pixel wider than it was asked to be. */
	const whole = (size) => Math.max(1, Math.round(size * dpr)) / dpr;

	return {
		left: onGrid(box.left, base.left),
		top: onGrid(box.top, base.top),
		width: whole(box.width),
		height: whole(box.height),
	};
}

const ENGINES = ['native', 'drawn'];
const DEFAULT_ENGINE = 'native';

const COLOURS = ['theme', 'accent', 'custom'];
const DEFAULT_COLOUR = 'theme';
const DEFAULT_CUSTOM_COLOUR = '#e07a5f';

const EASINGS = ['ease-out', 'linear', 'ease-in-out', 'cubic-bezier(0.2, 0, 0, 1)'];
const DEFAULT_EASING = 'ease-out';

/*
 * What the drawn caret does when a character is typed or deleted — his ask,
 * one animation for each, because adding and taking away are two different
 * things to feel under the fingers.
 *
 * Every one of them is PAINT: a transform, an opacity or a filter, never a
 * position or a size. The glide already animates `left`, `top`, `width` and
 * `height`, and the device-pixel snapping is a claim about those four, so an
 * animation that touched them would fight both. A transform composes with the
 * glide instead — the caret travels and pops at once.
 *
 * Each spec gives only the keyframes AWAY from rest and leaves the end out,
 * so the animation returns to whatever the caret's own declarations say. That
 * is what lets the flash end on his glow rather than on no glow at all.
 */
const TYPING_ANIMATIONS = [
	{ id: 'none', label: 'None', frames: null },
	{ id: 'pop', label: 'Pop', frames: () => ['35% { transform: scale(1.45); }'] },
	{ id: 'stretch', label: 'Stretch', frames: () => ['35% { transform: scaleY(1.3); }'] },
	{ id: 'squash', label: 'Squash', frames: () => ['35% { transform: scale(1.7, 0.75); }'] },
	{ id: 'forward', label: 'Nudge forward',
		frames: () => ['0% { transform: translateX(-3px); }', '45% { transform: translateX(2px); }'] },
	{ id: 'back', label: 'Nudge back',
		frames: () => ['0% { transform: translateX(3px); }', '45% { transform: translateX(-2px); }'] },
	{ id: 'hop', label: 'Hop', frames: () => ['35% { transform: translateY(-20%); }'] },
	{ id: 'shake', label: 'Shake', frames: () => [
		'20% { transform: translateX(-2px); }', '40% { transform: translateX(2px); }',
		'60% { transform: translateX(-1.5px); }', '80% { transform: translateX(1px); }'] },
	{ id: 'shrink', label: 'Shrink', frames: () => ['0% { transform: scale(0.4); }'] },
	{ id: 'fade', label: 'Fade in', frames: () => ['0% { opacity: 0.15; }'] },
	/* The flash starts from his glow, so the list of filters has the same
	 * first function at both ends and the browser can interpolate it. */
	{ id: 'flash', label: 'Flash', frames: (s) => ['0% { filter: drop-shadow(0 0 ' +
		(s.glow + 6) + 'px var(--caret-color)) brightness(1.8); }'] },
];
const ANIMATIONS = TYPING_ANIMATIONS.map((a) => a.id);
const ANIMATION_LABELS = {};
for (const a of TYPING_ANIMATIONS) ANIMATION_LABELS[a.id] = a.label;
const animationOf = (id) => TYPING_ANIMATIONS.find((a) => a.id === id) || TYPING_ANIMATIONS[0];

/* The two directions, each with its own animation and its own duration. */
const TYPING_KINDS = [
	{ id: 'add', label: 'Adding a character', anim: 'addAnimation', time: 'addDuration',
		still: 'addStillForSpaces', stillLabel: 'Stay still for spaces',
		stillDesc: 'Typing a space, a tab or a new line does nothing to the caret.' },
	{ id: 'delete', label: 'Deleting a character', anim: 'deleteAnimation', time: 'deleteDuration',
		still: 'deleteStillForSpaces', stillLabel: 'Stay still for spaces',
		stillDesc: 'Deleting a space, a tab or a line break does nothing to the caret. ' +
			'Deleting a word with a space in it still animates.' },
];

/**
 * Whether a transaction's text is nothing but whitespace — what it inserted
 * when adding, what it removed when deleting. Letters' rule for its eraser,
 * applied to the caret: any character that is not blank makes the whole
 * change a real one. A transaction that cannot say (no change set) is not
 * blank, so it animates rather than going quiet for want of an answer.
 */
function blankChange(tr, kind) {
	const changes = tr && tr.changes;
	if (!changes || typeof changes.iterChanges !== 'function') return false;
	let text = '';
	changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
		if (kind === 'add') text += inserted ? inserted.toString() : '';
		else if (tr.startState && tr.startState.doc) text += tr.startState.doc.sliceString(fromA, toA);
	});
	return text.length > 0 && !/\S/.test(text);
}
const TYPING_DURATION = { min: 60, max: 600, step: 10 };

/*
 * The stretch with typing speed (v1.30.0, his ask): the drawn caret grows
 * taller the faster he types, from an average of characters per second.
 *
 * The average is EXPONENTIAL, and its one number is how far back it looks:
 * each keystroke adds 1/τ and everything decays by e^(-dt/τ), so at a steady
 * c characters a second it settles on c, and with τ larger it takes longer to
 * rise and longer to fall. That τ is his slider — how "rounded" the average
 * is. It decays while he is not typing, which is why the caret needs a clock
 * of its own rather than only redrawing on a keystroke.
 *
 * The stretch makes the caret TALLER, not bigger (v1.31.11, his report —
 * *"the stretching … warps it and makes it look bad. Instead of literally
 * stretching it, its middle section should simply extend"*). Until then it was
 * `scale`, which resizes the finished drawing: the curved I-beam's flares
 * grew tall, its round caps went oval, a bar's corners went elliptical. A
 * taller line never did that, because a taller line gives the caret a taller
 * BOX and the shape is drawn into it — so the stretch is now exactly that.
 *
 * The cursor div keeps its own box, which is what the glide animates and what
 * CodeMirror compares; the INK is what grows, the same amount above and below:
 * a `::before` carrying the paint for a painted caret, and the `<svg>` for a
 * stroked one, whose path is redrawn at the taller height so its caps and
 * flares keep their pixels. A shape whose box does not follow the line height
 * (the wedges under the text, the underscore) does not follow the stretch
 * either — a taller line leaves them alone, so this does.
 *
 * With no `scale` left there is no transition to smooth it, and a CSS one
 * could not smooth the svg anyway (its viewBox is set in one step, so a box
 * easing towards it would scale the drawing for the length of the ease). So
 * the smoothing is the clock's: the height shown follows the average with a
 * short time constant, and every frame writes both halves at once.
 */
const STRETCH_ROUNDING = { min: 0.5, max: 10, step: 0.5 };
const STRETCH_MAX = { min: 110, max: 300, step: 10 };
const STRETCH_FULL_AT = { min: 2, max: 20, step: 1 };
const STRETCH_VAR = '--augmented-caret-stretch';
/** How quickly the height shown follows the average, in ms — short, so it tracks. */
const STRETCH_SMOOTH = 60;
/*
 * How quickly the height follows, each way (v1.31.14, his ask — *"would there
 * be a way to change how fast it shrinks"*, and then both). Two time constants
 * in ms, one for growing and one for shrinking back, chosen by which way the
 * height is going. They act on the height SHOWN, never on the average, so
 * *Full speed* and *Tallest stretch* keep meaning what they say: a steady pace
 * still settles at the height the sliders name, only the journey there
 * changes. Both ship at `STRETCH_SMOOTH`, which is what it did before; 0 is
 * instant.
 */
const STRETCH_EASE_TIME = { min: 0, max: 3000, step: 10 };
/** How often the height is repainted while it is moving, in ms. */
const STRETCH_TICK = 16;
/** Where a drawn caret keeps what it needs to be redrawn at a new height. */
const CARET_KEY = '__augmentedCaret';
/**
 * How far the ink reaches past the cursor at each end, in px — written on each
 * cursor, since the stretch is a share of that caret's own height.
 */
const GROW_VAR = '--augmented-caret-grow';

/**
 * How far a caret `height` tall grows at each end at `stretch`, on the device
 * pixel grid (v1.31.13, his report — *"it sometimes looks like pixels are
 * getting miscalculated"*). The cursor's own box is snapped to device pixels;
 * an ink that grew by `height × (stretch − 1) / 2` did not, so its ends fell
 * between pixels at almost every stretch and a cap one pixel thick was smeared
 * over two rows — and as the stretch moved, shimmered between them. Growing
 * by whole device pixels keeps every end where the cursor's own ends are.
 */
function growFor(height, stretch) {
	if (!(stretch > 1) || !(height > 0)) return 0;
	const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
	return Math.round(height * (stretch - 1) / 2 * dpr) / dpr;
}

/*
 * Two ways to be taller (v1.31.12, his ask — *"keep building this method, but
 * I also want you to include the other one as a feature"*). EXTEND is the
 * v1.31.11 design, and the default: the ink grows about its centre and a shape
 * keeps its ends. SCALE is the v1.30.0 one, the whole drawing scaled with the
 * independent `scale` property (which composes with the typing animations'
 * `transform`), ends and all — a look of its own rather than a defect once it
 * is asked for by name. One number drives both, smoothed by the same clock.
 */
const STRETCH_MODES = [
	{ id: 'extend', label: 'Extend the middle' },
	{ id: 'scale', label: 'Scale the whole caret' },
];
const DEFAULT_STRETCH_MODE = 'extend';

/** Whether a shape's box follows the line height, and so the stretch. */
function stretchesWith(spec) {
	return spec.box === 'bar' || spec.box === 'glyph' || spec.box === 'line';
}

/**
 * A shape's outline for an ink that reaches `var(--grow)` past each end of
 * its box.
 *
 * The outlines are percentages of the box, so in a taller ink every point
 * would move with it and a serif at 14% would grow as tall as the stretch.
 * Each height is tied to the END it is nearer instead: a point in the top half
 * stays that many pixels from the top, one in the bottom half that many from
 * the bottom, and only the stretch between them grows — the same thing the
 * stroked shapes do in pixels. The ink is the box plus twice the growth, so
 * `v%` of the box is `v%` of the ink less `v/50` of one growth, measured from
 * whichever end the point belongs to.
 */
function anchorClip(clip) {
	const m = /^polygon\((.*)\)$/.exec(clip);
	if (!m) return clip;
	const g = 'var(' + GROW_VAR + ', 0px)';
	const n = (x) => String(Math.round(x * 100000) / 100000);
	return 'polygon(' + m[1].split(',').map((point) => {
		const parts = point.trim().split(/\s+/);
		const y = /^(-?[\d.]+)%$/.exec(parts[1] || '');
		if (parts.length !== 2 || !y) return point.trim();
		const v = parseFloat(y[1]);
		if (v <= 0 || v >= 100 || v === 50) return parts[0] + ' ' + parts[1];
		const at = v < 50
			? 'calc(' + v + '% - ' + n(v / 50) + ' * ' + g + ')'
			: 'calc(' + v + '% + ' + n((100 - v) / 50) + ' * ' + g + ')';
		return parts[0] + ' ' + at;
	}).join(', ') + ')';
}

/* Set on the LAYER, not the cursor: the cursor is CodeMirror's to replace, the
 * layer lives as long as the editor. Its value names which of two identical
 * animations runs, so a second keystroke restarts the first — the blink's
 * trick again. */
const TYPED_ATTR = 'data-augmented-caret-typed';
const TYPED_KEY = 'augmentedCaretTyped';
const typingAnimationName = (kind, half) => 'caret-style-' + kind + '-' + half;

/* "Use the shape the caret has everywhere else." */
const SAME = 'same';

/*
 * The contexts a caret can be standing in, in the order they are asked — the
 * first that matches decides, so a line that is somehow both a heading and a
 * list gets the heading's answer. `match` is what the drawn engine looks for
 * in the line's class list; `classes` is what the native engine writes as a
 * selector, spelled out rather than matched on a prefix because a prefix in a
 * selector needs `[class*=]`, which would also match a class that merely
 * starts the same way.
 */
const CONTEXTS = [
	{
		id: 'heading',
		label: 'Headings',
		match: 'HyperMD-header',
		classes: ['HyperMD-header-1', 'HyperMD-header-2', 'HyperMD-header-3',
			'HyperMD-header-4', 'HyperMD-header-5', 'HyperMD-header-6'],
	},
	{ id: 'code', label: 'Code blocks', match: 'HyperMD-codeblock', classes: ['HyperMD-codeblock'] },
	{ id: 'quote', label: 'Quotes', match: 'HyperMD-quote', classes: ['HyperMD-quote'] },
	{ id: 'list', label: 'Lists', match: 'HyperMD-list-line', classes: ['HyperMD-list-line'] },
	{ id: 'table', label: 'Tables', match: 'HyperMD-table-row', classes: ['HyperMD-table-row'] },
];

/* The editor's own content, which is the only place the native caret is
 * restyled unless he asks for the rest of the app as well. */
const EDITOR = '.markdown-source-view.mod-cm6 .cm-content';
const EDITOR_LINE = '.markdown-source-view.mod-cm6 .cm-line';

/* A drawn caret is shown only while its editor has focus, which is how
 * CodeMirror hides its own. The layer element cannot carry that rule: on
 * webkit the layer writes its own inline `display`, and an inline style beats
 * a stylesheet — so the display question is asked of the children, whose
 * markup is mine. */
const FOCUSED_CURSOR =
	'.cm-editor.cm-focused > .cm-scroller > .' + LAYER_CLASS + ' > .' + CURSOR_CLASS;
const FOCUSED_LAYER = '.cm-editor.cm-focused > .cm-scroller > .' + LAYER_CLASS;
/*
 * Where the eraser's ghosts standing at a caret end. A ghost is a widget
 * after the position (it keeps the caret still while its room closes), so
 * `coordsAtPos(head, 1)` is the ghost's left edge; a block drawn there covers
 * the ghost, and its difference blend over the ghost's light erase box paints
 * a black square (v1.30.5, his report — at the end of a line there is no
 * character for `coordsForChar` to answer with, so v1.30.4 did not reach it).
 * Ghosts are followed edge to edge, since several can stand at one place.
 * Returns `coords.left` unchanged when none stands there.
 */
function ghostsEndAt(view, coords) {
	let x = coords.left;
	let ghosts = [];
	try {
		ghosts = Array.from(view.contentDOM.querySelectorAll('.' + GHOST_CLASS))
			.map((g) => g.getBoundingClientRect())
			.filter((r) => r.right > r.left && r.top < coords.bottom && r.bottom > coords.top);
	} catch (e) {
		return x;
	}
	for (let moved = true; moved;) {
		moved = false;
		for (const r of ghosts) {
			if (Math.abs(r.left - x) < 1.5 && r.right > x) {
				x = r.right;
				moved = true;
			}
		}
	}
	return x;
}

/* Where a caret layer remembers whether an eraser's ghost stood in its editor
 * at the last update. On the element, like the generation stamp: one per editor. */
const GHOSTS_SEEN = '__augmentedGhostsSeen';

const MIN_BLINK = 200;
const MAX_BLINK = 2000;
const MIN_DURATION = 20;
const MAX_DURATION = 400;
const MIN_THICKNESS = 1;
const MAX_THICKNESS = 8;
const MIN_GLOW = 0;
const MAX_GLOW = 16;
const MIN_RADIUS = 0;
const MAX_RADIUS = 8;
const MIN_DROP = 0;
const MAX_DROP = 20;
const MIN_SHAPE_SIZE = 4;
const MAX_SHAPE_SIZE = 28;
const CARET_DEFAULTS = {
	/** 'native' — the browser's caret, restyled. 'drawn' — one of our own. */
	engine: DEFAULT_ENGINE,
	/** The shape everywhere a context does not say otherwise. */
	shape: DEFAULT_SHAPE,
	/** 'theme' leaves Obsidian's own colour alone; the others redefine it. */
	colour: DEFAULT_COLOUR,
	customColour: DEFAULT_CUSTOM_COLOUR,
	/** Whether the caret blinks at all. */
	blink: true,
	/** How fast, in ms. The native caret's rate is the browser's and cannot
	 *  be set, so this reaches only the drawn one — and the control is drawn
	 *  only in that engine rather than listed and quietly ignored. */
	blinkRate: 1200,
	/** Per context: one of SHAPES, or SAME. */
	contexts: { heading: SAME, code: SAME, quote: SAME, list: SAME, table: SAME },
	/** Whether the shape reaches search boxes, property fields and modals. */
	everywhere: false,

	/* ------------------------------------------------ the drawn caret only */
	/** A bar's width, an underscore's depth, and the stem of a stylised shape
	 *  that has one — all of them are the same claim about how thick a bar is,
	 *  so they are one setting. */
	thickness: 2,
	/** How big a stylised shape is, in px. One slider for all of them: each
	 *  shape carries its own proportion of this, so "how big is my caret" is
	 *  one question rather than one per shape. */
	shapeSize: 11,
	/** His own `clip-path`, for the Custom shape. Stored as typed and read
	 *  through `sanitiseClip`, so a half-finished one is remembered without
	 *  ever reaching the stylesheet. */
	customClip: '',
	/** Corner rounding, in px. */
	radius: 0,
	/** How far below where it would stand the caret sits, in px (his ask,
	 *  v1.38.0). Every shape moves down whole, without changing size. */
	drop: 0,
	/** A glow, as a blur radius in px. 0 is none. */
	glow: 0,
	/** Whether the caret glides between positions. */
	smooth: true,
	smoothDuration: 70,
	smoothEasing: DEFAULT_EASING,
	/** Whether a block caret inverts the character underneath it, rather than
	 *  painting over it. */
	invert: true,
	/** Whether a block caret stands clear of a letter the eraser is still
	 *  erasing, instead of on top of it (v1.30.4–5). On is the fix for the
	 *  black square; off lets the caret move back at once, square and all. */
	clearGhosts: true,
	/** What the caret does when a character is typed, and when one is
	 *  deleted — one of ANIMATIONS each — and how long each takes, in ms. */
	addAnimation: 'pop',
	addDuration: 160,
	deleteAnimation: 'back',
	deleteDuration: 180,
	/** Whether typing or deleting only whitespace leaves the caret still. */
	addStillForSpaces: true,
	deleteStillForSpaces: true,
	/** Whether the caret grows taller the faster he types. */
	speedStretch: true,
	/** How far back the average looks, in seconds: higher is rounder. */
	stretchRounding: 2,
	/** How tall the caret is at full speed, as a percentage of its height. */
	stretchMax: 160,
	/** The typing speed, in characters a second, that reaches that height. */
	stretchFullAt: 8,
	/** How it gets taller: 'extend' the middle, or 'scale' the whole caret. */
	stretchMode: DEFAULT_STRETCH_MODE,
	/** How quickly the height rises to the average, in ms (a time constant). */
	stretchGrow: STRETCH_SMOOTH,
	/** How quickly it shrinks back, in ms. */
	stretchShrink: STRETCH_SMOOTH,
};
/** The blink keyframes, under a name so the animation can be restarted. */
function keyframes(name) {
	return '@keyframes ' + name + ' {\n\t0% { opacity: 1; }\n' +
		'\t50% { opacity: 0; }\n\t100% { opacity: 1; }\n}';
}

/**
 * Where CodeMirror's layer coordinates are measured from. This is its own
 * `getBase`, read out of the asar rather than guessed at: a layer's children
 * are positioned against the scroller's box with the scroll offset taken back
 * out, and the layer itself carries a compensating `transform: scale(1/s)`,
 * which is why these are client pixels multiplied by the scale.
 */
function baseOf(view) {
	const rect = view.scrollDOM.getBoundingClientRect();
	const ltr = !cmView || !cmView.Direction || view.textDirection === cmView.Direction.LTR;
	const left = ltr ? rect.left : rect.right - view.scrollDOM.clientWidth * view.scaleX;
	return {
		left: left - view.scrollDOM.scrollLeft * view.scaleX,
		top: rect.top - view.scrollDOM.scrollTop * view.scaleY,
	};
}

/* ------------------------------------------------------------- the marker */

/**
 * One drawn caret.
 *
 * The contract is CodeMirror's `layer`, read off the asar rather than
 * inferred. When the marker list changes, the layer walks the new list
 * against the drawn one: if a marker `eq`s its predecessor nothing is
 * touched at all, and otherwise `update(dom, prev)` is offered the EXISTING
 * element first and only a `false` makes it build a new one.
 *
 * That reuse is the whole of the glide. A CSS transition animates a property
 * changing on an element that stays put; an element replaced between frames
 * has nothing to transition from. So `update` returns true for every change
 * of geometry and false only when the shape itself changed — a bar becoming a
 * block is a different kind of thing, and sliding one into the other would be
 * a claim about a journey the caret did not make.
 */
class CaretMarker {
	/**
	 * `stroke` is `{ d, width }` for a caret drawn as a path, and null for
	 * every other kind — the three plain shapes and the clipped ones, which
	 * are a painted box and nothing more.
	 */
	constructor(className, left, top, width, height, stroke, grow) {
		this.className = className;
		this.left = left;
		this.top = top;
		this.width = width;
		this.height = height;
		this.stroke = stroke || null;
		/* How far its ink reaches past each end, in px, or null for a caret
		 * the stretch does not reach at all. */
		this.grow = typeof grow === 'number' ? grow : null;
	}

	eq(other) {
		if (this.className !== other.className) return false;
		if (this.left !== other.left || this.top !== other.top) return false;
		if (this.width !== other.width || this.height !== other.height) return false;
		if (this.grow !== other.grow) return false;
		/* The outline has to be compared too, or a thickness the settings have
		 * just changed would leave the old path on an element whose box is
		 * unchanged — nothing would be touched at all. */
		const a = this.stroke;
		const b = other.stroke;
		if (!a !== !b) return false;
		return !a || (a.d === b.d && a.width === b.width);
	}

	draw() {
		const el = document.createElement('div');
		el.className = this.className;
		if (this.stroke) el.appendChild(makeStrokeSvg());
		this.adjust(el);
		return el;
	}

	update(el, prev) {
		if (prev.className !== this.className) return false;
		this.adjust(el);
		return true;
	}

	adjust(el) {
		el.style.left = this.left + 'px';
		el.style.top = this.top + 'px';
		el.style.width = this.width + 'px';
		el.style.height = this.height + 'px';
		el[CARET_KEY] = { height: this.height, grow: this.grow, stroke: this.stroke };
		if (typeof el.style.setProperty === 'function') {
			if (this.grow !== null) el.style.setProperty(GROW_VAR, this.grow + 'px');
			else if (typeof el.style.removeProperty === 'function') el.style.removeProperty(GROW_VAR);
		}
		if (!this.stroke) return;

		/* The viewBox is the box itself, so nothing is ever scaled and the
		 * stroke width is the thickness in real pixels. Every read is guarded:
		 * a marker must not throw inside CodeMirror's render. A stretched
		 * caret's box is the INK's — taller than the div by twice the growth,
		 * which is the height its path was drawn at. */
		const svg = el.firstElementChild;
		if (!svg || typeof svg.setAttribute !== 'function') return;
		const tall = this.stroke.tall || this.height;
		svg.setAttribute('viewBox', '0 0 ' + this.width + ' ' + tall);
		const path = svg.firstElementChild;
		if (!path || typeof path.setAttribute !== 'function') return;
		path.setAttribute('d', this.stroke.d);
		path.setAttribute('stroke-width', String(this.stroke.width));
	}
}

/**
 * Bring a caret already on the screen to a new stretch, without waiting for
 * CodeMirror to ask: the stretch moves between transactions, while the average
 * falls. Its growth is written on it, and a stroked caret's path is redrawn at
 * the ink's new height. Guarded throughout, for the same reason `adjust` is.
 */
function restretch(el, stretch) {
	const rec = el && el[CARET_KEY];
	if (!rec || rec.grow === null || rec.grow === undefined) return;
	const grow = growFor(rec.height, stretch);
	if (grow === rec.grow) return;
	rec.grow = grow;
	if (el.style && typeof el.style.setProperty === 'function') {
		el.style.setProperty(GROW_VAR, grow + 'px');
	}
	const stroke = rec.stroke;
	if (!stroke || !stroke.spec) return;
	const tall = rec.height + 2 * grow;
	stroke.tall = tall;
	stroke.d = strokePath(stroke.spec, stroke.w, tall, stroke.width);
	const svg = el.firstElementChild;
	if (!svg || typeof svg.setAttribute !== 'function') return;
	svg.setAttribute('viewBox', '0 0 ' + stroke.w + ' ' + tall);
	const path = svg.firstElementChild;
	if (!path || typeof path.setAttribute !== 'function') return;
	path.setAttribute('d', stroke.d);
}

/* ------------------------------------------------------------- the rules --
 *
 * Everything the caret IS, for one theme's settings — the stylesheet under
 * both engines, and the markers the drawn one paints. It is constructed only
 * where the module is live, which is why nothing in it asks about a theme.
 */
class CaretRules {
	constructor(settings) {
		this.settings = settings;
	}

	/** Whether the stretch grows the ink rather than scaling the caret. */
	extending() {
		return !!this.settings.speedStretch && this.settings.stretchMode !== 'scale';
	}

	/**
	 * Whether the plugin draws the caret itself, rather than restyling the
	 * browser's. The CodeMirror module has to be there: without it the setting
	 * is honoured as far as it can be, which is the native caret left alone
	 * rather than no caret at all.
	 */
	drawing() {
		if (!cmView || typeof cmView.layer !== 'function') return false;
		return this.settings.engine === 'drawn';
	}

	/**
	 * The colour, as something CSS can be handed — or null, meaning the theme's
	 * own. Everything downstream reads `var(--caret-color)`, because that is
	 * the variable Obsidian already routes every caret in the app through.
	 */
	colourValue() {
		if (this.settings.colour === 'accent') return 'var(--text-accent)';
		if (this.settings.colour === 'custom') return this.settings.customColour;
		return null;
	}

	/** The shape in a given context, resolving "same" against the base shape. */
	shapeFor(contextId) {
		const choice = this.settings.contexts[contextId];
		return choice && choice !== SAME ? choice : this.settings.shape;
	}

	/**
	 * Every shape actually drawn: the base one, and any context that differs.
	 *
	 * Everything that asks "is a such-and-such caret in play" asks this one
	 * question, so the invert switch, the size slider and the rounding slider
	 * cannot disagree about what is on the screen.
	 */
	shapesInPlay() {
		const out = [this.settings.shape];
		for (const context of CONTEXTS) {
			/* Through `shapeFor`, so that "what shape applies in this context"
			 * is answered in one place — a second reading of `same` here is a
			 * second answer free to disagree with the one that draws. */
			const shape = this.shapeFor(context.id);
			if (out.indexOf(shape) < 0) out.push(shape);
		}
		return out;
	}

	/** His custom outline, if it is one. */
	customClip() {
		return sanitiseClip(this.settings.customClip);
	}

	/**
	 * The outline a shape is cut to, or null for the three that are whole
	 * rectangles. A stylised shape's clip is computed from the width its box
	 * will have, because a stem is written as a percentage of that box.
	 */
	clipFor(shape) {
		const spec = specOf(shape);
		if (spec.custom) return this.customClip();
		if (!spec.clip) return null;
		const w = this.settings.shapeSize * (spec.width || 1);
		return spec.clip(w, this.settings.thickness);
	}

	/**
	 * The spec a shape is actually DRAWN with.
	 *
	 * A custom shape with no outline behind it is a bar, not a rectangle as
	 * wide as the size slider — an unfinished polygon should leave the caret
	 * looking ordinary rather than replacing it with a slab.
	 */
	specFor(shape) {
		const spec = specOf(shape);
		if (spec.custom && !this.customClip()) return specOf(DEFAULT_SHAPE);
		return spec;
	}

	/** Whether a caret that hides its character is in play anywhere. */
	usesBlock() {
		return this.shapesInPlay().some((shape) => specOf(shape).covers === true);
	}

	/**
	 * Whether the size slider governs anything on the screen. Asked of
	 * `specOf` rather than `specFor`, so an unfinished custom outline still
	 * has its size to set — the slider has to be there before the polygon is
	 * finished, not after.
	 */
	usesSized() {
		return this.shapesInPlay().some((shape) => {
			const box = specOf(shape).box;
			return box === 'line' || box === 'below';
		});
	}

	/** Whether any caret on the screen is still a whole rectangle, which is
	 *  the only kind a corner radius can reach: a clip cuts the corners off
	 *  before the rounding could be seen. */
	usesUnclipped() {
		return this.shapesInPlay().some((shape) =>
			/* A stroked caret has no box to round either: its corners are the
			 * round caps of its own path, and the box behind it paints
			 * nothing at all. */
			!this.clipFor(shape) && !specOf(shape).stroke);
	}

	/** Whether his own outline is in play, and so worth asking him for. */
	usesCustom() {
		return this.shapesInPlay().indexOf('custom') >= 0;
	}

	/* ------------------------------------------------------- the stylesheet */

	/**
	 * The whole module, as CSS, for one theme's settings.
	 *
	 * It takes no theme, because a rules object only exists where the module
	 * is live: the host has already answered whether this theme is augmented
	 * and whether the caret is one of the things augmented in it. That keeps
	 * this a function of its settings alone, which is what lets the suite ask
	 * it anything without standing up an Obsidian.
	 */
	buildCss() {
		const out = [];
		const colour = this.colourValue();
		const drawn = this.drawing();

		/*
		 * One rule for `body`, never two. The colour and the shape are
		 * different questions but they land on the same element, and a second
		 * `body { ... }` is how a generator starts overriding itself.
		 */
		const bodyDecls = [];
		if (colour) bodyDecls.push('--caret-color: ' + colour);
		if (!drawn && this.settings.everywhere) {
			bodyDecls.push('caret-shape: ' + nativeShapeOf(this.settings.shape));
			if (!this.settings.blink) bodyDecls.push('caret-animation: manual');
		}
		if (bodyDecls.length) out.push(cssRule('body', bodyDecls));

		if (drawn) out.push.apply(out, this.drawnRules());
		else out.push.apply(out, this.nativeRules());

		/* Last, and marked, so it can be read — and undone — as one block. */
		const typing = drawn ? this.typingRules() : [];
		if (typing.length) out.push('/* Caret — typing animations. */\n' + typing.join('\n\n'));

		return out.join('\n\n');
	}

	/** Whether a direction has an animation to play. */
	typingAnimationFor(kind) {
		const spec = TYPING_KINDS.find((k) => k.id === kind);
		if (!spec) return null;
		const anim = animationOf(this.settings[spec.anim]);
		return anim.frames ? anim : null;
	}

	/**
	 * One animation per direction, under two names each, played on the cursor
	 * while the layer's attribute names it. The browser's caret cannot be
	 * animated at all, which is why this exists only for the drawn one.
	 */
	typingRules() {
		const out = [];
		for (const kind of TYPING_KINDS) {
			const anim = this.typingAnimationFor(kind.id);
			if (!anim) continue;
			const frames = anim.frames(this.settings).map((f) => '\t' + f).join('\n');
			for (const half of ['a', 'b']) {
				const name = typingAnimationName(kind.id, half);
				out.push('@keyframes ' + name + ' {\n' + frames + '\n}');
				out.push(cssRule('.' + LAYER_CLASS + '[' + TYPED_ATTR + '="' + kind.id + '-' +
					half + '"] > .' + CURSOR_CLASS, [
					'animation-name: ' + name,
					'animation-duration: ' + this.settings[kind.time] + 'ms',
					'animation-timing-function: ease-out',
					'animation-iteration-count: 1',
				]));
			}
		}
		return out;
	}

	/**
	 * The browser's own caret, restyled. `caret-shape` and `caret-animation`
	 * are the whole of it — both are real in Chrome 150 and were checked by
	 * rendering them, not by asking `CSS.supports`.
	 */
	nativeRules() {
		const out = [];

		/*
		 * Every shape is asked of `nativeShapeOf` rather than written out,
		 * because a stylised shape has no native spelling and putting its name
		 * into `caret-shape` would be an invalid declaration — which the
		 * browser drops in silence, leaving the caret looking like nothing was
		 * ever set.
		 */
		const base = nativeShapeOf(this.settings.shape);

		const decls = ['caret-shape: ' + base];
		if (!this.settings.blink) decls.push('caret-animation: manual');
		out.push(cssRule(EDITOR, decls));

		/*
		 * A context is written only where it differs from the shape the caret
		 * already has. A rule restating the base shape would change nothing
		 * and would still be one more place for the two to fall out of step —
		 * and after the mapping above, two stylised shapes both standing in as
		 * a bar really are the same shape.
		 */
		for (const context of CONTEXTS) {
			const choice = this.settings.contexts[context.id];
			if (!choice || choice === SAME) continue;
			const shape = nativeShapeOf(choice);
			if (shape === base) continue;
			const selector = context.classes
				.map((cls) => EDITOR_LINE + '.' + cls)
				.join(',\n');
			out.push(cssRule(selector, ['caret-shape: ' + shape]));
		}

		return out;
	}

	/**
	 * A caret of our own. Two things have to happen: the browser's caret is
	 * taken out of the editor, and the layer's children are painted.
	 *
	 * The native caret is hidden with `!important` because Obsidian's own
	 * `.cm-content { caret-color: var(--caret-color) }` is the rule being
	 * argued with, and it is hidden on the LINE as well as on the content —
	 * which is what CodeMirror's own `drawSelection` does, for the reason that
	 * a line can carry a colour of its own.
	 */
	drawnRules() {
		const s = this.settings;
		const out = [];

		out.push(cssRule(EDITOR + ',\n' + EDITOR_LINE, ['caret-color: transparent !important']));

		/*
		 * Where the caret's paint goes. Without the stretch it is the cursor
		 * itself; with it, a `::before` that can be taller than the cursor
		 * while the cursor keeps the box the glide animates. Everything that
		 * is about the INK — its colour, its corners, its outline — follows
		 * this one suffix, so the two arrangements cannot disagree about which
		 * element is painted.
		 */
		const stretch = this.extending();
		const scaled = !!s.speedStretch && !stretch;
		const ink = stretch ? '::before' : '';
		const paint = ['background-color: var(--caret-color)'];
		/* A radius is only written where some caret on the screen is still a
		 * whole rectangle. A clip-path cuts the corners off before a rounding
		 * could be seen, so on a stylised shape this would be a declaration
		 * that applies and does nothing. */
		if (s.radius && this.usesUnclipped()) {
			paint.push('border-radius: ' + s.radius + 'px');
		}

		const cursor = stretch
			? ['display: none', 'pointer-events: none']
			: ['display: none', paint[0], 'pointer-events: none'].concat(paint.slice(1));

		/*
		 * `drop-shadow` rather than `box-shadow`, and the reason is the
		 * shapes: a box-shadow is drawn around the BORDER BOX, so a wedge
		 * would sit inside a rectangular halo announcing the box it was cut
		 * out of. A filter follows the alpha of what was actually painted, so
		 * it haloes the outline itself — and for a plain bar the two are the
		 * same picture.
		 */
		if (s.glow) {
			cursor.push('filter: drop-shadow(0 0 ' + s.glow + 'px var(--caret-color))');
		}

		/*
		 * `!important`, and the reason is measured rather than defensive.
		 *
		 * The Ukiyo theme carries
		 *
		 *     .workspace-ribbon.side-dock-ribbon.mod-left *,
		 *     .workspace-tabs *,
		 *     .workspace-tabs.mod-top.mod-top-left-space *,
		 *     .workspace-tabs.mod-top.mod-top-right-space *
		 *       { transition: background-color var(--hover-animation-duration) }
		 *
		 * which is about hover backgrounds on tabs and catches the caret only
		 * because it is a descendant. A `transition` SHORTHAND resets every
		 * transition longhand, so it does not merely add to ours — it replaces
		 * them, and the glide stops existing. And it wins: a selector LIST
		 * takes the specificity of the most specific member that matches, so
		 * three classes beat our one even though this sheet is last in the
		 * document.
		 *
		 * Measured on his caret: `transition-property` computed to
		 * `background-color`, not to ours. Every other declaration this plugin
		 * makes survives the same theme untouched — the radius, the glow, the
		 * blink, the blend — so this is one wildcard to escape rather than a
		 * cascade to fight, which is exactly what `!important` is for. It also
		 * makes the fix independent of document order, which is not ours to
		 * control: Obsidian re-injects a theme's stylesheet on `css-change`.
		 *
		 * The rule this plugin already lives by is that `!important` names a
		 * declaration that is not negotiable. There are exactly two: this one,
		 * and hiding the native caret. The suite asserts that there are no
		 * others.
		 */
		/* One transition, never two: a second `transition` in another rule
		 * would replace this one outright, the Ukiyo lesson from our side. */
		const moves = [];
		if (s.smooth && s.smoothDuration > 0) {
			const t = s.smoothDuration + 'ms ' + s.smoothEasing;
			moves.push('left ' + t, 'top ' + t, 'width ' + t, 'height ' + t);
		}
		/* Scaling is the cursor's own business: the whole drawing, about its
		 * centre. No transition for it — the clock is what smooths the number. */
		if (scaled) cursor.push('scale: 1 var(' + STRETCH_VAR + ', 1)');
		if (moves.length) cursor.push('transition: ' + moves.join(', ') + ' !important');
		out.push(cssRule('.' + CURSOR_CLASS, cursor));

		/*
		 * The ink reaches `--grow` past each end of the cursor — the same
		 * amount above and below, which is where `scale` put it, and a whole
		 * number of device pixels, which is what keeps its ends sharp. The
		 * growth is written on each cursor, since it is a share of that
		 * caret's own height; a caret with none is its own size. `top` and
		 * `height` rather than `top` and `bottom`, the same two properties the
		 * svg is placed with, because an svg is a replaced element and would
		 * ignore a `bottom`.
		 */
		const g = 'var(' + GROW_VAR + ', 0px)';
		const tallInk = [
			'position: absolute',
			'left: 0',
			'width: 100%',
			'top: calc(-1 * ' + g + ')',
			'height: calc(100% + 2 * ' + g + ')',
		];
		if (stretch) {
			out.push(cssRule('.' + CURSOR_CLASS + ink, ['content: ""'].concat(tallInk, paint)));
		}

		out.push(cssRule(FOCUSED_CURSOR, ['display: block']));

		/*
		 * One rule per stylised shape in play, and none for a shape nobody is
		 * using. The outline is in PERCENTAGES on purpose: the glide animates
		 * the box, and a percentage is resolved against the box every frame,
		 * so the shape travels with it for free. Written in pixels it would
		 * hold still while its box moved out from under it.
		 */
		for (const shape of this.shapesInPlay()) {
			let clip = this.clipFor(shape);
			if (!clip) continue;
			/* His own outline is his: nothing says which of its points are
			 * ends, so it is left to grow with the ink as a taller line would. */
			const spec = specOf(shape);
			if (stretch && stretchesWith(spec) && !spec.custom) clip = anchorClip(clip);
			out.push(cssRule('.' + CURSOR_CLASS + '.is-' + shape + ink, ['clip-path: ' + clip]));
		}

		/*
		 * A stroked caret is a path inside the box rather than the box itself,
		 * so the box must stop painting — otherwise the ink is a rectangle
		 * with the shape drawn on top of it. One rule for all of them, since
		 * they are all saying the same thing.
		 */
		const stroked = this.shapesInPlay().filter((shape) => specOf(shape).stroke);
		if (stroked.length) {
			out.push(cssRule(
				stroked.map((shape) => '.' + CURSOR_CLASS + '.is-' + shape + ink).join(',\n'),
				['background-color: transparent']));
			out.push(cssRule('.' + CURSOR_CLASS + ' > svg', stretch
				? ['display: block'].concat(tallInk)
				: ['display: block', 'width: 100%', 'height: 100%']));
		}

		/*
		 * A block caret painted opaquely would hide the character it is
		 * standing on. `difference` against the backdrop is what a terminal
		 * does — the block takes the caret colour and the glyph comes back as
		 * its inverse — and it has to sit on the LAYER rather than on the
		 * cursor: the layer carries a z-index, which makes it a stacking
		 * context, and a blend inside one cannot reach the text outside it.
		 */
		if (s.invert && this.usesBlock()) {
			out.push(cssRule('.' + LAYER_CLASS, ['mix-blend-mode: difference']));
		}

		if (s.blink) {
			out.push(keyframes(BLINK_A));
			out.push(keyframes(BLINK_B));
			out.push(cssRule(FOCUSED_LAYER, [
				'animation-name: ' + BLINK_A,
				'animation-duration: ' + s.blinkRate + 'ms',
				'animation-timing-function: steps(1)',
				'animation-iteration-count: infinite',
			]));
		}

		return out;
	}
	/**
	 * Every caret in a view, as markers.
	 *
	 * Only empty ranges are drawn. A range that is a SELECTION already has
	 * Obsidian's own highlight behind it, and adding a caret at its head would
	 * be this plugin answering a question it was not asked.
	 */
	markers(view, stretch) {
		if (!this.drawing()) return [];
		/* The height the stretch is showing, which only a stroked caret needs
		 * here: a painted one is stretched by the stylesheet alone. */
		const shown = this.extending() && stretch > 0 ? stretch : 1;

		const out = [];
		const base = baseOf(view);
		const doc = view.state.doc;

		for (const range of view.state.selection.ranges) {
			if (!range.empty) continue;

			const head = range.head;
			let coords = null;
			try {
				coords = view.coordsAtPos(head, range.assoc || 1);
			} catch (e) {
				coords = null;
			}
			if (!coords) continue;

			const shape = this.shapeAt(view, head);
			const spec = this.specFor(shape);
			const lineHeight = coords.bottom - coords.top;

			/* The character's width is asked of the layout, which costs a
			 * measurement — so it is asked only by the two shapes that are
			 * sized by the character they stand on. */
			const needsGlyph = spec.box === 'glyph' || spec.box === 'underscore';

			/* A shape sized by its character stands on THAT character, asked
			 * of the layout directly: `coordsAtPos(head, 1)` is the start of
			 * whatever comes after the position, which is a widget when one
			 * stands there. The eraser's ghost does (v1.30.4, his report of a
			 * black square in front of the eraser line): the block covered the
			 * ghost as well as the letter after it, and its difference blend
			 * over the ghost's light erase box painted black. A character's own
			 * box is never a widget's. */
			const clear = needsGlyph && this.settings.clearGhosts !== false;
			let own = clear ? this.charBoxAt(view, head, coords, doc) : null;
			/* With no character to stand on — the end of a line, which is
			 * where backspacing mostly happens — the block is drawn where the
			 * next character WOULD be: past any ghost standing at the caret. */
			if (clear && !own) {
				const past = ghostsEndAt(view, coords);
				if (past !== coords.left) {
					own = {
						left: past,
						width: this.charWidthAt(view, head, Object.assign({}, coords, { left: past }), doc),
					};
				}
			}

			/* Where the caret goes, and then where it can actually be drawn —
			 * a box between two device pixels is ink spread over both, which
			 * is read as the caret being wider in some places than others. */
			const geom = snapToDevicePixels(geometryFor(spec, {
				left: (own ? own.left : coords.left) - base.left,
				top: coords.top - base.top,
				lineHeight: lineHeight,
				glyph: needsGlyph ? (own ? own.width : this.charWidthAt(view, head, coords, doc)) : 0,
				thickness: this.settings.thickness,
				size: this.settings.shapeSize,
				drop: this.settings.drop,
			}), base, view);

			/* A stroked shape's path is built from the box it is going into —
			 * the SNAPPED box, so the upright lands on the device pixel grid
			 * exactly as a bar does. */
			/* How far its ink reaches past each end. A shape whose box does
			 * not follow the line height does not follow the stretch either:
			 * a taller line leaves it alone, so this does. */
			const grow = this.extending() && stretchesWith(spec)
				? growFor(geom.height, shown) : null;

			let stroke = null;
			if (spec.stroke) {
				/* Drawn at the height it is SHOWN at — the ink's, which is
				 * the box plus the growth at each end — so the caps keep
				 * their pixels and only the upright between them is longer. */
				const tall = geom.height + 2 * (grow || 0);
				stroke = {
					d: strokePath(spec, geom.width, tall, this.settings.thickness),
					width: this.settings.thickness,
					spec: spec, w: geom.width, tall: tall,
				};
			}

			/* The class is the shape he CHOSE, not the one being drawn in its
			 * place: an unfinished custom outline draws as a bar, and when he
			 * finishes it the same element is cut to shape rather than being
			 * replaced by a different one. */
			out.push(new CaretMarker(CURSOR_CLASS + ' is-' + shape,
				geom.left, geom.top, geom.width, geom.height, stroke, grow));
		}

		return out;
	}

	/**
	 * How wide the character under the caret is.
	 *
	 * Asked of the layout rather than computed: the position just after the
	 * caret is measured, and its distance is the character's width. At the end
	 * of a line that position is on the NEXT line, which the tops disagreeing
	 * is how we know — and then there is no character to cover, so the
	 * editor's own average width is the honest answer.
	 */
	charBoxAt(view, head, coords, doc) {
		if (head >= doc.length || typeof view.coordsForChar !== 'function') return null;
		let rect = null;
		try {
			rect = view.coordsForChar(head);
		} catch (e) {
			rect = null;
		}
		/* A line break has no box of its own, and a character on the next
		 * visual line is not the one the caret is standing in front of. Rows
		 * are compared by OVERLAP, not by their tops: a character's box is its
		 * glyph's, which starts some pixels below the line box `coordsAtPos`
		 * answers with (6.4px in his editor), so equal tops never happen. */
		if (!rect || !(rect.right > rect.left)) return null;
		if (!(rect.top < coords.bottom && rect.bottom > coords.top)) return null;
		return { left: rect.left, width: rect.right - rect.left };
	}

	charWidthAt(view, head, coords, doc) {
		const fallback = view.defaultCharacterWidth || this.settings.thickness * 4;
		if (head >= doc.length) return fallback;
		let next = null;
		try {
			next = view.coordsAtPos(head + 1, -1);
		} catch (e) {
			next = null;
		}
		if (!next) return fallback;
		if (Math.abs(next.top - coords.top) > 1) return fallback;
		const width = next.left - coords.left;
		return width > 0 ? width : fallback;
	}

	/** The shape to draw at a position, from the line it is standing on. */
	shapeAt(view, pos) {
		const classes = this.lineClassesAt(view, pos);
		if (classes) {
			for (const context of CONTEXTS) {
				const choice = this.settings.contexts[context.id];
				if (choice && choice !== SAME && classes.indexOf(context.match) >= 0) {
					return choice;
				}
			}
		}
		return this.settings.shape;
	}

	/**
	 * The class list of the line a position is on, asked of the DOM.
	 *
	 * The editor already says what kind of line this is — `HyperMD-codeblock`,
	 * `HyperMD-header-2` — so reading it is cheaper and truer than walking the
	 * syntax tree for an answer the renderer has already written down.
	 */
	lineClassesAt(view, pos) {
		try {
			const at = view.domAtPos(pos);
			let node = at && at.node;
			if (node && node.nodeType === 3) node = node.parentElement;
			const line = node && node.closest ? node.closest('.cm-line') : null;
			return line ? line.className : '';
		} catch (e) {
			return '';
		}
	}
}

/* ========================================================== option groups ==
 *
 * A titled group of controls that folds (v1.39.0, his ask: better use of
 * embedded menus, related options grouped). Every module's tab is drawn as a
 * run of these, and both surfaces get them for free because both call the
 * module's own `draw`.
 *
 *   id       where its open/closed state is remembered — on the host, shared
 *            by every theme, because it is where the furniture is and not
 *            anything about a theme
 *   open     how it starts the first time
 *   toggle   { value, onChange }: a switch in the header. Off, the group is
 *            its header alone, since everything inside would be a control
 *            changing nothing
 *   body     false for a header with nothing under it (a note)
 *   sub      a group inside a group, drawn a step smaller
 *
 * Returns the element to draw the group's rows into, or null when there is
 * nothing to draw. Folding hides rather than removes, so opening a group
 * needs no redraw and costs no slider its place under the pointer.
 *
 * Drawn into an element with no `createDiv` (the suites' flat stand-ins), the
 * header is drawn and the rows go straight after it in the same container,
 * which is the order a reader of the tab meets them in.
 */
function optionGroup(api, parent, o) {
	const host = api && api.host;
	const flat = !parent || typeof parent.createDiv !== 'function';
	const switchedOff = !!o.toggle && !o.toggle.value;
	const hasBody = o.body !== false && !switchedOff;

	const wrap = flat ? parent : parent.createDiv('at-group' + (o.sub ? ' is-sub' : ''));
	const head = new Setting(wrap).setName(o.name).setHeading();
	if (o.desc) head.setDesc(o.desc);
	if (typeof head.setClass === 'function') head.setClass('at-group-head');
	if (o.toggle) {
		head.addToggle((t) => t
			.setValue(!!o.toggle.value)
			.onChange(async (v) => {
				/* Switching a group on is asking to see it. */
				if (v && host && typeof host.setSectionOpen === 'function') {
					await host.setSectionOpen(o.id, true);
				}
				await o.toggle.onChange(v);
			}));
	}
	if (!hasBody) return null;
	if (flat) return parent;

	const open = host && typeof host.isSectionOpen === 'function'
		? host.isSectionOpen(o.id, !!o.open) : true;
	wrap.addClass('is-foldable');
	wrap.toggleClass('is-collapsed', !open);
	if (head.nameEl) {
		const chevron = createSpan({ cls: 'at-group-chevron' });
		setIcon(chevron, 'chevron-down');
		head.nameEl.prepend(chevron);
	}
	if (head.settingEl) {
		head.settingEl.addEventListener('click', (e) => {
			if (head.controlEl && head.controlEl.contains(e.target)) return;
			const collapse = !wrap.hasClass('is-collapsed');
			wrap.toggleClass('is-collapsed', collapse);
			if (host && typeof host.setSectionOpen === 'function') host.setSectionOpen(o.id, !collapse);
		});
	}
	return wrap.createDiv('at-group-body');
}

/** Derived from the shape table rather than written out beside it, so a shape
 *  can never be added with a label here that says something else. */
const SHAPE_LABELS = {};
for (const spec of SHAPE_SPECS) SHAPE_LABELS[spec.id] = spec.label;

const EASING_LABELS = {
	'ease-out': 'Ease out',
	linear: 'Linear',
	'ease-in-out': 'Ease in and out',
	'cubic-bezier(0.2, 0, 0, 1)': 'Sharp',
};

/* ---------------------------------------------------------- the controls --
 *
 * The settings tab, drawing into whatever element the host hands it. Two
 * things it no longer draws: the master switch (the module's own toggle is
 * that switch now) and the list of themes (the host owns it, and a list of
 * themes inside one theme's settings would be a second answer to a question
 * already asked one level up).
 *
 * `this.plugin` is a CaretRules over the record being edited, which is why
 * every `this.plugin.usesBlock()` in here still reads as it did: what the tab
 * was asking the plugin was never about the plugin, it was about the settings.
 */
class CaretControls {
	constructor(api) {
		this.api = api;
		this.plugin = new CaretRules(api.settings);
	}

	/** Save, then draw the tab again — a control that has appeared or gone
	 *  away is part of the answer, not a side effect of it. */
	async commit(redraw) {
		await this.api.save();
		if (redraw) this.api.redraw();
	}

	display() {
		const root = this.api.el;
		const s = this.api.settings;
		const drawn = s.engine === 'drawn';
		const group = (o) => optionGroup(this.api, root, o);

		/* What the caret is: which one, its shape and its colour. The first
		 * group, so it is the one open the first time. */
		let containerEl = group({ id: 'caret.main', name: 'Caret', open: true });

		new Setting(containerEl)
			.setName('Which caret')
			.setDesc(cmView
				? 'The browser’s own caret can take a shape, a colour and a blink, ' +
					'everywhere a caret appears in the app. A caret drawn by the plugin ' +
					'can also glide, glow, and be as thick as you like — but only in ' +
					'the note editor, since that is the only place it is drawn.'
				: 'CodeMirror is not reachable from here, so only the browser’s own ' +
					'caret can be styled.')
			.addDropdown((d) => {
				d.addOption('native', 'The browser’s own');
				d.addOption('drawn', 'Drawn by the plugin');
				d.setValue(s.engine);
				d.onChange(async (value) => {
					s.engine = oneOf(value, ENGINES, DEFAULT_ENGINE);
					await this.commit(true);
				});
			});

		/* The browser knows three shapes and has no way to be taught a fourth,
		 * so the stylised ones are offered only where they can be drawn —
		 * a dropdown that lists a shape and then ignores it is worse than one
		 * that does not offer it. */
		const choices = drawn ? SHAPES : NATIVE_SHAPES;
		const kept = !drawn && !specOf(s.shape).native ? specOf(s.shape).label : null;

		new Setting(containerEl)
			.setName('Shape')
			.setDesc(drawn
				? 'A bar between two characters, a block over the next one, a line ' +
					'under it — or one of the shapes the plugin cuts out of the caret ' +
					'it draws.'
				: 'A bar between two characters, a block over the next one, or a line ' +
					'under it. The browser knows only these three, so the stylised ' +
					'shapes need the caret drawn by the plugin.' +
					(kept ? ' Your ' + kept + ' is kept for when you switch back.' : ''))
			.addDropdown((d) => {
				for (const shape of choices) d.addOption(shape, SHAPE_LABELS[shape]);
				/* Under the browser's caret this shows what is really on the
				 * screen — the bar a stylised shape stands in as — and the
				 * description says what is being kept, so the stored choice is
				 * neither lost nor pretended to be in force. */
				d.setValue(drawn ? s.shape : nativeShapeOf(s.shape));
				d.onChange(async (value) => {
					s.shape = oneOf(value, choices, DEFAULT_SHAPE);
					await this.commit(true);
				});
			});

		if (drawn && this.plugin.usesSized()) {
			new Setting(containerEl)
				.setName('Shape size')
				.setDesc('How big a stylised caret is. Every shape keeps its own ' +
					'proportion of this, so one slider sizes whichever of them you ' +
					'are using without flattening them all to the same thing.')
				.addSlider((sl) => sl
					.setLimits(MIN_SHAPE_SIZE, MAX_SHAPE_SIZE, 1)
					.setValue(s.shapeSize)
					.setDynamicTooltip()
					.onChange(async (value) => {
						s.shapeSize = value;
						await this.commit(false);
					}));
		}

		if (drawn && this.plugin.usesCustom()) this.customShapeSetting(containerEl, s);

		/* The custom colour sits on the colour's own row: it is the second
		 * half of the one answer, not a question of its own. */
		const colour = new Setting(containerEl)
			.setName('Colour')
			.setDesc('The theme’s own colour, the accent, or one of your choosing. ' +
				'This reaches every caret in the app, because Obsidian routes them all ' +
				'through one variable.');
		if (s.colour === 'custom') {
			colour.addColorPicker((c) => c
				.setValue(s.customColour)
				.onChange(async (value) => {
					s.customColour = value;
					await this.commit(false);
				}));
		}
		colour.addDropdown((d) => {
			d.addOption('theme', 'The theme’s');
			d.addOption('accent', 'Accent');
			d.addOption('custom', 'Custom…');
			d.setValue(s.colour);
			d.onChange(async (value) => {
				s.colour = oneOf(value, COLOURS, DEFAULT_COLOUR);
				await this.commit(true);
			});
		});

		if (!drawn) {
			new Setting(containerEl)
				.setName('Shape the caret in other text fields too')
				.setDesc('Search boxes, property fields and dialogs, as well as notes.')
				.addToggle((t) => t
					.setValue(s.everywhere)
					.onChange(async (value) => {
						s.everywhere = value;
						await this.commit(false);
					}));
		}

		this.lookSection(root, s);

		/* Blink: the switch is the header, the rate is all there is inside,
		 * and only the drawn caret has a rate to set. */
		containerEl = group({
			id: 'caret.blink', name: 'Blink',
			desc: drawn
				? 'How long one on-and-off takes.'
				: 'The browser decides how fast its own caret blinks; only whether it ' +
					'blinks at all can be set here.',
			body: drawn,
			toggle: { value: s.blink, onChange: async (value) => {
				s.blink = value;
				await this.commit(true);
			} },
		});
		if (containerEl) {
			new Setting(containerEl)
				.setName('Blink rate')
				.setDesc('Milliseconds for one on-and-off.')
				.addSlider((sl) => sl
					.setLimits(MIN_BLINK, MAX_BLINK, 100)
					.setValue(s.blinkRate)
					.setDynamicTooltip()
					.onChange(async (value) => {
						s.blinkRate = value;
						await this.commit(false);
					}));
		}

		this.glideSection(root, s);
		this.animationSection(root, s);
		this.stretchSettings(root, s);
		this.contextSection(root, s);
	}

	/**
	 * What the caret does as characters are added and deleted.
	 *
	 * The heading is drawn under both engines and the controls only under the
	 * drawn one: the browser's caret cannot be animated, and a section that
	 * vanished would leave him no way to learn the feature exists.
	 */
	animationSection(root, s) {
		const drawn = s.engine === 'drawn';
		const containerEl = optionGroup(this.api, root, {
			id: 'caret.animation', name: 'Typing animation', body: drawn,
			desc: drawn
				? 'What the caret does the moment a character is added or ' +
					'deleted. It plays on top of the glide, so the caret still travels.'
				: 'The caret can react as you type and delete, but only ' +
					'the caret drawn by the plugin — the browser’s own cannot be animated.',
		});
		if (!containerEl) return;

		for (const kind of TYPING_KINDS) {
			const inner = optionGroup(this.api, containerEl,
				{ id: 'caret.animation.' + kind.id, name: kind.label, sub: true, open: true });
			new Setting(inner)
				.setName('Animation')
				.addDropdown((d) => {
					for (const id of ANIMATIONS) d.addOption(id, ANIMATION_LABELS[id]);
					d.setValue(s[kind.anim]);
					d.onChange(async (value) => {
						s[kind.anim] = oneOf(value, ANIMATIONS, CARET_DEFAULTS[kind.anim]);
						await this.commit(true);
					});
				});

			if (s[kind.anim] === 'none') continue;
			new Setting(inner)
				.setName('Duration')
				.setDesc('Milliseconds.')
				.addSlider((sl) => sl
					.setLimits(TYPING_DURATION.min, TYPING_DURATION.max, TYPING_DURATION.step)
					.setValue(s[kind.time])
					.setDynamicTooltip()
					.onChange(async (value) => {
						s[kind.time] = value;
						await this.commit(false);
					}));

			new Setting(inner)
				.setName(kind.stillLabel)
				.setDesc(kind.stillDesc)
				.addToggle((t) => t
					.setValue(s[kind.still])
					.onChange(async (value) => {
						s[kind.still] = value;
						await this.commit(false);
					}));
		}
	}

	/** The caret growing taller with his typing speed. */
	stretchSettings(root, s) {
		if (s.engine !== 'drawn') {
			optionGroup(this.api, root, {
				id: 'caret.stretch', name: 'Stretch with typing speed', body: false,
				desc: 'The caret can grow taller as you type faster, but only the caret ' +
					'drawn by the plugin.',
			});
			return;
		}
		const containerEl = optionGroup(this.api, root, {
			id: 'caret.stretch', name: 'Stretch with typing speed',
			desc: 'The faster you type, the taller the caret, from your average ' +
				'characters per second. It settles back as you slow down.',
			toggle: { value: s.speedStretch, onChange: async (value) => {
				s.speedStretch = value;
				await this.commit(true);
			} },
		});
		if (!containerEl) return;

		let inner = optionGroup(this.api, containerEl,
			{ id: 'caret.stretch.height', name: 'Height', sub: true, open: true });

		new Setting(inner)
			.setName('How it stretches')
			.setDesc(s.stretchMode === 'scale'
				? 'The whole caret is scaled, its ends and curves with it.'
				: 'The middle grows, above and below; the ends keep their shape, ' +
					'as they do on a taller line.')
			.addDropdown((d) => {
				for (const mode of STRETCH_MODES) d.addOption(mode.id, mode.label);
				d.setValue(s.stretchMode);
				d.onChange(async (value) => {
					s.stretchMode = STRETCH_MODES.some((m) => m.id === value)
						? value : DEFAULT_STRETCH_MODE;
					await this.commit(true);
				});
			});

		new Setting(inner)
			.setName('Tallest stretch')
			.setDesc('How tall the caret gets at full speed, as a percentage of its ' +
				'own height.')
			.addSlider((sl) => sl
				.setLimits(STRETCH_MAX.min, STRETCH_MAX.max, STRETCH_MAX.step)
				.setValue(s.stretchMax)
				.setDynamicTooltip()
				.onChange(async (value) => {
					s.stretchMax = value;
					await this.commit(false);
				}));

		new Setting(inner)
			.setName('Full speed')
			.setDesc('Characters per second that reach the tallest stretch. ' +
				'Slower typing stretches it in proportion.')
			.addSlider((sl) => sl
				.setLimits(STRETCH_FULL_AT.min, STRETCH_FULL_AT.max, STRETCH_FULL_AT.step)
				.setValue(s.stretchFullAt)
				.setDynamicTooltip()
				.onChange(async (value) => {
					s.stretchFullAt = value;
					await this.commit(false);
				}));

		new Setting(inner)
			.setName('How rounded the average is')
			.setDesc('Seconds of typing the average looks back over. Low follows ' +
				'every burst; high moves slowly and holds its height longer.')
			.addSlider((sl) => sl
				.setLimits(STRETCH_ROUNDING.min, STRETCH_ROUNDING.max, STRETCH_ROUNDING.step)
				.setValue(s.stretchRounding)
				.setDynamicTooltip()
				.onChange(async (value) => {
					s.stretchRounding = value;
					await this.commit(false);
				}));

		inner = optionGroup(this.api, containerEl,
			{ id: 'caret.stretch.timing', name: 'Timing', sub: true, open: true });

		new Setting(inner)
			.setName('How quickly it grows')
			.setDesc('Milliseconds for the caret to rise most of the way to its new height ' +
				'when you speed up. 0 is instant.')
			.addSlider((sl) => sl
				.setLimits(STRETCH_EASE_TIME.min, STRETCH_EASE_TIME.max, STRETCH_EASE_TIME.step)
				.setValue(s.stretchGrow)
				.setDynamicTooltip()
				.onChange(async (value) => {
					s.stretchGrow = value;
					await this.commit(false);
				}));

		new Setting(inner)
			.setName('How quickly it shrinks back')
			.setDesc('Milliseconds for the caret to settle most of the way back down ' +
				'when you slow down. 0 is instant.')
			.addSlider((sl) => sl
				.setLimits(STRETCH_EASE_TIME.min, STRETCH_EASE_TIME.max, STRETCH_EASE_TIME.step)
				.setValue(s.stretchShrink)
				.setDynamicTooltip()
				.onChange(async (value) => {
					s.stretchShrink = value;
					await this.commit(false);
				}));
	}

	/**
	 * His own outline.
	 *
	 * Saved as typed and reported on live, because a polygon is written a
	 * coordinate at a time and half of one is not a mistake — it is a polygon
	 * he has not finished. Nothing that fails the check ever reaches the
	 * stylesheet, so the caret simply stays a bar until it is understood, and
	 * the line under the box says which of those two is happening.
	 */
	customShapeSetting(containerEl, s) {
		const setting = new Setting(containerEl)
			.setName('The custom shape')
			.setDesc('A CSS clip-path over the caret’s own box — polygon, circle, ' +
				'ellipse or inset. Percentages are measured against that box, 0% ' +
				'being its top left and 100% its bottom right, and writing them that ' +
				'way is what lets the shape travel with the glide.');

		const status = setting.descEl.createDiv({ cls: 'caret-style-clip-status' });
		const say = () => {
			if (sanitiseClip(s.customClip)) {
				status.setText('Understood — the caret is cut to this outline.');
			} else if (s.customClip.trim()) {
				status.setText('Not understood yet, so the caret is being drawn as a ' +
					'bar. It has to be one of those four functions, with its brackets ' +
					'closed and nothing else beside it.');
			} else {
				status.setText('');
			}
		};
		say();

		setting.addTextArea((t) => t
			.setPlaceholder('polygon(50% 0%, 100% 100%, 0% 100%)')
			.setValue(s.customClip)
			.onChange(async (value) => {
				s.customClip = value;
				say();
				/* Never a redraw: rebuilding the tab would take the box he is
				 * typing in out from under him. */
				await this.commit(false);
			}));
	}

	/** Everything about how the drawn caret looks, which only exists because
	 *  the caret is an element. */
	lookSection(root, s) {
		const drawn = s.engine === 'drawn';
		const containerEl = optionGroup(this.api, root, {
			id: 'caret.look', name: 'Look', body: drawn,
			desc: drawn ? '' : 'Thickness, rounding, glow and the rest need the caret drawn ' +
				'by the plugin.',
		});
		if (!containerEl) return;

		new Setting(containerEl)
			.setName('Thickness')
			.setDesc('How wide a bar is, how deep an underscore, and how thick the ' +
				'upright of a shape that has one — all three are the same claim ' +
				'about a bar. A block takes the width of the character it is ' +
				'standing on, and a stylised shape its size.')
			.addSlider((sl) => sl
				.setLimits(MIN_THICKNESS, MAX_THICKNESS, 1)
				.setValue(s.thickness)
				.setDynamicTooltip()
				.onChange(async (value) => {
					s.thickness = value;
					await this.commit(false);
				}));

		new Setting(containerEl)
			.setName('Corner rounding')
			.addSlider((sl) => sl
				.setLimits(MIN_RADIUS, MAX_RADIUS, 1)
				.setValue(s.radius)
				.setDynamicTooltip()
				.onChange(async (value) => {
					s.radius = value;
					await this.commit(false);
				}));

		new Setting(containerEl)
			.setName('Glow')
			.setDesc('A halo in the caret’s own colour. Zero is none.')
			.addSlider((sl) => sl
				.setLimits(MIN_GLOW, MAX_GLOW, 1)
				.setValue(s.glow)
				.setDynamicTooltip()
				.onChange(async (value) => {
					s.glow = value;
					await this.commit(false);
				}));

		new Setting(containerEl)
			.setName('Sit lower')
			.setDesc('Moves the caret down, in pixels, without changing its size. ' +
				'Far enough down, it reaches the next line’s text.')
			.addSlider((sl) => sl
				.setLimits(MIN_DROP, MAX_DROP, 1)
				.setValue(s.drop)
				.setDynamicTooltip()
				.onChange(async (value) => {
					s.drop = value;
					await this.commit(false);
				}));

		if (!this.plugin.usesBlock()) return;
		const block = optionGroup(this.api, containerEl,
			{ id: 'caret.look.block', name: 'Block caret', sub: true, open: true });

		new Setting(block)
			.setName('A block caret inverts the character under it')
			.setDesc('Rather than painting over it. This is what a terminal does.')
			.addToggle((t) => t
				.setValue(s.invert)
				.onChange(async (value) => {
					s.invert = value;
					await this.commit(false);
				}));

		new Setting(block)
			.setName('Stand clear of a letter being erased')
			.setDesc('After a deletion the block waits beside the erased letter until its animation ends. ' +
				'Off, it moves back at once and sits on the letter, which its inversion turns into a black square.')
			.addToggle((t) => t
				.setValue(s.clearGhosts)
				.onChange(async (value) => {
					s.clearGhosts = value;
					await this.commit(false);
				}));
	}

	/** The caret travelling to where it is going, drawn caret only. */
	glideSection(root, s) {
		if (s.engine !== 'drawn') {
			optionGroup(this.api, root, {
				id: 'caret.glide', name: 'Glide between positions', body: false,
				desc: 'The caret can travel to where it is going, but only the caret drawn ' +
					'by the plugin.',
			});
			return;
		}
		const containerEl = optionGroup(this.api, root, {
			id: 'caret.glide', name: 'Glide between positions',
			desc: 'The caret travels to where it is going instead of appearing there.',
			toggle: { value: s.smooth, onChange: async (value) => {
				s.smooth = value;
				await this.commit(true);
			} },
		});
		if (!containerEl) return;

		new Setting(containerEl)
			.setName('How long the glide takes')
			.setDesc('Milliseconds. Long enough to see, short enough not to lag ' +
				'behind your typing.')
			.addSlider((sl) => sl
				.setLimits(MIN_DURATION, MAX_DURATION, 10)
				.setValue(s.smoothDuration)
				.setDynamicTooltip()
				.onChange(async (value) => {
					s.smoothDuration = value;
					await this.commit(false);
				}));

		new Setting(containerEl)
			.setName('How it moves')
			.addDropdown((d) => {
				for (const easing of EASINGS) d.addOption(easing, EASING_LABELS[easing]);
				d.setValue(s.smoothEasing);
				d.onChange(async (value) => {
					s.smoothEasing = oneOf(value, EASINGS, DEFAULT_EASING);
					await this.commit(false);
				});
			});
	}

	/** A different shape where the caret is standing somewhere in particular. */
	contextSection(root, s) {
		/* The same split as the shape above, for the same reason and from the
		 * same list — the two must not disagree about what a caret can be. */
		const drawn = s.engine === 'drawn';
		const choices = drawn ? SHAPES : NATIVE_SHAPES;

		const containerEl = optionGroup(this.api, root, {
			id: 'caret.contexts', name: 'A different shape in…',
			desc: 'Left alone, every line uses the shape above. Where two apply to ' +
				'one line, the first in this list wins.',
		});

		for (const context of CONTEXTS) {
			new Setting(containerEl)
				.setName(context.label)
				.addDropdown((d) => {
					d.addOption(SAME, 'Same as everywhere else');
					for (const shape of choices) d.addOption(shape, SHAPE_LABELS[shape]);
					const choice = s.contexts[context.id];
					d.setValue(choice === SAME || drawn ? choice : nativeShapeOf(choice));
					d.onChange(async (value) => {
						s.contexts[context.id] = oneOf(value, choices, SAME);
						await this.commit(true);
					});
				});
		}
	}
}

/* ------------------------------------------------------------ the module --
 *
 * What the host has to own, and why each one could not stay in the rules:
 *
 *   the layer     an editor extension cannot be unregistered — a throwing one
 *                 breaks the very transaction that would remove it — so it is
 *                 registered once, for good, and draws nothing while the
 *                 module is off under this theme. Turning the module on and
 *                 off never adds or removes an extension from a live editor,
 *                 which is the operation with no way back.
 *   generation    one number per plugin, stamped on each layer element, so a
 *                 settings change reaches every open editor.
 *   refreshing    a layer only recomputes its markers when its view updates,
 *                 so a change made in the settings tab would otherwise not be
 *                 seen until the next keystroke.
 */
class CaretModule {
	constructor(host) {
		this.host = host;
		this.generation = 0;
		/* The typing speed is his, not an editor's, so it is one number for
		 * the module; the layers it is painted on are every editor's. */
		this.rate = 0;
		this.rateAt0 = 0;
		this.layers = new Set();
		this.stretchTimer = null;
		/* The height on the screen, which follows `stretchAt` rather than
		 * being it: the average jumps a little on every keystroke. */
		this.shown = 1;
		this.shownAt = null;
	}

	/** The rules for the theme in use, or null where the module is off. */
	rules() {
		const settings = this.host.liveSettings('caret');
		return settings ? new CaretRules(settings) : null;
	}

	/** The CodeMirror extension. Built once, installed once, never removed. */
	/** Whether an eraser's ghost stands in this editor now, or did at the
	 * last update — remembered on the layer element, one per editor. */
	ghostsMoved(update, dom) {
		let now = false;
		try {
			now = !!update.view.contentDOM.querySelector('.' + GHOST_CLASS);
		} catch (e) {
			now = false;
		}
		const before = dom[GHOSTS_SEEN] === true;
		dom[GHOSTS_SEEN] = now;
		return now || before;
	}

	layer() {
		const module = this;
		return cmView.layer({
			above: true,
			class: LAYER_CLASS,
			markers(view) {
				const rules = module.rules();
				return rules ? rules.markers(view, module.shown) : [];
			},
			update(update, dom) {
				const stale = module.stampGeneration(dom);
				module.adopt(dom);
				module.markTyping(update, dom);
				/* Moving the caret restarts the blink, so it is solid where it
				 * has just arrived rather than halfway through a fade. */
				if (update.transactions.some((tr) => tr.selection)) {
					module.restartBlink(dom);
				}
				/* And while an eraser's ghost stands in this editor, or on the
				 * transaction that takes the last one away: the eraser removes a
				 * finished ghost with an otherwise empty transaction, and the
				 * character a block caret stands on has just slid into the room
				 * the ghost gave back. Nothing else that changes nothing redraws. */
				return stale || update.docChanged || update.selectionSet ||
					module.ghostsMoved(update, dom);
			},
			mount(dom) {
				module.stampGeneration(dom);
				module.adopt(dom);
			},
		});
	}

	/**
	 * Track a layer, and bring it up to the height being shown now.
	 *
	 * The clock paints only the layers it is tracking, and a layer that has
	 * left the document is dropped from that list. When it comes back it is
	 * tracked again, but whatever the clock painted while it was away never
	 * reached it — measured in his editor, a caret standing still at 104.5%
	 * with the clock long finished. So a layer is synced whenever it is
	 * adopted, which is every update: cheap, since it writes nothing when the
	 * value already matches.
	 */
	adopt(dom) {
		this.layers.add(dom);
		const text = this.shown.toFixed(3);
		if (!dom || !dom.style || typeof dom.style.setProperty !== 'function') return;
		if (typeof dom.style.getPropertyValue === 'function' &&
			dom.style.getPropertyValue(STRETCH_VAR) === text) return;
		dom.style.setProperty(STRETCH_VAR, text);
		const children = dom.children || [];
		for (let i = 0; i < children.length; i++) restretch(children[i], Number(text));
	}

	/**
	 * Whether this layer element has yet seen the current settings. The stamp
	 * lives on the element rather than in a field here because there is one
	 * layer per editor and they are refreshed one transaction at a time.
	 */
	stampGeneration(dom) {
		const gen = String(this.generation);
		if (dom.dataset.augmentedCaretGeneration === gen) return false;
		dom.dataset.augmentedCaretGeneration = gen;
		return true;
	}

	/**
	 * Which way the text just went — 'add', 'delete' or null — read off the
	 * user event CodeMirror stamps on the transaction. The last one wins,
	 * since that is the one the caret is standing after.
	 */
	typingOf(update) {
		return this.typedChange(update).kind;
	}

	/** The same, with whether that last change was only whitespace. */
	typedChange(update) {
		let kind = null;
		let blank = false;
		let keystrokes = 0;
		for (const tr of update.transactions || []) {
			if (!tr.docChanged || typeof tr.isUserEvent !== 'function') continue;
			/* Only what was TYPED counts towards the speed: a paste of a
			 * thousand characters is not a thousand keystrokes. */
			if (tr.isUserEvent('input.type')) keystrokes++;
			let k = null;
			if (tr.isUserEvent('input')) k = 'add';
			else if (tr.isUserEvent('delete')) k = 'delete';
			if (!k) continue;
			kind = k;
			blank = blankChange(tr, k);
		}
		return { kind, blank, keystrokes };
	}

	/**
	 * Name the animation to play on the layer, or clear it.
	 *
	 * Clearing matters as much as setting. The cursor is hidden while the
	 * editor is unfocused and a new cursor is built when the shape changes,
	 * and an element that appears with an animation named on it PLAYS it —
	 * so an attribute left behind would replay the last keystroke on every
	 * refocus. Anything that moves the caret without typing takes it off.
	 */
	markTyping(update, dom) {
		const { kind, blank, keystrokes } = this.typedChange(update);
		const rules = kind ? this.rules() : null;
		if (keystrokes && rules && rules.drawing() && rules.settings.speedStretch) {
			this.noteKeystrokes(keystrokes, this.now(), rules.settings);
		}
		const data = dom && dom.dataset;
		if (!data) return;
		const spec = TYPING_KINDS.find((k) => k.id === kind);
		const still = blank && rules && spec && rules.settings[spec.still];
		if (!still && rules && rules.drawing() && rules.typingAnimationFor(kind)) {
			const prev = data[TYPED_KEY];
			data[TYPED_KEY] = kind + (prev === kind + '-a' ? '-b' : '-a');
			return;
		}
		if (kind || update.focusChanged || update.selectionSet) delete data[TYPED_KEY];
	}

	/** The clock, in ms. A method so the suite can drive time itself. */
	now() {
		return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
	}

	/** The average as it stands at `now`, decayed since the last keystroke. */
	rateAt(now, settings) {
		if (!this.rate) return 0;
		const tau = settings.stretchRounding * 1000;
		return this.rate * Math.exp(-Math.max(0, now - this.rateAt0) / tau);
	}

	/** `n` characters typed at `now`: decay what was there, then add them. */
	noteKeystrokes(n, now, settings) {
		const tau = settings.stretchRounding;
		this.rate = this.rateAt(now, settings) + n / tau;
		this.rateAt0 = now;
		this.paintStretch();
	}

	/** How tall the caret is at `now`: 1 at rest, `stretchMax` at full speed. */
	stretchAt(now, settings) {
		if (!settings || !settings.speedStretch) return 1;
		const share = Math.min(1, this.rateAt(now, settings) / settings.stretchFullAt);
		return 1 + (settings.stretchMax / 100 - 1) * share;
	}

	/**
	 * The height to show at `now`: the average's stretch, followed with a
	 * time constant of its own for each direction (`stretchGrow` rising,
	 * `stretchShrink` falling), so a keystroke's step in the average
	 * is a quick rise on the screen rather than a jump.
	 */
	showStretch(now, target, settings) {
		/* A clock that had stopped starts from where the caret is, not
		 * from however long ago it last ran — or the first keystroke after a
		 * pause would jump the whole way at once. */
		if (this.shownAt === null) {
			this.shownAt = now;
			return this.shown;
		}
		const dt = Math.max(0, now - this.shownAt);
		this.shownAt = now;
		const s = settings || {};
		const tau = target > this.shown
			? (typeof s.stretchGrow === 'number' ? s.stretchGrow : STRETCH_SMOOTH)
			: (typeof s.stretchShrink === 'number' ? s.stretchShrink : STRETCH_SMOOTH);
		const follow = tau > 0 ? 1 - Math.exp(-dt / tau) : 1;
		this.shown += (target - this.shown) * follow;
		if (Math.abs(target - this.shown) < 0.0005) this.shown = target;
		return this.shown;
	}

	/**
	 * Write the stretch onto every live layer, and keep a clock running while
	 * it is still moving. The clock stops itself once the caret is back at
	 * its own height, so an idle editor costs nothing.
	 *
	 * Both halves are written in the same breath: the variable the painted ink
	 * is sized by, and the path of every stroked caret, redrawn at the height
	 * that variable now gives its svg.
	 */
	paintStretch() {
		const rules = this.rules();
		const settings = rules && rules.drawing() ? rules.settings : null;
		const now = this.now();
		const target = this.stretchAt(now, settings);
		const value = settings ? this.showStretch(now, target, settings) : (this.shown = 1);
		const text = value.toFixed(3);
		for (const dom of this.layers) {
			if (dom.isConnected === false) { this.layers.delete(dom); continue; }
			if (dom.style && typeof dom.style.setProperty === 'function') {
				dom.style.setProperty(STRETCH_VAR, text);
			}
			const children = dom.children || [];
			for (let i = 0; i < children.length; i++) restretch(children[i], Number(text));
		}
		if (this.stretchTimer) {
			clearTimeout(this.stretchTimer);
			this.stretchTimer = null;
		}
		if (value > 1.001 || Math.abs(target - value) > 0.001) {
			this.stretchTimer = setTimeout(() => {
				this.stretchTimer = null;
				this.paintStretch();
			}, STRETCH_TICK);
		} else {
			this.rate = 0;
			this.shown = 1;
			this.shownAt = null;
		}
	}

	/** Stop the clock; what `onunload` asks. */
	stopStretch() {
		if (this.stretchTimer) clearTimeout(this.stretchTimer);
		this.stretchTimer = null;
	}

	/** Swap which of the two identical animations is running. */
	restartBlink(dom) {
		const rules = this.rules();
		if (!rules || !rules.settings.blink) {
			dom.style.animationName = '';
			return;
		}
		dom.style.animationName = dom.style.animationName === BLINK_A ? BLINK_B : BLINK_A;
	}

	/**
	 * An empty transaction is the cheapest thing that counts as an update; the
	 * layer's own `update` reports staleness by comparing the generation
	 * stamped on its element.
	 */
	refreshEditors() {
		const workspace = this.host.app && this.host.app.workspace;
		if (!workspace || typeof workspace.iterateAllLeaves !== 'function') return;
		workspace.iterateAllLeaves((leaf) => {
			const view = leaf && leaf.view;
			const editor = view && view.editor;
			const cm = editor && editor.cm;
			if (cm && typeof cm.dispatch === 'function') {
				try { cm.dispatch({}); } catch (e) { /* a view mid-teardown */ }
			}
		});
	}
}

MODULES.push({
	id: 'caret',
	name: 'Caret',
	icon: 'text-cursor-input',
	desc: 'The shape of the text cursor — including stylised ones the browser has ' +
		'never heard of — its colour, its blinking, a different shape inside code ' +
		'blocks or headings, a glide between positions, and what it does as you ' +
		'type and delete.',

	defaults: CARET_DEFAULTS,

	normalise(record) {
		const s = Object.assign({}, CARET_DEFAULTS, record || {});

		s.engine = oneOf(s.engine, ENGINES, DEFAULT_ENGINE);
		s.shape = oneOf(s.shape, SHAPES, DEFAULT_SHAPE);
		s.colour = oneOf(s.colour, COLOURS, DEFAULT_COLOUR);
		s.smoothEasing = oneOf(s.smoothEasing, EASINGS, DEFAULT_EASING);
		if (typeof s.customColour !== 'string' || !s.customColour) {
			s.customColour = DEFAULT_CUSTOM_COLOUR;
		}

		/* Kept as typed rather than as validated, so a polygon he is halfway
		 * through writing is still in the box when he comes back to it. It is
		 * read through `sanitiseClip` everywhere it could reach the sheet. */
		if (typeof s.customClip !== 'string') s.customClip = '';

		s.blink = s.blink !== false;
		s.smooth = s.smooth !== false;
		s.invert = s.invert !== false;
		s.clearGhosts = s.clearGhosts !== false;
		s.everywhere = s.everywhere === true;
		s.addAnimation = oneOf(s.addAnimation, ANIMATIONS, CARET_DEFAULTS.addAnimation);
		s.deleteAnimation = oneOf(s.deleteAnimation, ANIMATIONS, CARET_DEFAULTS.deleteAnimation);
		s.addDuration = clamp(s.addDuration, TYPING_DURATION.min, TYPING_DURATION.max,
			CARET_DEFAULTS.addDuration);
		s.deleteDuration = clamp(s.deleteDuration, TYPING_DURATION.min, TYPING_DURATION.max,
			CARET_DEFAULTS.deleteDuration);
		s.addStillForSpaces = s.addStillForSpaces !== false;
		s.deleteStillForSpaces = s.deleteStillForSpaces !== false;
		s.speedStretch = s.speedStretch !== false;
		s.stretchRounding = clamp(s.stretchRounding, STRETCH_ROUNDING.min, STRETCH_ROUNDING.max,
			CARET_DEFAULTS.stretchRounding);
		s.stretchMax = clamp(s.stretchMax, STRETCH_MAX.min, STRETCH_MAX.max, CARET_DEFAULTS.stretchMax);
		s.stretchFullAt = clamp(s.stretchFullAt, STRETCH_FULL_AT.min, STRETCH_FULL_AT.max,
			CARET_DEFAULTS.stretchFullAt);
		s.stretchMode = STRETCH_MODES.some((m) => m.id === s.stretchMode)
			? s.stretchMode : DEFAULT_STRETCH_MODE;
		s.stretchGrow = clamp(s.stretchGrow, STRETCH_EASE_TIME.min, STRETCH_EASE_TIME.max,
			CARET_DEFAULTS.stretchGrow);
		s.stretchShrink = clamp(s.stretchShrink, STRETCH_EASE_TIME.min, STRETCH_EASE_TIME.max,
			CARET_DEFAULTS.stretchShrink);

		s.blinkRate = clamp(s.blinkRate, MIN_BLINK, MAX_BLINK, CARET_DEFAULTS.blinkRate);
		s.thickness = clamp(s.thickness, MIN_THICKNESS, MAX_THICKNESS, CARET_DEFAULTS.thickness);
		s.shapeSize = clamp(s.shapeSize, MIN_SHAPE_SIZE, MAX_SHAPE_SIZE, CARET_DEFAULTS.shapeSize);
		s.radius = clamp(s.radius, MIN_RADIUS, MAX_RADIUS, CARET_DEFAULTS.radius);
		s.drop = clamp(s.drop, MIN_DROP, MAX_DROP, CARET_DEFAULTS.drop);
		s.glow = clamp(s.glow, MIN_GLOW, MAX_GLOW, CARET_DEFAULTS.glow);
		s.smoothDuration = clamp(s.smoothDuration, MIN_DURATION, MAX_DURATION,
			CARET_DEFAULTS.smoothDuration);

		/* A context this version does not understand reads as "same", which is
		 * what every context says by default — an unknown word must not reach
		 * the stylesheet as a shape nobody meant. */
		const contexts = (s.contexts && typeof s.contexts === 'object') ? s.contexts : {};
		s.contexts = {};
		for (const context of CONTEXTS) {
			s.contexts[context.id] = oneOf(contexts[context.id], SHAPES, SAME);
		}

		return s;
	},

	css(settings) {
		return new CaretRules(settings).buildCss();
	},

	onload(host) {
		const module = new CaretModule(host);
		host.runtime.set('caret', module);

		/* Registered once, and for good — see the class comment above. */
		if (cmView && typeof cmView.layer === 'function') {
			host.registerEditorExtension(module.layer());
		}
		if (typeof host.register === 'function') host.register(() => module.stopStretch());
	},

	onPaint(host) {
		const module = host.runtime.get('caret');
		if (!module) return;
		module.generation++;
		module.refreshEditors();
		module.paintStretch();
	},

	draw(el, api) {
		new CaretControls(api).display();
	},
});

/* ======================================================== heading levels ==
 *
 * Heading Levels, near enough line for line — and it was already only a
 * stylesheet, which is the decision worth keeping: both renderers already say
 * what level a heading is, so a CodeMirror decoration plus a post-processor
 * would be a second answer to a question already answered. A `::before` is
 * also what makes it safe — a marker is not text, so it cannot be selected,
 * copied or written into the file.
 */

const LEVELS = [1, 2, 3, 4, 5, 6];

/**
 * What is done about the fold arrow: step aside for it, stay clear of it,
 * move it out past the markers, or ignore it.
 *
 * Three of the four are answers about the MARKERS — where their room comes
 * from — and 'outside' is the one answer about the ARROW. That is why it is
 * a fourth value here rather than a switch beside this one: they answer the
 * same question, so no two of them can be in force at once.
 */
const ARROW_MODES = ['showing', 'outside', 'always', 'never'];
const DEFAULT_ARROW_MODE = 'showing';

/**
 * Where a marker sits relative to its heading.
 *
 *   'margin'  a column outside the text, and nothing of his moves
 *   'indent'  a column the heading makes room for across
 *   'above'   a line of its own, above the heading's text
 *   'below'   a line of its own, below it
 *
 * Four answers to one question, so they are one dropdown: a marker is in
 * exactly one place. The first two put it BESIDE the text and cost room
 * across; the other two give it a line and cost room down, which is the
 * same bargain turned a quarter turn.
 *
 * The two on their own line are built differently from the two beside the
 * text, and the difference is forced rather than chosen. A marker beside
 * the text is ABSOLUTE, because it must not disturb a line it is not part
 * of. A marker on its own line is IN THE FLOW, because the room it needs
 * has to come from somewhere and every other candidate is somebody
 * else's: the space above a heading is the paragraph spacing, which is a
 * padding in one renderer and a margin in the other, is taken away
 * altogether on a heading that follows a heading, and belongs to the gap
 * rather than to us. In the flow the heading simply grows by the marker
 * and the gap, the way an indented heading grows by the column.
 */
const PLACEMENTS = ['margin', 'indent', 'above', 'below'];
const DEFAULT_PLACEMENT = 'margin';

/**
 * Whether a placement takes a line of its own rather than a column beside
 * the text. Asked once and read everywhere, because what changes
 * downstream is never *above or below* — it is *is there a column at all*.
 */
const onOwnLine = (placement) => placement === 'above' || placement === 'below';

/**
 * How a run of marks is packed into its rows.
 *
 *   'full'  each column is filled to the height before the next is started,
 *           so the block is as tall as it is allowed to be and one column may
 *           be short at the bottom
 *   'even'  the marks are spread over rows of equal length, so the block is a
 *           rectangle and may be shorter than the height allows
 *
 * They are the same block wherever the even packing needs the full height
 * anyway; they differ exactly where it does not — four marks three rows tall
 * are a 2×2 square evenly and a full column beside a single mark otherwise.
 */
const STACK_FILLS = ['full', 'even'];
const DEFAULT_STACK_FILL = 'full';

/**
 * Which end of the hierarchy is the full one.
 *
 * It was `circleFill` while the circle was the only drawn shape, and the
 * square asks the identical question — so the key is `fillEnd` now and the old
 * spelling is read once, on load, into the new one. A name that says *circle*
 * governing a square is a name that has stopped being true.
 *
 * Since v1.9.0 it reaches a RUN of marks as well — his ask. A circle a fifth
 * full and a run of one solid mark in five slots are one sentence in two
 * shapes, so they are one setting: the question is which end of the hierarchy
 * is the solid one, and the shape answering it is not part of the question.
 *
 * **A run says it two ways, and which one is not a second question.** With the
 * empty slots shown the run keeps its length and trades solid marks for hollow
 * ones; with them hidden there are no hollow marks to trade, so the run itself
 * gets SHORTER as the hierarchy deepens. Both are the same sentence — the
 * deepest level is the emptiest — said with whatever the run has to say it
 * with, which is why one setting covers both and neither is an exception.
 *
 * v1.9.0 refused the second reading, calling it *reversing the counting rather
 * than the filling*; he asked for it the next morning, and he is right that
 * they are one idea. A run of marks IS a count, so depleting a count is
 * depletion and not some other feature.
 *
 * Either way the empty end keeps exactly ONE solid mark rather than none,
 * because a marker nobody can see is not a marker.
 */
const FILL_ENDS = ['fuller', 'emptier'];
const DEFAULT_FILL_END = 'fuller';

/**
 * A square mark's proportion, as the height in percent of the base: 100 is a
 * square, less is a wide dash, more is a tall bar. And its roundedness, as a
 * percentage of the fully rounded shape — 0 is sharp corners, 100 rounds the
 * short sides into half-circles, which on a square is a circle.
 */
const SQUARE_RATIO = { min: 5, max: 400, step: 5 };
const SQUARE_ROUND = { min: 0, max: 100, step: 5 };

/*
 * How far apart the marks in a run sit, as a percentage of the spacing its
 * spelling ships with — his ask.
 *
 * A MULTIPLIER rather than a distance, because the three spellings need three
 * different distances to look like themselves: a dot is a speck in the middle
 * of its em box and wants air around it, where a hash nearly fills its own and
 * wants almost none. One absolute number would be right for one of them and
 * wrong for the other two, and he would have to know which. At 100 every run
 * is spaced exactly as it was drawn to be, which is also what keeps this from
 * changing a single existing stylesheet.
 */
const MARK_GAP = { min: 0, max: 400, step: 5 };

/*
 * How large a marker may be drawn, in pixels. One table read by both the
 * slider and the clamp on load, so the two cannot come to disagree about
 * what *Size* allows.
 *
 * The top was 20 until v1.14.2 — his ask, *“increase the maximum size”*,
 * made the day the squares were brought down to a dot's weight, with his
 * Ukiyo markers sitting at exactly 20. It is 48 now: a square at 48px is
 * 19px a side, which comfortably passes what the old oversized squares
 * drew at 20, and it matches the top of *Gap*, the other distance here.
 */
const MARKER_SIZE = { min: 7, max: 48, step: 1 };

/*
 * The H1 underline's own limits, read by the controls and the clamp on load
 * alike, for the reason *Size* has one table. The thickness is in pixels,
 * since a `---` is (Obsidian's `--hr-thickness` is 2px) and a rule across
 * the page is the thing it stands beside.
 */
const UNDERLINE_SPANS = ['words', 'page'];
const UNDERLINE_THICKNESS = { min: 0.5, max: 8, step: 0.5 };

/*
 * How strongly a marker or the underline is drawn, as a percentage: one
 * table for both, so *Strength* and *Underline strength* are the same
 * control and cannot come to offer different ranges (v1.15.1, his ask —
 * *“make the intensity settings for the underline match the settings for
 * the markers”*). Never nothing, because a mark nobody can see is the
 * thing switched off by a second route.
 */
const STRENGTH = { min: 10, max: 100, step: 5 };

/*
 * How a run of squares is laid out, in em of the marker's own size.
 *
 * The BASE is the side of the square a mark is at 100%, and so — squared —
 * the AREA every mark has at every proportion: the proportion changes the
 * shape of a mark and not how much of it there is. The gap is used between
 * marks and between rows, so a stack of squares is as evenly spaced down as
 * across, and it does not scale with the mark: it is the spacing of the run
 * rather than a part of the mark.
 *
 * **The base is sized to a dot, which is what a square stands beside.** It was
 * 0.8em, and his note put it exactly: *“the rectangle markers appear much
 * larger than all of the other marker types”*. Measured in his interface font
 * (CMU Typewriter Text, 600) a `•` inks 0.44 × 0.43em — 0.15em² — so a 0.8em
 * square was over FOUR times a dot's ink and nearly twice its width. At 0.4em
 * a square is 0.16em², a dot's weight. With the gap left at 0.3em the stride
 * is 0.7em, which is a dot's own stride in that font (0.52em of advance and
 * 0.18em of spacing) and a dot's own leading when stacked, so a run of
 * squares claims the room a run of dots does.
 *
 * A dot is a font's to draw and a square is ours, so the two only match
 * exactly in the font this was measured against: other interface fonts set
 * `•` smaller (Segoe UI 0.25em, Arial 0.29em), and there a square is the
 * heavier of the two. Every one of them was far below 0.8em.
 *
 * `SQUARE_GAP` is what that spacing ships at; *Space between the marks* scales
 * it, and scales both directions with it, because one number saying two things
 * is exactly what it has always been here.
 *
 * `SQUARE_MARK` and `SQUARE_HOLLOW` are how a run is spelled while it is being
 * arranged. Nothing sets them as text — they are read by the painter — but
 * writing the run as a string is what lets the stacking, the fitting and the
 * empty slots be the same code every other run of marks uses.
 */
const SQUARE_BASE = 0.4;
const SQUARE_GAP = 0.3;
const SQUARE_STROKE = 0.16;
const SQUARE_MARK = '■';
const SQUARE_HOLLOW = '□';

const HEADING_DEFAULTS = {
	/**
	 * Whether every H1 is underlined — his ask, for a theme that sets H1 so
	 * like the note's own title that the two cannot be told apart. A marker
	 * on H1 would tell them apart too, and he does not want one there; this
	 * says it with the heading itself.
	 *
	 * It belongs to the Headings page rather than to the level markers,
	 * because it is not a marker and does not need one: it is drawn whether
	 * or not the markers are on, and whether or not H1 carries one.
	 */
	underlineH1: true,
	/**
	 * Where the underline goes (v1.15.0, his note *add more options for the
	 * underline*): 'words' underlines the H1's text, 'page' draws one rule
	 * under the heading across the whole width of the text column, the way a
	 * `---` does. The words are the default because they are what shipped.
	 */
	underlineSpan: 'words',
	/** How thick the line is, in pixels. */
	underlineThickness: 1.5,
	/** How strongly it is drawn: a percentage of the heading's own colour. */
	underlineIntensity: 100,
	/**
	 * Whether the level markers are drawn at all. Before the module was
	 * *Headings* its own switch was this switch; now the module holds more
	 * than the markers, so they need a switch of their own — or the only
	 * way to have the underline without them would be to turn six levels
	 * off one at a time.
	 */
	markers: true,
	/** How a level is spelled: 'letter' (H3), 'number' (3) or 'hash' (###). */
	label: 'letter',
	/** 'plain' text, or a 'pill' on the faint background. */
	appearance: 'plain',
	/** Take each marker's colour from that level's own heading colour. */
	colourByLevel: true,
	/** Which renderers draw markers. */
	editing: true,
	reading: true,
	/** Which levels are marked at all — index 0 is H1. */
	levels: [true, true, true, true, true, true],
	/** Distance from the marker to the text column, in pixels. */
	gap: 16,
	/** Marker font size, in pixels. */
	size: 11,
	/** Marker opacity, 0–100. */
	opacity: 70,
	/**
	 * Where the marker sits: 'margin' hangs it outside the text and
	 * 'indent' makes room for it across, while 'above' and 'below' give it
	 * a line of its own and make room for it down.
	 */
	placement: 'margin',
	/** Where a label sits in its column: 'right' against the text, or 'left'. */
	align: 'right',
	/**
	 * Whether each level's column is fitted to its own label, rather than
	 * every level sharing one as wide as the deepest.
	 *
	 * His ask: *“less dots = less space taken up and the heading gets pushed
	 * less”*. One shared column is what lines every heading's text up on a
	 * single edge — which is most of what a column is for — and it charges
	 * H1 for six dots it does not have. Fitting spends only what that level's
	 * marker measures, at the cost of the text starting in a different place
	 * per level.
	 *
	 * It reaches a run of marks and nothing else: `H1` and `H6` are two
	 * characters each, so a word has nothing to fit and six declarations of
	 * one number is noise rather than a feature.
	 */
	fitColumn: true,
	/**
	 * How a run of marks is packed — 'full' fills each column to the stack
	 * height before starting the next, 'even' spreads them over rows of equal
	 * length. His ask, and his words for the old behaviour were that it
	 * *“tries to make the columns even”*, which is exactly what it did.
	 */
	stackFill: DEFAULT_STACK_FILL,
	/**
	 * Which end of the hierarchy is the full one: 'fuller' fills the deepest
	 * level, 'emptier' fills the shallowest. Never empty at either end,
	 * because a marker nobody can see is not a marker — so the level at the
	 * empty end carries exactly ONE solid mark, whether the rest of its run is
	 * hollow marks or nothing at all.
	 */
	fillEnd: DEFAULT_FILL_END,
	/**
	 * How tall a square mark is, as a percentage of its base, and how rounded
	 * its corners are, as a percentage of the roundest they can be. Both ship
	 * at what the style is called: a square, with corners.
	 *
	 * The proportion holds the mark's AREA while it changes its shape — his
	 * ask — so 400 is a mark twice as tall and half as wide, not one four
	 * times the ink of a square.
	 */
	squareRatio: 100,
	squareRound: 0,
	/**
	 * How far apart the marks in a run sit, as a percentage of what its
	 * spelling ships with — his ask. 100 is the spacing the style was drawn
	 * for, 0 puts the marks against each other.
	 *
	 * It reaches a run of marks and nothing else: a word's letter-spacing is
	 * legibility rather than the spacing of a list, and a circle is one shape
	 * with nothing beside it.
	 */
	markGap: 100,
	/**
	 * Whether a marker counts from the shallowest level SHOWN rather than
	 * from H1.
	 *
	 * His ask: *“when there are headings toggled off (like the title
	 * heading), I want there to be an option for the numbering to be
	 * changed … for something like the list of dots, it would make the
	 * second heading only have one dot”*. With H1 turned off the H2 is the
	 * top of the hierarchy that is on the screen, and a run of two marks
	 * counts a level nothing draws.
	 *
	 * It is the ordinal among the shown levels rather than an offset from
	 * the shallowest one, so a gap in the middle closes too: with H3 off,
	 * H4 is the third level there is and carries three marks. The marks
	 * count the hierarchy as it is drawn, which is the only hierarchy a
	 * reader can see.
	 *
	 * **It reaches a marker that COUNTS and not one that NAMES its level**
	 * — his own exception, *“this wouldn’t affect the view where the actual
	 * level of the headings are shown”* — so `H2` stays H2 and `2` stays 2
	 * whatever this says, and the control is not drawn for them at all.
	 * A run of marks, and the circle's filled share, are both answers to
	 * *how far down*, so both follow.
	 *
	 * It ships on, and with every level shown it says nothing: the ordinal
	 * of H4 among all six levels is four.
	 */
	countShown: true,
	/**
	 * Whether a run of marks shows the slots it has not filled.
	 *
	 * His ask: *“I would like for there to be an option to have all of the
	 * empty dots displayed. This means that the first heading would have 5
	 * empty slots and one full one.”* So every level carries as many marks as
	 * the deepest level SHOWN — the same number the column is already sized to
	 * — and the ones past its own level are hollow.
	 *
	 * The full marks sit at the end the label is aligned to, which is what
	 * makes turning this on add the empty ones rather than move the full ones:
	 * a marker is hung by one edge, and the marks that were already there keep
	 * their place against that edge.
	 */
	emptySlots: true,
	/**
	 * What to do about Obsidian's own fold arrow, which is drawn in the same
	 * strip of margin the markers live in.
	 *
	 *   'showing'  the marker rests flush against the heading's own left edge
	 *              and steps aside for as long as the arrow is there — hovered
	 *              or folded — which puts it briefly outside the text column,
	 *              exactly where Obsidian's own arrow sits
	 *   'outside'  the ARROW is moved instead: it is pushed out past the
	 *              markers by the whole strip they claim, so it appears on
	 *              their far side and nothing of ours ever moves at all
	 *   'always'   the indent keeps the arrow's room clear between the marker
	 *              and the text, so nothing ever leaves the column
	 *   'never'    the arrow is ignored, and the two can overlap
	 *
	 * Only 'always' reserves that room, and reserving it is the whole of what
	 * it costs: an indent a fold arrow wide, on every heading, for a collision
	 * that is only ever on the screen while the pointer is. Stepping aside
	 * spends a moment beyond the column's edge instead — which is not a
	 * compromise, because that strip is where Obsidian draws the arrow itself,
	 * and one decoration of the app's own is proof the room is there.
	 *
	 * Moving the arrow spends nothing of his at all, and its whole cost is
	 * that the thing being moved is not ours: Obsidian puts its arrow beside
	 * the text, and under this answer it is put beside the markers instead.
	 * It is a relative move — the arrow is shifted by the strip, wherever a
	 * theme has decided to draw it — rather than a position of our own, so it
	 * composes with whatever the theme says instead of replacing it.
	 *
	 * What no answer spends is a slot that *changes* width, which would reflow
	 * the heading's text under the pointer: `--hl-reserve` is fixed per answer
	 * and only `--hl-claim` moves. Under every answer the marker *rests* flush
	 * with the heading's left edge; the four differ in where the arrow's room
	 * is taken from, not in where the label starts.
	 */
	arrow: DEFAULT_ARROW_MODE,
	/**
	 * Whether a run of marks is folded into rows at all.
	 *
	 * This is a switch rather than the height's lowest value, for two reasons.
	 * A number whose 1 means "don't" is a way out of a state that you have to
	 * already know the encoding of to find — he asked whether turning stacking
	 * off was possible, which is the only evidence that question ever gets.
	 * And a switch *keeps the height*: off and on again returns to the block
	 * he had, where a slider dragged to 1 has forgotten it.
	 */
	stack: true,
	/**
	 * How many rows tall a run of marks may be before it starts a new column.
	 * Two at the least — one row is what `stack: false` says, and one claim
	 * with two spellings is one spelling too many.
	 */
	stackHeight: 2,
};
/*
 * How a level is spelled, and what that spelling costs.
 *
 *   of       the label itself
 *   width    em per character, including its letter-spacing — this is what
 *            sizes the indent slot, so it must not under-report. A mark's own
 *            width is therefore `width - spacing`, computed rather than
 *            declared: one number says what a mark measures and one says what
 *            sits after it, and a second declaration of their sum is a second
 *            answer free to disagree with them
 *   spacing  letter-spacing in em: a *run of marks* is counted rather than
 *            read, and needs air between the marks to be countable, where a
 *            word does not
 *   marks    true where the label is one mark repeated, which is the only
 *            kind of label that can be *arranged* — `H4` is a word and has
 *            one reading, where four dots are four things and it is only
 *            convention that puts them in a line
 *   names    true where the label says WHICH level it is rather than how deep
 *            among the levels shown — `H2` and `2` name the second level and
 *            nothing else, where a run of marks and a filled share are both
 *            answers to *how far down*. It is the style's own claim rather
 *            than `!marks`, because the two questions only happen to agree
 *            today: a style spelled as a word could still count (i, ii, iii)
 *            and the circle is drawn, not marked, and still counts. Absent
 *            means it counts, which is the safe way round — a style that
 *            forgets the flag is left out of the renumbering rather than
 *            renumbered into saying something untrue
 *   empty    the mark that stands for a slot with nothing in it, where the
 *            style has one. It is a *glyph* rather than a colour because the
 *            two kinds of mark interleave inside one row once the run is
 *            stacked, and one `content` string cannot be painted in two
 *            colours — so a style that has no hollow twin simply cannot say
 *            this, and is not asked
 *   leading  line height in em when they are stacked, per style because it
 *            is the glyph that decides: a dot is a speck in the middle of
 *            its em box and packs tightly, a hash nearly fills it
 *   drawn    the marker is painted rather than set — `of` returns nothing and
 *            the level is the SHARE of the shape that is filled in
 *   shape    which shape, for a drawn one
 */
const LABEL_STYLES = {
	letter: { of: (n) => 'H' + n, width: 0.64, spacing: 0.02, marks: false, names: true },
	number: { of: (n) => String(n), width: 0.64, spacing: 0.02, marks: false, names: true },
	hash: { of: (n) => '#'.repeat(n), width: 0.64, spacing: 0.02, marks: true, leading: 0.95 },
	/*
	 * `◦` is the hollow twin of `•` — the same mark with nothing in it, which
	 * is exactly what an empty slot is. A hash has no such twin, and standing
	 * some other mark in for one would make an empty slot say something rather
	 * than say nothing, so hashes are not offered the question.
	 */
	dots: {
		of: (n) => '•'.repeat(n), empty: '◦',
		width: 0.68, spacing: 0.18, marks: true, leading: 0.7,
	},
	/*
	 * A circle that fills up as the hierarchy deepens — a Harvey ball, drawn
	 * rather than written. `of` returns nothing because there is no character
	 * to set: the level is the SHARE of the circle that is painted — one
	 * part per level there is to count, so sixths over all six levels and
	 * fifths where they are counted from the shallowest one shown.
	 *
	 * It is drawn instead of spelled because the glyphs that would spell it
	 * (○ ◔ ◑ ◕ ●) are five, not six, and are a font's to have or not
	 * to have; a conic gradient is exact at any level count, takes the colour
	 * the level is already tinted with, and scales with *Size* like everything
	 * else here. `width: 1` because a circle is a square of the marker's own
	 * font size rather than a character of some proportion of it.
	 */
	circle: { of: () => '', width: 1, spacing: 0, marks: false, drawn: true, shape: 'circle' },
	/*
	 * A run of squares, from his ask: *“a square marker as well as a circle
	 * marker … the additional option of changing the proportion between the
	 * height and the base … how rounded the squares should be”* — and his
	 * correction of my first reading of it: *“I didn't want a square that
	 * fills up. I wanted something like the list of dots or list of hashtags.
	 * I simply wanted the list of circles to be square shapped instead.”*
	 *
	 * So it is `dots` with a different mark, and it counts the same way: one
	 * per level, stacked, fitted, hollow where the slots are shown.
	 *
	 * **It is PAINTED rather than set, and the two settings are why.** A
	 * character has the proportions its font gives it and no corners of its
	 * own, so `▪` could be neither stretched nor rounded; the marks are drawn
	 * into a mask instead, which is also what makes the column exact rather
	 * than an estimate of what a glyph will measure. The run is still a
	 * STRING, so every piece of layout — the stacking, the packing, the
	 * fitting, the empty slots, which end the full marks sit at — is the code
	 * the other runs already use, and only the painting is new.
	 *
	 * `of` and `empty` are the tokens that string is written in. They are read
	 * by the painter and never reach the stylesheet.
	 *
	 * It costs a WIDTH THAT VARIES, which is the one thing no other style has:
	 * a mark holds its area as the proportion changes, so a taller mark is a
	 * narrower one. So this says `widthAt` where the others say `width`, and
	 * the column is asked of the style rather than computed beside it — the
	 * table stays the one place a style says what it costs.
	 */
	squares: {
		of: (n) => SQUARE_MARK.repeat(n), empty: SQUARE_HOLLOW,
		widthAt: (ratio, gap) => round2(squareBox(ratio).width +
			(gap === undefined ? SQUARE_GAP : gap)), spacing: 0,
		marks: true, drawn: true, shape: 'squares',
	},
};
const DEFAULT_LABEL_STYLE = 'letter';
const MAX_STACK = 6;
/* A stack is at least two rows, because one row is what not stacking is. */
const MIN_STACK = 2;

/*
 * How much of the margin beside a heading belongs to Obsidian's own fold
 * arrow. Both numbers are read off its stylesheet rather than guessed, and
 * both are the distance the arrow reaches back from the start of the text:
 *
 *   editing  .cm-fold-indicator is a zero-width inline box at the head of the
 *            line, and the arrow inside it is `inset-inline-end: 0` over a
 *            10px icon with `padding-inline-end: 5px` — so it ends exactly at
 *            the text and reaches 15px back.
 *   reading  .heading-collapse-indicator is `margin-inline-start: -22px` with
 *            `padding: 0 6px` around the same 10px icon — 22px, ending at the
 *            text as well.
 *
 * Measured against his own theme at every level, both came out to the pixel.
 * The arrow is invisible until the heading is hovered or folded, which is
 * exactly why the collision is easy to ship: the space is claimed whether or
 * not anything is drawn in it.
 */
const ARROW_WIDTH = { editing: 15, reading: 22 };

/*
 * The two renderers, and what differs between them, in one place.
 *
 * `folded` and `hover` are Obsidian's own conditions rather than ours: the
 * editor lights the arrow on `.cm-line:hover` and marks a folded one
 * `.cm-fold-indicator.is-collapsed`; reading mode lights it on the heading's
 * own hover and puts `is-collapsed` on the *section* holding the heading
 * (`setCollapsed` writes it to `this.el`, whose first child is the heading).
 * Asking the same questions it asks is what keeps a marker moving in step
 * with the thing it is getting out of the way of.
 *
 * `indicator` is the arrow itself — the one element that can be moved out
 * past the markers. The two renderers draw it differently (an absolutely
 * positioned box inside a zero-width inline one in the editor; a span
 * prepended to the heading, pulled left by a negative margin, in reading
 * mode), which is exactly why what moves it is a `translate` rather than an
 * inset or a margin: one declaration says "a strip further out" to both,
 * without either version of the plugin needing to know which scheme its
 * arrow was positioned under.
 */
const RENDERERS = [
	{
		key: 'editing',
		root: '.markdown-source-view.mod-cm6',
		arrow: ARROW_WIDTH.editing,
		host: (n) => '.markdown-source-view.mod-cm6 .cm-line.HyperMD-header-' + n,
		hover: (n) => '.markdown-source-view.mod-cm6 .cm-line.HyperMD-header-' + n + ':hover',
		folded: (n) => '.markdown-source-view.mod-cm6 .cm-line.HyperMD-header-' + n +
			':has(.cm-fold-indicator.is-collapsed)',
		indicator: (n) => '.markdown-source-view.mod-cm6 .cm-line.HyperMD-header-' + n +
			' .cm-fold-indicator .collapse-indicator',
	},
	{
		key: 'reading',
		root: '.markdown-preview-view',
		arrow: ARROW_WIDTH.reading,
		host: (n) => '.markdown-preview-view h' + n,
		hover: (n) => '.markdown-preview-view h' + n + ':hover',
		folded: (n) => '.markdown-preview-view .is-collapsed > h' + n,
		indicator: (n) => '.markdown-preview-view h' + n + ' .heading-collapse-indicator',
	},
];


/** What a label style costs, falling back to the default for an unknown one. */
function styleSpec(style) {
	return LABEL_STYLES[style] || LABEL_STYLES[DEFAULT_LABEL_STYLE];
}

/**
 * How deep each shown level counts as, and how many levels there are to
 * count — the two numbers every marker that counts rather than names is
 * drawn from.
 *
 * `renumber` off, a level is its own number and the hierarchy is all six,
 * which is what a marker has always said. On, a level is its ORDINAL among
 * the levels shown and the hierarchy is however many of them there are: with
 * H1 off, H2 is the first level there is, and with H3 off as well, H4 is the
 * second. So the marks count the hierarchy as it is drawn rather than the one
 * the file happens to be written in, which is the only one a reader can see.
 *
 * An ordinal rather than an offset from the shallowest level shown, because
 * the offset leaves a gap in the middle costing a mark that stands for
 * nothing — and *and so on and so forth* is the ordinal in his own words.
 *
 * The total is `LEVELS.length` where nothing is renumbered, so a filled share
 * is still in sixths, and never less than one: a run with no levels in it is
 * refused before this is asked, and a denominator of zero would be a silent
 * NaN rather than a refusal.
 */
function levelDepths(shown, renumber) {
	const depth = {};
	shown.forEach((n, i) => { depth[n] = renumber ? i + 1 : n; });
	return { depth, total: Math.max(1, renumber ? shown.length : LEVELS.length) };
}

/**
 * The text a marker carries for one level, with the slots it has not filled
 * where they are being shown.
 *
 * `slots` is how many marks every level carries — the deepest level shown, so
 * that the run is exactly as wide as the column already was. The full marks go
 * at the end the label is aligned to, because a marker is hung by that edge:
 * right-aligned, the run ends with them and the mark nearest the text is the
 * one that was already nearest the text; left-aligned, it begins with them and
 * they start on the column's left edge, which is where they already started.
 * So this adds the hollow marks rather than moving the solid ones.
 *
 * A style with no hollow twin, and a word, are given nothing to say: the run
 * is the level's own marks, exactly as before.
 *
 * `depth` is how deep the level counts as, which is its own number unless the
 * levels are being counted from the shallowest one shown. Renumbering happens
 * once, where the list of shown levels is known; from here down a marker is
 * drawn from a count and never asks which level it came from.
 *
 * `fillEnd` says which end of the hierarchy the SOLID marks are at — his ask
 * that a run can un-fill the way the circle already could. It is a mirror and
 * nothing else: the run is the same length, the solid marks sit at the same
 * edge, and only how many of them there are is turned round, so it costs no
 * width and the column never moves. 'emptier' fills the SHALLOWEST level and
 * leaves the deepest with one solid mark — one rather than none, because a
 * marker nobody can see is not a marker, which is the same reason the circle
 * is never blank at either end.
 *
 * It needs the slots, and the early return is where that is said: with no
 * hollow marks in the run there is nothing to trade, and reversing would
 * reverse the COUNTING rather than the filling, which is a different feature
 * and not one he asked for.
 */
function labelFor(depth, style, slots, align, fillEnd, deepest) {
	const spec = styleSpec(style);
	const count = Math.floor(Number(slots)) || 0;
	const emptier = fillEnd === 'emptier';
	/* A word is not a run: it names its level and has nothing to deplete. */
	if (!spec.marks) return spec.of(depth);

	/* How far down the hierarchy goes, which is what a level is mirrored
	 * against. A level deeper than that is not a state buildCss can produce —
	 * the deepest count IS the deepest level shown — but the mirror would go
	 * negative if one ever were, and a run of minus two marks throws. With
	 * nothing to mirror against, a level mirrors onto itself. */
	const basis = Math.max(1, Math.floor(Number(deepest)) || depth);
	/* Mirrored against whichever number the run is as long as — the levels
	 * there are for a run that shortens, the slots for one that hollows out.
	 * Clamping to the WRONG one of the two is how the first version of this
	 * went negative: `of(-4)` throws rather than drawing a shorter run. */
	const mirror = (top) => Math.max(1, Math.min(top, depth));

	if (!spec.empty || count <= 0) {
		/* No hollow marks in the run — the slots are hidden, or the style has
		 * no hollow twin. Depleting is then the run itself getting shorter as
		 * the hierarchy deepens, which is the same sentence said with what the
		 * run has: the deepest level is the emptiest, down to one mark. */
		return spec.of(emptier ? basis + 1 - mirror(basis) : depth);
	}
	/* With the slots shown the run keeps its length and trades a solid mark
	 * for a hollow one instead, so nothing about the column moves. */
	const filled = emptier ? count + 1 - mirror(count) : mirror(count);
	const full = spec.of(filled);
	const rest = spec.empty.repeat(count - filled);
	return align === 'left' ? full + rest : rest + full;
}

/**
 * A label as the rows it is drawn on.
 *
 * `height` is how many rows tall the block may be before a new column starts,
 * so 1 is the single row this has always drawn and 6 is one mark per row. The
 * count is fixed and the height is the constraint, which leaves the width:
 * `columns = ceil(marks / height)`, filled row by row. That keeps the block a
 * rectangle with at most one short row, where filling column by column would
 * leave a ragged edge down the side of every level that does not divide.
 *
 * A word is never arranged — `H4` split over two rows is not four of anything.
 */
function labelLines(depth, style, height, fill, slots, align, fillEnd, deepest) {
	const spec = styleSpec(style);
	const label = labelFor(depth, style, slots, align, fillEnd, deepest);
	const rows = Math.max(1, Math.min(MAX_STACK, Math.floor(height) || 1));
	if (!spec.marks || rows < 2 || label.length < 2) return [label];

	const columns = Math.ceil(label.length / rows);
	if (fill !== 'even') {
		/* Column by column: a column is filled to the height before the next
		 * is started, so the block is as tall as it is allowed to be and the
		 * last column is the short one. Read out row by row, a row holds one
		 * mark for each column that reaches it — which is every column near
		 * the top and fewer near the bottom. */
		const out = [];
		for (let r = 0; r < rows; r++) {
			let line = '';
			for (let c = 0; c < columns; c++) {
				const i = c * rows + r;
				if (i < label.length) line += label[i];
			}
			if (line) out.push(line);
		}
		return out;
	}
	/* Row by row: every row the same length, so the block is a rectangle with
	 * at most one short row — and shorter than the height allows whenever the
	 * marks divide into fewer rows than that. */
	const lines = [];
	for (let i = 0; i < label.length; i += columns) lines.push(label.slice(i, i + columns));
	return lines;
}

/** A CSS string literal. The label is ours, but quoting it is still right. */
function quote(text) {
	return '"' + String(text).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

/**
 * Several rows as one CSS string. `\A` is the only way to put a line break in
 * `content`, and the space after it is the escape's terminator — consumed by
 * the parser, so it is not a space at the head of the next row.
 */
function quoteLines(lines) {
	return '"' + lines
		.map((line) => String(line).replace(/\\/g, '\\\\').replace(/"/g, '\\"'))
		.join('\\A ') + '"';
}

/* Two decimals is finer than a device pixel at any marker size, and keeps the
 * data URI short enough to read in the inspector. */
const round2 = (n) => Math.round(n * 100) / 100;
/* Four decimals for an em that is multiplied before it is written: a spacing
 * of 0.18em at 105% is 0.189, and two decimals would quietly step the slider
 * in fives rather than in the steps it offers. */
const round4 = (n) => Math.round(n * 10000) / 10000;

/**
 * One square mark's box, in em of the marker's own size, at one proportion.
 *
 * The proportion is the height over the base, and the AREA is held at the
 * square's — his ask: *“instead of simply changing the height, it would allow
 * to change the total proportions but the area would stay the same”*. So the
 * two sides are the base scaled by the square root of the proportion, one up
 * and one down: their ratio is the proportion and their product is the base
 * squared, whatever the proportion turns out to be.
 *
 * A mark therefore keeps its WEIGHT while it changes its shape, which is what
 * makes the proportion a question about the shape alone — where moving the
 * height by itself made a tall mark four times the ink of a wide one, so the
 * run grew heavier as it grew taller and the two could not be told apart.
 *
 * What it costs is that the column now follows the proportion: a mark that is
 * taller is narrower, so the run claims less room beside the text. That is
 * unavoidable rather than chosen — a constant area and a constant width
 * together would leave the height constant too, which is the setting not
 * existing — and it is said in the setting's own description.
 */
function squareBox(ratio) {
	const scale = Math.sqrt(ratio > 0 ? ratio : 1);
	return { width: SQUARE_BASE / scale, height: SQUARE_BASE * scale };
}

/*
 * A run of squares, drawn.
 *
 * The rows arrive already arranged — the same `labelLines` every other run of
 * marks goes through — so this only has to place them: one cell per mark, the
 * rows hung on the end the label is aligned to, exactly as a stacked text
 * label's rows are. A hollow mark is the same rectangle stroked rather than
 * filled, inset by half the stroke so the line sits inside the cell instead of
 * straddling it.
 *
 * It is a MASK rather than a picture, because the colour has to stay the
 * level's: a `data:` URI cannot see `currentColor`, so the element is painted
 * in `currentColor` and this says which parts of it show. That also means the
 * tint and the opacity above reach the marks for free, exactly as they reach a
 * character.
 *
 * The box is the run's own size and the viewBox is the same rectangle, so
 * the stretch `mask-size: 100% 100%` performs is the identity — which is
 * true of the CONTENT box and of no other, so the rule that uses this has
 * to say which box it means. It said nothing for four versions, took the
 * border box by default, and drew the run half the heading's paragraph
 * spacing high.
 */
function squaresRun(lines, ratio, round, align, gap) {
	const mark = squareBox(ratio);
	const markW = mark.width;
	const markH = mark.height;
	const space = gap === undefined ? SQUARE_GAP : gap;
	const cell = markW + space;
	const rowH = markH + space;
	const cols = lines.reduce((w, line) => Math.max(w, line.length), 1);
	const width = round2(cols * cell - space);
	const height = round2(lines.length * rowH - space);
	const short = Math.min(markW, markH);
	const radius = short / 2 * round;
	const stroke = short * SQUARE_STROKE;

	const shapes = [];
	lines.forEach((line, row) => {
		const y = row * rowH;
		/* A short row hangs on the same edge as the label, or it would sit
		 * under the wrong end of the rows above it. */
		const runW = line.length * cell - space;
		const start = align === 'left' ? 0 : width - runW;
		for (let i = 0; i < line.length; i++) {
			const x = start + i * cell;
			const hollow = line[i] === SQUARE_HOLLOW;
			const inset = hollow ? stroke / 2 : 0;
			const r = Math.max(0, radius - inset);
			shapes.push("<rect x='" + round2(x + inset) + "' y='" + round2(y + inset) +
				"' width='" + round2(markW - inset * 2) +
				"' height='" + round2(markH - inset * 2) + "'" +
				(r ? " rx='" + round2(r) + "'" : '') +
				(hollow
					? " fill='none' stroke='black' stroke-width='" + round2(stroke) + "'/>"
					: " fill='black'/>"));
		}
	});

	const svg = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 " +
		width + ' ' + height + "'>" + shapes.join('') + '</svg>';
	return {
		width, height,
		url: 'url("data:image/svg+xml,' +
			svg.split('<').join('%3C').split('>').join('%3E') + '")',
	};
}

/* ------------------------------------------------------------- the rules --
 *
 * The markers, for one theme's settings, as CSS and nothing else.
 */
class HeadingRules {
	constructor(settings) {
		this.settings = settings;
	}

	/**
	 * How many rows a run of marks may occupy — one when stacking is off,
	 * which is the single row a label has always been drawn on. The stored
	 * height is left alone while it is off, so switching back returns to the
	 * block he had rather than to the default.
	 */
	effectiveStackHeight() {
		return this.settings.stack ? this.settings.stackHeight : 1;
	}

	/**
	 * Which levels are actually drawn. The theme is not asked about here: a
	 * rules object only exists where the module is live under one, so what is
	 * left is his own answers — which renderers, and which levels.
	 */
	shownLevels() {
		if (!this.settings.editing && !this.settings.reading) return [];
		return LEVELS.filter((n) => this.settings.levels[n - 1]);
	}

	/** Every selector meaning "a heading of level n", per enabled renderer. */
	selectorsFor(level) {
		const out = [];
		if (this.settings.editing) {
			out.push('.markdown-source-view.mod-cm6 .cm-line.HyperMD-header-' + level);
		}
		if (this.settings.reading) {
			out.push('.markdown-preview-view h' + level);
		}
		return out;
	}

	/**
	 * The single offset that places a marker, from the placement (where the
	 * label column is) and the alignment (where a label sits inside it).
	 * Percentages here resolve against the heading's padding box, so `100%`
	 * is its left edge — which the indent has pushed a slot away from the
	 * text, and that slot is what comes back off.
	 */
	markerOffset() {
		const indented = this.settings.placement === 'indent';
		/* `--hl-claim` is how far the marker has stepped aside for the arrow
		 * at the moment, and `--hl-reserve` is how much of that room the
		 * indent keeps — the same number under 'always', both nothing under
		 * the other two. A right-aligned marker is pushed further from the
		 * text by what it claims; a left-aligned one starts at the column's
		 * left edge, so it gives the reserved room back at the other end —
		 * which is why one reads `+ claim` and the other `reserve - claim`.
		 *
		 * Their difference is the whole of the behaviour: `reserve - claim`
		 * is how far past the heading's own left edge the marker hangs, so
		 * at rest the two are equal under every answer and the marker is
		 * flush, and stepping aside is the one moment they come apart. */
		if (this.settings.align === 'left') {
			/* The column begins exactly where an indented heading's own
			 * padding begins, so there it needs no offset beyond the room
			 * the indent is keeping; in the margin that same edge is a whole
			 * slot left of the text. */
			return indented
				? 'left: calc(var(--hl-reserve) - var(--hl-claim))'
				: 'left: calc(0px - var(--hl-slot) + var(--hl-reserve) - var(--hl-claim))';
		}
		return indented
			? 'right: calc(100% - var(--hl-slot) + var(--hl-gap) + var(--hl-claim))'
			: 'right: calc(100% + var(--hl-gap) + var(--hl-claim))';
	}

	/**
	 * The stylesheet, for the settings and one more input: whether Obsidian
	 * draws a fold arrow beside a heading at all.
	 *
	 * That stays an argument rather than a read of the app, for the reason
	 * it always was: it is already his Obsidian setting, and a switch here
	 * would be a second answer free to disagree with it. The theme is not an
	 * argument any more, because a rules object only exists where the module
	 * is live under one.
	 */
	buildCss(foldsHeadings) {
		const s = this.settings;
		const shown = this.shownLevels();
		if (!shown.length) return '';

		/* Two widths, and keeping them apart is what makes alignment sayable.
		 *   --hl-label  the column the labels themselves occupy — as wide as
		 *               the longest one in use, which for a run of marks is
		 *               the deepest level shown: six dots, not one
		 *   --hl-slot   that column plus the gap, and the arrow's room only
		 *               where it is deliberately being kept — which is what
		 *               an indented heading has to step over
		 * A left-aligned marker starts at the column's left edge and a
		 * right-aligned one ends at its right edge, so both are offsets into
		 * these two numbers rather than a third measurement. */
		const spec = styleSpec(s.label);
		/*
		 * How deep each level counts as, and how many levels there are to
		 * count. Renumbering is done HERE and nowhere else: this is the one
		 * place that knows which levels are shown, and everything below is
		 * handed a count and never asks which level produced it.
		 *
		 * A style that NAMES its level is never renumbered, whatever the
		 * setting says — `H2` renumbered to `H1` would not be a shorter run,
		 * it would be a wrong word — and the control is not drawn for one.
		 */
		const renumbers = s.countShown !== false && !spec.names;
		const { depth, total } = levelDepths(shown, renumbers);
		/*
		 * How many marks every level carries once the empty slots are shown:
		 * the deepest level SHOWN, which is the same number the column has
		 * always been sized to. Showing six where only four levels are marked
		 * would claim room for levels that are never drawn — the rule the
		 * column has followed since the beginning, asked of the run instead.
		 *
		 * It is the deepest COUNT rather than the deepest level, so that a
		 * renumbered run fills exactly the slots it has: with H1 off and the
		 * levels counted from H2, five marks and not six.
		 *
		 * Nothing is shown where the style has no hollow mark, so `slots` is 0
		 * for a word, for a hash and for a drawn shape. `deepest` is that same
		 * number asked unconditionally, because a depleting run needs to know
		 * how far down the hierarchy goes whether or not it has hollow marks
		 * to spend — it is what a level is mirrored against.
		 */
		const deepest = shown.reduce((d, n) => Math.max(d, depth[n]), 0);
		const slots = s.emptySlots && spec.marks && spec.empty ? deepest : 0;
		/* The column has to hold the widest *row* now, not the longest label:
		 * stacked, six dots three rows tall are two marks wide. */
		const lines = {};
		for (const n of shown) {
			lines[n] = labelLines(depth[n], s.label, this.effectiveStackHeight(), s.stackFill,
				slots, s.align, s.fillEnd, deepest);
		}
		const marksWide = (n) => Math.max(1, ...lines[n].map((line) => line.length));
		const widest = shown.reduce((w, n) => Math.max(w, marksWide(n)), 1);
		const stacked = shown.some((n) => lines[n].length > 1);
		const maxRows = shown.reduce((r, n) => Math.max(r, lines[n].length), 1);
		const pill = s.appearance === 'pill' && !spec.drawn;
		/*
		 * Whether the marker has been taken off the heading's own line and
		 * given one of its own. Everything that differs below reads this
		 * rather than the placement itself.
		 */
		const ownLine = onOwnLine(s.placement);

		/* Whether there is an arrow to get out of the way of at all, and
		 * whether the indent keeps its room. Folding off is his own Obsidian
		 * setting, and with it off no arrow is ever drawn, so there is nothing
		 * to keep room for either — the same question, asked once. */
		const folds = foldsHeadings !== false;
		/* On a line of its own a marker never meets the arrow: the arrow is
		 * drawn beside the heading's text, on the text's line, and the marker
		 * is not on it any more. So the question is not answered differently,
		 * it stops being asked — no room kept, nothing stepping aside, the
		 * arrow not moved, and the control not drawn. */
		const arrowRoom = folds && s.arrow !== 'never' && !ownLine;
		const claimsAlways = arrowRoom && s.arrow === 'always';
		/* Stepping aside and moving the arrow are both about the moment the
		 * arrow is there, and they are alternatives: the first moves ours,
		 * the second moves Obsidian's, so exactly one of them writes rules. */
		const stepsAside = arrowRoom && s.arrow === 'showing';
		const movesArrow = arrowRoom && s.arrow === 'outside';
		const renderers = RENDERERS.filter((r) => s[r.key]);
		/*
		 * The two numbers a run of squares is drawn from. The roundedness is a
		 * fraction of the roundest a mark can be, and the roundest is half its
		 * SHORT side: a radius resolved against each axis separately turns a
		 * tall mark into a lens rather than a stadium.
		 *
		 * They are read here rather than beside the drawing because the
		 * proportion decides how wide a mark is, and how wide a mark is decides
		 * the column — one measurement reaching both, so the room the marks
		 * claim and the marks drawn in it cannot come to disagree.
		 */
		const ratio = Math.round(s.squareRatio) / 100;
		const roundness = Math.round(s.squareRound) / 100;
		/*
		 * What one mark costs across, in em of the marker's size. For a
		 * written run it is what the glyph measures — deliberately an
		 * over-estimate, because this sizes the column and must not
		 * under-report — and for a drawn one it is exact: the mark's own base
		 * at this proportion, plus the gap that follows it.
		 */
		/*
		 * How far apart the marks sit, and what one mark therefore costs
		 * across. The setting is a multiplier of the spacing the spelling
		 * ships with, so at 100 every number below is the number it has
		 * always been — which is why no existing stylesheet moves.
		 *
		 * A written run spaces with `letter-spacing` and a drawn one with the
		 * gap in its own arithmetic: two mechanisms, one question, and the
		 * honest split is to let each say it in its own terms rather than
		 * inventing an abstraction over the two. What must not differ is the
		 * NUMBER, so both come from this one factor.
		 *
		 * A mark's own width is `width - spacing`, because a style's `width`
		 * includes the space that follows a mark; the column is that width
		 * plus the spacing actually in force.
		 */
		const gapFactor = spec.marks ? Math.max(0, Math.round(s.markGap) / 100) : 1;
		const spacing = round4(spec.spacing * gapFactor);
		const squareGap = round2(SQUARE_GAP * gapFactor);
		const markWidth = spec.widthAt
			? spec.widthAt(ratio, squareGap)
			: round4(round4(spec.width - spec.spacing) + spacing);
		/* A column wide enough for so many marks. One expression, asked twice:
		 * once for the widest level, which is the column every level shares,
		 * and once per level where each is fitted to its own. */
		const columnFor = (marks) => 'calc(' + s.size + 'px * ' + marks + ' * ' + markWidth +
			(pill ? ' + ' + s.size * 0.8 + 'px' : '') + ')';
		/* Fitting reaches a run of marks and nothing else — a word is the same
		 * width at every level, so the six declarations would all say the same
		 * number and the stylesheet would be longer for nothing. Showing the
		 * empty slots takes it away again, and exactly: every level then
		 * carries the same count, so there is no longer a narrower column to
		 * fit one to. The control is not drawn while they are shown, for the
		 * *listed and then quietly ignored* rule. */
		const fit = s.fitColumn && spec.marks && !slots;
		const label = columnFor(widest);
		/* A drawn marker has no text to put in a pill, and a circle inside a
		 * lozenge is two shapes saying one thing — so the appearance is not
		 * offered for it and not honoured either. */
		/*
		 * How tall a pill is: its own rows where each level has a column of
		 * its own, the deepest level's where they share one — the same
		 * question as its width, answered the same way, because a pill that
		 * varies in one dimension and not the other is the worst of both.
		 *
		 * It used to be the deepest level's under every answer, which is what
		 * he reported as *“very strangly shaped”*: with dots three rows tall
		 * an H1 carrying one mark was given a pill 81px tall on a 51px
		 * heading, so consecutive pills swallowed the lines between them and
		 * ran together into one vertical bar. Measured before the fix, at
		 * 34px: 81.6px of pill for one 23.8px row, and 107px for hashes.
		 */
		const pillHeightFor = (rows) => 'calc(' +
			(stacked ? Math.round(rows * spec.leading * 100) / 100 : 1) + 'em + 0.3em)';

		/*
		 * A run of squares, per level, drawn from the rows it is already
		 * arranged into. It is asked once per level here rather than twice
		 * below, because both the box and the mask are measurements of the
		 * same drawing and the two must not be able to disagree.
		 */
		const runs = {};
		if (spec.shape === 'squares') {
			for (const n of shown) {
				runs[n] = squaresRun(lines[n], ratio, roundness, s.align, squareGap);
			}
		}

		const out = [];
		out.push('/* Heading Levels — generated from the plugin\'s settings. */');
		out.push('body {');
		out.push('\t--hl-gap: ' + s.gap + 'px;');
		out.push('\t--hl-size: ' + s.size + 'px;');
		out.push('\t--hl-opacity: ' + (s.opacity / 100) + ';');
		out.push('\t--hl-label: ' + label + ';');
		out.push('}');

		/* The arrow's room differs between the two renderers, so it is a
		 * variable set on each renderer's own root and the marker rules stay
		 * one rule for both. `--hl-slot` is set here too, rather than on
		 * `body` where it used to be: a custom property's `var()`s are
		 * substituted where the property is *declared*, so on `body` it would
		 * resolve `--hl-arrow` against body and hand both modes the same
		 * number.
		 *
		 * `--hl-reserve` and `--hl-claim` are written from one expression on
		 * purpose: the room the indent keeps IS the room the marker rests in,
		 * so the resting marker is flush with the heading's own left edge
		 * whichever answer is in force. They come apart only where 'showing'
		 * moves the claim on hover, and a slot built on the reserve therefore
		 * never changes width — which is what stops the heading's text
		 * reflowing under the pointer. */
		/* Not written at all on a line of its own: `--hl-slot` is the width
		 * of a column there is not, and the three arrow variables answer a
		 * question that is no longer being asked. */
		if (!ownLine) for (const r of renderers) {
			const resting = claimsAlways ? 'var(--hl-arrow)' : '0px';
			out.push(r.root + ' {');
			out.push('\t--hl-arrow: ' + (arrowRoom ? r.arrow : 0) + 'px;');
			out.push('\t--hl-reserve: ' + resting + ';');
			out.push('\t--hl-slot: calc(var(--hl-label) + var(--hl-gap) + var(--hl-reserve));');
			out.push('\t--hl-claim: ' + resting + ';');
			out.push('}');
		}

		/* Stepping aside only while the arrow is there. The conditions are
		 * Obsidian's own, so the marker moves with the arrow rather than on a
		 * guess about when it might be drawn — including the hover media
		 * query, without which a device that cannot hover could leave a
		 * marker stuck aside for good. */
		if (stepsAside) {
			const hovered = [];
			const folded = [];
			for (const r of renderers) {
				for (const n of shown) {
					hovered.push(r.hover(n));
					folded.push(r.folded(n));
				}
			}
			out.push('');
			out.push('@media (hover: hover) {');
			out.push(hovered.join(',\n') + ' {');
			out.push('\t--hl-claim: var(--hl-arrow);');
			out.push('}');
			out.push('}');
			out.push(folded.join(',\n') + ' {');
			out.push('\t--hl-claim: var(--hl-arrow);');
			out.push('}');
		}

		/*
		 * Or the arrow steps outside instead, and nothing of ours moves.
		 *
		 * The shift is the whole SLOT — the label column and the gap — which
		 * is what puts the arrow's inner edge exactly where the marker's
		 * column begins, under either placement: an indented heading's text
		 * is a slot in from that edge and a marker in the margin hangs a slot
		 * out from it, so one number lands it flush in both. It has to clear
		 * the whole column rather than the ink in it, because which end of
		 * the column a label sits at is the alignment's to say. The arrow
		 * brings its own padding (5px in the editor, 6 in reading mode), so
		 * flush boxes still leave the icon clear of the marks.
		 *
		 * `translate` rather than `transform`, an inset or a margin, and each
		 * of the three reasons is a rule of its own:
		 *   — it is PAINT, so the heading's text cannot be dragged along with
		 *     it the way a margin on an element the app owns would drag it;
		 *   — it is RELATIVE, so it moves the arrow from wherever the theme
		 *     put it instead of replacing the theme's own positioning (and
		 *     the two renderers position it in different schemes anyway);
		 *   — and it is a property nothing else here is using. Obsidian
		 *     rotates a collapsed arrow with `transform`, and Blue Topaz —
		 *     his own theme — nudges it with another; `translate` composes
		 *     with both, where a `transform` of ours would be replaced by
		 *     theirs on exactly the folded heading the arrow stays on.
		 */
		if (movesArrow) {
			const arrows = [];
			for (const r of renderers) {
				for (const n of shown) arrows.push(r.indicator(n));
			}
			out.push('');
			out.push(arrows.join(',\n') + ' {');
			out.push('\ttranslate: calc(0px - var(--hl-slot));');
			out.push('}');
		}

		for (const level of shown) {
			const selectors = this.selectorsFor(level);
			if (!selectors.length) continue;

			const host = selectors.join(',\n');
			/*
			 * `::after` for the one placement whose marker has to come LAST in
			 * the heading's own flow, and `::before` for every other. That is
			 * forced rather than chosen: a static `::before` is always the first
			 * thing inside its parent, and the room a marker below the heading
			 * needs is room after the text.
			 *
			 * It is the one slot here that is not reliably ours, and that was
			 * measured rather than assumed. Two of his thirteen themes draw a
			 * heading's own decoration in it — Baseline's coloured heading band
			 * and Tokyo Night's divider, each behind a Style Settings switch —
			 * and an element has exactly one `::after`, so under either of those,
			 * with that switch on, one of the two decorations is drawn and the
			 * other is not. Nothing here is forced with `!important`: a theme
			 * drawing under its own headings has as good a claim to that slot as
			 * this has, `!important` in this file means a declaration that is not
			 * negotiable, and this one is — the way out is the other placement,
			 * or the theme's own switch.
			 */
			const pseudo = s.placement === 'below' ? '::after' : '::before';
			const marker = selectors.map((sel) => sel + pseudo).join(',\n');
			/* Like its heading means the colour the heading HAS, which the
			 * marker is handed by inheritance — not `--hN-color`, which is
			 * only one way a theme can colour a heading. Ukiyo defines none
			 * of the six, so its headings are the body text colour and a
			 * marker reading the variable fell back to faint: the switch on
			 * drew exactly what the switch off drew (v1.15.2, his report).
			 * `inherit` rather than leaving it unsaid, so a theme's own rule
			 * for a heading's `::before` cannot answer in its place. */
			const colour = s.colourByLevel ? 'inherit' : 'var(--text-faint)';

			out.push('');
			/* What the HEADING itself is told, which on a line of its own can be
			 * nothing at all — so the rule is not written rather than written
			 * empty. A generated stylesheet has no reason to say nothing out loud. */
			const decls = [];
			/* An absolute child is a claim about its parent — but only an
			 * absolute one. On its own line the marker is in the flow, so the
			 * heading is left exactly as the theme laid it out. */
			if (!ownLine) decls.push('\tposition: relative;');
			if (fit) {
				/* This level's own column, and the slot rebuilt on it.
				 *
				 * The slot has to be RE-DECLARED here rather than left to
				 * inherit: a custom property's `var()`s are substituted where
				 * the property is DECLARED, so the one on the renderer's root
				 * resolves `--hl-label` against the root and would hand every
				 * level the widest column however narrow its own label is.
				 * That is the same rule that took `--hl-slot` off `body` when
				 * the two renderers turned out to need different arrows. */
				decls.push('\t--hl-label: ' + columnFor(marksWide(level)) + ';');
				if (!ownLine) decls.push('\t--hl-slot: calc(var(--hl-label) + var(--hl-gap) + var(--hl-reserve));');
			}
			if (s.placement === 'indent') decls.push('\tpadding-inline-start: var(--hl-slot);');
			if (decls.length) {
				out.push(host + ' {');
				for (const d of decls) out.push(d);
				out.push('}');
			}

			out.push(marker + ' {');
			/* A drawn marker carries no text: the run's tokens are read by the
			 * painter below and must not reach the stylesheet. */
			out.push('\tcontent: ' + (spec.drawn ? '""' : quoteLines(lines[level])) + ';');
			if (ownLine) {
				/*
				 * A line of its own, taken out of the heading's own content box
				 * IN THE FLOW — which is the whole of the mechanism. The heading
				 * grows by exactly the marker and the gap, the way an indented
				 * heading grows by the column, so nothing is overlapped, nothing
				 * is clipped, and no spacing of Obsidian's or of a theme's is
				 * restated or painted over.
				 *
				 * The gap is the same setting turned a quarter turn: *Gap* asks
				 * how far the marker sits from the heading, and which direction
				 * that is in is the placement's business rather than its own.
				 */
				out.push('\tmargin-block-' + (s.placement === 'above' ? 'end' : 'start') +
					': var(--hl-gap);');
				/*
				 * The column is still the column, and alignment still says which
				 * end of it a label hangs from — so a shorter run rests where it
				 * rested, and turning *Fit the column to each level* off still
				 * lines every level up on one edge. What is gone is only the
				 * indent: the column now begins where the heading's text begins.
				 *
				 * A written run is given the column as its box and puts its ink at
				 * one end of it; a drawn one cannot, its box BEING the drawing, so
				 * it is moved to that end by the difference instead. One claim,
				 * two boxes, and the difference is zero wherever the column is
				 * fitted to the drawing it holds.
				 */
				if (spec.drawn) {
					const wide = (runs[level] ? runs[level].width : 1) + 'em';
					out.push('\twidth: ' + wide + ';');
					out.push('\theight: ' + (runs[level] ? runs[level].height : 1) + 'em;');
					if (s.align !== 'left') {
						out.push('\tmargin-inline-start: calc(var(--hl-label) - ' + wide + ');');
					}
				} else if (pill) {
					out.push('\theight: ' + pillHeightFor(fit ? lines[level].length : maxRows) + ';');
					out.push('\twidth: var(--hl-label);');
					out.push('\tjustify-content: center;');
				} else {
					out.push('\twidth: var(--hl-label);');
					out.push('\tjustify-content: ' + (s.align === 'left' ? 'flex-start' : 'flex-end') + ';');
				}
			} else {
				out.push('\tposition: absolute;');
				/* Placement says where the label column is; alignment says where a
				 * label sits inside it. They are separate questions, so every one
				 * of the four answers is one offset, and a marker is hung by
				 * exactly one edge — the other stays `auto`, or the marker would
				 * be stretched to the column's width and take its pill with it.
				 *
				 * Right: the marker *ends* a gap before the text, so the mark
				 * nearest the heading is always the same distance from it.
				 * Left: the marker *begins* at the column's left edge, so labels
				 * of different lengths start together and reach towards the text. */
				out.push('\t' + this.markerOffset() + ';');
				/* Sit on the middle of the heading's own line, whatever that
				 * heading's font size is — and, for one that wraps, on the middle
				 * of the block.
				 *
				 * The line is not the box. A heading carries the paragraph
				 * spacing above it as *padding* (`--p-spacing` in the editor, and
				 * none at all on a heading that follows another), so a marker
				 * stretched over the padding box and centred in it rides exactly
				 * half that padding high — 8px here, on some headings and not
				 * others, which is exactly how it looked.
				 *
				 * `padding-block: inherit` is the one thing CSS offers for this:
				 * a pseudo-element takes its parent's *computed* padding, so the
				 * content box it centres in is the text's own region, whatever
				 * that padding turns out to be. Nothing restates Obsidian's rule,
				 * which is the point — a theme with its own heading spacing, and
				 * the one heading in a note that has none, are both right without
				 * being mentioned. Each branch writes `top` once: a rule that
				 * declares a property twice keeps the last quietly, and the
				 * stacked `white-space` is what that costs when it goes wrong. */
				out.push('\ttop: 0;');
				out.push('\tbottom: 0;');
				if (spec.drawn) {
					/*
					 * A drawn marker is a box of its own size, so it has to be
					 * put on the text's line rather than stretched over the
					 * heading. `top: 0; bottom: 0` with a height set is
					 * over-constrained, so the browser drops `bottom` and the
					 * shape hangs from the top of the heading's box; the
					 * inherited paragraph spacing, with auto margins splitting
					 * what is left, lands the CONTENT box on the text's centre.
					 * The shape is painted on that content box below, and that
					 * is the whole of the claim.
					 *
					 * It takes that spacing on BOTH edges where the pill
					 * beneath takes it on the block-start edge alone, and the
					 * pill's own reason is exactly why they differ: a pill's
					 * paint IS its padding box, so it cannot inherit a bottom
					 * padding without painting it, where a drawn marker's paint
					 * is stopped at its content box and cannot reach one.
					 * Taking both is what makes the centring exact rather than
					 * nearly exact — with the padding on one edge the content
					 * box lands half the OTHER edge's padding low, which is
					 * zero in Obsidian's editor today and is therefore a fact
					 * about Obsidian rather than anything this file may lean
					 * on.
					 */
					out.push('\twidth: ' + (runs[level] ? runs[level].width : 1) + 'em;');
					out.push('\theight: ' + (runs[level] ? runs[level].height : 1) + 'em;');
					out.push('\tmargin-block: auto;');
					out.push('\tpadding-block: inherit;');
				} else if (pill) {
					/* A pill paints a background, and the background is painted
					 * on the box that carries the padding — so it cannot both
					 * inherit the heading's padding and hug its own label. It
					 * takes that padding on the block-start edge alone and is
					 * centred by auto margins, which split what is left over:
					 * with the padding all on one side, that lands the content on
					 * the text's centre exactly. Its width is the label column,
					 * so the room the label breathes in is inside the painted box
					 * rather than padding outside it. */
					out.push('\theight: ' + pillHeightFor(fit ? lines[level].length : maxRows) + ';');
					out.push('\tmargin-block: auto;');
					out.push('\tpadding-block-start: inherit;');
					out.push('\twidth: var(--hl-label);');
					out.push('\tjustify-content: center;');
				} else {
					out.push('\tpadding-block: inherit;');
				}
			}
			out.push('\tdisplay: flex;');
			out.push('\talign-items: center;');
			/* A drawn marker is given none of the text shaping — a leading, an
			 * alignment inside the line and a letter-spacing are all answered by
			 * the drawing itself, which is the reason it is drawn rather than
			 * set. The SIZE is the exception, and it is load-bearing: a drawn
			 * marker's box is measured in em, so this declaration is what makes
			 * *Size* reach the drawing at all. Measured when it did not — a
			 * 0.8em run came out 17.6px against the heading's own 22px em rather
			 * than 12px against the marker's 15px, and the auto margins then
			 * centred a box of the wrong height. It keeps its place in the order
			 * rather than moving above the guard, so the stylesheet a written
			 * label gets is byte-identical to the one it got before. */
			if (!spec.drawn) out.push('\tfont-family: var(--font-interface);');
			out.push('\tfont-size: var(--hl-size);');
			if (!spec.drawn) {
			out.push('\tfont-weight: 600;');
			out.push('\tfont-style: normal;');
			/* Stacked, the rows are real line breaks in `content`, so the box
			 * is as tall as the leading times the rows — and each row is put
			 * on the same side as the label as a whole, or a short last row
			 * would sit under the wrong edge of the ones above it. */
			/* One white-space, not two. `pre` keeps the line breaks and does
			 * not wrap either, so it covers what `nowrap` was here for — and
			 * a rule that declares a property twice keeps only the last, in
			 * silence, which is how this shipped stacked labels drawn on one
			 * line with the breaks rendered as spaces. */
			out.push('\twhite-space: ' + (stacked ? 'pre' : 'nowrap') + ';');
			if (stacked) {
				out.push('\tline-height: ' + spec.leading + 'em;');
				out.push('\ttext-align: ' + (s.align === 'left' ? 'left' : 'right') + ';');
			} else {
				out.push('\tline-height: 1;');
			}
			out.push('\tletter-spacing: ' + spacing + 'em;');
			/* letter-spacing is added after the *last* character too, so it
			 * would sit between the marker and the heading and quietly widen
			 * the gap — by a hair for a word, visibly for spaced-out dots.
			 * A pill needs none of this: its box is the label column rather
			 * than the label, so the trailing space falls inside the pill
			 * instead of between the pill and the text, and taking the width
			 * back off would move the whole pill instead. */
			/* And it is taken back only where there is something beside the
			 * marker to be separated from. On a line of its own there is not:
			 * the space after the last mark falls inside the column, which was
			 * measured to include it, so a right-aligned run still ends where
			 * its column does and every level still ends on one edge. */
			if (!pill && !ownLine) out.push('\tmargin-inline-end: -' + spacing + 'em;');
			/* Inside a pill the trailing space cannot be taken off the box —
			 * the box is the painted pill, and pulling its edge in would move
			 * the pill rather than the marks. So the marks are pushed back
			 * instead: a row centred in a box that is a trailing space wider
			 * than its ink sits exactly half a space left of centre, and
			 * indenting by a whole space moves it exactly half a space right.
			 * Measured at 34px before the fix: 13.6px of pill to the left of
			 * the dots and 19.7px to the right of them.
			 *
			 * `each-line` is what carries it to a stacked label, whose rows
			 * are real line breaks — a plain indent reaches the first row only
			 * and would step it away from the rows under it, which is worse
			 * than the thing being fixed. Chrome 150 has it (checked by
			 * rendering rather than by asking `CSS.supports`, which only says
			 * a value parses). The one case it cannot reach is a stacked label
			 * aligned RIGHT: an indent moves where a line starts, and a
			 * right-aligned line ends where it ends — so half a letter-space
			 * survives there, 1.35px at his size, and is left rather than
			 * chased, since the only exact cure is taking the spacing out of
			 * the run, and the spacing is what makes a run countable. */
			if (pill && spacing) {
				out.push('\ttext-indent: ' + spacing + 'em each-line;');
			}
			out.push('\tfont-variant-numeric: tabular-nums;');
			}
			out.push('\tcolor: ' + colour + ';');
			if (spec.drawn) {
				/*
				 * A circle filled by as many parts as there are levels to
				 * count, drawn rather than written.
				 *
				 * The share is a conic gradient in `currentColor`, so the
				 * level's own tint and the opacity above reach it for free.
				 * The empty part keeps a hairline ring, or the shallowest
				 * level would read as a stray wedge rather than as a circle
				 * with something in it.
				 *
				 * It is CLIPPED to a circle rather than rounded with
				 * `border-radius`, and that is the one thing here that had to
				 * be got right: the paint must stop at the CONTENT box (so the
				 * heading's inherited paragraph spacing is not painted) while
				 * a radius shapes the BORDER box, and the two are not the same
				 * rectangle — rounding gives an ellipse with its ends sliced
				 * off. `clip-path` takes a reference box, so it shapes the
				 * very rectangle it clips to, whatever the padding turns out
				 * to be. The pill is the same sentence with a stadium in place
				 * of the circle; it used to be said here with a mask and there
				 * with a radius, and only one of the two was right.
				 */
				/* The share is over the levels there are to count — all six,
				 * or the ones shown where they are counted from the shallowest
				 * one. A circle is not a run of marks, but it answers the same
				 * question a run of marks answers, so it follows the same
				 * count: with H1 off, the shallowest heading is a fifth full
				 * rather than two sixths, and the deepest is still whole. */
				const share = s.fillEnd === 'emptier'
					? (total + 1 - depth[level]) : depth[level];
				if (spec.shape === 'squares') {
					/*
					 * A run of squares. The element is painted in
					 * `currentColor` — so the level's tint and the opacity
					 * above reach it exactly as they reach a character —
					 * and the mask says which parts of it show. A `data:`
					 * URI cannot see `currentColor`, which is why the
					 * drawing is the mask and not the picture.
					 *
					 * `mask-size: 100% 100%` over a viewBox that IS the box
					 * makes the stretch the identity, so the marks are the
					 * size the arithmetic says at any marker size — and
					 * `mask-origin` is what says WHICH box, which is the
					 * half that was missing. A mask is positioned on the
					 * BORDER box by default, and this element's border box
					 * is the run PLUS the heading's inherited paragraph
					 * spacing, so the drawing was being fitted into a
					 * rectangle taller than the one its viewBox describes.
					 * It kept its size rather than stretching — an SVG
					 * scales uniformly and centres itself in a viewport of
					 * another shape — and so it simply rode half that
					 * spacing high. Measured on a real heading in his
					 * window: ink centred 7.55px above the text it belongs
					 * to, in editing mode alone, because there the spacing
					 * is a padding where reading mode makes it a margin and
					 * the two boxes coincide.
					 *
					 * So the origin is named, exactly as the circle beside
					 * it names its own two. The paint is stopped at that
					 * same box rather than left to the mask happening to be
					 * transparent outside it — which would be the drawing's
					 * tiling standing in for a claim about where the ink
					 * may go.
					 */
					out.push('\tbackground-color: currentColor;');
					out.push('\tbackground-clip: content-box;');
					out.push('\tmask-image: ' + runs[level].url + ';');
					out.push('\tmask-origin: content-box;');
					out.push('\tmask-size: 100% 100%;');
					out.push('\tmask-repeat: no-repeat;');
				} else {
					const turn = Math.round(share / total * 10000) / 10000;
					out.push('\tbackground-origin: content-box;');
					out.push('\tbackground-image: conic-gradient(currentColor ' + turn +
						'turn, #0000 0), radial-gradient(circle closest-side, ' +
						'#0000 calc(100% - 1px), currentColor 0);');
					out.push('\tbackground-repeat: no-repeat;');
					out.push('\tclip-path: circle(closest-side) content-box;');
				}
			}
			out.push('\topacity: var(--hl-opacity);');
			out.push('\tpointer-events: none;');
			out.push('\tuser-select: none;');
			out.push('\t-webkit-user-select: none;');
			if (pill) {
				out.push('\tbackground: var(--background-modifier-hover);');
				/*
				 * One declaration does both jobs, and it has to be one: the
				 * paint must stop at the CONTENT box, or it reaches up over
				 * the paragraph spacing the inherited padding is standing in
				 * for — and the corners must be rounded on that same box.
				 *
				 * `border-radius` cannot do the second, which is what he
				 * reported: a radius is resolved against the BORDER box, so
				 * clipping the paint to the content box cut the top of that
				 * rounding away and left a flat edge with two square corners
				 * over two round ones — a shield. The comment that used to sit
				 * here said a radius larger than the pill is *a stadium at
				 * every corner instead*, which names the mechanism and then
				 * asserts it away: 999px rounds the border box as hard as it
				 * likes, and the clip still takes the top of it off. Measured
				 * in his own window, editing mode: `.cm-line` padding-top 16px
				 * under a 25.5px pill, so a sixth of the shape was cut.
				 *
				 * `clip-path` takes a reference box, so it rounds the very
				 * rectangle it clips to. Reading mode never showed this
				 * because a heading there is spaced with a MARGIN, which is
				 * outside the box, so its inherited padding is zero and the
				 * two rectangles coincide.
				 */
				out.push('\tclip-path: inset(0 round 999px) content-box;');
			}
			out.push('}');
		}

		return out.join('\n') + '\n';
	}

	/**
	 * The H1 underline, as a stylesheet of its own.
	 *
	 * Separate from `buildCss` because it is a separate claim: the markers can
	 * be off, H1 can carry no marker, and neither says anything about this.
	 *
	 * By default it is an underline of the TEXT — `text-decoration` — because
	 * that is what he first asked for; a rule under the whole heading is the
	 * other answer to *Underline reaches*, below.
	 *
	 * In editing mode it is put on the text's own spans rather than on the
	 * line, for two reasons measured off his editor: the line also holds the
	 * `#` when the cursor is on it (`cm-formatting`, left alone here), and a
	 * decoration set on a block is propagated into every in-flow child — which
	 * would underline a marker drawn on a line of its own. Reading mode has no
	 * such span, the words being the heading's own text, so there it is the
	 * `h1`; the fold arrow is an icon and carries no text to underline. The
	 * one case that remains is a WRITTEN marker on a line of its own on an H1
	 * in reading mode, which the underline reaches as well — named rather than
	 * chased, since an H1 carrying its own marker is already told apart from
	 * the title, which is the whole of what this is for.
	 *
	 * Longhands only, and at full intensity the colour is not set:
	 * `currentColor` is the heading's own, so a theme that tints its H1 gets
	 * an underline in that tint. Below full it is that same colour mixed
	 * toward transparent, so the tint is kept and only its strength moves.
	 *
	 * **Across the page** (v1.15.0) is the other reading of his note: *“one
	 * horizontal line placed under the heading that always stretches the span
	 * of the file (like a `---`)”*. That is a rule under the heading's BOX
	 * rather than under its words, so it is a bottom border on the line in
	 * editing mode and on the `h1` in reading mode — the box a `---` spans
	 * too, the text column, whatever the heading says and however short.
	 * A border rather than a shadow or a background image because those are
	 * what his themes paint headings with (Stenopaper's spill is two box
	 * shadows) and a border is what an `hr` is. It takes its own thickness
	 * in height, the way a `---` does, and nothing else: no padding is
	 * written, since Blue Topaz pads every heading line from below and a gap
	 * of ours would replace its spacing rather than join it. On the line the
	 * propagation problem the words have does not arise — a border is not
	 * inherited — so a marker on a line of its own simply sits above it.
	 */
	underlineCss() {
		const s = this.settings;
		if (!s.underlineH1) return '';
		const thickness = s.underlineThickness + 'px';
		const colour = s.underlineIntensity < 100
			? 'color-mix(in srgb, currentColor ' + s.underlineIntensity + '%, transparent)'
			: null;
		const out = [UNDERLINE_MARK];
		if (s.underlineSpan === 'page') {
			out.push(UNDERLINE_RULE_SELECTORS.join(',\n') + ' {');
			out.push('\tborder-bottom-style: solid;');
			out.push('\tborder-bottom-width: ' + thickness + ';');
			out.push('\tborder-bottom-color: ' + (colour || 'currentColor') + ';');
		} else {
			out.push(UNDERLINE_SELECTORS.join(',\n') + ' {');
			out.push('\ttext-decoration-line: underline;');
			out.push('\ttext-decoration-thickness: ' + thickness + ';');
			out.push('\ttext-underline-offset: 0.2em;');
			if (colour) out.push('\ttext-decoration-color: ' + colour + ';');
		}
		out.push('}', '');
		return out.join('\n');
	}
}

/*
 * What an underlined H1 is, in each renderer. The editing selector names the
 * text's spans and leaves out the formatting mark, so `# Title` shown in
 * source mode underlines the title and not the hash.
 */
const UNDERLINE_SELECTORS = [
	'.markdown-source-view.mod-cm6 .cm-line.HyperMD-header-1 .cm-header-1:not(.cm-formatting)',
	'.markdown-preview-view h1',
];
/*
 * And what a rule across the page is drawn on: the heading's whole box —
 * the editor's line, the reading view's `h1` — each as wide as the column.
 */
const UNDERLINE_RULE_SELECTORS = [
	'.markdown-source-view.mod-cm6 .cm-line.HyperMD-header-1',
	'.markdown-preview-view h1',
];
const UNDERLINE_MARK = '/* Headings — H1 underlined. */';

/* ---------------------------------------------------------- the controls --
 *
 * As with the caret: no master switch and no list of themes, both of which the
 * host answers one level up.
 */
class HeadingControls {
	constructor(api) {
		this.api = api;
		this.plugin = new HeadingRules(api.settings);
	}

	/*
	 * Two pages, from his note *Refactoring Heading levels*: the module is
	 * *Headings*, its main page stays general, and the markers have a page of
	 * their own inside it.
	 *
	 * Which page is open is the SURFACE's to remember, not the theme's — it is
	 * where he is on the screen rather than anything about the vault — so it
	 * lives in `api.state`, a bag each surface keeps across its own redraws.
	 * A surface that hands none gets a fresh one and opens on the main page.
	 *
	 * The markers' page is only reachable while the markers are on, for the
	 * rule every other control here follows: a page of settings that change
	 * nothing is a page that is listed and then quietly ignored.
	 */
	display() {
		const state = this.state();
		if (state.page === 'levels' && this.api.settings.markers) this.displayLevels();
		else this.displayMain();
	}

	state() {
		if (!this.api.state) this.api.state = {};
		return this.api.state;
	}

	/** Open a page, and draw the tab again on it. */
	showPage(page) {
		this.state().page = page;
		this.api.redraw();
	}

	displayMain() {
		const containerEl = this.api.el;
		const s = this.api.settings;

		/* How the line is drawn — asked only while there is a line, the rule
		 * every control here follows, so the switch is the group's header. */
		const underline = optionGroup(this.api, containerEl, {
			id: 'headings.underline', name: 'Underline H1', open: true,
			desc: 'Draw a line under the text of every H1, so it cannot be mistaken for ' +
				'the note’s own title where the theme sets the two alike — without ' +
				'giving H1 a marker. It is drawn whether or not the level markers are on.',
			toggle: { value: s.underlineH1, onChange: async (v) => {
				s.underlineH1 = v;
				await this.api.save();
				this.api.redraw();
			} },
		});
		if (underline) {
			new Setting(underline)
				.setName('Underline reaches')
				.setDesc('Under the words of the H1 only, or one line across the whole ' +
					'width of the page, the way a --- does.')
				.addDropdown((d) => d
					.addOption('words', 'Under the words')
					.addOption('page', 'Across the page')
					.setValue(s.underlineSpan)
					.onChange(async (v) => {
						s.underlineSpan = oneOf(v, UNDERLINE_SPANS, 'words');
						await this.api.save();
					}));

			new Setting(underline)
				.setName('Underline thickness')
				.setDesc('How thick the line is, in pixels.')
				.addSlider((sl) => sl
					.setLimits(UNDERLINE_THICKNESS.min, UNDERLINE_THICKNESS.max,
						UNDERLINE_THICKNESS.step)
					.setValue(s.underlineThickness)
					.setDynamicTooltip()
					.onChange(async (v) => {
						s.underlineThickness = v;
						await this.api.save();
					}));

			new Setting(underline)
				.setName('Underline strength')
				.setDesc('Underline opacity, as a percentage.')
				.addSlider((sl) => sl
					.setLimits(STRENGTH.min, STRENGTH.max, STRENGTH.step)
					.setValue(s.underlineIntensity)
					.setDynamicTooltip()
					.onChange(async (v) => {
						s.underlineIntensity = v;
						await this.api.save();
					}));
		}

		/* The way into the markers' page and their switch, on one row: the
		 * switch is the first question that page would ask, and with it off
		 * there is no page to go to — so the arrow comes and goes with it. */
		const row = new Setting(containerEl)
			.setName('Heading levels')
			.setDesc('A marker beside every heading saying which level it is — H1 to H6, ' +
				'a run of dots or squares, or a circle filling up.');
		if (s.markers) {
			row.addExtraButton((b) => b
				.setIcon('chevron-right')
				.setTooltip('Open heading levels')
				.onClick(() => this.showPage('levels')));
		}
		row.addToggle((t) => t.setValue(s.markers).onChange(async (v) => {
			s.markers = v;
			await this.api.save();
			this.api.redraw();
		}));
	}

	displayLevels() {
		const root = this.api.el;
		let containerEl = root;
		const s = this.api.settings;
		const spec = styleSpec(s.label);
		const group = (o) => optionGroup(this.api, root, o);

		/* Where he is and the way back, first — a page inside a tab is only a
		 * page if it says which one it is. */
		new Setting(containerEl)
			.setName('Heading levels')
			.setHeading()
			.setClass('at-page-head')
			.addExtraButton((b) => b
				.setIcon('arrow-left')
				.setTooltip('Back to Headings')
				.onClick(() => this.showPage('main')));

		/* The spelling, and the questions only that spelling can be asked. */
		containerEl = group({ id: 'headings.label', name: 'What a marker says', open: true });

		new Setting(containerEl)
			.setName('Label')
			.setDesc('How a level is spelled.')
			.addDropdown((d) => d
				.addOption('letter', 'H1, H2, H3 …')
				.addOption('number', '1, 2, 3 …')
				.addOption('hash', '#, ##, ### …')
				.addOption('dots', '•, ••, ••• …')
				.addOption('squares', '▪, ▪▪, ▪▪▪ …')
				.addOption('circle', 'A circle that fills up')
				.setValue(s.label)
				.onChange(async (v) => {
					s.label = v;
					await this.api.save();
					/* Stacking only exists for a run of marks, and an option
					 * that is listed and then quietly ignored is worse than
					 * one that is absent — so the tab is drawn again. */
					this.api.redraw();
				}));

		/* The two questions a shape with sides and corners can be asked and a
		 * circle cannot, so they are drawn only for the one that has them. */
		if (styleSpec(s.label).shape === 'squares') {
			new Setting(containerEl)
				.setName('Proportion')
				.setDesc('Each mark\u2019s height, as a percentage of its base \u2014 100 is a ' +
					'square, less is a wide dash and more is a tall bar. Each mark keeps ' +
					'the area it has at 100, so it changes shape without getting heavier: ' +
					'a taller one is narrower to the same degree, reaches into the lines ' +
					'above and below, and leaves the run a little less room to claim ' +
					'beside the text.')
				.addSlider((sl) => sl
					.setLimits(SQUARE_RATIO.min, SQUARE_RATIO.max, SQUARE_RATIO.step)
					.setValue(s.squareRatio)
					.setDynamicTooltip()
					.onChange(async (v) => {
						s.squareRatio = v;
						await this.api.save();
					}));

			new Setting(containerEl)
				.setName('Roundedness')
				.setDesc('How far each mark’s corners are rounded, as a percentage of the ' +
					'roundest they go. At 0 they are sharp; at 100 the short sides are ' +
					'half-circles, which on a square is a dot.')
				.addSlider((sl) => sl
					.setLimits(SQUARE_ROUND.min, SQUARE_ROUND.max, SQUARE_ROUND.step)
					.setValue(s.squareRound)
					.setDynamicTooltip()
					.onChange(async (v) => {
						s.squareRound = v;
						await this.api.save();
					}));
		}

		/*
		 * How far apart the marks in a run sit. It is asked of a run of marks
		 * and nothing else: a word's letter-spacing is legibility rather than
		 * the spacing of a list, and a circle is one shape with nothing beside
		 * it to be spaced from.
		 *
		 * The number is a percentage of what the spelling ships with rather
		 * than a distance, because a dot wants air and a hash wants almost
		 * none — so an absolute number would be right for one spelling and
		 * wrong for the others, and he would have to know which.
		 */
		if (styleSpec(s.label).marks) {
			new Setting(containerEl)
				.setName('Space between the marks')
				.setDesc('How far apart the marks in a run sit, as a percentage of the spacing ' +
					'the spelling ships with. At 100 they are spaced as the style was drawn ' +
					'to be; at 0 they sit against each other. It moves the column with them, ' +
					'since the room a run claims is what the marks in it measure.')
				.addSlider((sl) => sl
					.setLimits(MARK_GAP.min, MARK_GAP.max, MARK_GAP.step)
					.setValue(s.markGap)
					.setDynamicTooltip()
					.onChange(async (v) => {
						s.markGap = v;
						await this.api.save();
					}));
		}

		/*
		 * Counting from the shallowest level shown, for a marker that counts
		 * at all. A style that NAMES its level is not asked, which is his own
		 * exception: renumbering `H2` would not shorten a run, it would print
		 * the wrong word.
		 *
		 * It is drawn whether or not a level is currently turned off, unlike
		 * *Fit the column to each level*, which goes away when the empty slots
		 * take its job. The difference is where the inertness comes from: one
		 * switch says the other has nothing to do, where here it is the
		 * default state of six switches in a section further down — so a
		 * control that appeared only once he had turned a level off would be a
		 * question he could not find until after he had asked it.
		 */
		/* How a marker counts: from where, how many slots, which end is full.
		 * Drawn only for a spelling that is asked at least one of the three. */
		if (!spec.names || spec.empty || spec.shape === 'circle' || spec.marks) {
			containerEl = group({ id: 'headings.counting', name: 'Counting' });
		}

		if (!styleSpec(s.label).names) {
			new Setting(containerEl)
				.setName('Count only the levels shown')
				.setDesc('A marker counts from the shallowest level that still carries one, ' +
					'rather than from H1 \u2014 so with H1 turned off an H2 carries one mark and ' +
					'an H6 carries five. A level switched off in the middle closes the gap the ' +
					'same way. While every level is shown there is nothing to renumber.')
				.addToggle((tg) => tg.setValue(s.countShown !== false).onChange(async (v) => {
					s.countShown = v;
					await this.api.save();
				}));
		}

		/*
		 * The slots a level has not filled, for a style that has a hollow mark
		 * to spell one with. Redrawn on change, because showing them makes
		 * every level's column the same width and leaves *Fit the column to
		 * each level* with nothing to fit.
		 */
		if (styleSpec(s.label).empty) {
			new Setting(containerEl)
				.setName('Show the empty slots')
				.setDesc('Every level carries as many marks as the deepest one shown, with the ' +
					'ones past its own level left hollow \u2014 so an H1 is one full mark and ' +
					'five empty ones. The full marks stay where they were; the hollow ones ' +
					'fill the rest of the column. Every level is then the same width, so there ' +
					'is nothing left to fit a column to.')
				.addToggle((t) => t.setValue(s.emptySlots).onChange(async (v) => {
					s.emptySlots = v;
					await this.api.save();
					this.api.redraw();
				}));
		}

		/*
		 * Which end of the hierarchy is the solid one. It is asked of the
		 * circle and of every run of marks — his ask, that the dots and
		 * the squares be able to un-fill the way the circle already could, and
		 * then that they go on doing it with the empty slots hidden.
		 *
		 * One setting rather than two or three, because a circle a fifth full,
		 * a run of one solid mark in five slots and a run of one mark where
		 * the shallowest has five are one sentence in three shapes: the shape
		 * answering the question is not part of the question. It is drawn
		 * under the slots switch because that switch decides WHICH of the two
		 * ways a run says it, which is the nearest thing to a caveat it has.
		 */
		if (styleSpec(s.label).shape === 'circle' || styleSpec(s.label).marks) {
			new Setting(containerEl)
				.setName('Which end is full')
				.setDesc('The marker can fill up as the headings get deeper, or empty out as ' +
					'they do. With the empty slots shown a run trades a solid mark for a ' +
					'hollow one; with them hidden the run itself gets shorter. Neither end is ' +
					'ever blank, because a marker nobody can see is not a marker, so the ' +
					'empty end always keeps one solid mark.')
				.addDropdown((d) => d
					.addOption('fuller', 'Fuller the deeper it goes \u2014 the deepest is full')
					.addOption('emptier', 'Emptier the deeper it goes \u2014 the shallowest is full')
					.setValue(s.fillEnd)
					.onChange(async (v) => {
						s.fillEnd = v;
						await this.api.save();
					}));
		}

		if (styleSpec(s.label).marks) {
			/* The height says nothing while they are not stacked, so the
			 * switch is the group's header and the rest is inside it. */
			const stacking = group({
				id: 'headings.stacking', name: 'Stack the marks',
				desc: 'Fold a long run into rows, so a deep level is narrow instead of wide. ' +
					'Off, every label stays on one row.',
				toggle: { value: s.stack, onChange: async (v) => {
					s.stack = v;
					await this.api.save();
					this.api.redraw();
				} },
			});
			if (stacking) {
				containerEl = stacking;
				new Setting(containerEl)
					.setName('Fill each column')
					.setDesc('Fill a column to the full height before starting the next, so one ' +
						'column may be short at the bottom. Off, the marks are spread over rows ' +
						'of equal length, which keeps the block a rectangle but leaves it ' +
						'shorter than the height allows.')
					.addToggle((t) => t.setValue(s.stackFill !== 'even').onChange(async (v) => {
						s.stackFill = v ? 'full' : 'even';
						await this.api.save();
					}));

				new Setting(containerEl)
					.setName('Stack height')
					.setDesc('How many marks tall a label may be before it starts another ' +
						'column. A tall stack on a deep heading reaches into the lines ' +
						'above and below it.')
					.addSlider((sl) => sl
						.setLimits(MIN_STACK, MAX_STACK, 1)
						.setValue(s.stackHeight)
						.setDynamicTooltip()
						.onChange(async (v) => {
							s.stackHeight = v;
							await this.api.save();
						}));
			}
		}

		/* How a marker looks, whatever it says. */
		containerEl = group({ id: 'headings.look', name: 'Look' });

		new Setting(containerEl)
			.setName('Appearance')
			.setDesc('Plain text, or a small chip on the faint background.')
			.addDropdown((d) => d
				.addOption('plain', 'Plain')
				.addOption('pill', 'Pill')
				.setValue(s.appearance)
				.onChange(async (v) => {
					s.appearance = v;
					await this.api.save();
				}));

		new Setting(containerEl)
			.setName('Colour each marker like its heading')
			.setDesc('Off, every marker is drawn in the faint text colour instead.')
			.addToggle((t) => t.setValue(s.colourByLevel).onChange(async (v) => {
				s.colourByLevel = v;
				await this.api.save();
			}));

		new Setting(containerEl)
			.setName('Size')
			.setDesc('Marker font size, in pixels.')
			.addSlider((sl) => sl
				.setLimits(MARKER_SIZE.min, MARKER_SIZE.max, MARKER_SIZE.step)
				.setValue(s.size)
				.setDynamicTooltip()
				.onChange(async (v) => {
					s.size = v;
					await this.api.save();
				}));

		new Setting(containerEl)
			.setName('Strength')
			.setDesc('Marker opacity, as a percentage.')
			.addSlider((sl) => sl
				.setLimits(STRENGTH.min, STRENGTH.max, STRENGTH.step)
				.setValue(s.opacity)
				.setDynamicTooltip()
				.onChange(async (v) => {
					s.opacity = v;
					await this.api.save();
				}));

		containerEl = group({ id: 'headings.position', name: 'Position' });

		new Setting(containerEl)
			.setName('Where the marker sits')
			.setDesc('Beside the heading a marker costs room across: in the margin it hangs ' +
				'outside the text column and nothing of yours moves \u2014 but with readable ' +
				'line length off there is no margin to hang in and it is clipped \u2014 while ' +
				'indented, the heading makes the room itself. On a line of its own it costs ' +
				'room down instead: the heading grows by the marker and the gap, so nothing ' +
				'is ever overlapped, the column begins where the text begins, and the fold ' +
				'arrow stops being a question.')
			.addDropdown((d) => d
				.addOption('margin', 'In the margin, outside the text')
				.addOption('indent', 'Indented, inside the text column')
				.addOption('above', 'Above the heading, on a line of its own')
				.addOption('below', 'Below the heading, on a line of its own')
				.setValue(s.placement)
				.onChange(async (v) => {
					s.placement = v;
					await this.api.save();
					/* The arrow question is not asked on a line of its own, and an
					 * option that is listed and then quietly ignored is worse than
					 * one that is absent. */
					this.api.redraw();
				}));

		new Setting(containerEl)
			.setName('Alignment')
			.setDesc('Where a marker sits in its column \u2014 which on a line of its own ' +
				'begins where the heading\u2019s text begins. Only labels of unequal ' +
				'length \u2014 hashes and dots \u2014 look any different; ' +
				'H1…H6 are the same width either way.')
			.addDropdown((d) => d
				.addOption('right', 'Right — every marker ends the same distance from the text')
				.addOption('left', 'Left — every marker starts on the same column')
				.setValue(s.align)
				.onChange(async (v) => {
					s.align = v;
					await this.api.save();
				}));

		/* Only a run of marks has levels of different widths, so for a word
		 * this is a control with nothing to change — the *Stack height* rule
		 * again, and the label dropdown already redraws the tab. Showing the
		 * empty slots takes the difference away too, and exactly: every level
		 * then carries the same count, so this would be a control with nothing
		 * left to do. */
		if (styleSpec(s.label).marks && !(s.emptySlots && styleSpec(s.label).empty)) {
			new Setting(containerEl)
				.setName('Fit the column to each level')
				.setDesc('Each level gets a column as wide as its own marker, so a level with ' +
					'fewer marks pushes its heading less. Off, every level shares one column ' +
					'as wide as the deepest, and every heading\u2019s text starts on the same ' +
					'edge. With it on there is little left for the alignment to decide.')
				.addToggle((t) => t.setValue(s.fitColumn).onChange(async (v) => {
					s.fitColumn = v;
					await this.api.save();
				}));
		}

		new Setting(containerEl)
			.setName('Gap')
			.setDesc('Distance between the marker and whatever is next to the heading, in ' +
				'pixels \u2014 the text, or the fold arrow when room is being kept for it, ' +
				'or the heading\u2019s own line where the marker has one of its own.')
			.addSlider((sl) => sl
				.setLimits(2, 48, 1)
				.setValue(s.gap)
				.setDynamicTooltip()
				.onChange(async (v) => {
					s.gap = v;
					await this.api.save();
				}));

		/* The arrow is Obsidian's, it is invisible most of the time, and it
		 * lands in the same strip the markers live in. Raising *Gap* until
		 * they clear is what he found to do about it, and it is one number
		 * saying two things — the space he wants, plus the width of something
		 * that is not his. This asks the question on its own. */
		/* Not asked at all where the marker has a line of its own: the arrow
		 * is drawn beside the heading’s text, and a marker that is no
		 * longer on that line can neither give way to it nor move it. */
		if (!onOwnLine(s.placement)) {
			new Setting(containerEl)
				.setName('Obsidian\u2019s fold arrow')
				.setDesc('Obsidian draws a fold arrow just left of a heading while you hover it, ' +
					'and leaves it there while the heading is folded \u2014 in the same strip as ' +
					'the markers. A marker rests on the column\u2019s left edge under every ' +
					'answer; what differs is which of the two gives way, and what that costs.')
				.addDropdown((d) => d
					.addOption('showing', 'Step aside while it is showing \u2014 briefly outside the column')
					.addOption('outside', 'Move the arrow past the markers \u2014 nothing of ours moves')
					.addOption('always', 'Always keep its room clear \u2014 a wider indent')
					.addOption('never', 'Ignore it \u2014 they may overlap')
					.setValue(s.arrow)
					.onChange(async (v) => {
						s.arrow = v;
						await this.api.save();
					}));
		}

		containerEl = group({ id: 'headings.where', name: 'Where markers are drawn' });

		new Setting(containerEl)
			.setName('Editing mode')
			.setDesc('Live preview and source mode.')
			.addToggle((t) => t.setValue(s.editing).onChange(async (v) => {
				s.editing = v;
				await this.api.save();
			}));

		new Setting(containerEl)
			.setName('Reading mode')
			.setDesc('Also reaches embedded notes and hover previews, which use the same renderer.')
			.addToggle((t) => t.setValue(s.reading).onChange(async (v) => {
				s.reading = v;
				await this.api.save();
			}));

		/* Six switches about one question, so one row of six buttons: a lit
		 * button is a level that carries a marker. Pressed, a button changes
		 * its own look and nothing else, so nothing is redrawn under him. */
		const levels = new Setting(containerEl)
			.setName('Levels')
			.setDesc('Which levels carry a marker.')
			.setClass('heading-levels-level-row');
		for (const level of LEVELS) {
			levels.addButton((b) => {
				b.setButtonText('H' + level);
				const paint = () => {
					if (b.buttonEl) b.buttonEl.toggleClass('mod-cta', s.levels[level - 1]);
					if (b.buttonEl) b.buttonEl.setAttr('aria-pressed', String(s.levels[level - 1]));
				};
				paint();
				b.onClick(async () => {
					s.levels[level - 1] = !s.levels[level - 1];
					paint();
					await this.api.save();
				});
			});
		}

	}
}

/* ------------------------------------------------------------ the module --
 *
 * The whole module is a stylesheet, and that is the decision worth keeping:
 * both renderers already say what level a heading is — `HyperMD-header-N` on
 * the `.cm-line`, a real `hN` in reading mode — so a CodeMirror decoration
 * plus a post-processor would be a second answer to a question already
 * answered. A `::before` is also what makes it safe: a marker is not text, so
 * it cannot be selected, copied or written into the file.
 *
 * Whether Obsidian draws a fold arrow at all is HIS Obsidian setting, so it
 * arrives as an argument rather than being read here — a switch of our own
 * would be a second answer free to disagree with it. The host follows
 * `config-changed` so the reserved room comes and goes with the arrow itself.
 */
MODULES.push({
	/* The id is what his settings are stored under and never changes; the
	 * name is *Headings* since v1.14.0, his ask, because the module now holds
	 * more than the level markers. */
	id: 'headings',
	name: 'Headings',
	icon: 'heading',
	desc: 'Augments the theme’s headings without touching the note: an underline ' +
		'that tells H1 apart from the title, and a marker beside every heading saying ' +
		'which level it is.',

	defaults: HEADING_DEFAULTS,

	normalise(record) {
		const s = Object.assign({}, HEADING_DEFAULTS, record || {});

		/* A stored list from an older version may be the wrong length, or not a
		 * list at all; a missing entry means that level is marked, which is the
		 * default for every level. */
		const levels = Array.isArray(s.levels) ? s.levels : [];
		s.levels = LEVELS.map((n) => levels[n - 1] !== false);

		/* A height of 1 is how "don't stack" was spelled before there was a
		 * switch for it, so it is read as the switch rather than clamped away
		 * — the meaning he stored is carried into the new spelling, and the
		 * height goes back to the default so that switching on gives a stack
		 * rather than the one row he just turned off. */
		const height = Math.floor(Number(s.stackHeight));
		if (!(height >= MIN_STACK)) {
			if (height === 1) s.stack = false;
			s.stackHeight = HEADING_DEFAULTS.stackHeight;
		} else {
			s.stackHeight = Math.min(MAX_STACK, height);
		}
		s.stack = s.stack !== false;

		/* An answer this version does not know reads as the default, rather
		 * than being written into the stylesheet as a word nobody meant. */
		s.arrow = oneOf(s.arrow, ARROW_MODES, DEFAULT_ARROW_MODE);
		s.label = LABEL_STYLES[s.label] ? s.label : DEFAULT_LABEL_STYLE;
		s.appearance = oneOf(s.appearance, ['plain', 'pill'], 'plain');
		s.placement = oneOf(s.placement, PLACEMENTS, DEFAULT_PLACEMENT);
		s.align = oneOf(s.align, ['right', 'left'], 'right');

		s.underlineH1 = s.underlineH1 !== false;
		s.underlineSpan = oneOf(s.underlineSpan, UNDERLINE_SPANS, HEADING_DEFAULTS.underlineSpan);
		s.underlineThickness = clamp(s.underlineThickness, UNDERLINE_THICKNESS.min,
			UNDERLINE_THICKNESS.max, HEADING_DEFAULTS.underlineThickness);
		s.underlineIntensity = clamp(s.underlineIntensity, STRENGTH.min, STRENGTH.max,
			HEADING_DEFAULTS.underlineIntensity);
		s.markers = s.markers !== false;
		s.colourByLevel = s.colourByLevel !== false;
		s.fitColumn = s.fitColumn !== false;
		s.stackFill = oneOf(s.stackFill, STACK_FILLS, DEFAULT_STACK_FILL);
		/* `circleFill` is how this was spelled while the circle was the only
		 * drawn shape. It is read once, into the name that is true of both,
		 * and dropped — an answer he gave is carried into the new spelling
		 * rather than being lost to a rename. */
		const stored = record || {};
		if (stored.fillEnd === undefined && stored.circleFill !== undefined) {
			s.fillEnd = stored.circleFill;
		}
		delete s.circleFill;
		s.fillEnd = oneOf(s.fillEnd, FILL_ENDS, DEFAULT_FILL_END);
		s.emptySlots = s.emptySlots !== false;
		s.countShown = s.countShown !== false;
		s.editing = s.editing !== false;
		s.reading = s.reading !== false;

		s.gap = clamp(s.gap, 2, 48, HEADING_DEFAULTS.gap);
		s.size = clamp(s.size, MARKER_SIZE.min, MARKER_SIZE.max, HEADING_DEFAULTS.size);
		s.opacity = clamp(s.opacity, STRENGTH.min, STRENGTH.max, HEADING_DEFAULTS.opacity);
		s.squareRatio = clamp(s.squareRatio, SQUARE_RATIO.min, SQUARE_RATIO.max,
			HEADING_DEFAULTS.squareRatio);
		s.squareRound = clamp(s.squareRound, SQUARE_ROUND.min, SQUARE_ROUND.max,
			HEADING_DEFAULTS.squareRound);
		s.markGap = clamp(s.markGap, MARK_GAP.min, MARK_GAP.max, HEADING_DEFAULTS.markGap);

		return s;
	},

	/* Two stylesheets in one element: the markers, where they are on, and the
	 * underline after them. Either may be empty, and neither is written as a
	 * blank line where the other is missing. */
	css(settings, host) {
		const rules = new HeadingRules(settings);
		const markers = settings.markers ? rules.buildCss(host.foldsHeadings()) : '';
		const underline = rules.underlineCss();
		return markers && underline ? markers + '\n' + underline : markers + underline;
	},

	draw(el, api) {
		new HeadingControls(api).display();
	},
});

/* ================================================================ letters ==
 *
 * From his note `Letter animations` — a fourth menu, choosing an animation
 * for each character as it is typed. His favourite first: *very quickly slide
 * in from above as if they had been stamped there by a typewriter*.
 *
 * HOW A LETTER IS FOUND
 *   Only a character he TYPED is animated. CodeMirror says so on the
 *   transaction (`input.type`), which is what keeps a paste, an undo, an
 *   autocompletion, a file being opened and a plugin writing frontmatter all
 *   perfectly still. Each typed character gets a mark decoration of its own,
 *   held in a StateField and mapped through every later edit, and a sweeper
 *   takes the marks away once their animation has run. Nothing is written
 *   into the note: a mark is a span around text that is already there.
 *
 *   A mark here is DATA, not a decoration: the field holds where each typed
 *   character is and when it was typed, and hands nothing to CodeMirror to
 *   draw. See WHY NOTHING IS WRAPPED below.
 *
 *   A COMPOSITION IS LEFT ALONE. French dead keys (`^` then `e`) and any IME
 *   arrive as a composition, and a composition's text is the browser's while
 *   it is open. So `input.type.compose` animates nothing — the cost is that a
 *   composed character is not animated, which is the right way round.
 *
 * WHY NOTHING IS WRAPPED (v1.32.0, his note `Words are being immediately
 * underlined`) — the PAINTED drawing. Since v1.33.0 it is one of two: he
 * found it slow, so the WRAPPED way below is back beside it as *Drawing*,
 * and ships as the default.
 *   Up to v1.31 each typed letter was a mark decoration — a span of its own
 *   carrying a CSS animation. A span splits the line's text, and adding it and
 *   taking it away 100ms later made CodeMirror rebuild the line's text nodes
 *   twice per keystroke. Chrome's spellcheck hangs its underlines on the text
 *   nodes it checked, so every rebuild took them away: a misspelling was
 *   underlined when the space after it was typed and lost again at the very
 *   next letter, the whole line flashing red while he typed. Measured in his
 *   window with a screenshot per keystroke, against the same editor with the
 *   marks stubbed out, where the underline stays put.
 *
 *   So the letter is painted with the CSS CUSTOM HIGHLIGHT API: a Highlight is
 *   a set of Ranges the browser paints through `::highlight(name)` without a
 *   single node being added, split or replaced. Spellcheck never sees a thing.
 *
 *   A highlight cannot run a CSS animation, so the animation is FRAMES: each
 *   letter's progress is bucketed into LETTER_FRAMES states, each state a
 *   highlight of its own with static declarations, and a painter moves every
 *   letter from one to the next on animation frames. Eased in JS with the same
 *   cubic-bezier the animation used to name.
 *
 *   And inside a highlight `-webkit-text-fill-color` is ignored and an
 *   element's custom properties are not seen (both measured), so the colours
 *   are EXPLICIT: the letter's own colour is read off the element holding it
 *   the first time the painter sees it, and the painter writes rules for each
 *   colour it has met. The glyph is hidden with `color: transparent`, which a
 *   highlight does honour, and the falling copy is a `text-shadow` in the
 *   colour read.
 *
 * WHY THE STAMP IS PAINT AND NOT LAYOUT
 *   The drawn caret measures character boxes to decide where to stand, so a
 *   letter must never move its box. Nothing a highlight can say moves one:
 *   the glyph is made transparent and a `text-shadow` — the letter's exact
 *   silhouette — falls from above onto it. At the last frame the highlight
 *   goes and the real glyph is simply there.
 */

/* The prefix of every highlight this module registers. A highlight name is
 * global to the document, so one prefix, and the painter owns all of it. */
const LETTER_HIGHLIGHT = 'augmented-letter';
/* How many states a letter passes through. At the longest duration, 400ms,
 * that is 20ms a state — a frame and a bit. */
const LETTER_FRAMES = 20;
/* The WRAPPED way (up to v1.31, and again as a choice from v1.33.0): each
 * typed letter a span of its own running a CSS animation. */
const LETTER_CLASS = 'augmented-letter';
const LETTER_ATTR = 'data-augmented-letter';
/*
 * How a typed letter is drawn (v1.33.0, his ask the same day — v1.32.0's
 * painting *"seems to have slowed things down dramatically"*). Two answers
 * with a real trade and no right one:
 *   wrap   a span with a CSS animation. The browser runs the animation on
 *          its own, so it costs next to nothing — but the span coming and
 *          going rebuilds the line, and spelling underlines flicker.
 *   paint  CSS highlights moved through their states by script every frame.
 *          Spelling underlines are left alone, at the cost of that work.
 */
const LETTER_DRAWINGS = [
	{ id: 'wrap', label: 'Wrapped — fastest, spelling underlines flicker' },
	{ id: 'paint', label: 'Painted — keeps spelling underlines' },
];
const DEFAULT_LETTER_DRAWING = 'wrap';
const LETTER_ANIMATIONS = [
	{
		id: 'stamp',
		label: 'Typewriter stamp',
		painted: true,
		keyframes: 'augmented-letter-stamp',
		/* Accelerating all the way down, as a type bar does: the letter lands
		 * at its fastest rather than easing into place. The curve as numbers
		 * for the painter, and as CSS for the wrapped animation. */
		easing: [0.5, 0, 1, 0.6],
		cssEasing: 'cubic-bezier(0.5, 0, 1, 0.6)',
		/* Falls from above, so it has a distance to fall. */
		drop: true,
	},
	{
		id: 'fade',
		label: 'Fade in',
		painted: true,
		/* Mostly there at once and the last of it settling, so fast typing
		 * never reads as the screen lagging behind the keys. A highlight has
		 * no opacity, so the letter's own colour fades in instead. `ease-out`. */
		keyframes: 'augmented-letter-fade',
		easing: [0, 0, 0.58, 1],
		cssEasing: 'ease-out',
	},
	{
		id: 'invert',
		label: 'Inverted colours',
		painted: true,
		/* His note: *the characters start out as being inverted colors and
		 * quickly fade to normal colors*. Slow to leave and quick at the end,
		 * so the inversion is seen before it goes. `ease-in`. */
		keyframes: 'augmented-letter-invert',
		easing: [0.42, 0, 1, 1],
		cssEasing: 'ease-in',
	},
	{ id: 'none', label: 'None' },
];
const DEFAULT_LETTER_ANIMATION = 'stamp';
const LETTER_DURATION = { min: 40, max: 400, step: 10 };
const LETTER_DROP = { min: 10, max: 150, step: 5 };

/*
 * DELETING — his second ask: *a line that goes over the character to erase
 * it. As it moves over the character, the character is surrounded by a box of
 * its own color and the character is inverted. Then the box fades and the
 * character disappears.*
 *
 * A deleted character is not in the document any more, so there is nothing to
 * decorate. What is drawn instead is a GHOST: a widget at the place the text
 * was, holding a copy of it, which plays the erasure and then closes up. It
 * keeps the character's room while it runs — the text after it stays where it
 * was, as it would if the character were really being scrubbed out — and
 * collapses to nothing at the end, which is the moment the line closes.
 *
 * The ghost is dressed as the character it replaces. A ViewPlugin's `update`
 * runs BEFORE CodeMirror redraws, so the old DOM is still on the screen at
 * that moment, and the deleted character's colour, weight, style, family and
 * size are read off the element that held it — a bold red word is erased as a
 * bold red word, and the box is "of its own colour" literally. The colour
 * behind it (for the inverted glyph) is the first opaque background above it.
 *
 * Three phases, as fractions of the duration: the line sweeps left to right
 * and the inverted box is revealed behind it (to ERASE_SWEEP); the box fades,
 * taking the inverted glyph with it (to ERASE_FADE); the ghost's width closes
 * (to the end). `interpolate-size` is what lets `width: auto` animate to 0.
 */
const ERASE_ANIMATIONS = [
	{ id: 'eraser', label: 'Eraser line' },
	/* The stamp in reverse: the type bar pulling away. The ghost's letter
	 * rises off its place, fading as it goes, and then the gap closes. */
	{ id: 'lift', label: 'Typewriter lift' },
	/* Fade in, reversed: the letter goes and its gap closes. */
	{ id: 'fade', label: 'Fade out' },
	/* A line struck through the letter, drawn across it the way the eraser's
	 * box is, then the struck letter goes. */
	{ id: 'strike', label: 'Strikethrough' },
	/* His ask (v1.31.0): the eraser's inverted box with no line crossing it.
	 * Each deleted letter stays a moment inverted and fades, so backspacing
	 * leaves a trail behind the caret. */
	{ id: 'trail', label: 'Inverted trail' },
	{ id: 'none', label: 'None' },
];
const ERASE_LIFT = { min: 10, max: 150, step: 5 };
/* Down to 1% (v1.31.8, his ask — 10% was not short enough), in steps of 1
 * so the slider can reach every value from there rather than 1, 6, 11. */
const ERASE_LINE_HEIGHT = { min: 1, max: 200, step: 1 };
const DEFAULT_ERASE_ANIMATION = 'eraser';
/*
 * Which way the eraser line crosses. Each DIRECTION is the three values that
 * differ: where the reveal starts (the box is clipped away on the side the
 * line has not reached yet) and where the line starts and ends. Everything
 * else about the erasure is the same in both.
 *
 * The CHOICE is one more than the directions: *Follow the key* — Backspace
 * sweeps right to left, trailing the caret as it goes back, and anything else
 * (Delete, a selection deleted) left to right. So a direction is decided per
 * GHOST, not per sheet: one erasure can go left while the next goes right.
 * The sheet always holds both, and a ghost that runs right to left carries a
 * class saying so.
 *
 * History: added in v1.20.0, removed in v1.21.0 at his ask, and put back in
 * v1.24.0 at his ask. The per-ghost shape stayed through the removal, which is
 * why putting it back was a menu entry and one line.
 */
const ERASE_DIRECTIONS = {
	ltr: { clip: 'inset(0 100% 0 0)', start: '0', end: '100%', suffix: '' },
	rtl: { clip: 'inset(0 0 0 100%)', start: '100%', end: '0', suffix: '-rtl' },
};
const ERASE_SWEEPS = [
	{ id: 'ltr', label: 'Left to right' },
	{ id: 'rtl', label: 'Right to left' },
	{ id: 'key', label: 'Follow the key' },
];
const GHOST_RTL_CLASS = 'is-rtl';
/* The ghost of the letter deleted last, in its editor. The inverted trail
 * draws no box on it (v1.31.1, his ask): the caret stands on it, and a block
 * caret's inversion over a box is the black square. It takes its box when a
 * later deletion takes the mark — the cell the caret has just left. */
const GHOST_NEWEST_CLASS = 'is-newest';
/* The trail's box on a real letter: where the caret stood before the first
 * backspace of a run. Its own serial, or CodeMirror joins adjacent marks. */
const AFTERIMAGE_CLASS = 'augmented-afterimage';
const AFTERIMAGE_ATTR = 'data-augmented-afterimage';

/* The empty-cell box sits after every ghost at its place: the ghosts are the
 * letters deleted, and the cell the caret left is past them. */
const AFTERIMAGE_CELL_CLASS = 'augmented-afterimage-cell';
const AFTERIMAGE_CELL_SIDE = 10001;

/**
 * Where the inverted trail draws its box for this deletion, or null.
 * `{ kind: 'letter', at }` boxes the real letter the caret was over;
 * `{ kind: 'cell', at }` boxes the empty cell it stood in at the end of a line
 * (v1.31.3, his ask — *"there is no trail when I only delete one character"*:
 * backspacing at the end of a line left nothing, there being no letter).
 * Only a backspace moves the caret, so only a backspace leaves a cell behind;
 * a ghost already standing there (the letter deleted before) is boxed instead.
 */
function afterimageAt(settings, run, set, doc) {
	if (!settings || settings.erase !== 'trail' || !run.backward) return null;
	let ghostHere = false;
	set.between(run.at, run.at, (from, to, d) => {
		if (from === to && d.spec && typeof d.spec.ghostSide === 'number') ghostHere = true;
	});
	if (ghostHere || !doc) return null;
	const ch = run.at < doc.length ? doc.sliceString(run.at, run.at + 1) : '';
	return ch && ch !== '\n' ? { kind: 'letter', at: run.at } : { kind: 'cell', at: run.at };
}

/**
 * A word deleted at once by the inverted trail — Ctrl+Backspace (v1.31.4, his
 * ask: *"the whole thing needs to be given the trail"*) — as two ghosts: its
 * first letter, which the caret now stands on and which stays plain (a box
 * under a block caret is the black square), and the rest, boxed at once as
 * every cell the caret has crossed. Null where there is nothing to split: not
 * the trail, not a backspace, or a single letter. Split by code point, so an
 * emoji is never cut in half.
 */
function trailSplit(settings, run) {
	if (!settings || settings.erase !== 'trail' || !run.backward) return null;
	const chars = Array.from(run.text || '');
	if (chars.length < 2) return null;
	return { first: chars[0], rest: chars.slice(1).join('') };
}

/** The empty cell's box: the deleted letter, in no ink, over a box that is. */
function afterimageCellElement(text, id) {
	const el = document.createElement('span');
	el.className = AFTERIMAGE_CELL_CLASS;
	el.textContent = text;
	el.setAttribute(AFTERIMAGE_ATTR, String(id));
	el.setAttribute('aria-hidden', 'true');
	return el;
}

/**
 * Mark `el` as the newest ghost in `view` unless a later one is already
 * there, and unmark the rest. Decided by the ghost's serial, not by the order
 * of `toDOM` calls: CodeMirror rebuilds an older widget's DOM when it redraws
 * a line, and that must not hand it the mark back.
 */
function markNewestGhost(view, el, id) {
	let others = [];
	try {
		others = Array.from(view.contentDOM.querySelectorAll('.' + GHOST_CLASS));
	} catch (e) {
		others = [];
	}
	/* Guarded whole: this runs inside a widget's `toDOM`, and a throw there
	 * would take the ghost — and the line it stands in — with it. */
	try {
		const idOf = (g) => Number(g.getAttribute(GHOST_ATTR));
		if (others.some((g) => g !== el && idOf(g) > id)) return;
		for (const g of others) if (g !== el) g.classList.remove(GHOST_NEWEST_CLASS);
		el.classList.add(GHOST_NEWEST_CLASS);
	} catch (e) { /* an element that cannot carry the mark just is not newest */ }
	/* And once more when CodeMirror has put every widget of this update in
	 * the document: `toDOM` runs before insertion, so two ghosts made in one
	 * update — a word split for the trail — cannot see each other here and
	 * would both keep the mark (v1.31.4, measured). A microtask runs after
	 * the synchronous redraw and before the frame is painted. */
	if (view && typeof queueMicrotask === 'function') queueMicrotask(() => settleNewestGhost(view));
}

/** Leave the mark on the highest serial in `view` alone. */
function settleNewestGhost(view) {
	try {
		const all = Array.from(view.contentDOM.querySelectorAll('.' + GHOST_CLASS));
		if (!all.length) return;
		const idOf = (g) => Number(g.getAttribute(GHOST_ATTR));
		const top = all.reduce((a, b) => (idOf(b) > idOf(a) ? b : a));
		for (const g of all) {
			if (g === top) g.classList.add(GHOST_NEWEST_CLASS);
			else g.classList.remove(GHOST_NEWEST_CLASS);
		}
	} catch (e) { /* a view mid-teardown */ }
}

function eraseSweep(id) {
	return ERASE_SWEEPS.find((w) => w.id === id) || ERASE_SWEEPS[0];
}

/** Which way one deleted run is swept under these settings. */
function sweepOf(settings, run) {
	const choice = eraseSweep(settings && settings.eraseSweep).id;
	if (choice === 'key') return run && run.backward ? 'rtl' : 'ltr';
	return choice;
}
const ERASE_DURATION = { min: 80, max: 1200, step: 20 };
const ERASE_SWEEP = 45;
const ERASE_FADE = 85;
const GHOST_CLASS = 'augmented-ghost';
/*
 * The stacking level an erase box is drawn at: one above the caret's layer
 * (v1.31.5, his ask — *"the cursor doesn't do its inverted affect for the
 * fading letters/box and it only does it for normal letters"*). A block
 * caret inverts through `mix-blend-mode: difference` on its layer, which
 * CodeMirror puts at `z-index: 150` inside `.cm-scroller`, the scroller being
 * the stacking context (`position: relative; z-index: 0`) and nothing between
 * a `.cm-line` and it making another (measured in his editor). So a box at
 * 151 is painted over the caret rather than blended by it: its light box can
 * never be inverted into the black square, whether or not the caret stands
 * clear. Only BOXES go up — the eraser's line went up too in v1.31.5 and was
 * drawn over the caret and its letter, so it stays under — and a plain fading letter drawn
 * over a light caret would vanish into it, so it stays under, inverted like
 * any letter.
 */
const ABOVE_CARET = 151;
const GHOST_ATTR = 'data-augmented-ghost';
/* A deleted run longer than this, or with a line break in it, is not drawn:
 * a ghost is inline and cannot hold a paragraph. */
const LETTER_MAX_ERASE = 40;
/* Where the first ghost at a position sits among the widgets there. Later
 * ghosts at the same position go one below (backspacing — each new one was
 * to the LEFT of the last) or one above (forward delete — to the right). */
const GHOST_SIDE = 5000;

const LETTER_DEFAULTS = {
	animation: DEFAULT_LETTER_ANIMATION,
	duration: 100,
	drop: 45,
	drawing: DEFAULT_LETTER_DRAWING,
	erase: DEFAULT_ERASE_ANIMATION,
	eraseDuration: 360,
	/* His ask: a space being erased can be left without any animation. */
	eraseSpaces: false,
	eraseSweep: 'ltr',
	eraseLift: 45,
	/* How tall the eraser line is, as a percentage of the letter, centred on
	 * it (v1.31.6, his ask). 100 is the full-height line it always was. */
	eraseLineHeight: 100,
};
/* More than this in one insertion is not a keystroke — a snippet, a macro, a
 * paste something mislabelled — and a burst of it falling at once is noise. */
const LETTER_MAX_INSERT = 8;
const LETTER_TYPING = 'input.type';
const LETTER_COMPOSING = 'input.type.compose';
/* How long after a mark's animation has ended the sweeper takes it away. The
 * last frame is already the letter at rest, so this is only slack for timers. */
const LETTER_SWEEP_SLACK = 30;

function letterAnimation(id) {
	return LETTER_ANIMATIONS.find((a) => a.id === id) ||
		LETTER_ANIMATIONS.find((a) => a.id === DEFAULT_LETTER_ANIMATION);
}

/** A drawing this version knows, or the default. */
function letterDrawing(id) {
	return LETTER_DRAWINGS.some((d) => d.id === id) ? id : DEFAULT_LETTER_DRAWING;
}

/** Whether these settings draw typed letters as spans. */
function lettersWrapped(settings) {
	return !!settings && letterDrawing(settings.drawing) === 'wrap';
}

function eraseAnimation(id) {
	return ERASE_ANIMATIONS.find((a) => a.id === id) ||
		ERASE_ANIMATIONS.find((a) => a.id === DEFAULT_ERASE_ANIMATION);
}

/**
 * The text a transaction deleted, one entry per deleted run: where it was in
 * the OLD document (to read its look off the old DOM), where it goes in the
 * NEW one (where the ghost stands), the text, and which way the deletion ran.
 *
 * Only a deletion he made — Backspace, Delete, a selection deleted — counts.
 * A cut is text being moved rather than erased, and a letter typed over a
 * selection is typing; both are left alone, as is anything unlabelled.
 */
function deletedRuns(tr) {
	if (!tr || !tr.docChanged) return [];
	if (!tr.isUserEvent('delete') || tr.isUserEvent('delete.cut')) return [];
	const out = [];
	const doc = tr.startState.doc;
	/* Ctrl+Backspace is `delete.group.backward`, which `delete.backward` does
	 * not match as a prefix: without it a whole word was taken for a forward
	 * delete (v1.31.4). The caret moves back either way. */
	const backward = tr.isUserEvent('delete.backward') || tr.isUserEvent('delete.group.backward');
	tr.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
		if (toA <= fromA || inserted.length) return;
		const text = doc.sliceString(fromA, toA);
		if (!text || text.length > LETTER_MAX_ERASE || text.indexOf('\n') >= 0) return;
		out.push({ from: fromA, at: fromB, text: text, backward: backward });
	});
	return out;
}

/**
 * Whether a computed colour covers what is under it. Chrome writes an opaque
 * colour as `rgb(…)`, and one with alpha as `rgba(…, a)` or `color(… / a)`.
 */
function isOpaque(colour) {
	if (!colour || colour === 'transparent') return false;
	/* A variable read raw is written as the theme wrote it: `#1414148a`
	 * carries its alpha in the last two digits, `#1418` in the last one. */
	const hex = /^#([0-9a-f]{3,8})$/i.exec(colour.trim());
	if (hex) {
		const h = hex[1];
		if (h.length === 8) return parseInt(h.slice(6), 16) === 255;
		if (h.length === 4) return parseInt(h[3], 16) === 15;
		return h.length === 3 || h.length === 6;
	}
	const rgba = /^rgba\([^)]*,\s*([\d.]+)\)$/.exec(colour);
	if (rgba) return Number(rgba[1]) >= 1;
	const slash = /\/\s*([\d.]+%?)\s*\)$/.exec(colour);
	if (slash) {
		const a = slash[1].endsWith('%') ? parseFloat(slash[1]) / 100 : Number(slash[1]);
		return a >= 1;
	}
	return true;
}

/**
 * The colour an inverted glyph is drawn in: the page behind `el`, opaque.
 *
 * The first OPAQUE background above it: a translucent one is a tint laid over
 * what is really behind — his active line is `rgba(…, 0.25)` under Ukiyo — and
 * a glyph drawn in a quarter-strength tint is barely there.
 *
 * Where NOTHING above it is opaque — Blue Topaz over a background photograph:
 * `--background-primary` is `transparent` on `.cm-content` and every layer up
 * to the body is half-strength — there is no page colour at all, and falling
 * back to `--background-primary` drew the glyph in nothing: a plain block of
 * ink with the letter gone out of it (worst on a dotted face like Ndot, whose
 * glyph is mostly gaps). The theme's own `--color-base-00` is the solid colour
 * its page is built from, so it is the next best answer. Null when even that
 * is not opaque; the caller then keeps `--background-primary`.
 */
function groundFor(el) {
	for (let e = el; e; e = e.parentElement) {
		const bg = getComputedStyle(e).backgroundColor;
		if (isOpaque(bg)) return bg;
	}
	if (!el) return null;
	const cs = getComputedStyle(el);
	const base = typeof cs.getPropertyValue === 'function' ? cs.getPropertyValue('--color-base-00').trim() : '';
	return isOpaque(base) ? base : null;
}

/**
 * The look of the character at `pos` in the DOM on the screen now — which,
 * called from a ViewPlugin's update, is the document BEFORE the change. Null
 * when it cannot be read; the ghost then takes the line's own look.
 */
function lookAt(view, pos) {
	try {
		const found = view.domAtPos(pos + 1);
		const node = found && found.node;
		const el = node && (node.nodeType === 1 ? node : node.parentElement);
		if (!el || !view.contentDOM.contains(el)) return null;
		const cs = getComputedStyle(el);
		return {
			'--augmented-ghost-ink': cs.color,
			'--augmented-ghost-ground': groundFor(el) || 'var(--background-primary)',
			'font-weight': cs.fontWeight,
			'font-style': cs.fontStyle,
			'font-family': cs.fontFamily,
			'font-size': cs.fontSize,
		};
	} catch (e) {
		return null;
	}
}

/** The ghost's element. Not text: CodeMirror marks a widget uneditable. */
function ghostElement(text, look, id, dir) {
	const el = document.createElement('span');
	el.className = dir === 'rtl' ? GHOST_CLASS + ' ' + GHOST_RTL_CLASS : GHOST_CLASS;
	el.textContent = text;
	el.setAttribute('data-text', text);
	el.setAttribute(GHOST_ATTR, String(id));
	el.setAttribute('aria-hidden', 'true');
	if (look) {
		for (const key of Object.keys(look)) {
			if (look[key]) el.style.setProperty(key, look[key]);
		}
	}
	return el;
}

/**
 * The deleted runs that are to be animated under these settings. With
 * `eraseSpaces` off, a run that is nothing but whitespace goes at once; a
 * run with a letter in it is still erased whole, spaces and all.
 */
function runsToErase(runs, settings) {
	if (!settings || eraseAnimation(settings.erase).id === 'none') return [];
	if (settings.eraseSpaces) return runs;
	return runs.filter((run) => /\S/.test(run.text));
}

/** Where a new ghost sits among any already standing at the same position. */
function ghostSide(set, at, backward) {
	let min = Infinity;
	let max = -Infinity;
	/* `between(at, at)` hands back exactly the widgets standing at `at`: a
	 * ghost is a point, so nothing else can touch that span. A side that is
	 * not a number fails both comparisons and counts for nothing. */
	set.between(at, at, (from, to, d) => {
		const side = d.spec && d.spec.ghostSide;
		if (side < min) min = side;
		if (side > max) max = side;
	});
	if (min === Infinity) return GHOST_SIDE;
	return backward ? Math.max(1, min - 1) : Math.min(10000, max + 1);
}

/**
 * The characters a transaction typed, as [from, to] ranges in the NEW
 * document, one per character that has ink. Whitespace is skipped — nothing
 * can be seen falling — and so is anything that was not typed.
 *
 * Characters are walked by code point, so a character outside the basic
 * plane (an emoji, a rare kanji) is one range and never half of one.
 */
function typedRanges(tr) {
	if (!tr || !tr.docChanged) return [];
	if (!tr.isUserEvent(LETTER_TYPING) || tr.isUserEvent(LETTER_COMPOSING)) return [];
	const out = [];
	tr.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
		const text = inserted.toString();
		if (!text || text.length > LETTER_MAX_INSERT) return;
		let pos = fromB;
		for (const ch of text) {
			const end = pos + ch.length;
			if (/\S/.test(ch)) out.push([pos, end]);
			pos = end;
		}
	});
	return out;
}

/** The module's stylesheet for one theme's settings: typing, when letters
 * are wrapped (painted ones need none), then deleting. */
function letterCss(settings) {
	return [typingCss(settings), erasingCss(settings)].filter(Boolean).join('\n');
}

/*
 * The page colour, for an inverted letter's glyph and the trail's afterimage.
 * A StateField has no view, so the editor's ViewPlugin reads it with
 * `groundFor` — the eraser's own answer, which falls back to the theme's
 * `--color-base-00` where the page is a photograph (v1.30.3) — and writes it
 * on `.cm-content` as `--augmented-letter-ground`. The typing painter takes
 * the same value straight off the ViewPlugin rather than through the
 * variable, since a `::highlight` does not see the element's custom
 * properties.
 */
const LETTER_GROUND = '--augmented-letter-ground';

/*
 * THE WRAPPED WAY. The letter's span runs a CSS animation: the stamp hides
 * the fill and lets a `currentColor` text-shadow fall onto the glyph, the
 * fade runs opacity, and the inversion paints the span's background in its
 * ink with the glyph in the page colour. All paint, nothing moves a box.
 */
function invertKeyframes(name) {
	return '@keyframes ' + name + ' {\n' +
		'\tfrom {\n' +
		'\t\tbackground-color: currentColor;\n' +
		'\t\t-webkit-text-fill-color: var(' + LETTER_GROUND + ', var(--background-primary));\n' +
		'\t}\n' +
		'\tto {\n' +
		'\t\tbackground-color: transparent;\n' +
		'\t\t-webkit-text-fill-color: currentColor;\n' +
		'\t}\n' +
		'}';
}

function typingCss(settings) {
	if (!lettersWrapped(settings)) return '';
	const anim = letterAnimation(settings.animation);
	if (!anim.keyframes) return '';
	const drop = round2(settings.drop / 100) + 'em';
	const frames = anim.id === 'fade'
		? '@keyframes ' + anim.keyframes + ' {\n' +
			'\tfrom { opacity: 0; }\n' +
			'\tto { opacity: 1; }\n' +
			'}'
		: anim.id === 'invert' ? invertKeyframes(anim.keyframes)
		: '@keyframes ' + anim.keyframes + ' {\n' +
		'\tfrom {\n' +
		'\t\t-webkit-text-fill-color: transparent;\n' +
		'\t\ttext-shadow: 0 calc(-1 * var(--augmented-letter-drop)) 0 ' +
			'color-mix(in srgb, currentColor 35%, transparent);\n' +
		'\t}\n' +
		'\tto {\n' +
		'\t\t-webkit-text-fill-color: transparent;\n' +
		'\t\ttext-shadow: 0 0 0 currentColor;\n' +
		'\t}\n' +
		'}';
	const rule = cssRule(EDITOR + ' .' + LETTER_CLASS, [
		anim.drop ? '--augmented-letter-drop: ' + drop : null,
		'animation-name: ' + anim.keyframes,
		'animation-duration: ' + settings.duration + 'ms',
		'animation-timing-function: ' + anim.cssEasing,
		/* Nothing after the end: the real fill comes back and the shadow goes,
		 * and at that frame they are the same picture. */
		'animation-fill-mode: none',
	]);
	return frames + '\n' + rule;
}

/** A CSS cubic-bezier timing function, as a function of time 0..1. */
function cubicBezier(x1, y1, x2, y2) {
	const at = (a, b, t) => 3 * a * (1 - t) * (1 - t) * t + 3 * b * (1 - t) * t * t + t * t * t;
	return (x) => {
		if (!(x > 0)) return 0;
		if (x >= 1) return 1;
		/* x(t) rises monotonically for control points inside [0, 1], so
		 * bisection always finds it. */
		let lo = 0;
		let hi = 1;
		let t = x;
		for (let i = 0; i < 50; i++) {
			const v = at(x1, x2, t);
			if (Math.abs(v - x) < 1e-7) break;
			if (v < x) lo = t; else hi = t;
			t = (lo + hi) / 2;
		}
		return at(y1, y2, t);
	};
}

/** Which state a letter `progress` of the way through is in; -1 once done. */
function letterFrameOf(progress) {
	if (!(progress < 1)) return -1;
	if (!(progress > 0)) return 0;
	return Math.min(LETTER_FRAMES - 1, Math.floor(progress * LETTER_FRAMES));
}

const letterPct = (x) => round2(x * 100) + '%';

/**
 * The declarations of one state: the letter `frame` states in, in `ink` on
 * `ground`. Every colour is explicit — see WHY NOTHING IS WRAPPED — and
 * nothing here moves a box.
 */
function letterFrameDecls(settings, ink, ground, frame) {
	const anim = letterAnimation(settings.animation);
	if (!anim.painted) return [];
	const k = cubicBezier.apply(null, anim.easing)(frame / LETTER_FRAMES);
	if (anim.id === 'fade') {
		return ['color: color-mix(in srgb, ' + ink + ' ' + letterPct(k) + ', transparent)'];
	}
	if (anim.id === 'invert') {
		return [
			'background-color: color-mix(in srgb, ' + ink + ' ' + letterPct(1 - k) + ', transparent)',
			'color: color-mix(in srgb, ' + ground + ' ' + letterPct(1 - k) + ', ' + ink + ')',
		];
	}
	/* The stamp: the glyph hidden, its silhouette falling from `drop` above
	 * and darkening from a third of its colour to all of it. */
	const drop = round2((settings.drop / 100) * (1 - k));
	return [
		'color: transparent',
		'text-shadow: 0 ' + (drop ? '-' + drop + 'em' : '0') + ' 0 ' +
			'color-mix(in srgb, ' + ink + ' ' + letterPct(0.35 + 0.65 * k) + ', transparent)',
	];
}

/** The highlight a letter in paint `paint` and state `frame` belongs to. */
function letterHighlightName(paint, frame) {
	return LETTER_HIGHLIGHT + '-' + paint + '-' + frame;
}

/**
 * The painter's stylesheet: every state, for every paint the painter has
 * met. A paint is an ink and the ground it is drawn on.
 */
function letterHighlightCss(settings, paints) {
	const out = [];
	paints.forEach((paint, p) => {
		for (let f = 0; f < LETTER_FRAMES; f++) {
			const decls = letterFrameDecls(settings, paint.ink, paint.ground, f);
			if (decls.length) out.push(cssRule('::highlight(' + letterHighlightName(p, f) + ')', decls));
		}
	});
	return out.join('\n');
}

/**
 * Moves every running letter through its states. One per module, because
 * highlight names are global to the document; each editor with letters
 * running registers itself and is asked for them on every frame.
 *
 * Each frame is built from scratch — the ranges from `domAtPos`, since the
 * letters move as text is typed around them — and the loop stops the moment
 * no letter is running, leaving no highlight behind.
 */
class LetterPainter {
	constructor(module) {
		this.module = module;
		this.views = new Map();
		this.paints = [];
		this.paintKeys = new Map();
		this.names = new Set();
		this.styleEl = null;
		this.sheet = '';
		this.frame = 0;
	}

	/** Whether this browser can paint highlights at all. */
	static available() {
		return typeof CSS !== 'undefined' && !!CSS && !!CSS.highlights &&
			typeof Highlight === 'function' && typeof requestAnimationFrame === 'function';
	}

	/** `source(view)` answers the editor's running letters and its ground. */
	watch(view, source) {
		this.views.set(view, { source, inks: new Map() });
		this.request();
	}

	forget(view) {
		this.views.delete(view);
		this.request();
	}

	request() {
		if (this.frame || !LetterPainter.available()) return;
		this.frame = requestAnimationFrame(() => {
			this.frame = 0;
			try {
				if (this.paint()) this.request();
			} catch (e) {
				this.clear();
			}
		});
	}

	paintIndex(ink, ground) {
		const key = ink + '|' + ground;
		let at = this.paintKeys.get(key);
		if (at === undefined) {
			at = this.paints.length;
			this.paints.push({ ink, ground });
			this.paintKeys.set(key, at);
		}
		return at;
	}

	/** One frame. True while any letter is still running. */
	paint() {
		const settings = this.module.settings();
		if (!settings || lettersWrapped(settings) || !letterAnimation(settings.animation).painted) {
			this.clear();
			return false;
		}
		const now = Date.now();
		const groups = new Map();
		let running = false;
		for (const [view, entry] of this.views) {
			const { letters, ground } = entry.source(view);
			const seen = new Set();
			for (const letter of letters) {
				seen.add(letter.serial);
				const frame = letterFrameOf((now - letter.start) / (letter.until - letter.start));
				if (frame < 0) continue;
				running = true;
				const range = rangeOf(view, letter.from, letter.to);
				if (!range) continue;
				let ink = entry.inks.get(letter.serial);
				if (!ink) {
					ink = inkOf(range) || 'currentColor';
					entry.inks.set(letter.serial, ink);
				}
				const name = letterHighlightName(this.paintIndex(ink, ground), frame);
				if (!groups.has(name)) groups.set(name, []);
				groups.get(name).push(range);
			}
			for (const serial of [...entry.inks.keys()]) if (!seen.has(serial)) entry.inks.delete(serial);
		}
		this.writeSheet(settings);
		for (const name of this.names) if (!groups.has(name)) CSS.highlights.delete(name);
		for (const [name, ranges] of groups) CSS.highlights.set(name, new Highlight(...ranges));
		this.names = new Set(groups.keys());
		if (!running) this.forgetPaints();
		return running;
	}

	writeSheet(settings) {
		const sheet = letterHighlightCss(settings, this.paints);
		if (sheet === this.sheet) return;
		this.sheet = sheet;
		if (!this.styleEl) {
			this.styleEl = document.createElement('style');
			this.styleEl.id = 'augmented-themes-letters-painter';
			document.head.appendChild(this.styleEl);
		}
		this.styleEl.textContent = sheet;
	}

	/* With nothing running, the colours met so far can go: the next letter
	 * starts a short list again rather than the sheet growing for ever. */
	forgetPaints() {
		this.paints = [];
		this.paintKeys.clear();
	}

	clear() {
		try {
			for (const name of this.names) CSS.highlights.delete(name);
		} catch (e) { /* no highlights here */ }
		this.names = new Set();
		this.forgetPaints();
	}

	destroy() {
		if (this.frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.frame);
		this.frame = 0;
		this.clear();
		this.views.clear();
		if (this.styleEl) this.styleEl.remove();
		this.styleEl = null;
		this.sheet = '';
	}
}

/** A live Range over document positions [from, to), or null off screen. */
function rangeOf(view, from, to) {
	try {
		const a = view.domAtPos(from);
		const b = view.domAtPos(to);
		if (!a || !b || !view.contentDOM.contains(a.node) || !view.contentDOM.contains(b.node)) return null;
		const range = document.createRange();
		range.setStart(a.node, a.offset);
		range.setEnd(b.node, b.offset);
		return range.collapsed ? null : range;
	} catch (e) {
		return null;
	}
}

/** `--background-primary` as a colour, for an editor with no ground read. */
function backgroundOf(el) {
	try {
		const v = getComputedStyle(el).getPropertyValue('--background-primary').trim();
		return v || 'transparent';
	} catch (e) {
		return 'transparent';
	}
}

/** The colour of the text a range covers. */
function inkOf(range) {
	try {
		let node = range.commonAncestorContainer;
		if (node && node.nodeType !== 1) node = node.parentElement;
		return node ? getComputedStyle(node).color : null;
	} catch (e) {
		return null;
	}
}

/*
 * The eraser. Four pieces, all timed off one duration:
 *
 *   the ghost     holds the character's room, shows it in its ink until the
 *                 sweep has covered it, then closes its width to nothing
 *   ::before      the inverted copy — a box in the character's ink with the
 *                 glyph in the colour behind it — revealed behind the line
 *                 by a clip that follows it, then faded
 *   ::after       the line, crossing the character and going out as it ends
 *
 * The ghost's own ink is switched off with a STEP at the moment the sweep
 * completes: before it the box does not cover it everywhere, after it the box
 * does — and once the box starts to fade the glyph under it must already be
 * gone, or the character would reappear as the box went.
 */
/* What every ghost is, whichever way it goes: a box holding the character's
 * room, drawn in its ink, that nothing can click or select. */
function ghostBase(ink) {
	return [
		'display: inline-block',
		'position: relative',
		'white-space: pre',
		'color: ' + ink,
		'pointer-events: none',
		'user-select: none',
		'interpolate-size: allow-keywords',
	];
}

/* Every ghost ends the same way: its room closes once it is gone. */
function closeKeyframes(fade) {
	return '@keyframes augmented-erase-close {\n' +
		'\tfrom, ' + fade + ' { width: auto; }\n' +
		'\tto { width: 0; }\n}';
}

function erasingCss(settings) {
	const kind = eraseAnimation(settings.erase).id;
	if (kind === 'lift') return liftCss(settings);
	if (kind === 'fade') return fadeOutCss(settings);
	if (kind === 'strike') return strikeCss(settings);
	if (kind === 'trail') return trailCss(settings);
	if (kind !== 'eraser') return '';
	const d = settings.eraseDuration + 'ms';
	const sweep = ERASE_SWEEP + '%';
	const fade = ERASE_FADE + '%';
	const ink = 'var(--augmented-ghost-ink, var(--text-normal))';
	const ground = 'var(--augmented-ghost-ground, var(--background-primary))';
	const ghost = EDITOR + ' .' + GHOST_CLASS;
	const lineHeight = (Number(settings.eraseLineHeight) || LETTER_DEFAULTS.eraseLineHeight) + '%';
	const frames = [
		'@keyframes augmented-erase-ink {\n' +
			'\tfrom { -webkit-text-fill-color: ' + ink + '; }\n' +
			'\t' + sweep + ', to { -webkit-text-fill-color: transparent; }\n}',
		closeKeyframes(fade),
	].concat(Object.keys(ERASE_DIRECTIONS).map((dir) => {
		const way = ERASE_DIRECTIONS[dir];
		return '@keyframes augmented-erase-box' + way.suffix + ' {\n' +
			'\tfrom { clip-path: ' + way.clip + '; opacity: 1; }\n' +
			'\t' + sweep + ' { clip-path: inset(0 0 0 0); opacity: 1; }\n' +
			'\t' + fade + ', to { clip-path: inset(0 0 0 0); opacity: 0; }\n}\n' +
			'@keyframes augmented-erase-line' + way.suffix + ' {\n' +
			'\tfrom { left: ' + way.start + '; opacity: 1; }\n' +
			'\t' + sweep + ' { left: ' + way.end + '; opacity: 1; }\n' +
			'\t' + (ERASE_SWEEP + 10) + '%, to { left: ' + way.end + '; opacity: 0; }\n}';
	})).join('\n');
	const rtl = ghost + '.' + GHOST_RTL_CLASS;
	const rules = [
		cssRule(ghost, ghostBase(ink).concat([
			'animation-name: augmented-erase-ink, augmented-erase-close',
			'animation-duration: ' + d + ', ' + d,
			'animation-timing-function: step-end, ease-in-out',
			'animation-fill-mode: both, both',
		])),
		cssRule(ghost + '::before', [
			'content: attr(data-text)',
			'position: absolute',
			'inset: 0',
			'white-space: pre',
			'background-color: ' + ink,
			'color: ' + ground,
			'-webkit-text-fill-color: ' + ground,
			'z-index: ' + ABOVE_CARET,
			'animation-name: augmented-erase-box',
			'animation-duration: ' + d,
			'animation-timing-function: linear',
			'animation-fill-mode: both',
		]),
		cssRule(ghost + '::after', [
			'content: ""',
			'position: absolute',
			/* Centred on the letter whatever its height: at 100% this is the
			 * `top: 0; bottom: 0` it always was, and past 100% it reaches
			 * above and below the letter evenly. */
			'top: calc((100% - ' + lineHeight + ') / 2)',
			'height: ' + lineHeight,
			'width: 2px',
			'margin-inline-start: -1px',
			'background-color: ' + ink,
			/* Under the caret, not over it (v1.31.7, his report): lifted with
			 * the box, its leading edge was drawn on top of the block caret and
			 * the letter under it. Only the box goes above. */
			'animation-name: augmented-erase-line',
			'animation-duration: ' + d,
			'animation-timing-function: linear',
			'animation-fill-mode: both',
		]),
		/* A ghost running the other way swaps its two keyframes and nothing
		 * else, so the two directions cannot come to differ in any other way. */
		cssRule(rtl + '::before', ['animation-name: augmented-erase-box' + ERASE_DIRECTIONS.rtl.suffix]),
		cssRule(rtl + '::after', ['animation-name: augmented-erase-line' + ERASE_DIRECTIONS.rtl.suffix]),
	].join('\n');
	return frames + '\n' + rules;
}

/*
 * The typewriter lift: the stamp played backwards. The ghost's own fill goes
 * transparent and a text-shadow in its ink — at first exactly on the glyph,
 * so the first frame is the letter as it was — rises by the lift distance
 * and fades to nothing, leaving fast and slowing as it goes, the way a type
 * bar springs back. Then the room closes, as for every ghost. Paint only, so
 * nothing but the closing room ever moves the line.
 */
function liftCss(settings) {
	const d = settings.eraseDuration + 'ms';
	const fade = ERASE_FADE + '%';
	const ink = 'var(--augmented-ghost-ink, var(--text-normal))';
	const lift = round2(settings.eraseLift / 100) + 'em';
	const frames = [
		'@keyframes augmented-erase-lift {\n' +
			'\tfrom {\n' +
			'\t\t-webkit-text-fill-color: transparent;\n' +
			'\t\ttext-shadow: 0 0 0 ' + ink + ';\n' +
			'\t}\n' +
			'\t' + fade + ', to {\n' +
			'\t\t-webkit-text-fill-color: transparent;\n' +
			'\t\ttext-shadow: 0 calc(-1 * var(--augmented-ghost-lift)) 0 ' +
				'color-mix(in srgb, ' + ink + ' 0%, transparent);\n' +
			'\t}\n}',
		closeKeyframes(fade),
	].join('\n');
	const rule = cssRule(EDITOR + ' .' + GHOST_CLASS, ghostBase(ink).concat([
		'--augmented-ghost-lift: ' + lift,
		'animation-name: augmented-erase-lift, augmented-erase-close',
		'animation-duration: ' + d + ', ' + d,
		'animation-timing-function: cubic-bezier(0, 0.4, 0.5, 1), ease-in-out',
		'animation-fill-mode: both, both',
	]));
	return frames + '\n' + rule;
}

/*
 * Inverted trail: afterimages of the caret (v1.31.2, his design — *"the box
 * should always be added where the cursor used to be, but the letter should
 * always stay"*). Each backspace leaves an inverted box on the cell the caret
 * has just left, fading; the letter deleted stays, fading as a plain letter in
 * its own ink, so the caret never stands on a box and a block caret's
 * inversion never turns one black.
 *
 * The box lands on one of two things. On a GHOST — the letter deleted by the
 * backspace before, which the caret was standing on — through its `::before`,
 * which starts its own fade the moment a later deletion takes the ghost's
 * `is-newest` mark, so the box is always whole when it appears. Or, on the
 * first backspace of a run, on the real letter the caret was over: a mark
 * decoration the eraser adds (AFTERIMAGE_CLASS), which settles from inverted
 * back to the letter's own colours.
 *
 * The ghost's own letter fades by its fill rather than its opacity, so the box
 * drawn on it is not faded with it.
 */
function trailCss(settings) {
	const d = settings.eraseDuration + 'ms';
	const fade = ERASE_FADE + '%';
	const ink = 'var(--augmented-ghost-ink, var(--text-normal))';
	const ground = 'var(--augmented-ghost-ground, var(--background-primary))';
	const letterGround = 'var(' + LETTER_GROUND + ', var(--background-primary))';
	const frames = [
		'@keyframes augmented-erase-trail {\n' +
			'\tfrom { -webkit-text-fill-color: ' + ink + '; }\n' +
			'\t' + fade + ', to { -webkit-text-fill-color: transparent; }\n}',
		'@keyframes augmented-erase-trail-box {\n' +
			'\tfrom { opacity: 1; }\n' +
			'\t' + fade + ', to { opacity: 0; }\n}',
		'@keyframes augmented-erase-afterimage {\n' +
			'\tfrom {\n' +
			'\t\tbackground-color: currentColor;\n' +
			'\t\t-webkit-text-fill-color: ' + letterGround + ';\n' +
			'\t}\n' +
			'\tto {\n' +
			'\t\tbackground-color: transparent;\n' +
			'\t\t-webkit-text-fill-color: currentColor;\n' +
			'\t}\n}',
		closeKeyframes(fade),
	].join('\n');
	const ghost = EDITOR + ' .' + GHOST_CLASS;
	const rules = [
		cssRule(ghost, ghostBase(ink).concat([
			'animation-name: augmented-erase-trail, augmented-erase-close',
			'animation-duration: ' + d + ', ' + d,
			'animation-timing-function: ease-in, ease-in-out',
			'animation-fill-mode: both, both',
		])),
		cssRule(ghost + ':not(.' + GHOST_NEWEST_CLASS + ')::before', [
			'content: attr(data-text)',
			'position: absolute',
			'inset: 0',
			'white-space: pre',
			'background-color: ' + ink,
			'color: ' + ground,
			'-webkit-text-fill-color: ' + ground,
			'z-index: ' + ABOVE_CARET,
			'animation-name: augmented-erase-trail-box',
			'animation-duration: ' + d,
			'animation-timing-function: ease-in',
			'animation-fill-mode: both',
		]),
		cssRule(EDITOR + ' .' + AFTERIMAGE_CLASS, [
			'position: relative',
			'z-index: ' + ABOVE_CARET,
			'animation-name: augmented-erase-afterimage',
			'animation-duration: ' + d,
			'animation-timing-function: ease-in',
			'animation-fill-mode: none',
		]),
		/* Absolute with no offsets: it sits where it would have been in the
		 * line (its static position) and takes no room, so nothing moves. */
		cssRule(EDITOR + ' .' + AFTERIMAGE_CELL_CLASS, [
			'position: absolute',
			'white-space: pre',
			'pointer-events: none',
			'user-select: none',
			'background-color: currentColor',
			'-webkit-text-fill-color: transparent',
			'z-index: ' + ABOVE_CARET,
			'animation-name: augmented-erase-trail-box',
			'animation-duration: ' + d,
			'animation-timing-function: ease-in',
			'animation-fill-mode: both',
		]),
	].join('\n');
	return frames + '\n' + rules;
}

/*
 * Fade out: the ghost's opacity goes to nothing by the end of the fade, most
 * of it at once (`ease-out`, as the fade in), so deleting fast never reads as
 * the screen lagging behind the keys. Then the room closes, as for every
 * ghost.
 */
function fadeOutCss(settings) {
	const d = settings.eraseDuration + 'ms';
	const fade = ERASE_FADE + '%';
	const ink = 'var(--augmented-ghost-ink, var(--text-normal))';
	const frames = [
		'@keyframes augmented-erase-fade {\n' +
			'\tfrom { opacity: 1; }\n' +
			'\t' + fade + ', to { opacity: 0; }\n}',
		closeKeyframes(fade),
	].join('\n');
	const rule = cssRule(EDITOR + ' .' + GHOST_CLASS, ghostBase(ink).concat([
		'animation-name: augmented-erase-fade, augmented-erase-close',
		'animation-duration: ' + d + ', ' + d,
		'animation-timing-function: ease-out, ease-in-out',
		'animation-fill-mode: both, both',
	]));
	return frames + '\n' + rule;
}

/*
 * The strikethrough. The line is the ghost's ::after, a bar of the letter's own
 * ink across the middle of the ghost's box, and it is drawn across exactly the
 * way the eraser's box is: clipped away on the side it has not reached yet and
 * revealed to its full width by the end of the sweep (ERASE_SWEEP), in the
 * direction ERASE_DIRECTIONS gives — so *Sweep* means the same thing for both,
 * Follow the key included. Then the ghost, letter and line together, fades (to
 * ERASE_FADE) and its room closes. A drawn bar rather than `line-through`
 * because a text decoration cannot be clipped apart from the letter it
 * decorates. Paint only.
 */
function strikeCss(settings) {
	const d = settings.eraseDuration + 'ms';
	const sweep = ERASE_SWEEP + '%';
	const fade = ERASE_FADE + '%';
	const ink = 'var(--augmented-ghost-ink, var(--text-normal))';
	const stroke = 'max(1px, 0.08em)';
	const ghost = EDITOR + ' .' + GHOST_CLASS;
	const frames = [
		'@keyframes augmented-erase-struck {\n' +
			'\tfrom, ' + sweep + ' { opacity: 1; }\n' +
			'\t' + fade + ', to { opacity: 0; }\n}',
		closeKeyframes(fade),
	].concat(Object.keys(ERASE_DIRECTIONS).map((dir) => {
		const way = ERASE_DIRECTIONS[dir];
		return '@keyframes augmented-erase-strike' + way.suffix + ' {\n' +
			'\tfrom { clip-path: ' + way.clip + '; }\n' +
			'\t' + sweep + ', to { clip-path: inset(0 0 0 0); }\n}';
	})).join('\n');
	const rules = [
		cssRule(ghost, ghostBase(ink).concat([
			'animation-name: augmented-erase-struck, augmented-erase-close',
			'animation-duration: ' + d + ', ' + d,
			'animation-timing-function: ease-out, ease-in-out',
			'animation-fill-mode: both, both',
		])),
		cssRule(ghost + '::after', [
			'content: ""',
			'position: absolute',
			'left: 0',
			'right: 0',
			'top: calc(50% - ' + stroke + ' / 2)',
			'height: ' + stroke,
			'background-color: ' + ink,
			'animation-name: augmented-erase-strike',
			'animation-duration: ' + d,
			'animation-timing-function: linear',
			'animation-fill-mode: both',
		]),
		cssRule(ghost + '.' + GHOST_RTL_CLASS + '::after',
			['animation-name: augmented-erase-strike' + ERASE_DIRECTIONS.rtl.suffix]),
	].join('\n');
	return frames + '\n' + rules;
}

class LettersModule {
	constructor(host) {
		this.host = host;
		this.serial = 0;
		this.painter = new LetterPainter(this);
	}

	/** Whether this CodeMirror has everything the extension is made of. */
	canDraw() {
		return !!(cmView && cmState &&
			typeof cmState.StateField === 'function' &&
			typeof cmState.StateEffect === 'function' &&
			cmView.Decoration && cmView.ViewPlugin && cmView.EditorView &&
			typeof cmView.WidgetType === 'function');
	}

	/** One theme's settings, or null where nothing should be animated. */
	settings() {
		return this.host.liveSettings('letters');
	}

	/** Whether typed letters are drawn as spans right now. */
	wraps() {
		return lettersWrapped(this.settings());
	}

	/** The marks for one transaction's typed characters, or none. */
	marksFor(tr) {
		const ranges = typedRanges(tr);
		if (!ranges.length) return [];
		const s = this.settings();
		if (!s || !letterAnimation(s.animation).painted) return [];
		const start = Date.now();
		const until = start + s.duration;
		/* The class and attribute draw the span when letters are wrapped; when
		 * they are painted the field is not handed to the decorations and the
		 * mark is only a record. The serial is an attribute so CodeMirror
		 * cannot join two wrapped letters into one span. */
		return ranges.map(([from, to]) => cmView.Decoration.mark({
			class: LETTER_CLASS,
			attributes: { [LETTER_ATTR]: String(++this.serial) },
			serial: this.serial,
			start: start,
			until: until,
		}).range(from, to));
	}

	/*
	 * The extension. Registered once and for good, like the caret's layer —
	 * an editor extension cannot be unregistered from a live editor, so
	 * switching the module off is the field adding nothing rather than the
	 * field going away.
	 *
	 * Everything that could throw is inside a try, because a StateField that
	 * throws breaks every transaction in the editor, including the ones that
	 * would repair it.
	 */
	extension() {
		const module = this;
		const { StateField, StateEffect } = cmState;
		const { Decoration, EditorView, ViewPlugin } = cmView;
		const expire = StateEffect.define();

		const field = StateField.define({
			create: () => Decoration.none,
			update(set, tr) {
				try {
					set = set.map(tr.changes);
					for (const effect of tr.effects) {
						if (effect.is(expire)) {
							const now = effect.value;
							set = set.update({ filter: (f, t, d) => d.spec.until > now });
						}
					}
					const marks = module.marksFor(tr);
					if (marks.length) set = set.update({ add: marks, sort: true });
					return set;
				} catch (e) {
					return Decoration.none;
				}
			},
			/* Wrapped letters are spans; painted ones are never handed over,
			 * so nothing splits the line under spellcheck. */
			provide: (f) => EditorView.decorations.from(f, (set) => (module.wraps() ? set : Decoration.none)),
		});

		/* The letters an editor has running, for the painter. */
		const running = (view) => {
			const letters = [];
			const set = view.state.field(field, false);
			if (set && set.size) {
				set.between(0, view.state.doc.length, (from, to, d) => {
					letters.push({ from, to, serial: d.spec.serial, start: d.spec.start, until: d.spec.until });
				});
			}
			return letters;
		};

		/* One timer per editor, aimed at the earliest mark still running, and
		 * one transaction per sweep however many marks it takes away. The
		 * same plugin hands its letters to the painter. */
		const sweeper = ViewPlugin.fromClass(class {
			constructor(view) {
				this.view = view;
				this.timer = 0;
				this.gone = false;
				this.ground = null;
				this.painting = false;
				this.readGround();
				this.schedule();
				this.paint();
			}
			update(u) {
				/* Read when something is typed, which is the only moment the
				 * colour is used, so a theme change is caught by the next
				 * keystroke rather than by a listener of its own. */
				if (u && u.docChanged) this.readGround();
				this.schedule();
				this.paint();
			}
			/* Hand this editor to the painter while it has letters running. */
			paint() {
				if (this.gone) return;
				const set = this.view.state.field(field, false);
				const busy = !!(set && set.size) && !module.wraps();
				if (busy && !this.painting) {
					this.painting = true;
					module.painter.watch(this.view, (view) => ({
						letters: running(view),
						ground: this.ground || backgroundOf(view.contentDOM),
					}));
				} else if (busy) {
					module.painter.request();
				} else if (this.painting) {
					this.painting = false;
					module.painter.forget(this.view);
				}
			}
			readGround() {
				try {
					const el = this.view.contentDOM;
					const ground = groundFor(el);
					if (ground === this.ground) return;
					this.ground = ground;
					if (ground) el.style.setProperty(LETTER_GROUND, ground);
					else el.style.removeProperty(LETTER_GROUND);
				} catch (e) { /* a view mid-teardown */ }
			}
			schedule() {
				if (this.timer || this.gone) return;
				const set = this.view.state.field(field, false);
				if (!set || set.size === 0) return;
				let next = Infinity;
				set.between(0, this.view.state.doc.length, (f, t, d) => {
					if (d.spec.until < next) next = d.spec.until;
				});
				if (next === Infinity) return;
				const wait = Math.max(0, next - Date.now()) + LETTER_SWEEP_SLACK;
				this.timer = window.setTimeout(() => {
					this.timer = 0;
					if (this.gone) return;
					try {
						this.view.dispatch({ effects: expire.of(Date.now()) });
					} catch (e) { /* a view mid-teardown */ }
				}, wait);
			}
			destroy() {
				this.gone = true;
				if (this.timer) window.clearTimeout(this.timer);
				this.timer = 0;
				if (this.painting) module.painter.forget(this.view);
				this.painting = false;
				try { this.view.contentDOM.style.removeProperty(LETTER_GROUND); } catch (e) { /* gone */ }
			}
		});

		return [field, sweeper, this.eraser()];
	}

	/*
	 * The deleting half. A ViewPlugin rather than a StateField because it has
	 * to READ THE SCREEN: its `update` runs before CodeMirror redraws, which is
	 * the last moment the deleted character is still in the DOM to be dressed
	 * after. It keeps its own set of ghosts, maps them through every change,
	 * drops the ones that have run, and wakes itself with an empty transaction
	 * when the next one is due — plugin decorations are read after every
	 * update, so that is all it takes for a finished ghost to go.
	 *
	 * Only the FIRST transaction of an update is dressed, because the DOM on
	 * the screen is the document before all of them; a later one in the same
	 * update gets the line's own look rather than a wrong one.
	 */
	eraser() {
		const module = this;
		const { Decoration, ViewPlugin, WidgetType } = cmView;

		class Ghost extends WidgetType {
			constructor(text, look, id, dir) {
				super();
				this.text = text;
				this.look = look;
				this.id = id;
				this.dir = dir;
			}
			eq(other) { return other.id === this.id; }
			toDOM(view) {
				const el = ghostElement(this.text, this.look, this.id, this.dir);
				markNewestGhost(view, el, this.id);
				return el;
			}
			ignoreEvent() { return true; }
		}

		/* The trail's box on an EMPTY cell — the end of a line, where the
		 * caret stood past the last letter. It holds the deleted letter only
		 * to be as wide as one, drawn in no ink, and takes no room. */
		class AfterimageCell extends WidgetType {
			constructor(text, id) {
				super();
				this.text = text;
				this.id = id;
			}
			eq(other) { return other.id === this.id; }
			toDOM() { return afterimageCellElement(this.text, this.id); }
			ignoreEvent() { return true; }
		}

		return ViewPlugin.fromClass(class {
			constructor(view) {
				this.view = view;
				this.decorations = Decoration.none;
				this.timer = 0;
				this.gone = false;
			}
			update(update) {
				try {
					let set = this.decorations;
					let first = true;
					for (const tr of update.transactions) {
						set = set.map(tr.changes);
						const found = deletedRuns(tr);
						const s = found.length ? module.settings() : null;
						const runs = runsToErase(found, s);
						if (runs.length) {
							const until = Date.now() + s.eraseDuration;
							const add = [];
							for (const run of runs) {
								/* The trail's afterimage on a REAL letter: the first
								 * backspace of a run, where no ghost stands in the
								 * cell the caret has just left. Where one does, it
								 * takes the box itself when it loses `is-newest`. */
								const after = afterimageAt(s, run, set, tr.newDoc);
								if (after && after.kind === 'letter') {
									add.push(Decoration.mark({
										class: AFTERIMAGE_CLASS,
										attributes: { [AFTERIMAGE_ATTR]: String(++module.serial) },
										until: until,
									}).range(after.at, after.at + 1));
								} else if (after && after.kind === 'cell') {
									/* After the ghost about to stand here, which is
									 * where the caret was: past the deleted letter. */
									add.push(Decoration.widget({
										widget: new AfterimageCell(run.text.slice(-1), ++module.serial),
										side: AFTERIMAGE_CELL_SIDE,
										until: until,
									}).range(after.at));
								}
								const side = ghostSide(set, run.at, run.backward);
								const look = first ? lookAt(this.view, run.from) : null;
								const ghostAt = (text, at, id) => Decoration.widget({
									widget: new Ghost(text, look, id, sweepOf(s, run)),
									side: at,
									ghostSide: at,
									until: until,
								}).range(run.at);
								const split = trailSplit(s, run);
								if (split) {
									/* The rest of the word is made first, so its first
									 * letter — under the caret — is the newest, and
									 * stands one side to its left. */
									const restId = ++module.serial;
									const firstId = ++module.serial;
									add.push(ghostAt(split.rest, side, restId));
									add.push(ghostAt(split.first, side - 1, firstId));
								} else {
									add.push(ghostAt(run.text, side, ++module.serial));
								}
							}
							set = set.update({ add: add, sort: true });
						}
						first = false;
					}
					const now = Date.now();
					if (set.size) set = set.update({ filter: (f, t, d) => d.spec.until > now });
					this.decorations = set;
				} catch (e) {
					this.decorations = Decoration.none;
				}
				this.schedule();
			}
			schedule() {
				if (this.timer || this.gone || this.decorations.size === 0) return;
				let next = Infinity;
				this.decorations.between(0, this.view.state.doc.length, (f, t, d) => {
					if (d.spec.until < next) next = d.spec.until;
				});
				if (next === Infinity) return;
				const wait = Math.max(0, next - Date.now()) + LETTER_SWEEP_SLACK;
				this.timer = window.setTimeout(() => {
					this.timer = 0;
					if (this.gone) return;
					try { this.view.dispatch({}); } catch (e) { /* mid-teardown */ }
				}, wait);
			}
			destroy() {
				this.gone = true;
				if (this.timer) window.clearTimeout(this.timer);
				this.timer = 0;
			}
		}, { decorations: (plugin) => plugin.decorations });
	}
}

class LetterControls {
	constructor(api) {
		this.api = api;
	}

	/*
	 * Two sections, his ask: adding letters and deleting them, each with its
	 * own choice of animation. A section set to *None* keeps only its
	 * dropdown — the rows under it would change nothing, and a control that
	 * is listed and then quietly ignored is worse than one that is absent.
	 */
	display() {
		const containerEl = this.api.el;
		const module = this.api.host.runtime && this.api.host.runtime.get('letters');

		if (module && !module.canDraw()) {
			new Setting(containerEl)
				.setName('Not available')
				.setDesc('CodeMirror is not reachable from here, so nothing can be ' +
					'animated. The settings below are kept for when it is.');
		}

		this.adding(containerEl);
		this.deleting(containerEl);
	}

	async commit(redraw) {
		await this.api.save();
		if (redraw) this.api.redraw();
	}

	adding(root) {
		const s = this.api.settings;
		const containerEl = optionGroup(this.api, root,
			{ id: 'letters.adding', name: 'Adding letters', open: true });

		new Setting(containerEl)
			.setName('Animation')
			.setDesc('How a character arrives when you type it, in the note editor. ' +
				'Pasting, undoing and opening a note are left still, and so is a ' +
				'character composed with a dead key or an input method.')
			.addDropdown((d) => {
				for (const a of LETTER_ANIMATIONS) d.addOption(a.id, a.label);
				d.setValue(s.animation);
				d.onChange(async (value) => {
					s.animation = letterAnimation(value).id;
					await this.commit(true);
				});
			});

		if (!letterAnimation(s.animation).painted) return;

		new Setting(containerEl)
			.setName('Duration')
			.setDesc('How long a letter takes to land, in milliseconds. A typewriter ' +
				'is quick; much past 150 and it reads as falling rather than striking.')
			.addSlider((sl) => sl
				.setLimits(LETTER_DURATION.min, LETTER_DURATION.max, LETTER_DURATION.step)
				.setValue(s.duration)
				.setDynamicTooltip()
				.onChange(async (value) => {
					s.duration = value;
					await this.commit(false);
				}));

		if (letterAnimation(s.animation).drop) new Setting(containerEl)
			.setName('Drop')
			.setDesc('How far above its place a letter starts, as a percentage of ' +
				'the text’s size.')
			.addSlider((sl) => sl
				.setLimits(LETTER_DROP.min, LETTER_DROP.max, LETTER_DROP.step)
				.setValue(s.drop)
				.setDynamicTooltip()
				.onChange(async (value) => {
					s.drop = value;
					await this.commit(false);
				}));

		/* How the letter is drawn is a question about cost rather than look,
		 * so it is folded away under Advanced. */
		const advanced = optionGroup(this.api, containerEl,
			{ id: 'letters.adding.advanced', name: 'Advanced', sub: true });
		new Setting(advanced)
			.setName('Drawing')
			.setDesc('How a typed letter is drawn. Wrapped runs the animation in the ' +
				'browser and costs almost nothing, but the letter coming and going makes ' +
				'the spelling underlines on that line flicker. Painted leaves the ' +
				'underlines alone, at the cost of redrawing every frame while you type.')
			.addDropdown((d) => {
				for (const w of LETTER_DRAWINGS) d.addOption(w.id, w.label);
				d.setValue(letterDrawing(s.drawing));
				d.onChange(async (value) => {
					s.drawing = letterDrawing(value);
					await this.commit(false);
				});
			});
	}

	deleting(root) {
		const s = this.api.settings;
		const containerEl = optionGroup(this.api, root,
			{ id: 'letters.deleting', name: 'Deleting letters' });

		new Setting(containerEl)
			.setName('Animation')
			.setDesc('How a character leaves when you delete it. The eraser line ' +
				'crosses it, leaving it inverted in a box of its own colour; the box ' +
				'fades, and the gap closes. The typewriter lift is the stamp in ' +
				'reverse: the letter rises off the page and fades. Fade out simply ' +
				'fades it. Strikethrough draws a line through it and the struck ' +
				'letter goes. Cutting is left ' +
				'still, since the text is moving rather than being erased.')
			.addDropdown((d) => {
				for (const a of ERASE_ANIMATIONS) d.addOption(a.id, a.label);
				d.setValue(s.erase);
				d.onChange(async (value) => {
					s.erase = eraseAnimation(value).id;
					await this.commit(true);
				});
			});

		if (eraseAnimation(s.erase).id === 'none') return;

		new Setting(containerEl)
			.setName('Duration')
			.setDesc('How long an erasure takes, in milliseconds, from the line ' +
				'starting across to the gap closing.')
			.addSlider((sl) => sl
				.setLimits(ERASE_DURATION.min, ERASE_DURATION.max, ERASE_DURATION.step)
				.setValue(s.eraseDuration)
				.setDynamicTooltip()
				.onChange(async (value) => {
					s.eraseDuration = value;
					await this.commit(false);
				}));

		const kind = eraseAnimation(s.erase).id;

		if (kind === 'eraser' || kind === 'strike') new Setting(containerEl)
			.setName('Sweep')
			.setDesc('Which way the line crosses the character. Follow the ' +
				'key sweeps right to left for Backspace, trailing the caret as it goes ' +
				'back, and left to right for Delete or a deleted selection.')
			.addDropdown((d) => {
				for (const w of ERASE_SWEEPS) d.addOption(w.id, w.label);
				d.setValue(s.eraseSweep);
				d.onChange(async (value) => {
					s.eraseSweep = eraseSweep(value).id;
					await this.commit(false);
				});
			});

		if (kind === 'eraser') new Setting(containerEl)
			.setName('Line height')
			.setDesc('How tall the eraser line is, as a percentage of the letter. ' +
				'It stays centred on the letter; past 100% it reaches above and below it.')
			.addSlider((sl) => sl
				.setLimits(ERASE_LINE_HEIGHT.min, ERASE_LINE_HEIGHT.max, ERASE_LINE_HEIGHT.step)
				.setValue(s.eraseLineHeight)
				.setDynamicTooltip()
				.onChange(async (value) => {
					s.eraseLineHeight = value;
					await this.commit(false);
				}));

		if (kind === 'lift') new Setting(containerEl)
			.setName('Lift')
			.setDesc('How far a letter rises before it is gone, as a percentage of ' +
				'the text\u2019s size.')
			.addSlider((sl) => sl
				.setLimits(ERASE_LIFT.min, ERASE_LIFT.max, ERASE_LIFT.step)
				.setValue(s.eraseLift)
				.setDynamicTooltip()
				.onChange(async (value) => {
					s.eraseLift = value;
					await this.commit(false);
				}));

		new Setting(containerEl)
			.setName('Erase spaces too')
			.setDesc('Whether a space you delete gets the animation. Off, a deleted ' +
				'space simply goes; a deleted word is still erased whole, spaces ' +
				'and all.')
			.addToggle((t) => t.setValue(s.eraseSpaces).onChange(async (v) => {
				s.eraseSpaces = v;
				await this.commit(false);
			}));
	}
}

MODULES.push({
	id: 'letters',
	name: 'Letters',
	icon: 'type',
	desc: 'An animation for each character as you type it and as you delete it — ' +
		'a typewriter stamp, an eraser line — in the note editor, with nothing written ' +
		'into the note.',

	defaults: LETTER_DEFAULTS,

	normalise(record) {
		const s = Object.assign({}, LETTER_DEFAULTS, record || {});
		s.animation = letterAnimation(s.animation).id;
		s.duration = clamp(s.duration, LETTER_DURATION.min, LETTER_DURATION.max,
			LETTER_DEFAULTS.duration);
		s.drop = clamp(s.drop, LETTER_DROP.min, LETTER_DROP.max, LETTER_DEFAULTS.drop);
		s.drawing = letterDrawing(s.drawing);
		s.erase = eraseAnimation(s.erase).id;
		s.eraseDuration = clamp(s.eraseDuration, ERASE_DURATION.min, ERASE_DURATION.max,
			LETTER_DEFAULTS.eraseDuration);
		s.eraseSpaces = s.eraseSpaces === true;
		s.eraseSweep = eraseSweep(s.eraseSweep).id;
		s.eraseLift = clamp(s.eraseLift, ERASE_LIFT.min, ERASE_LIFT.max, LETTER_DEFAULTS.eraseLift);
		s.eraseLineHeight = clamp(s.eraseLineHeight, ERASE_LINE_HEIGHT.min, ERASE_LINE_HEIGHT.max,
			LETTER_DEFAULTS.eraseLineHeight);
		/* Retired with the strike-over stamp's X (v1.27.0). */
		delete s.eraseDrop;
		return s;
	},

	css(settings) {
		return letterCss(settings);
	},

	onload(host) {
		const module = new LettersModule(host);
		host.runtime.set('letters', module);
		if (module.canDraw()) host.registerEditorExtension(module.extension());
		if (typeof host.register === 'function') host.register(() => module.painter.destroy());
	},

	draw(el, api) {
		new LetterControls(api).display();
	},
});

/* ==================================================================== host =
 *
 * Everything that is not one of the three modules: which themes are augmented,
 * which modules each of them runs, one <style> element per module, and the
 * repaint when any of that changes.
 */

const STYLE_PREFIX = 'augmented-themes-';

const DEFAULT_SETTINGS = {
	/**
	 * A record per theme he has configured, keyed by the name `cssTheme`
	 * stores. ONLY the themes he has said something about are here: a name
	 * nothing has heard of reads as not augmented, so a theme installed
	 * tomorrow needs no entry, no migration and no change to this file.
	 *
	 *   { on: true, modules: { <id>: { on: true, ...that module's settings } } }
	 *
	 * `on` is stored rather than inferred from the modules, because turning a
	 * theme off and back on has to return the modules he had — which is the
	 * same argument that gave Heading Levels a stacking switch separate from
	 * its height.
	 */
	themes: {},
	/** Per module, the settings that are about the plugin rather than a theme. */
	globals: {},
	/** Which option groups are unfolded, by group id. */
	sections: {},
};

class AugmentedThemesPlugin extends Plugin {
	async onload() {
		await this.loadSettings();

		/* One element per module, in the order the modules are declared. They
		 * are made here rather than on demand so that the document order is
		 * the declaration order whatever gets painted first. */
		this.styles = new Map();
		for (const module of MODULES) {
			const el = document.createElement('style');
			el.id = STYLE_PREFIX + module.id;
			document.head.appendChild(el);
			this.styles.set(module.id, el);
			this.register(() => el.remove());
		}

		this.addSettingTab(new AugmentedThemesSettingTab(this.app, this));

		/*
		 * The panel, which is the host's and not any module's — one tab per
		 * module, read off MODULES, so a fourth is a tab with nothing here
		 * changing. It exists because all three of these are judged by looking
		 * at them, and a settings dialog is a sheet over the page you are
		 * trying to read.
		 */
		this.registerView(PANEL_VIEW_TYPE, (leaf) => new AugmentedThemesPanel(leaf, this));
		this.addRibbonIcon(PANEL_ICON, 'Augmented Themes', () => this.openPanel());
		this.addCommand({
			id: 'open-panel',
			name: 'Open the panel',
			callback: () => this.openPanel(),
		});
		/* And one per module — the palette is where he goes by name, and the
		 * names are the modules'. Generated rather than listed, for the reason
		 * everything else here is. */
		for (const module of MODULES) {
			this.addCommand({
				id: 'open-panel-' + module.id,
				name: 'Open the panel at ' + module.name.toLowerCase(),
				callback: () => this.openPanel(module.id),
			});
		}

		/* Obsidian fires this when a theme is switched, reloaded, installed or
		 * removed — `setTheme` writes `cssTheme` and reloads the stylesheet,
		 * which triggers it. So everything here follows the theme without the
		 * plugin watching the config or polling for it, and switching themes
		 * swaps the whole augmentation in one event. */
		this.registerEvent(this.app.workspace.on('css-change', () => this.paint()));

		/* Whether headings fold at all is his Obsidian setting, and with
		 * folding off there is no arrow for a marker to leave room for. */
		this.registerEvent(this.app.vault.on('config-changed', (key) => {
			if (key === 'foldHeading') this.paint();
		}));

		this.addCommand({
			id: 'toggle-theme',
			name: 'Augment the theme in use',
			callback: async () => {
				const theme = this.activeTheme();
				await this.setThemeOn(theme, !this.isThemeOn(theme));
				new Notice('Augmented Themes: ' + this.themeLabel(theme) + ' is now ' +
					(this.isThemeOn(theme) ? 'augmented.' : 'left alone.'));
			},
		});

		/*
		 * The modules last, and everything of the host's own first, so that a
		 * module cannot be asked anything before the host can answer it.
		 *
		 * `runtime` is whatever a module needs to keep between paints — the
		 * font catalogue, the caret's layer generation. A module reaches its
		 * own through `host.runtime.get(id)`, which is the one thing the host
		 * stores on a module's behalf without knowing what it is.
		 */
		this.runtime = new Map();
		for (const module of MODULES) {
			if (module.onload) module.onload(this);
		}

		this.paint();
	}

	/* --------------------------------------------------------- the settings */

	async loadSettings() {
		const stored = (await this.loadData()) || {};
		const settings = { themes: {}, globals: {} };

		/* Which option groups he has folded or opened — furniture, so only
		 * booleans are kept and nothing else is read into it. */
		const heldSections = (stored.sections && typeof stored.sections === 'object') ? stored.sections : {};
		settings.sections = {};
		for (const id of Object.keys(heldSections)) {
			if (typeof heldSections[id] === 'boolean') settings.sections[id] = heldSections[id];
		}

		/* A module whose stored shape has changed brings an old file forward
		 * here, before anything below reads it — the fonts' slots became
		 * places and a library on 2026-10-02. In place, on what was read. */
		for (const module of MODULES) {
			if (module.migrate) module.migrate(stored);
		}

		/* Every module's globals, defaults filled in, and nothing else kept —
		 * a key from a module that no longer exists is a value silently doing
		 * nothing. */
		for (const module of MODULES) {
			const defaults = module.globals || {};
			const held = (stored.globals && stored.globals[module.id]) || {};
			const out = {};
			for (const key of Object.keys(defaults)) {
				out[key] = held[key] !== undefined ? held[key] : defaults[key];
			}
			/* Copied rather than shared: a default that is an object would
			 * otherwise be the module's own, and the first write into it would
			 * change the default for every load after. */
			settings.globals[module.id] = module.normaliseGlobals
				? module.normaliseGlobals(JSON.parse(JSON.stringify(out)))
				: out;
		}

		/* Every stored theme, normalised ONCE here rather than at each read, so
		 * that nothing downstream ever has to wonder whether a value came off
		 * disk wrong. A record for a theme that is not installed any more is
		 * KEPT: it costs nothing, and it remembers his answer if he installs
		 * that theme again. */
		const themes = (stored.themes && typeof stored.themes === 'object') ? stored.themes : {};
		for (const name of Object.keys(themes)) {
			const held = themes[name];
			if (!held || typeof held !== 'object') continue;
			/* One bag of module records, off disk and normalised. The shared
			 * bag and each mode's go through the identical door, so a record
			 * cannot be trusted in one place and doubted in another. */
			const bagOf = (raw) => {
				const heldModules = (raw && typeof raw === 'object') ? raw : {};
				const out = {};
				for (const module of MODULES) {
					const m = heldModules[module.id];
					if (!m || typeof m !== 'object') continue;
					const settingsForModule = module.normalise(m);
					settingsForModule.on = m.on !== false;
					out[module.id] = settingsForModule;
				}
				return out;
			};

			const record = { on: held.on !== false, split: held.split === true,
				modules: bagOf(held.modules) };
			/* The two mode bags are kept whether or not the split is on, so
			 * turning it off and back on returns the two he had. A settings
			 * file from before this existed simply has none, and a theme that
			 * has never been split never grows them. */
			const heldModes = (held.modes && typeof held.modes === 'object') ? held.modes : null;
			if (heldModes) {
				const modes = {};
				let any = false;
				for (const mode of MODES) {
					if (!heldModes[mode] || typeof heldModes[mode] !== 'object') continue;
					modes[mode] = bagOf(heldModes[mode]);
					any = true;
				}
				if (any) record.modes = modes;
			}
			settings.themes[themeKey(name)] = record;
		}

		this.settings = settings;
	}

	async saveSettings() {
		await this.saveData(this.settings);
		this.paint();
	}

	/* -------------------------------------------------------------- reading */

	/** The theme in use, Obsidian's own reading as the empty name. */
	activeTheme() {
		const customCss = this.app && this.app.customCss;
		return themeKey(customCss && customCss.theme);
	}

	/**
	 * Every theme the vault holds, Obsidian's own first. Read live, so a theme
	 * installed after this was written is in the list without anything here
	 * changing — the names come from Obsidian's own record, keyed by the same
	 * name `cssTheme` stores.
	 */
	installedThemes() {
		const customCss = this.app && this.app.customCss;
		const names = customCss && customCss.themes ? Object.keys(customCss.themes) : [];
		const seen = new Set(names.map(themeKey));
		/* A theme he has configured and then uninstalled is still listed, or
		 * its row — and the only way to clear it — would be unreachable. */
		for (const name of Object.keys(this.settings.themes)) {
			if (name !== DEFAULT_THEME) seen.add(name);
		}
		return [DEFAULT_THEME].concat([...seen].sort((a, b) => a.localeCompare(b)));
	}

	/** What a theme is called on the screen. */
	themeLabel(theme) {
		return themeKey(theme) === DEFAULT_THEME ? 'Obsidian’s own theme' : themeKey(theme);
	}

	/** Whether a theme is installed, as opposed to merely remembered. */
	isInstalled(theme) {
		if (themeKey(theme) === DEFAULT_THEME) return true;
		const customCss = this.app && this.app.customCss;
		return !!(customCss && customCss.themes && customCss.themes[themeKey(theme)]);
	}

	/** The stored record for a theme, or null. Never creates one. */
	themeRecord(theme) {
		return this.settings.themes[themeKey(theme)] || null;
	}

	/** Whether this theme is augmented at all. Unheard-of means no. */
	isThemeOn(theme) {
		const record = this.themeRecord(theme);
		return !!record && record.on !== false;
	}

	/**
	 * Which colour scheme Obsidian is drawing in at this moment.
	 *
	 * Guarded down to a default rather than assumed: this is read on every
	 * paint, and a host with no document (the suite drives one) must answer
	 * rather than throw.
	 */
	activeMode() {
		const body = typeof document !== 'undefined' && document.body;
		if (!body || !body.classList) return DEFAULT_MODE;
		return body.classList.contains('theme-dark') ? 'dark' : DEFAULT_MODE;
	}

	/** Whether this theme keeps light and dark apart. Unheard-of means no. */
	isSplit(theme) {
		const record = this.themeRecord(theme);
		return !!record && record.split === true;
	}

	/**
	 * The bag of module records in force for one theme under one scheme.
	 *
	 * This is the one place that knows there are two of them. Everything above
	 * it asks for a theme and a mode and is handed a bag, so `isModuleOn`,
	 * `settingsFor` and `ensureModule` are the same three readers they were.
	 *
	 * With the split off there is one bag and the mode is not asked about; a
	 * mode bag that is somehow missing falls back to the shared one rather
	 * than to nothing, because a theme with half its records is still a theme
	 * he can see.
	 */
	modulesFor(theme, mode) {
		const record = this.themeRecord(theme);
		if (!record) return null;
		if (!record.modules || typeof record.modules !== 'object') record.modules = {};
		if (record.split !== true) return record.modules;
		const key = MODES.indexOf(mode) >= 0 ? mode : this.activeMode();
		const held = record.modes && record.modes[key];
		return (held && typeof held === 'object') ? held : record.modules;
	}

	/** Whether an option group is unfolded; `fallback` until he has said. */
	isSectionOpen(id, fallback) {
		const held = this.settings && this.settings.sections && this.settings.sections[id];
		return typeof held === 'boolean' ? held : !!fallback;
	}

	/** Remember a fold. Written without a repaint: nothing it says is CSS. */
	async setSectionOpen(id, open) {
		if (!id) return;
		if (!this.settings.sections) this.settings.sections = {};
		this.settings.sections[id] = !!open;
		await this.saveData(this.settings);
	}

	/**
	 * Whether one module runs under this theme.
	 *
	 * The record is fetched and checked again rather than inferred from
	 * `isThemeOn` having said yes. The two are independent readers of the same
	 * structure, and a reader that assumes another one's invariant is a reader
	 * that throws the day that invariant moves — which is exactly what a
	 * mutation of `isThemeOn` did: it crashed the suite instead of failing an
	 * assertion, hiding every other claim in it.
	 */
	isModuleOn(theme, id, mode) {
		if (!this.isThemeOn(theme)) return false;
		const modules = this.modulesFor(theme, mode);
		if (!modules) return false;
		const m = modules[id];
		return !!m && m.on !== false;
	}

	/** One module's settings under one theme, or null where it does not run. */
	settingsFor(theme, id, mode) {
		const modules = this.modulesFor(theme, mode);
		const m = modules && modules[id];
		return m || null;
	}

	/**
	 * One module's settings under the theme in use, or null.
	 *
	 * No mode is named, so the scheme on the screen answers — which is what
	 * makes the stylesheet follow a light/dark switch without anything here
	 * being told about one.
	 */
	liveSettings(id) {
		const theme = this.activeTheme();
		return this.isModuleOn(theme, id) ? this.settingsFor(theme, id) : null;
	}

	globalsFor(id) {
		if (!this.settings.globals[id]) this.settings.globals[id] = {};
		return this.settings.globals[id];
	}

	/**
	 * Whether Obsidian will draw a fold arrow beside a heading at all. Asked
	 * of the app rather than of him: it is already his setting, and a switch
	 * here would be a second answer free to disagree with it.
	 */
	foldsHeadings() {
		const vault = this.app && this.app.vault;
		if (!vault || typeof vault.getConfig !== 'function') return true;
		return vault.getConfig('foldHeading') !== false;
	}

	/* -------------------------------------------------------------- writing */

	/** The record for a theme, made if it is not there yet. */
	ensureTheme(theme) {
		const key = themeKey(theme);
		if (!this.settings.themes[key]) this.settings.themes[key] = { on: true, modules: {} };
		const record = this.settings.themes[key];
		if (!record.modules || typeof record.modules !== 'object') record.modules = {};
		return record;
	}

	/**
	 * One module's record under a theme, made from its defaults if it is not
	 * there yet — and normalised on the way in, so that the defaults go through
	 * exactly the same door a stored record does.
	 */
	ensureModule(theme, id, mode) {
		const record = this.ensureTheme(theme);
		const modules = record.split === true
			? this.ensureModes(record)[MODES.indexOf(mode) >= 0 ? mode : this.activeMode()]
			: record.modules;
		if (!modules[id]) {
			const module = MODULES.find((m) => m.id === id);
			const fresh = module.normalise(JSON.parse(JSON.stringify(module.defaults)));
			fresh.on = true;
			modules[id] = fresh;
		}
		return modules[id];
	}

	/** Both mode bags, each seeded from the shared one the first time. */
	ensureModes(record) {
		if (!record.modes || typeof record.modes !== 'object') record.modes = {};
		for (const mode of MODES) {
			const held = record.modes[mode];
			if (!held || typeof held !== 'object') {
				record.modes[mode] = JSON.parse(JSON.stringify(record.modules || {}));
			}
		}
		return record.modes;
	}

	/**
	 * Whether this theme keeps light and dark apart.
	 *
	 * **Neither direction changes what is on the screen**, which is the whole
	 * of the design. Switching it ON seeds both bags from the shared one, so
	 * the scheme in force keeps exactly what it had; switching it OFF copies
	 * the bag in force back into the shared one, so what he can see survives
	 * the switch. The other bag is KEPT either way — the difference between a
	 * switch and a reset, the same argument as a module's own toggle.
	 */
	async setSplit(theme, on) {
		if (on) {
			const record = this.ensureTheme(theme);
			this.ensureModes(record);
			record.split = true;
		} else {
			const record = this.themeRecord(theme);
			/* A theme nothing was ever said about does not gain a record for
			 * being told it is not split — that is what it already said. */
			if (record) {
				if (record.split === true) {
					const held = this.modulesFor(theme);
					record.modules = JSON.parse(JSON.stringify(held || {}));
				}
				record.split = false;
			}
		}
		await this.saveSettings();
	}

	async setThemeOn(theme, on) {
		if (on) this.ensureTheme(theme).on = true;
		else {
			const record = this.themeRecord(theme);
			/* A theme nothing was ever said about does not gain a record for
			 * being switched off — that is what it already said. */
			if (record) record.on = false;
		}
		await this.saveSettings();
	}

	async setModuleOn(theme, id, on, mode) {
		if (on) this.ensureModule(theme, id, mode).on = true;
		else {
			const modules = this.modulesFor(theme, mode);
			const m = modules && modules[id];
			/* Switched off rather than deleted: everything he set is still
			 * there when he switches it back on, which is the whole difference
			 * between a switch and a reset. */
			if (m) m.on = false;
		}
		await this.saveSettings();
	}

	/** Drop everything stored about a theme. */
	async forgetTheme(theme) {
		delete this.settings.themes[themeKey(theme)];
		await this.saveSettings();
	}

	/* ---------------------------------------------------------------- panel */

	/** Every open panel. */
	panels() {
		const workspace = this.app && this.app.workspace;
		if (!workspace || typeof workspace.getLeavesOfType !== 'function') return [];
		const out = [];
		for (const leaf of workspace.getLeavesOfType(PANEL_VIEW_TYPE)) {
			const view = leaf && leaf.view;
			if (view instanceof AugmentedThemesPanel) out.push(view);
		}
		return out;
	}

	/**
	 * The panel, opened in the right sidebar — at one module's tab where one
	 * is named. An open panel is revealed rather than a second one made: it is
	 * about the theme in use, of which there is one.
	 */
	async openPanel(moduleId) {
		const workspace = this.app && this.app.workspace;
		if (!workspace) return;
		let leaf = workspace.getLeavesOfType(PANEL_VIEW_TYPE)[0];
		if (!leaf) {
			leaf = workspace.getRightLeaf(false);
			if (!leaf) return;
			await leaf.setViewState({ type: PANEL_VIEW_TYPE, active: true });
		}
		workspace.revealLeaf(leaf);
		const view = leaf.view;
		if (moduleId && view instanceof AugmentedThemesPanel) view.show(moduleId);
	}

	/** Obsidian's own settings, on this plugin's tab. */
	openSettings() {
		const setting = this.app && this.app.setting;
		if (!setting || typeof setting.open !== 'function') return;
		setting.open();
		if (typeof setting.openTabById === 'function') setting.openTabById('augmented-themes');
	}

	/**
	 * What a module is handed to draw one theme's controls.
	 *
	 * It lives on the host rather than on either surface, because there are
	 * two surfaces now and they must hand a module the same thing — a module
	 * that had to ask which one it was being drawn into would be a module the
	 * host could not add a third surface to.
	 *
	 * `settings` is the STORED object, not a copy, so a control that writes to
	 * it and then calls `save` is writing to the thing that will be saved —
	 * which is how all three of these were already written.
	 */
	apiFor(theme, module, el, redraw, mode, state) {
		return {
			host: this,
			app: this.app,
			theme: themeKey(theme),
			themeLabel: this.themeLabel(theme),
			/* Which record is being edited, where the two are kept apart. A
			 * module never asks: it is handed one bag of settings and draws
			 * it, exactly as when there was only ever one. */
			mode: this.isSplit(theme)
				? (MODES.indexOf(mode) >= 0 ? mode : this.activeMode()) : null,
			settings: this.ensureModule(theme, module.id, mode),
			globals: this.globalsFor(module.id),
			el: el,
			save: () => this.saveSettings(),
			redraw: redraw || (() => {}),
			/* Where the surface is inside this module — which page is open —
			 * kept by the surface across its own redraws. It is not stored:
			 * it is about the screen, not about the theme. */
			state: state || {},
		};
	}

	/** The same, for the settings a module keeps outside any theme. */
	globalsApiFor(module, el, redraw) {
		return {
			host: this,
			app: this.app,
			globals: this.globalsFor(module.id),
			el: el,
			save: () => this.saveSettings(),
			redraw: redraw || (() => {}),
		};
	}

	/* ------------------------------------------------------------- painting */

	paint() {
		/*
		 * The panels first, so that nothing below draws into a screen whose
		 * shape has already changed. A panel rebuilds only where that shape
		 * moved — the theme, or a module switched on or off — and otherwise
		 * leaves what is mounted exactly where it is, which is what keeps a
		 * slider from being destroyed under the pointer by its own onChange.
		 */
		this.refreshPanels();
		for (const module of MODULES) this.paintModule(module.id);
	}

	refreshPanels() {
		/* One panel that cannot draw must not stop the others, nor the three
		 * stylesheets that are painted after this. */
		for (const panel of this.panels()) {
			try {
				panel.refresh();
			} catch (e) {
				console.error('Augmented Themes: the panel could not be redrawn', e);
			}
		}
	}

	paintModule(id) {
		const module = MODULES.find((m) => m.id === id);
		if (!module) return;
		const el = this.styles.get(id);
		const settings = this.liveSettings(id);
		if (el) {
			let css = '';
			if (settings) {
				/* A module that throws must cost its own stylesheet and nothing
				 * else: the other two are already painted, and a half-written
				 * rule is worse than none. */
				try {
					css = module.css(settings, this) || '';
				} catch (e) {
					console.error('Augmented Themes: ' + id + ' could not build its CSS', e);
					css = '';
				}
			}
			el.textContent = css;
		}
		if (module.onPaint) module.onPaint(this, settings);
	}
}

/* ================================================================== panel ==
 *
 * One panel in the sidebar, one tab per module, about the theme in use.
 *
 * WHY IT IS NOT THE SETTINGS TAB
 *   His ask: "it would be nice if there were a panel for all three of the
 *   options, instead of needing to do it all from the settings." The reason it
 *   is the right shape is the reason the font panel was already one: all three
 *   of these are judged by LOOKING at them — a font, a caret, a marker in the
 *   margin — and Obsidian's settings are a modal sheet laid over the very
 *   thing you are trying to see. The fonts half had escaped that; the other
 *   two were in the settings tab only because that is where they began life as
 *   separate plugins.
 *
 * WHAT IT DOES NOT TAKE FROM THE SETTINGS TAB
 *   It edits THE THEME IN USE and says which, for the reason the font panel
 *   already did: a specimen rendered under a theme you do not have on is a
 *   specimen of nothing, and a caret you cannot see blink is no better. Every
 *   other theme is the settings tab's, which keeps everything it had — the
 *   list of themes, the per-theme module switches, and forgetting a theme.
 *   So this is not a second owner of anything: it is the same store drawn
 *   again, through the same `draw` the settings tab calls, which is why the
 *   two cannot drift about what a control means.
 *
 * THE TAB STRIP IS GENERATED
 *   From MODULES, like everything else here, so a fourth module gets a tab
 *   with nothing in this file changing. A module may declare `mount` and get a
 *   panel of its own — fonts does — and one that does not is drawn with its
 *   ordinary rows. That is the difference between the two surfaces stated
 *   once, in the module, rather than as a branch in both.
 *
 * WHAT IS KEPT AND WHAT IS REBUILT
 *   A repaint rebuilds only when the SHAPE of the screen moved: the theme
 *   switched, or a module went on or off. Anything else leaves what is
 *   mounted where it is — because a caret slider writes on every frame of a
 *   drag, and a rebuild in the middle of that destroys the slider under the
 *   pointer. Dynamic Sticky Notes and Dynamic Viewer both learned this the
 *   hard way: reconcile, never redraw.
 */

const PANEL_VIEW_TYPE = 'augmented-themes-panel';
const PANEL_ICON = 'palette';

class AugmentedThemesPanel extends ItemView {
	constructor(leaf, host) {
		super(leaf, host.app);
		this.host = host;
		/* Names deliberately not `open`, `headerEl` or `actionsEl`: those are
		 * ItemView's own, and an instance field of that name shadows the
		 * method the leaf calls — the pane is constructed and never opened,
		 * with no error anywhere. */
		this.moduleId = MODULES.length ? MODULES[0].id : null;
		/*
		 * Which of the two records he is editing, where the theme keeps them
		 * apart. It starts on the scheme in force and follows it whenever
		 * Obsidian's own changes — what you are looking at is what you are
		 * editing, unless you say otherwise — while a tab he picks himself
		 * stands until the scheme moves under it.
		 */
		this.mode = null;
		this.liveMode = null;
		this.headEl = null;
		this.modesEl = null;
		this.tabsEl = null;
		this.panelEl = null;
		/* Whatever the open module mounted, kept across repaints. */
		this.mounted = null;
		this.shape = null;
		/* Where he is inside each module — a page of its own, say — kept
		 * across rebuilds, since a rebuild is not him going anywhere. */
		this.moduleStates = {};
	}

	/** This panel's memory of where it is inside one module. */
	stateFor(id) {
		if (!this.moduleStates) this.moduleStates = {};
		if (!this.moduleStates[id]) this.moduleStates[id] = {};
		return this.moduleStates[id];
	}

	getViewType() { return PANEL_VIEW_TYPE; }
	/* A pane is named for what it is. Which theme it edits is the one thing
	 * that cannot be read off the panel itself, so it is in the title too. */
	getDisplayText() {
		return 'Augmented Themes — ' + this.host.themeLabel(this.host.activeTheme());
	}
	getIcon() { return PANEL_ICON; }

	async onOpen() {
		this.containerEl.addClass('at-panel');
		const root = this.contentEl;
		root.empty();
		root.addClass('at-panel-root');
		this.headEl = root.createDiv('at-panel-head');
		this.modesEl = root.createDiv('at-panel-modes');
		this.tabsEl = root.createDiv('at-panel-tabs');
		this.panelEl = root.createDiv('at-panel-body');
		this.rebuild();
	}

	async onClose() {
		/* The style elements belong to the plugin, not to the view. What goes
		 * here is only what this view is holding: the module's controller. */
		this.mounted = null;
	}

	/** The module whose tab is open. */
	module() {
		return MODULES.find((m) => m.id === this.moduleId) || MODULES[0] || null;
	}

	/** Open one module's tab. */
	show(id) {
		if (!MODULES.some((m) => m.id === id)) return;
		if (this.moduleId === id) return;
		this.moduleId = id;
		this.rebuild();
	}

	/** Which record this panel is editing: a mode, or null while unsplit. */
	editingMode() {
		const host = this.host;
		if (!host.isSplit(host.activeTheme())) return null;
		return MODES.indexOf(this.mode) >= 0 ? this.mode : host.activeMode();
	}

	/** Edit the other one. */
	showMode(mode) {
		if (MODES.indexOf(mode) < 0) return;
		if (this.editingMode() === mode) return;
		this.mode = mode;
		this.rebuild();
	}

	/**
	 * What decides the SHAPE of the screen, as against what any one control on
	 * it says. Everything in here changes which controls exist; nothing else
	 * does, so nothing else may cause a rebuild.
	 */
	shapeOf() {
		const host = this.host;
		const theme = host.activeTheme();
		/* The scheme in force is in here as well as the one being edited,
		 * because switching Obsidian's appearance moves the tab with it and
		 * that is a change to the screen even when the same record stays
		 * open. */
		const mode = this.editingMode();
		return JSON.stringify([theme, host.isThemeOn(theme), this.moduleId,
			host.isSplit(theme), mode, host.activeMode()]
			.concat(MODULES.map((m) => host.isModuleOn(theme, m.id, mode))));
	}

	/** Called after every paint. Rebuilds only where the shape moved. */
	refresh() {
		if (this.shapeOf() === this.shape) return;
		this.rebuild();
	}

	rebuild() {
		if (!this.panelEl) return;
		/* The tab follows Obsidian's own scheme when that is what moved, and
		 * only then: a tab he chose himself is his until the ground under it
		 * changes. Asked before the shape is taken, or the shape would record
		 * the tab he is about to leave. */
		const live = this.host.activeMode();
		if (this.liveMode !== live) {
			this.liveMode = live;
			this.mode = live;
		}
		this.shape = this.shapeOf();
		this.mounted = null;
		/* The title names the theme being edited, and a leaf only re-reads it
		 * when it is asked to. */
		if (this.leaf && typeof this.leaf.updateHeader === 'function') this.leaf.updateHeader();
		this.drawHead();
		this.drawModes();
		this.drawTabs();
		this.drawBody();
	}

	/* ------------------------------------------------------------------ head */

	drawHead() {
		const host = this.host;
		const theme = host.activeTheme();
		const el = this.headEl;
		el.empty();

		const title = el.createDiv('at-panel-title');
		title.createDiv({ cls: 'at-panel-theme', text: host.themeLabel(theme) });
		title.createDiv({ cls: 'at-panel-sub', text: host.isThemeOn(theme)
			? 'augmented · in use now'
			: 'in use now · not augmented' });

		/* The one thing this panel deliberately cannot do is reach another
		 * theme, so it says where that lives rather than leaving him to find
		 * it. */
		const gear = el.createEl('button', { cls: 'at-panel-gear' });
		gear.setAttribute('aria-label', 'Every theme, in the settings');
		setIcon(gear, 'settings');
		gear.addEventListener('click', () => host.openSettings());
	}

	/* ----------------------------------------------------------------- modes */

	/**
	 * His ask: a switch at the top asking whether light and dark are edited
	 * individually, and a tab each once it is on.
	 *
	 * The switch is above the module tabs because it is one level up from
	 * them: it decides WHICH set of three tabs there is, where each of those
	 * decides what is inside one. And it is drawn only for a theme that is
	 * augmented, because there is nothing to keep apart until there is
	 * something to keep.
	 */
	drawModes() {
		const host = this.host;
		const theme = host.activeTheme();
		const el = this.modesEl;
		/* Guarded on its own element rather than on the panel being built:
		 * `rebuild` checks one element and every drawer has to survive a
		 * panel that is only half assembled, which is exactly what a fixture
		 * older than this row is. */
		if (!el) return;
		el.empty();
		if (!host.isThemeOn(theme)) return;

		const split = host.isSplit(theme);
		new Setting(el)
			.setClass('at-panel-split')
			.setName('Edit light and dark separately')
			.setDesc(split
				? 'Each scheme keeps its own fonts, caret and markers. Switching this off ' +
					'keeps whichever one you are looking at, and remembers the other.'
				: 'One set of settings for both schemes. Switching this on starts both ' +
					'from what you have now, so nothing changes until you change it.')
			.addToggle((tg) => tg
				.setValue(split)
				.onChange((value) => { host.setSplit(theme, value); }));

		if (!split) return;

		const live = host.activeMode();
		const editing = this.editingMode();
		const row = el.createDiv('at-panel-mode-tabs');
		for (const mode of MODES) {
			const b = row.createEl('button', { cls: 'at-panel-mode' });
			b.toggleClass('is-active', mode === editing);
			/* The scheme on the screen is marked, because the other tab edits
			 * something he cannot see the effect of — the same reason the
			 * panel says which theme it is about. */
			b.toggleClass('is-live', mode === live);
			const icon = b.createSpan({ cls: 'at-panel-mode-icon' });
			setIcon(icon, MODE_ICONS[mode]);
			b.createSpan({ cls: 'at-panel-mode-name', text: MODE_LABELS[mode] });
			if (mode === live) b.createSpan({ cls: 'at-panel-mode-dot' });
			b.setAttribute('aria-label', MODE_LABELS[mode] +
				(mode === live ? ' — the scheme you are in' : ''));
			b.addEventListener('click', () => this.showMode(mode));
		}
	}

	/* ------------------------------------------------------------------ tabs */

	drawTabs() {
		const host = this.host;
		const theme = host.activeTheme();
		const el = this.tabsEl;
		el.empty();

		for (const module of MODULES) {
			const b = el.createEl('button', { cls: 'at-panel-tab' });
			b.toggleClass('is-active', module.id === this.moduleId);
			const icon = b.createSpan({ cls: 'at-panel-tab-icon' });
			setIcon(icon, module.icon);
			b.createSpan({ cls: 'at-panel-tab-name', text: module.name });
			/* A dot where the module runs under this theme — so which of the
			 * three are in force is readable without opening any of them. */
			if (host.isModuleOn(theme, module.id, this.editingMode())) {
				b.createSpan({ cls: 'at-panel-tab-dot' });
			}
			b.setAttribute('aria-label', module.name);
			b.addEventListener('click', () => this.show(module.id));
		}
	}

	/* ------------------------------------------------------------------ body */

	drawBody() {
		const host = this.host;
		const theme = host.activeTheme();
		const module = this.module();
		const el = this.panelEl;
		el.empty();
		if (!module) return;

		/*
		 * A theme nobody has augmented has no record, and must not gain one
		 * for being looked at — so this is a notice and a switch and nothing
		 * else. It is drawn under the tabs rather than instead of them,
		 * because which three things are on offer is exactly what he is here
		 * to find out.
		 */
		if (!host.isThemeOn(theme)) {
			const box = el.createDiv('at-note');
			box.createDiv({ cls: 'at-note-title',
				text: host.themeLabel(theme) + ' is not augmented' });
			box.createDiv({ cls: 'at-note-text', text: 'Everything here belongs to one ' +
				'theme, so there is nothing to write until this one is augmented. Anything ' +
				'already set for it is still there.' });
			const b = box.createEl('button', { cls: 'at-note-button mod-cta',
				text: 'Augment ' + host.themeLabel(theme) });
			b.addEventListener('click', () => { host.setThemeOn(theme, true); });
			return;
		}

		const mode = this.editingMode();
		/*
		 * Editing the scheme he is not in is allowed on purpose — otherwise
		 * the dark settings could only be reached by turning the lights off —
		 * but it has to say so, or a slider that changes nothing on the screen
		 * reads as a slider that is broken.
		 */
		if (mode && mode !== host.activeMode()) {
			el.createDiv({ cls: 'at-note-aside', text: 'Editing the ' +
				MODE_LABELS[mode].toLowerCase() + ' settings, which is not the scheme you ' +
				'are in — nothing here will change what you can see until you switch.' });
		}

		/* The module's own switch, at the top of its tab: it is the first
		 * question the tab asks, and with it off there is nothing under it. */
		new Setting(el)
			.setClass('at-panel-switch')
			.setName(module.name)
			.setDesc(module.desc)
			.addToggle((t) => t
				.setValue(host.isModuleOn(theme, module.id, mode))
				.onChange((value) => { host.setModuleOn(theme, module.id, value, mode); }));

		if (host.isModuleOn(theme, module.id, mode)) {
			const inner = el.createDiv('at-panel-module');
			const api = host.apiFor(theme, module, inner, () => this.rebuild(), mode,
				this.stateFor(module.id));
			/*
			 * A module with a panel of its own mounts it and the controller is
			 * kept; one without is drawn with the same rows the settings tab
			 * draws. The fallback is what makes a fourth module a tab for free.
			 *
			 * Guarded for the same reason `paintModule` guards `css`, and it
			 * is worth more here: `refreshPanels` runs FIRST in `paint`, so a
			 * module whose controls throw would take the whole repaint with
			 * it and leave all three stylesheets unwritten. It costs its own
			 * tab, and the tab says so rather than coming up blank.
			 */
			try {
				this.mounted = module.mount ? module.mount(inner, api) : null;
				if (!this.mounted) module.draw(inner, api);
			} catch (e) {
				console.error('Augmented Themes: ' + module.id +
					' could not draw its controls', e);
				this.mounted = null;
				inner.empty();
				inner.createDiv({ cls: 'at-note-text',
					text: module.name + ' could not draw its controls. Its settings are ' +
						'untouched, and the console says what went wrong.' });
			}
		}

		this.drawGlobals(el, module);
	}

	/**
	 * The module's settings that are not about any theme.
	 *
	 * They are here as well as in the settings tab, and that is not two
	 * owners of one claim: it is one stored value with one writer — the
	 * module's own `drawGlobals` — drawn on two screens. Fonts' two belong
	 * beside the specimen they change more than they belong in a dialog.
	 */
	drawGlobals(el, module) {
		if (!module.drawGlobals) return;
		const host = this.host;
		new Setting(el).setName('Not about any theme').setHeading().setClass('at-panel-aside');
		const inner = el.createDiv('at-panel-globals');
		try {
			module.drawGlobals(inner, host.globalsApiFor(module, inner, () => this.rebuild()));
		} catch (e) {
			console.error('Augmented Themes: ' + module.id +
				' could not draw its plugin-wide settings', e);
		}
	}
}

/* =============================================================== settings = */

class AugmentedThemesSettingTab extends PluginSettingTab {
	constructor(app, plugin) {
		super(app, plugin);
		this.plugin = plugin;
		/**
		 * Which theme's section is open, and which module inside it. Both are
		 * about where he is in the screen rather than about the vault, so
		 * neither is stored: a settings tab is opened, used and closed.
		 *
		 * It opens on the theme in use, because with a dozen themes listed that
		 * is the one row whose settings he can actually see the effect of. The
		 * three states are told apart explicitly — `undefined` for "not asked
		 * yet", `false` for "he closed it", and a name — because the empty
		 * string is a real theme here and cannot double as "none".
		 */
		this.openTheme = undefined;
		this.openModule = null;
		/*
		 * Which of a split theme's two records this screen is showing. Where
		 * the panel follows the scheme in force, this one starts there and is
		 * otherwise his — a theme he is not using has no scheme in force to
		 * follow, and that is the case this screen exists for.
		 */
		this.openMode = null;
	}

	/** Whether this theme's section is the one open. */
	isOpen(theme) {
		return this.openTheme !== false && this.openTheme !== undefined &&
			themeKey(this.openTheme) === themeKey(theme);
	}

	display() {
		const { containerEl } = this;
		containerEl.empty();
		containerEl.addClass('at-settings');

		if (this.openTheme === undefined) this.openTheme = this.plugin.activeTheme();

		this.drawPanelRow(containerEl);
		this.drawThemes(containerEl);
		this.drawGlobals(containerEl);
	}

	/**
	 * Where the same controls live with the thing they change in front of you.
	 *
	 * This screen keeps everything it had, and two of those things it will go
	 * on being the only place for: a theme he is NOT using — which the panel
	 * refuses on purpose, since a specimen under a theme you do not have on is
	 * a specimen of nothing — and forgetting a theme altogether. What it stops
	 * being is where a font, a caret or a marker is CHOSEN, because all three
	 * are judged by looking at them and this dialog covers the page.
	 */
	drawPanelRow(containerEl) {
		new Setting(containerEl)
			.setName('The panel')
			.setDesc('All three, in the right sidebar, for the theme you have on — with the ' +
				'note you are reading behind them instead of this dialog.')
			.addButton((b) => b
				.setButtonText('Open the panel')
				.setCta()
				.onClick(() => {
					/* Closed, or the panel opens behind the sheet that hides it. */
					const setting = this.app && this.app.setting;
					if (setting && typeof setting.close === 'function') setting.close();
					this.plugin.openPanel();
				}));
	}

	/** Redraw, keeping which sections are open — they are this tab's state. */
	redraw() {
		this.display();
	}

	/* ---------------------------------------------------------------- themes */

	drawThemes(containerEl) {
		const plugin = this.plugin;
		const active = plugin.activeTheme();

		new Setting(containerEl).setName('Themes').setHeading();

		new Setting(containerEl).setDesc(
			'A theme is left exactly as its author wrote it until you augment it here, ' +
			'so a theme you install later is off with nothing needing to be changed. ' +
			'The list is read from the vault, not stored. Each theme keeps its own font, ' +
			'its own caret and its own headings, and switching themes swaps all ' +
			'three at once.');

		for (const theme of plugin.installedThemes()) {
			this.drawThemeRow(containerEl, theme, active);
		}
	}

	drawThemeRow(containerEl, theme, active) {
		const plugin = this.plugin;
		const on = plugin.isThemeOn(theme);
		const open = on && this.isOpen(theme);

		const setting = new Setting(containerEl)
			.setName(plugin.themeLabel(theme))
			.setClass('at-theme-row');
		if (on) setting.setClass('at-theme-on');

		/* Which one he is looking at is the one thing this list cannot be read
		 * without: with a dozen themes listed, a row turned on only explains
		 * what is on the screen if you can tell which row is in force. */
		const notes = [];
		if (themeKey(theme) === themeKey(active)) notes.push('In use now');
		if (!plugin.isInstalled(theme)) notes.push('Not installed — kept in case it comes back');
		if (on) {
			const running = MODULES.filter((m) => plugin.isModuleOn(theme, m.id));
			notes.push(running.length
				? running.map((m) => m.name).join(', ')
				: 'Augmented, but nothing switched on');
		}
		if (notes.length) setting.setDesc(notes.join(' · '));

		if (on) {
			setting.addExtraButton((b) => b
				.setIcon(open ? 'chevron-down' : 'chevron-right')
				.setTooltip(open ? 'Close' : 'Configure this theme')
				.onClick(() => {
					this.openTheme = open ? false : themeKey(theme);
					this.openModule = null;
					this.redraw();
				}));
		}

		/* Forgetting a theme is not the same as turning it off, and only a
		 * theme that has a record can be forgotten — so the button is only
		 * there where there is something to drop. */
		if (plugin.themeRecord(theme)) {
			setting.addExtraButton((b) => b
				.setIcon('trash-2')
				.setTooltip('Forget everything set for this theme')
				.onClick(async () => {
					await plugin.forgetTheme(theme);
					this.redraw();
				}));
		}

		setting.addToggle((t) => t
			.setValue(on)
			.onChange(async (value) => {
				await plugin.setThemeOn(theme, value);
				if (value) this.openTheme = themeKey(theme);
				this.redraw();
			}));

		if (open) this.drawThemeBody(containerEl, theme);
	}

	drawThemeBody(containerEl, theme) {
		const plugin = this.plugin;
		const body = containerEl.createDiv('at-theme-body');
		const mode = this.modeFor(theme);

		/*
		 * The same switch the panel puts at its top, because it is a fact
		 * about the THEME and this is the screen that reaches every theme.
		 * Without it here, a theme he is not using could be split and this
		 * screen would go on editing one of its two records without saying
		 * which — a surface that lies about what it is writing to.
		 */
		new Setting(body)
			.setName('Edit light and dark separately')
			.setDesc('Each scheme keeps its own fonts, caret and markers. Both start from ' +
				'what this theme has now, and the one you switch away from is remembered.')
			.setClass('at-module-row')
			.addToggle((t) => t
				.setValue(plugin.isSplit(theme))
				.onChange(async (value) => {
					await plugin.setSplit(theme, value);
					this.redraw();
				}));

		if (mode) {
			const row = new Setting(body)
				.setName('Editing')
				.setDesc(MODE_LABELS[mode] + ' — the other scheme keeps its own answers.')
				.setClass('at-module-row');
			row.addDropdown((d) => {
				for (const m of MODES) d.addOption(m, MODE_LABELS[m]);
				d.setValue(mode).onChange((value) => {
					this.openMode = MODES.indexOf(value) >= 0 ? value : null;
					this.redraw();
				});
			});
		}

		for (const module of MODULES) {
			const on = plugin.isModuleOn(theme, module.id, mode);
			const open = on && this.openModule === module.id;

			const setting = new Setting(body)
				.setName(module.name)
				.setDesc(module.desc)
				.setClass('at-module-row');

			if (on) {
				setting.addExtraButton((b) => b
					.setIcon(open ? 'chevron-down' : 'sliders-horizontal')
					.setTooltip(open ? 'Close' : 'Settings for ' + module.name.toLowerCase())
					.onClick(() => {
						this.openModule = open ? null : module.id;
						this.redraw();
					}));
			}

			setting.addToggle((t) => t
				.setValue(on)
				.onChange(async (value) => {
					await plugin.setModuleOn(theme, module.id, value, mode);
					this.openModule = value ? module.id : null;
					this.redraw();
				}));

			if (open) {
				const inner = body.createDiv('at-module-body');
				module.draw(inner, this.apiFor(theme, module, inner, mode));
			}
		}
	}

	/** What a module is handed to draw one theme's controls. The host owns it:
	 * there are two surfaces now, and a module must be handed the same thing by
	 * both or it would have to ask which one it was being drawn into. */
	apiFor(theme, module, el, mode) {
		return this.plugin.apiFor(theme, module, el, () => this.redraw(), mode,
			this.stateFor(module.id));
	}

	/** Where this tab is inside one module, kept across its redraws. */
	stateFor(id) {
		if (!this.moduleStates) this.moduleStates = {};
		if (!this.moduleStates[id]) this.moduleStates[id] = {};
		return this.moduleStates[id];
	}

	/**
	 * Which record a theme's section is showing, or null where it keeps one.
	 *
	 * The scheme in force is the first answer, so the row opens on what he can
	 * see; after that it is whatever he last picked, for every theme on the
	 * screen — a second dropdown per row would be six ways to say one thing.
	 */
	modeFor(theme) {
		if (!this.plugin.isSplit(theme)) return null;
		return MODES.indexOf(this.openMode) >= 0 ? this.openMode : this.plugin.activeMode();
	}

	/* --------------------------------------------------------------- globals */

	drawGlobals(containerEl) {
		const modules = MODULES.filter((m) => m.drawGlobals);
		if (!modules.length) return;

		new Setting(containerEl).setName('Not about any theme').setHeading();

		new Setting(containerEl).setDesc(
			'These are about the vault or the machine rather than about how a theme ' +
			'looks, so they are the same whichever theme is on.');

		for (const module of modules) {
			new Setting(containerEl).setName(module.name).setHeading();
			module.drawGlobals(containerEl,
				this.plugin.globalsApiFor(module, containerEl, () => this.redraw()));
		}
	}
}

module.exports = AugmentedThemesPlugin;

/* The pieces the test suite drives. It loads this very file, so a test cannot
 * pass against logic that is not the shipped logic. */
module.exports.__test = {
	TYPING_ANIMATIONS, ANIMATIONS, TYPING_KINDS, TYPING_DURATION, TYPED_ATTR, TYPED_KEY,
	typingAnimationName, blankChange,
	STRETCH_ROUNDING, STRETCH_MAX, STRETCH_FULL_AT, STRETCH_VAR, STRETCH_SMOOTH, STRETCH_EASE_TIME, STRETCH_MODES, CARET_KEY, GROW_VAR, growFor, anchorClip, restretch, stretchesWith,
	MODULES, DEFAULT_SETTINGS, DEFAULT_THEME, themeKey, clamp, oneOf, cssRule, optionGroup,
	MODES, DEFAULT_MODE, MODE_LABELS, MODE_ICONS,
	AugmentedThemesPlugin, AugmentedThemesSettingTab, STYLE_PREFIX,
	AugmentedThemesPanel, PANEL_VIEW_TYPE, PANEL_ICON,
	/* fonts */
	fontCss, fontSizeRules, placeFactor, ownerOf, describeFontBytes, readTables, readAxes,
	nameString, seedAxes, isUnseen, inkRatio, capsRatio, erosionGround,
	PLACES, PLACE_IDS, placeOf, EMPTY_FONT, normaliseFont, normalisePlaces, migrateSlots,
	EMPHASIS, EMPHASIS_MARK, emphasisRule, CODE_IN_TABLE, BODY_SIZE, TITLE_SIZE,
	MARKER_SELECTORS, LIST_INDENT, steadyMarkerRules,
	unheldResetRule, INLINE_SIZES, inlineSel, tagSizeRules, TAG_VARS,
	resolves, widthRatio, isCapsOnly, Catalogue, FontsRuntime, FontPanelBody,
	HEADING_SIZE_LEVELS, CODE_IN_HEADING, FONT_STYLE_ID,
	FONT_PREVIEW_STYLE_ID, FALLBACK_SPECIMEN,
	/* caret */
	CaretRules, CaretControls, CaretModule, CaretMarker, SHAPE_SPECS, SHAPES,
	NATIVE_SHAPES, CONTEXTS, specOf, nativeShapeOf, sanitiseClip, geometryFor,
	strokePath, snapToDevicePixels, stemPct, SHAPE_LABELS, EASINGS, EASING_LABELS,
	ENGINES, DEFAULT_ENGINE, COLOURS, DEFAULT_COLOUR, DEFAULT_CUSTOM_COLOUR,
	DEFAULT_SHAPE, SAME, EDITOR, EDITOR_LINE, LAYER_CLASS, CURSOR_CLASS,
	FOCUSED_CURSOR, FOCUSED_LAYER, BLINK_A, BLINK_B, SVG_NS, CARET_DEFAULTS,
	MIN_BLINK, MAX_BLINK, MIN_DURATION, MAX_DURATION, MIN_THICKNESS, MAX_THICKNESS,
	MIN_GLOW, MAX_GLOW, MIN_RADIUS, MAX_RADIUS, MIN_SHAPE_SIZE, MAX_SHAPE_SIZE,
	MIN_DROP, MAX_DROP,
	/* heading levels */
	HeadingRules, HeadingControls, HEADING_DEFAULTS, UNDERLINE_SELECTORS, UNDERLINE_RULE_SELECTORS, UNDERLINE_MARK, UNDERLINE_SPANS,
	UNDERLINE_THICKNESS, STRENGTH, LEVELS, LABEL_STYLES, MAX_STACK,
	PLACEMENTS, DEFAULT_PLACEMENT, onOwnLine,
	MIN_STACK, ARROW_WIDTH, ARROW_MODES, DEFAULT_ARROW_MODE, DEFAULT_LABEL_STYLE,
	STACK_FILLS, DEFAULT_STACK_FILL, FILL_ENDS, DEFAULT_FILL_END,
	SQUARE_RATIO, SQUARE_ROUND, SQUARE_BASE, SQUARE_GAP, MARK_GAP, MARKER_SIZE, squareBox,
	RENDERERS, labelFor, labelLines, levelDepths, styleSpec, quote, quoteLines,
	/* letters */
	LettersModule, LetterControls, LETTER_ANIMATIONS, DEFAULT_LETTER_ANIMATION,
	LETTER_DURATION, LETTER_DROP, LETTER_DEFAULTS, LETTER_HIGHLIGHT, LETTER_FRAMES,
	cubicBezier, letterFrameOf, letterFrameDecls, letterHighlightName, letterHighlightCss,
	LETTER_CLASS, LETTER_ATTR, LETTER_DRAWINGS, DEFAULT_LETTER_DRAWING, letterDrawing, lettersWrapped,
	typingCss, invertKeyframes,
	LetterPainter, rangeOf, inkOf, backgroundOf,
	LETTER_MAX_INSERT, typedRanges, letterCss, letterAnimation,
	ERASE_ANIMATIONS, DEFAULT_ERASE_ANIMATION, ERASE_DURATION, ERASE_SWEEP, ERASE_FADE,
	GHOST_CLASS, GHOST_ATTR, LETTER_MAX_ERASE, GHOST_SIDE, deletedRuns, lookAt, isOpaque, groundFor, LETTER_GROUND, ghostsEndAt,
	ghostElement, ghostSide, eraseAnimation, erasingCss, runsToErase,
	ERASE_SWEEPS, eraseSweep, ERASE_DIRECTIONS, GHOST_RTL_CLASS, sweepOf,
	ERASE_LIFT, liftCss, ghostBase, closeKeyframes, fadeOutCss,
	strikeCss,
	trailCss,
	markNewestGhost,
	GHOST_NEWEST_CLASS,
	afterimageAt,
	AFTERIMAGE_CLASS,
	AFTERIMAGE_ATTR,
	AFTERIMAGE_CELL_CLASS,
	AFTERIMAGE_CELL_SIDE,
	afterimageCellElement,
	trailSplit,
	settleNewestGhost,
	ABOVE_CARET,
	ERASE_LINE_HEIGHT,
};
