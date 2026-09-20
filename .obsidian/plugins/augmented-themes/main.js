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

/* Obsidian's own theme is the empty name, which is how `cssTheme` spells it —
 * read off the asar, where its own debug-info code says `customCss.theme ||
 * "none"`. The empty string is our key for it too, because a sentinel of my
 * own could collide with a theme's name and an empty manifest name cannot. */
const DEFAULT_THEME = '';

/** The name `cssTheme` stores, never undefined. */
function themeKey(name) {
	return typeof name === 'string' ? name : DEFAULT_THEME;
}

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

/* ------------------------------------------------------------------ slots --
 *
 * A slot is a named piece of the interface you can point a font at. The
 * selectors are the whole contract, so they are stated once here rather than
 * being built anywhere else.
 *
 * `body` and `headings` overlap in the DOM — headings live inside the content
 * element — and that is fine: the heading selectors are more specific, so they
 * win where both apply. That is also why there is no :not() anywhere.
 */
const SLOTS = [
	{
		id: 'body',
		name: 'Body text',
		hint: 'Paragraphs, lists, quotes — everything that is not a heading or code.',
		selectors: [
			'.markdown-source-view .cm-content',
			'.markdown-preview-view',
			'.markdown-rendered',
		],
	},
	{
		id: 'headings',
		name: 'Headings',
		hint: 'H1–H6 in both editing and reading mode, plus the note title.',
		selectors: [
			'.markdown-source-view .cm-content :is(h1,h2,h3,h4,h5,h6)',
			'.markdown-preview-view :is(h1,h2,h3,h4,h5,h6)',
			'.markdown-rendered :is(h1,h2,h3,h4,h5,h6)',
			'.HyperMD-header-1', '.HyperMD-header-2', '.HyperMD-header-3',
			'.HyperMD-header-4', '.HyperMD-header-5', '.HyperMD-header-6',
			'.inline-title',
		],
	},
	{
		id: 'code',
		name: 'Code',
		hint: 'Fenced blocks and inline code.',
		selectors: [
			'.markdown-source-view .cm-content :is(pre, code, .cm-inline-code)',
			'.markdown-preview-view :is(pre, code)',
			'.markdown-rendered :is(pre, code)',
			'.HyperMD-codeblock',
		],
	},
];

const EMPTY_SLOT = () => ({ family: '', axes: {}, scale: 100, textScale: 100, sizeAdjust: 100, smallCaps: false, erode: 0, erodeColor: '', dim: 0 });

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

class Catalogue {
	constructor(owner) {
		this.owner = owner;
		this.families = new Map();   // family -> record
		this.loaded = new Map();     // family -> FontFace we registered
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
			try {
				const buf = fs.readFileSync(rec.file);
				const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
				const face = new FontFace(rec.family, ab);
				await face.load();
				document.fonts.add(face);
				this.loaded.set(rec.family, face);
			} catch (e) { /* a format FontFace refuses; the row still reports it */ }
		}
	}

	unloadAll() {
		for (const face of this.loaded.values()) {
			try { document.fonts.delete(face); } catch (e) { /* already gone */ }
		}
		this.loaded.clear();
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


/* The heading LADDER, for the scale below.
 *
 * A scale is a font-size, and a font-size REPLACES whatever the theme set on
 * that element — so one declaration across h1…h6 would draw all six at one
 * size. Each level therefore multiplies the theme's own variable for that
 * level, which scales what the theme chose instead of overwriting it. The
 * fallbacks are Obsidian's own defaults, so a theme that defines none of them
 * still gets its ladder back rather than a silently invalid declaration.
 *
 * `.inline-title` is in here because the note title is a heading in every way
 * but the DOM.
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
})).concat([{
	size: 'var(--inline-title-size, var(--h1-size, 1.802em))',
	sels: ['.inline-title'],
}]);

/* Inline code INSIDE a heading — the one place the correction below would be
 * applied twice.
 *
 * `--code-size` is em as well, so a `code` span is sized against whatever line
 * it happens to sit in. In a paragraph that line is the container, which is
 * carrying the body factor and has to have it taken back; in a heading the
 * line has ALREADY had it taken back by the ladder, so taking it again would
 * draw the code in `## the `nav` bar` a further 1/T too small. One more rule,
 * written to out-specify the general one, with the division left out.
 *
 * Only inline code is in here, and that is not caution: a fenced block cannot
 * be inside a heading, so a selector claiming one would be describing
 * something that does not exist.
 */
const CODE_IN_HEADING = [
	'.markdown-source-view .cm-content :is(h1,h2,h3,h4,h5,h6) :is(code, .cm-inline-code)',
	'.markdown-source-view .cm-content :is(.HyperMD-header-1,.HyperMD-header-2,.HyperMD-header-3,.HyperMD-header-4,.HyperMD-header-5,.HyperMD-header-6) :is(code, .cm-inline-code)',
	'.markdown-preview-view :is(h1,h2,h3,h4,h5,h6) code',
	'.markdown-rendered :is(h1,h2,h3,h4,h5,h6) code',
];

/* ---------------------------------------------------------------- sizes --
 *
 * Every font-size this plugin writes, built in one place and outside the
 * per-slot loop. Both of those are load-bearing.
 *
 * THE SCALES ARE NOT INDEPENDENT. The body slot's selectors are the note's
 * CONTAINER, and every theme writes its heading and code sizes in `em` —
 * 1.5625em for h1 in Blue Topaz, 1.618em in Obsidian's own, 0.875em for code.
 * So a font-size on the container is inherited as a MULTIPLIER by all of them.
 * That is the whole of his report: the body Size slider was moving the
 * headings and the code because the theme had asked it to.
 *
 * Hence two body sizes rather than one, and they differ only in who else
 * moves:
 *
 *   scale      (A)  the note zooms — the container grows and the headings and
 *                   code grow with it, so the ladder keeps its proportions.
 *   textScale  (T)  only the body grows — the headings and code are handed the
 *                   factor straight back and stay exactly where they were.
 *
 * "Handed back" is literal. The container ends at F·A·T, an em heading would
 * land at hN·F·A·T, and the ladder is written `hN × H/T`, so it lands at
 * hN·F·A·H. T cancels EXACTLY, and it cancels because the unit is em — the
 * same fact that caused the problem is what makes the correction exact. A
 * theme writing an absolute heading size would not have had the problem and
 * would not want the correction, which is the one case this gets wrong; no
 * theme on his disk does it, and Obsidian's own default does not.
 *
 * There is only one of these controls on the headings and code slots, because
 * there the two would be the same control: those selectors reach nothing but
 * their own text. The asymmetry is in the DOM, not in the panel.
 *
 * And it cannot live inside the loop over slots, because the correction is
 * owed whether or not the headings and code slots have a font of their own —
 * and a slot with no family is skipped there.
 */
/* The factor this slot's OWN text finally renders at.
 *
 * Only the panel needs this — the specimen and the measured ink both have to
 * be shown at the size the note will actually use. The body slot has two sizes
 * and both reach its text; the other two have one apiece.
 */
function slotFactor(slotId, cfg) {
	const s = (Number((cfg || {}).scale) || 100) / 100;
	const t = slotId === 'body' ? (Number((cfg || {}).textScale) || 100) / 100 : 1;
	return Number((s * t).toFixed(4));
}

function fontSizeRules(settings) {
	const slots = (settings && settings.slots) || {};
	/* A slot with no font is off, here as everywhere else in this file. */
	const pct = (id, key) => {
		const cfg = slots[id];
		if (!cfg || !cfg.family) return 1;
		return (Number(cfg[key]) || 100) / 100;
	};
	const selsOf = (id) => SLOTS.find((x) => x.id === id).selectors.join(',\n');
	const f = (n) => Number(n.toFixed(4));

	const A = pct('body', 'scale');
	const T = pct('body', 'textScale');
	const H = pct('headings', 'scale');
	const C = pct('code', 'scale');

	const out = [];

	/* Anchored on the theme's own text size rather than on `1em`: the parent of
	 * the content element is not necessarily at the text size, so `1em` would
	 * move the base as well as scale it — and because the result is an absolute
	 * length it does not compound, which matters since `.markdown-rendered`
	 * matches an embedded note inside an already-scaled one. */
	if (A !== 1 || T !== 1) {
		out.push(selsOf('body') + ' {\n\t' +
			`font-size: calc(var(--font-text-size, 16px) * ${f(A * T)}) !important;\n}`);
	}

	/* One rule per level. A font-size REPLACES whatever the theme set, so a
	 * single declaration across h1…h6 would draw all six at one size; each
	 * level multiplies its own variable instead. The fallbacks are Obsidian's,
	 * so a theme defining none of them still gets a ladder rather than an
	 * invalid declaration. */
	if (H !== 1 || T !== 1) {
		for (const lvl of HEADING_SIZE_LEVELS) {
			out.push(lvl.sels.join(',\n') + ' {\n\t' +
				`font-size: calc(${lvl.size} * ${f(H / T)}) !important;\n}`);
		}
	}

	/* The note title is the one heading that is NOT inside the element the body
	 * scale is applied to: in editing mode `.inline-title` is a sibling of
	 * `.cm-content`, and in reading mode it is inside `.markdown-preview-view`.
	 * So in editing mode it has been handed neither A nor T and needs A·H
	 * outright, while the ladder above already lands it correctly in reading
	 * mode. This selector carries two classes where the ladder's carries one,
	 * so specificity picks the right answer per mode and no `:not()` is needed.
	 * Without it the title and the H1 under it are visibly different sizes in
	 * the editor and identical in reading mode. */
	if (A !== 1 || H !== 1 || T !== 1) {
		out.push('.markdown-source-view .inline-title {\n\t' +
			'font-size: calc(var(--inline-title-size, var(--h1-size, 1.802em)) * ' +
			`${f(A * H)}) !important;\n}`);
	}

	if (C !== 1 || T !== 1) {
		out.push(selsOf('code') + ' {\n\t' +
			`font-size: calc(var(--code-size, 1em) * ${f(C / T)}) !important;\n}`);
	}

	/* Where the heading has already given the factor back. Emitted only when
	 * there is a division above to undo: at T = 1 this rule and the one above
	 * would say exactly the same thing. */
	if (T !== 1) {
		out.push(CODE_IN_HEADING.join(',\n') + ' {\n\t' +
			`font-size: calc(var(--code-size, 1em) * ${f(C)}) !important;\n}`);
	}

	return out;
}

/* ================================================================== styles =
 *
 * One declaration per element, built from every slot at once. This function is
 * the answer to failure #3 and is the only place CSS text is produced.
 */
function fontCss(settings) {
	const out = [];
	for (const slot of SLOTS) {
		const cfg = settings.slots[slot.id];
		if (!cfg || !cfg.family) continue;

		const decls = [`font-family: "${cfg.family}", var(--font-interface) !important;`];

		const axes = Object.entries(cfg.axes || {});
		if (axes.length) {
			/* All of this slot's axes in ONE value. A second declaration
			 * anywhere would replace this whole list, not add to it. */
			decls.push('font-variation-settings: ' +
				axes.map(([tag, v]) => `"${tag}" ${v}`).join(', ') + ' !important;');
		} else {
			/* Explicitly normal rather than absent: this slot may be inheriting
			 * axes from a slot above it in the tree, and inheriting another
			 * font's axes is meaningless. */
			decls.push('font-variation-settings: normal !important;');
		}

		decls.push(`font-variant-caps: ${cfg.smallCaps ? 'small-caps' : 'normal'} !important;`);

		/* EROSION — the only weight control a static font has.
		 *
		 * -webkit-text-stroke paints the stroke CENTRED on the glyph outline and,
		 * at the default paint-order, OVER the fill. Stroking in the background
		 * colour therefore eats half the line width off every edge, thinning the
		 * letterforms. On a dot-matrix face that is the only way to take weight
		 * out of something with no axes at all — NDot 57 Aligned has no `fvar`
		 * and ships in one cut.
		 *
		 * It is emitted even at 0, exactly like the axis reset above: the
		 * property INHERITS, so a body slot eroding its text would otherwise
		 * quietly erode the headings nested inside it.
		 *
		 * The background colour is taken from the theme rather than frozen,
		 * because an erosion painted in the wrong colour is an outline rather
		 * than a thinning — it would draw a halo the moment the theme changed.
		 *
		 * Its danger is in the units: the stroke is ABSOLUTE while the glyph
		 * features scale with size, so a value that pleasantly thins a 40px
		 * heading annihilates 16px body text. Measured on NDot: 0.8px leaves
		 * 65% of the ink at 40px and 11% at 16px. The panel therefore shows the
		 * measured ink alongside the slider rather than leaving you to find out. */
		/* The colour is overridable because the theme's own is not always
		 * paintable: a transparent surface (a background image showing through)
		 * makes the stroke invisible, and there is no single colour that erases
		 * over a photograph. So the panel says so and lets you name one anyway
		 * rather than deciding for you. */
		decls.push(`-webkit-text-stroke: ${Number(cfg.erode) || 0}px ${cfg.erodeColor || 'var(--background-primary)'};`);

		/* DIM — fade the ink toward the background rather than eating the glyph.
		 *
		 * This is the control that actually works on any surface, and on a
		 * dot-matrix face it is what "less bloom" really wants: nothing is
		 * removed, so nothing breaks up, the dots just stop shouting.
		 *
		 * It is `color-mix` toward `transparent` rather than a darker grey on
		 * purpose — over his background photograph a fixed grey would be wrong
		 * wherever the image is light, while fading lets the real ground through
		 * and stays correct everywhere. It also survives a theme change, which a
		 * literal would not.
		 *
		 * Emitted only when set: unlike the stroke and the axes, `color` is
		 * something the theme legitimately owns, and restating it at 0% would
		 * override a heading colour, a link, or a syntax token for no reason. */
		const dim = Number(cfg.dim) || 0;
		if (dim > 0) {
			decls.push(
				`color: color-mix(in srgb, var(--text-normal), transparent ${dim}%) !important;`
			);
		}

		/* The two size controls are emitted together, after this loop — see
		 * `fontSizeRules`. A font-size is the only thing here whose right value
		 * depends on what another slot was told, so it is the only thing that
		 * cannot be decided from inside a loop over one slot at a time. */

		out.push(slot.selectors.join(',\n') + ' {\n\t' + decls.join('\n\t') + '\n}');

		/* size-adjust is a @font-face descriptor and cannot be a variable or a
		 * property, so a scaled copy of the family is declared under its own
		 * name and the rule above is pointed at it instead. */
		if (cfg.sizeAdjust && cfg.sizeAdjust !== 100) {
			const alias = `FP ${cfg.family} ${cfg.sizeAdjust}`;
			out.push(`@font-face {\n\tfont-family: "${alias}";\n\tsrc: local("${cfg.family}");\n` +
				`\tsize-adjust: ${cfg.sizeAdjust}%;\n}`);
			out[out.length - 2] = out[out.length - 2]
				.replace(`font-family: "${cfg.family}"`, `font-family: "${alias}", "${cfg.family}"`);
		}

	}

	/* Sizes last, and all at once. */
	for (const rule of fontSizeRules(settings)) out.push(rule);

	return out.join('\n\n');
}

/* ==================================================================== view =*/

/**
 * The font half of the panel.
 *
 * It was an ItemView of its own until the panel became the host's, and what is
 * left is the same rendering with the view's three methods taken off the top:
 * it is handed an element and draws into it. That is what lets one panel hold
 * three modules — the view is the host's business, and what goes inside it is
 * the module's.
 *
 * It is kept alive across repaints rather than rebuilt, because it holds four
 * things that are nowhere in the settings: which slot is open, what was typed
 * in the search box, the specimen read off the open note, and the scroll of a
 * list of three hundred families.
 */
class FontPanelBody {
	constructor(el, fonts) {
		this.fonts = fonts;
		this.app = fonts.app;
		this.slotId = 'body';
		this.query = '';
		this.specimenText = FALLBACK_SPECIMEN;
		this.rootEl = el;
		el.addClass('fp-root');
		this.topEl = el.createDiv('fp-top');
		this.bodyEl = el.createDiv('fp-body');
		/* Read here rather than awaited, so that `render` can be called the
		 * instant this is built: the catalogue is already there from load, and
		 * `load` only refreshes it. */
		this.readSpecimen();
	}

	/**
	 * The catalogue re-read and the panel drawn again.
	 *
	 * Separate from the constructor because it is asynchronous and the panel
	 * must not wait on a disk scan to put something on the screen — the first
	 * render happens immediately with whatever was already scanned.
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

	slotCfg() {
		const s = this.fonts.slots;
		if (!s[this.slotId]) s[this.slotId] = EMPTY_SLOT();
		return s[this.slotId];
	}

	async commit() {
		await this.fonts.save();
		this.fonts.repaint();
		this.render();
	}

	render() {
		/* The panel is about the theme in use, so it has to be able to say
		 * that fonts are not augmented under it — and offer the one thing
		 * that would change that, rather than coming up empty or, worse,
		 * letting a font be chosen for a theme that will not wear it. */
		if (!this.fonts.live) { this.renderOff(); return; }
		this.renderTop();
		this.renderBody();
	}

	/**
	 * Fonts are not augmented under the theme in use.
	 *
	 * The panel above this already says so and already offers the switch, so
	 * this says it once more and offers nothing — but the guard stays, and it
	 * is load-bearing rather than defensive habit: `slots` hands back a
	 * throwaway object while the module is off, so a render that reached a
	 * slot would write into nothing and look as though it had worked.
	 */
	renderOff() {
		this.topEl.empty();
		const el = this.bodyEl;
		el.empty();
		el.createDiv({ cls: 'fp-hint', text: 'Fonts are not augmented under '
			+ this.fonts.host.themeLabel(this.fonts.theme) + '.' });
	}

	renderTop() {
		const el = this.topEl;
		el.empty();
		const tabs = el.createDiv('fp-tabs');
		for (const slot of SLOTS) {
			const cfg = this.fonts.slots[slot.id];
			const b = tabs.createEl('button', { cls: 'fp-tab' });
			b.toggleClass('is-active', slot.id === this.slotId);
			b.createSpan({ text: slot.name });
			if (cfg && cfg.family) b.createSpan({ cls: 'fp-tab-dot' });
			b.addEventListener('click', () => { this.slotId = slot.id; this.render(); });
		}
	}

	renderBody() {
		const el = this.bodyEl;
		el.empty();
		const slot = SLOTS.find((s) => s.id === this.slotId);
		const cfg = this.slotCfg();

		el.createDiv('fp-hint', (d) => { d.setText(slot.hint); });

		this.renderDiagnostics(el);
		this.renderSpecimen(el, cfg);
		this.renderControls(el, cfg);
		this.renderList(el, cfg);
	}

	/* The three things that went wrong all week, each stated before you can
	 * trip over it rather than after. */
	renderDiagnostics(el) {
		const cat = this.fonts.catalogue;
		const unseen = cat.unseen;
		if (unseen.length) {
			const box = el.createDiv('fp-note fp-note-warn');
			const loaded = unseen.filter((r) => cat.loaded.has(r.family));
			/* The wording is exactly what is measured and no more. The first
			 * version said "installed since Obsidian started", which was a
			 * GUESS at the cause — and on this machine it was wrong for 20 of
			 * 21: those are Windows' own fonts whose file says the family is
			 * `Arial Rounded MT Bold` while Chromium files them under a base
			 * family with the rest in the style, so that exact name matches
			 * nothing. Same symptom, different cause, and both are fixed the
			 * same way, so the box reports the SYMPTOM. */
			box.createDiv({
				cls: 'fp-note-title',
				text: `${unseen.length} font${unseen.length === 1 ? '' : 's'} on disk that CSS cannot match by name`,
			});
			box.createDiv({
				cls: 'fp-note-text',
				text: (loaded.length
					? `${loaded.length} of them ${loaded.length === 1 ? 'has' : 'have'} been loaded here straight ` +
					  `from the file, so ${loaded.length === 1 ? 'it is' : 'they are'} usable now: ` +
					  loaded.map((r) => r.family).join(', ') + '. '
					: 'They are listed but will not render until loaded. ') +
					'Two things cause this and both are cured the same way: a font installed since ' +
					'Obsidian started (its font list is frozen until a full quit — closing the window ' +
					'is not enough), or a font whose file names a family the system files differently.',
			});
		}

		const cfg = this.slotCfg();
		if (!cfg.family) return;
		const rec = cat.families.get(cfg.family);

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

		if (!resolves(cfg.family)) {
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


	renderSpecimen(el, cfg) {
		const box = el.createDiv('fp-specimen');
		const head = box.createDiv('fp-specimen-head');
		head.createSpan({ text: cfg.family || 'No font chosen' });
		if (cfg.family) {
			head.createSpan({
				cls: 'fp-ratio',
				text: widthRatio(cfg.family).toFixed(2) + '× wide',
			});
		}

		const sample = box.createDiv('fp-sample');
		if (cfg.family) {
			/* size-adjust is shown through a real aliased face rather than by
			 * scaling the font-size, because telling those two apart is exactly what
			 * this panel has to be able to do: a font-size scales the manufactured
			 * small caps and size-adjust does not. Faking one with the other is why
			 * the specimen could not show this defect. */
			const alias = this.previewFace(cfg.family, cfg.sizeAdjust || 100);
			sample.style.fontFamily = (alias ? `"${alias}", ` : '') +
				`"${cfg.family}", var(--font-interface)`;
			const axes = Object.entries(cfg.axes || {});
			sample.style.fontVariationSettings = axes.length
				? axes.map(([t, v]) => `"${t}" ${v}`).join(', ') : 'normal';
			sample.style.fontVariantCaps = cfg.smallCaps ? 'small-caps' : 'normal';
			sample.style.webkitTextStroke = `${cfg.erode || 0}px var(--background-primary)`;
			sample.style.fontSize =
				`calc(var(--font-text-size, 16px) * ${slotFactor(this.slotId, cfg)})`;
		}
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

	renderControls(el, cfg) {
		if (!cfg.family) return;
		const box = el.createDiv('fp-controls');

		/* Axes, one slider each, straight off the font's own fvar table. There
		 * is no list of known axis names anywhere in this plugin — a font that
		 * invents an axis tomorrow gets a slider for it. */
		const axes = this.fonts.axesCache.get(cfg.family) || [];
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
				const v = Number(input.value);
				cfg.axes[ax.tag] = v;
				val.setText(String(v));
				/* Repaint the specimen live but do not re-render the whole panel
				 * on every frame of a drag — that would destroy the slider under
				 * the pointer. */
				const sample = this.bodyEl.querySelector('.fp-sample');
				if (sample) {
					sample.style.fontVariationSettings = Object.entries(cfg.axes)
						.map(([t, x]) => `"${t}" ${x}`).join(', ');
				}
			});
			input.addEventListener('change', () => this.commit());

			row.createDiv({ cls: 'fp-row-range', text: `${ax.min} — ${ax.max}` });
		}

		if (!axes.length) {
			box.createDiv({ cls: 'fp-hint', text: 'This font is static — no variation axes to adjust.' });
		}

		/* SIZE — a font-size, and the reason there are two of these on the body
		 * slot rather than one.
		 *
		 * A font-size takes the MANUFACTURED small caps with it and size-adjust
		 * does not: measured in Chromium, a character the font has no lowercase
		 * glyph for is drawn as a capital at 0.7 × the font-size with no
		 * size-adjust applied to it at all — and that is every font this panel
		 * offers small caps for, since having no lowercase is what makes the offer.
		 * So with caps manufactured these are the only controls that move anything
		 * other than the capitals.
		 *
		 * The body slot gets two of them because its selectors are the note's
		 * CONTAINER and the theme writes its heading and code sizes in `em`
		 * relative to it: one of these carries the headings and the code along,
		 * the other hands them straight back. That is his report, and `fontSizeRules`
		 * has the arithmetic. The headings and code slots get one, because there
		 * the two would be the same control — those selectors reach nothing but
		 * their own text. */
		const capsNote = cfg.smallCaps ? ' · and the manufactured caps with it' : '';
		const sizeSlider = (tag, name, key, note) => {
			const row = box.createDiv('fp-row');
			const head = row.createDiv('fp-row-head');
			head.createSpan({ cls: 'fp-axis-tag', text: tag });
			head.createSpan({ cls: 'fp-axis-name', text: name });
			const val = head.createSpan({ cls: 'fp-axis-val', text: (cfg[key] || 100) + '%' });
			const input = row.createEl('input', { type: 'range' });
			input.min = '50'; input.max = '200'; input.step = '1';
			input.value = String(cfg[key] || 100);
			input.addEventListener('input', () => {
				cfg[key] = Number(input.value);
				val.setText(cfg[key] + '%');
				/* Repaint the specimen live, but never re-render the panel mid-drag:
				 * that destroys the slider under the pointer. */
				const sample = this.bodyEl.querySelector('.fp-sample');
				if (sample) sample.style.fontSize =
					`calc(var(--font-text-size, 16px) * ${slotFactor(this.slotId, cfg)})`;
			});
			input.addEventListener('change', () => this.commit());
			row.createDiv({ cls: 'fp-row-range', text: '50% — 200% · ' + note + capsNote });
		};

		if (this.slotId === 'body') {
			/* This one first: it is what "make the text bigger" almost always
			 * means, and it is the one that was missing. */
			sizeSlider('SIZE', 'Size — the body text alone', 'textScale',
				'paragraphs, lists and quotes; the headings and code stay put');
			sizeSlider('ZOOM', 'Size — the whole note', 'scale',
				'everything together, headings and code with it, ladder intact');
		} else {
			sizeSlider('SIZE', 'Size — the whole font', 'scale',
				'scales this slot, the line box with it');
		}

		/* size-adjust. The only lever on measure, and the one nobody thinks of:
		 * a display face at 100% can run twice as long a line as the font it
		 * replaced, and no axis on earth shortens it. */
		const sa = box.createDiv('fp-row');
		const saHead = sa.createDiv('fp-row-head');
		saHead.createSpan({ cls: 'fp-axis-tag', text: 'FIT' });
		saHead.createSpan({ cls: 'fp-axis-name', text: 'size-adjust — the glyphs only' });
		const saVal = saHead.createSpan({ cls: 'fp-axis-val', text: (cfg.sizeAdjust || 100) + '%' });
		const saInput = sa.createEl('input', { type: 'range' });
		saInput.min = '40'; saInput.max = '150'; saInput.step = '1';
		saInput.value = String(cfg.sizeAdjust || 100);
		saInput.addEventListener('input', () => {
			cfg.sizeAdjust = Number(saInput.value);
			saVal.setText(cfg.sizeAdjust + '%');
			const sample = this.bodyEl.querySelector('.fp-sample');
			if (sample) {
				const a = this.previewFace(cfg.family, cfg.sizeAdjust);
				sample.style.fontFamily = (a ? `"${a}", ` : '') +
					`"${cfg.family}", var(--font-interface)`;
			}
		});
		saInput.addEventListener('change', () => this.commit());
		sa.createDiv({
			cls: 'fp-row-range' + (cfg.smallCaps ? ' fp-suggest' : ''),
			text: cfg.smallCaps
				? 'Measured: this does not reach manufactured caps — Chromium draws those ' +
				  'at 70% of the font-size and applies no size-adjust to them. Use a Size slider above.'
				: '40% — 150% · the glyphs, inside an unchanged line box — the only lever on measure',
		});

		/* Small caps, offered loudly where the font has no lowercase at all.
		 * That is NDot's shape, and without this the answer looks like "this
		 * font is unusable for text" when it is one property away. */
		const capsRow = box.createDiv('fp-row fp-row-toggle');
		const capsLabel = capsRow.createDiv('fp-row-head');
		capsLabel.createSpan({ cls: 'fp-axis-tag', text: 'CAPS' });
		capsLabel.createSpan({ cls: 'fp-axis-name', text: 'Manufacture case (small caps)' });
		const toggle = capsRow.createEl('input', { type: 'checkbox' });
		toggle.checked = !!cfg.smallCaps;
		toggle.addEventListener('change', () => { cfg.smallCaps = toggle.checked; this.commit(); });

		/* What manufacturing case actually bought, at this size-adjust. He set
		 * size-adjust to 69% and reported that changing the size moved only the
		 * capitals: it did, because at 69% the capitals had shrunk to exactly the
		 * height of the manufactured ones and there was no case left to see. A
		 * control whose effect can be cancelled by another control has to say so. */
		const caps = cfg.smallCaps ? capsRatio(cfg.family, cfg.sizeAdjust || 100) : null;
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

		if (isCapsOnly(cfg.family)) {
			capsRow.createDiv({
				cls: 'fp-row-range fp-suggest',
				text: 'This font has no lowercase — a and A draw the same glyph. ' +
					'Small caps draws capitals full height and lowercase at 70%, which gives it case back.',
			});
		}

		/* Erosion. Offered for every font, but it is the ONLY weight control a
		 * static one has — which is what makes it worth a slider rather than a
		 * snippet. The measured ink sits beside the value, because the number is
		 * the difference between thinning the text and deleting it. */
		const erRow = box.createDiv('fp-row');
		const erHead = erRow.createDiv('fp-row-head');
		erHead.createSpan({ cls: 'fp-axis-tag', text: 'ERODE' });
		erHead.createSpan({ cls: 'fp-axis-name', text: 'Thin the letterforms' });
		const erVal = erHead.createSpan({ cls: 'fp-axis-val', text: (cfg.erode || 0) + 'px' });
		const erInput = erRow.createEl('input', { type: 'range' });
		erInput.min = '0'; erInput.max = '1.5'; erInput.step = '0.05';
		erInput.value = String(cfg.erode || 0);

		/* Measured at the size this slot actually renders at, scaled by
		 * size-adjust — a heading eroded by 0.5px is a different thing from a
		 * paragraph eroded by 0.5px, and the whole point is to say which. */
		const slotPx = () => Math.round((this.slotId === 'headings' ? 28 : 16) *
			((cfg.sizeAdjust || 100) / 100) * slotFactor(this.slotId, cfg));
		const erNote = erRow.createDiv('fp-row-range');

		/* An erosion needs an opaque ground to paint. Where there is none the
		 * control cannot do anything at all, and saying so is the whole fix:
		 * before this it applied a transparent stroke and looked broken. */
		const target = document.querySelector('.markdown-source-view .cm-content')
			|| document.querySelector('.markdown-preview-view');
		const ground = erosionGround(target);

		const sayInk = () => {
			/* Explained, never disabled. A control you can see and cannot move is
			 * a worse answer than one that tells you what it will do — and the
			 * colour field below is the way to make it work anyway. */
			if (!ground.usable && !cfg.erodeColor) {
				erNote.setText(
					(ground.alpha > 0
						? `Your note surface is only ${Math.round(ground.alpha * 100)}% opaque, so an ` +
						  'erosion tints rather than thins. '
						: 'Your note surface is transparent — the theme lets your background image ' +
						  'through — so the stroke has no colour to paint and this will do nothing. ') +
					'Name a colour below to erode anyway, or use Fade the ink, which needs no ground.');
				erNote.addClass('fp-suggest');
				return;
			}
			erNote.removeClass('fp-suggest');
			const px = slotPx();
			const pct = inkRatio(cfg.family, px, Number(erInput.value), cfg.smallCaps);
			if (pct === null) { erNote.setText('0 — 1.5px'); return; }
			erNote.setText(`${pct}% of the ink left at ${px}px` +
				(pct < 40 ? ' — coming apart' : pct < 70 ? ' — noticeably thinner' : ''));
			erNote.toggleClass('fp-suggest', pct < 40);
		};
		sayInk();

		erInput.addEventListener('input', () => {
			cfg.erode = Number(erInput.value);
			erVal.setText(cfg.erode + 'px');
			sayInk();
			const sample = this.bodyEl.querySelector('.fp-sample');
			if (sample) {
				sample.style.webkitTextStroke =
					`${cfg.erode}px var(--background-primary)`;
			}
		});
		erInput.addEventListener('change', () => this.commit());

		/* The colour to erode with. Empty means the theme's own, which is right
		 * on an opaque surface and useless on a transparent one — so it can be
		 * named. Over a background image there is no correct answer, but a
		 * near-match is judgeable by eye, which is more than a dead control. */
		const colRow = erRow.createDiv('fp-erode-colour');
		colRow.createSpan({ cls: 'fp-axis-name', text: 'erode with' });
		const colInput = colRow.createEl('input', { type: 'text', cls: 'fp-colour-input' });
		colInput.placeholder = ground.usable ? `theme (${ground.color})` : 'theme — transparent here';
		colInput.value = cfg.erodeColor || '';
		const swatch = colRow.createDiv('fp-swatch');
		const paintSwatch = () => {
			/* backgroundCOLOR, not background: the shorthand would wipe the
			 * checkerboard underneath, and the checkerboard is the whole point -
			 * it is what makes a transparent colour look transparent instead of
			 * looking like the panel's own surface. */
			swatch.style.backgroundColor = cfg.erodeColor || 'var(--background-primary)';
		};
		paintSwatch();
		colInput.addEventListener('change', () => {
			const v = colInput.value.trim();
			/* Refuse a value CSS cannot parse rather than writing a rule that
			 * silently drops — the exact failure this whole control just had. */
			if (v && !CSS.supports('color', v)) {
				new Notice(`Font Panel: "${v}" is not a colour CSS understands.`);
				colInput.value = cfg.erodeColor || '';
				return;
			}
			cfg.erodeColor = v;
			paintSwatch();
			this.commit();
		});

		/* Dim. Listed after erode because it is the one that works everywhere,
		 * and the erode row above points at it when it cannot. */
		const dimRow = box.createDiv('fp-row');
		const dimHead = dimRow.createDiv('fp-row-head');
		dimHead.createSpan({ cls: 'fp-axis-tag', text: 'DIM' });
		dimHead.createSpan({ cls: 'fp-axis-name', text: 'Fade the ink' });
		const dimVal = dimHead.createSpan({ cls: 'fp-axis-val', text: (cfg.dim || 0) + '%' });
		const dimInput = dimRow.createEl('input', { type: 'range' });
		dimInput.min = '0'; dimInput.max = '60'; dimInput.step = '1';
		dimInput.value = String(cfg.dim || 0);
		dimInput.addEventListener('input', () => {
			cfg.dim = Number(dimInput.value);
			dimVal.setText(cfg.dim + '%');
			const sample = this.bodyEl.querySelector('.fp-sample');
			if (sample) {
				sample.style.color = cfg.dim
					? `color-mix(in srgb, var(--text-normal), transparent ${cfg.dim}%)`
					: '';
			}
		});
		dimInput.addEventListener('change', () => this.commit());
		dimRow.createDiv({
			cls: 'fp-row-range',
			text: 'Takes weight out without removing anything — works over any background, ' +
				'including an image.',
		});

		const clear = box.createEl('button', { cls: 'fp-mini fp-clear', text: 'Clear this slot' });
		clear.addEventListener('click', () => {
			this.fonts.slots[this.slotId] = EMPTY_SLOT();
			this.commit();
		});
	}

	renderList(el, cfg) {
		const wrap = el.createDiv('fp-list-wrap');
		const search = wrap.createEl('input', { cls: 'fp-search', type: 'text' });
		search.placeholder = 'Search fonts…';
		search.value = this.query;
		search.addEventListener('input', () => {
			this.query = search.value;
			this.paintList(listEl, cfg);
		});

		const listEl = wrap.createDiv('fp-list');
		this.paintList(listEl, cfg);
	}

	paintList(listEl, cfg) {
		listEl.empty();
		const q = this.query.trim().toLowerCase();
		const rows = [...this.fonts.catalogue.families.values()]
			.filter((r) => !q || r.family.toLowerCase().includes(q))
			.sort((a, b) => a.family.localeCompare(b.family))
			.slice(0, 400);

		for (const rec of rows) {
			const row = listEl.createDiv('fp-item');
			row.toggleClass('is-active', rec.family === cfg.family);

			const name = row.createDiv('fp-item-name');
			name.setText(rec.family);

			const prev = row.createDiv('fp-item-preview');
			prev.style.fontFamily = `"${rec.family}", var(--font-interface)`;
			prev.setText('Bonjour 64 — Aa');

			if (!rec.visible) {
				const tag = row.createSpan({ cls: 'fp-badge', text: 'new' });
				tag.title = 'Installed since Obsidian started; loaded here from the file.';
			}
			if (rec.axes && rec.axes.length) {
				row.createSpan({ cls: 'fp-badge fp-badge-var', text: rec.axes.length + ' axes' });
			}

			row.addEventListener('click', async () => {
				const c = this.slotCfg();
				c.family = rec.family;
				c.axes = {};
				const axes = await this.fonts.catalogue.axesFor(rec.family);
				this.fonts.axesCache.set(rec.family, axes);
				c.axes = seedAxes(axes);
				await this.commit();
			});
		}

		if (!rows.length) listEl.createDiv({ cls: 'fp-hint', text: 'No font matches that.' });
	}
}

/* ------------------------------------------------------------ the module --
 *
 * The runtime the panel talks to. It used to be the plugin itself, and the
 * panel's collaborator was never really "the plugin" — it was "the thing that
 * holds the font settings", which is now this. That is the whole of the change
 * on this side: `this.plugin` became `this.fonts`, and the three settings it
 * reads are split between the theme's record and the plugin-wide globals.
 *
 * It answers about the ACTIVE theme and nothing else, because choosing a font
 * by looking at it is the point of the panel, and you can only look at a font
 * under the theme you have on.
 */
class FontsRuntime {
	constructor(host) {
		this.host = host;
		this.app = host.app;
		this.catalogue = new Catalogue(this);
		this.axesCache = new Map();
	}

	/** The plugin-wide settings: the specimen, and loading unseen fonts. */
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
	 * The slots of the theme in use.
	 *
	 * Reaching for a slot while the module IS live is what choosing a font is,
	 * so the record is made on demand — by then he has already switched the
	 * module on for this theme and the record is there anyway.
	 *
	 * While it is NOT live this answers with a throwaway, and that is the point
	 * rather than a shortcut: opening the panel under a theme nobody has
	 * augmented must not conjure a record for it, or merely looking would
	 * augment it. Nothing can write through this, because `render` stops at
	 * `renderOff` long before anything reaches a slot.
	 */
	get slots() {
		if (!this.live) return {};
		const record = this.host.ensureModule(this.theme, 'fonts');
		if (!record.slots || typeof record.slots !== 'object') record.slots = {};
		return record.slots;
	}

	async save() {
		await this.host.saveSettings();
	}

	repaint() {
		this.host.paintModule('fonts');
	}

	async refresh() {
		await this.catalogue.build();
		for (const slot of Object.values(this.slots)) {
			if (slot && slot.family && !this.axesCache.has(slot.family)) {
				this.axesCache.set(slot.family, await this.catalogue.axesFor(slot.family));
			}
		}
	}

	/** The panel, opened on the fonts tab. The view belongs to the host. */
	async reveal() {
		await this.host.openPanel('fonts');
	}

	/**
	 * Every open panel currently showing the fonts tab, redrawn.
	 *
	 * Only the fonts tab, and only the body rather than the whole panel: the
	 * things that change under this module without the shape of the screen
	 * changing are the catalogue, the specimen and what a slot is set to, all
	 * of which are drawn here. Rebuilding the panel instead would throw the
	 * body away and take the search box and the open slot with it.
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
	desc: 'Point the body text, the headings and the code at a font, with a slider ' +
		'per variation axis and a specimen of the note you have open.',

	defaults: { slots: {} },
	globals: { specimenFromNote: true, autoLoadUnseen: true },

	normalise(record) {
		const slots = (record && record.slots && typeof record.slots === 'object')
			? record.slots : {};
		const out = {};
		/* Only the three slots this version knows, and each one filled out from
		 * EMPTY_SLOT — a slot stored by an older version is missing keys the
		 * generator reads, and a missing key is how a size ends up as NaN. */
		for (const slot of SLOTS) {
			const cfg = slots[slot.id];
			if (!cfg || typeof cfg !== 'object') continue;
			const filled = Object.assign(EMPTY_SLOT(), cfg);
			filled.family = typeof cfg.family === 'string' ? cfg.family : '';
			filled.axes = (cfg.axes && typeof cfg.axes === 'object') ? cfg.axes : {};
			filled.scale = clamp(filled.scale, 50, 200, 100);
			filled.textScale = clamp(filled.textScale, 50, 200, 100);
			filled.sizeAdjust = clamp(filled.sizeAdjust, 40, 150, 100);
			filled.erode = clamp(filled.erode, 0, 1.5, 0);
			filled.dim = clamp(filled.dim, 0, 60, 0);
			filled.smallCaps = filled.smallCaps === true;
			filled.erodeColor = typeof cfg.erodeColor === 'string' ? cfg.erodeColor : '';
			out[slot.id] = filled;
		}
		return { slots: out };
	},

	css(settings) {
		return fontCss(settings);
	},

	/**
	 * The fonts tab of the panel.
	 *
	 * This is the one module with a panel of its own rather than a list of
	 * settings rows, and the reason is the reason the font panel existed: a
	 * font is chosen by LOOKING at it, so the control is a list of three
	 * hundred families each set in itself with a specimen beside it, which is
	 * not a thing a `Setting` row can be. A module that declares no `mount` is
	 * drawn with the same `draw` the settings tab uses, and that is what makes
	 * a fourth module a tab for free.
	 *
	 * The controller is returned rather than kept here, because the panel is
	 * what knows when it has been thrown away.
	 */
	mount(el, api) {
		const fonts = api.host.runtime.get('fonts');
		if (!fonts) return null;
		const body = new FontPanelBody(el, fonts);
		/* Drawn at once from the catalogue already in hand, and again when the
		 * rescan comes back — a disk scan must not hold up the first paint. */
		body.render();
		body.load();
		return body;
	},

	onload(host) {
		const fonts = new FontsRuntime(host);
		host.runtime.set('fonts', fonts);

		/* The catalogue is about the machine, not about the theme, so it is
		 * built whether or not any theme runs this module — the panel has to be
		 * able to say what is installed before a font has been chosen. */
		host.app.workspace.onLayoutReady(() => { fonts.refresh(); });

		/* The other half of the refusal in `Catalogue.build`: a build that could
		 * not read the family list asks to be run again, and being shown is the
		 * event that makes it possible. Registered once, guarded on the flag, so
		 * a window being hidden and shown all day costs nothing after the first
		 * success. */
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
	 * The controls for one theme.
	 *
	 * There are almost none, and that is the design rather than a gap: a font
	 * is chosen by LOOKING at it, which is the whole reason the panel exists
	 * and the whole reason it cannot be a dropdown in a settings tab. So this
	 * row says what the theme is set to and opens the panel — and it can only
	 * open it for the theme in use, because a specimen rendered under a theme
	 * you do not have on is a specimen of nothing.
	 *
	 * A theme that is not in use still says what it holds and can still be
	 * cleared. Reading a setting and being able to undo it needs no specimen;
	 * choosing one does.
	 */
	draw(el, api) {
		const active = api.theme === api.host.activeTheme();

		for (const slot of SLOTS) {
			const cfg = api.settings.slots[slot.id];
			const setting = new Setting(el)
				.setName(slot.name)
				.setDesc(cfg && cfg.family ? cfg.family : 'Nothing set — the theme’s own font');
			if (cfg && cfg.family) {
				setting.addExtraButton((b) => b
					.setIcon('rotate-ccw')
					.setTooltip('Clear this slot')
					.onClick(async () => {
						api.settings.slots[slot.id] = EMPTY_SLOT();
						await api.save();
						api.redraw();
					}));
			}
		}

		new Setting(el)
			.setName('Choose a font')
			.setDesc(active
				? 'Opens the panel in the right sidebar, on its fonts tab. It lists every ' +
					'family Obsidian can really match, sets each name in itself, and shows ' +
					'the note you have open in whichever font you are looking at.'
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
	const top = ctx.top;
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
	/** A glow, as a blur radius in px. 0 is none. */
	glow: 0,
	/** Whether the caret glides between positions. */
	smooth: true,
	smoothDuration: 70,
	smoothEasing: DEFAULT_EASING,
	/** Whether a block caret inverts the character underneath it, rather than
	 *  painting over it. */
	invert: true,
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
	constructor(className, left, top, width, height, stroke) {
		this.className = className;
		this.left = left;
		this.top = top;
		this.width = width;
		this.height = height;
		this.stroke = stroke || null;
	}

	eq(other) {
		if (this.className !== other.className) return false;
		if (this.left !== other.left || this.top !== other.top) return false;
		if (this.width !== other.width || this.height !== other.height) return false;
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
		if (!this.stroke) return;

		/* The viewBox is the box itself, so nothing is ever scaled and the
		 * stroke width is the thickness in real pixels. Every read is guarded:
		 * a marker must not throw inside CodeMirror's render. */
		const svg = el.firstElementChild;
		if (!svg || typeof svg.setAttribute !== 'function') return;
		svg.setAttribute('viewBox', '0 0 ' + this.width + ' ' + this.height);
		const path = svg.firstElementChild;
		if (!path || typeof path.setAttribute !== 'function') return;
		path.setAttribute('d', this.stroke.d);
		path.setAttribute('stroke-width', String(this.stroke.width));
	}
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

		return out.join('\n\n');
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

		const cursor = [
			'display: none',
			'background-color: var(--caret-color)',
			'pointer-events: none',
		];
		/* A radius is only written where some caret on the screen is still a
		 * whole rectangle. A clip-path cuts the corners off before a rounding
		 * could be seen, so on a stylised shape this would be a declaration
		 * that applies and does nothing. */
		if (s.radius && this.usesUnclipped()) {
			cursor.push('border-radius: ' + s.radius + 'px');
		}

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
		if (s.smooth && s.smoothDuration > 0) {
			const t = s.smoothDuration + 'ms ' + s.smoothEasing;
			cursor.push('transition: left ' + t + ', top ' + t +
				', width ' + t + ', height ' + t + ' !important');
		}
		out.push(cssRule('.' + CURSOR_CLASS, cursor));

		out.push(cssRule(FOCUSED_CURSOR, ['display: block']));

		/*
		 * One rule per stylised shape in play, and none for a shape nobody is
		 * using. The outline is in PERCENTAGES on purpose: the glide animates
		 * the box, and a percentage is resolved against the box every frame,
		 * so the shape travels with it for free. Written in pixels it would
		 * hold still while its box moved out from under it.
		 */
		for (const shape of this.shapesInPlay()) {
			const clip = this.clipFor(shape);
			if (!clip) continue;
			out.push(cssRule('.' + CURSOR_CLASS + '.is-' + shape, ['clip-path: ' + clip]));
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
				stroked.map((shape) => '.' + CURSOR_CLASS + '.is-' + shape).join(',\n'),
				['background-color: transparent']));
			out.push(cssRule('.' + CURSOR_CLASS + ' > svg',
				['display: block', 'width: 100%', 'height: 100%']));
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
	markers(view) {
		if (!this.drawing()) return [];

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

			/* Where the caret goes, and then where it can actually be drawn —
			 * a box between two device pixels is ink spread over both, which
			 * is read as the caret being wider in some places than others. */
			const geom = snapToDevicePixels(geometryFor(spec, {
				left: coords.left - base.left,
				top: coords.top - base.top,
				lineHeight: lineHeight,
				glyph: needsGlyph ? this.charWidthAt(view, head, coords, doc) : 0,
				thickness: this.settings.thickness,
				size: this.settings.shapeSize,
			}), base, view);

			/* A stroked shape's path is built from the box it is going into —
			 * the SNAPPED box, so the upright lands on the device pixel grid
			 * exactly as a bar does. */
			const stroke = spec.stroke ? {
				d: strokePath(spec, geom.width, geom.height, this.settings.thickness),
				width: this.settings.thickness,
			} : null;

			/* The class is the shape he CHOSE, not the one being drawn in its
			 * place: an unfinished custom outline draws as a bar, and when he
			 * finishes it the same element is cut to shape rather than being
			 * replaced by a different one. */
			out.push(new CaretMarker(CURSOR_CLASS + ' is-' + shape,
				geom.left, geom.top, geom.width, geom.height, stroke));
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
		const containerEl = this.api.el;
		const s = this.api.settings;
		const drawn = s.engine === 'drawn';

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

		new Setting(containerEl)
			.setName('Colour')
			.setDesc('The theme’s own colour, the accent, or one of your choosing. ' +
				'This reaches every caret in the app, because Obsidian routes them all ' +
				'through one variable.')
			.addDropdown((d) => {
				d.addOption('theme', 'The theme’s');
				d.addOption('accent', 'Accent');
				d.addOption('custom', 'Custom…');
				d.setValue(s.colour);
				d.onChange(async (value) => {
					s.colour = oneOf(value, COLOURS, DEFAULT_COLOUR);
					await this.commit(true);
				});
			});

		if (s.colour === 'custom') {
			new Setting(containerEl)
				.setName('Custom colour')
				.addColorPicker((c) => c
					.setValue(s.customColour)
					.onChange(async (value) => {
						s.customColour = value;
						await this.commit(false);
					}));
		}

		new Setting(containerEl)
			.setName('Blink')
			.setDesc(drawn
				? 'How long one on-and-off takes.'
				: 'The browser decides how fast its own caret blinks; only whether it ' +
					'blinks at all can be set here.')
			.addToggle((t) => t
				.setValue(s.blink)
				.onChange(async (value) => {
					s.blink = value;
					await this.commit(true);
				}));

		if (drawn && s.blink) {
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

		if (drawn) this.drawSection(containerEl, s);
		this.contextSection(containerEl, s);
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

	/** Everything that only exists because the caret is an element. */
	drawSection(containerEl, s) {
		new Setting(containerEl).setName('The drawn caret').setHeading();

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

		if (this.plugin.usesBlock()) {
			new Setting(containerEl)
				.setName('A block caret inverts the character under it')
				.setDesc('Rather than painting over it. This is what a terminal does.')
				.addToggle((t) => t
					.setValue(s.invert)
					.onChange(async (value) => {
						s.invert = value;
						await this.commit(false);
					}));
		}

		new Setting(containerEl)
			.setName('Glide between positions')
			.setDesc('The caret travels to where it is going instead of appearing there.')
			.addToggle((t) => t
				.setValue(s.smooth)
				.onChange(async (value) => {
					s.smooth = value;
					await this.commit(true);
				}));

		if (s.smooth) {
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
	}

	/** A different shape where the caret is standing somewhere in particular. */
	contextSection(containerEl, s) {
		/* The same split as the shape above, for the same reason and from the
		 * same list — the two must not disagree about what a caret can be. */
		const drawn = s.engine === 'drawn';
		const choices = drawn ? SHAPES : NATIVE_SHAPES;

		new Setting(containerEl)
			.setName('A different shape in…')
			.setDesc('Left alone, every line uses the shape above. Where two apply to ' +
				'one line, the first in this list wins.')
			.setHeading();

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
	}

	/** The rules for the theme in use, or null where the module is off. */
	rules() {
		const settings = this.host.liveSettings('caret');
		return settings ? new CaretRules(settings) : null;
	}

	/** The CodeMirror extension. Built once, installed once, never removed. */
	layer() {
		const module = this;
		return cmView.layer({
			above: true,
			class: LAYER_CLASS,
			markers(view) {
				const rules = module.rules();
				return rules ? rules.markers(view) : [];
			},
			update(update, dom) {
				const stale = module.stampGeneration(dom);
				/* Moving the caret restarts the blink, so it is solid where it
				 * has just arrived rather than halfway through a fade. */
				if (update.transactions.some((tr) => tr.selection)) {
					module.restartBlink(dom);
				}
				return stale || update.docChanged || update.selectionSet;
			},
			mount(dom) {
				module.stampGeneration(dom);
			},
		});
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
		'blocks or headings, and a glide between positions.',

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
		s.everywhere = s.everywhere === true;

		s.blinkRate = clamp(s.blinkRate, MIN_BLINK, MAX_BLINK, CARET_DEFAULTS.blinkRate);
		s.thickness = clamp(s.thickness, MIN_THICKNESS, MAX_THICKNESS, CARET_DEFAULTS.thickness);
		s.shapeSize = clamp(s.shapeSize, MIN_SHAPE_SIZE, MAX_SHAPE_SIZE, CARET_DEFAULTS.shapeSize);
		s.radius = clamp(s.radius, MIN_RADIUS, MAX_RADIUS, CARET_DEFAULTS.radius);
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
	},

	onPaint(host) {
		const module = host.runtime.get('caret');
		if (!module) return;
		module.generation++;
		module.refreshEditors();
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

/** What a marker does about the fold arrow: step aside, stay clear, ignore it. */
const ARROW_MODES = ['showing', 'always', 'never'];
const DEFAULT_ARROW_MODE = 'showing';

const HEADING_DEFAULTS = {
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
	/** 'margin' hangs the marker outside the text; 'indent' makes room for it. */
	placement: 'margin',
	/** Where a label sits in its column: 'right' against the text, or 'left'. */
	align: 'right',
	/**
	 * What to do about Obsidian's own fold arrow, which is drawn in the same
	 * strip of margin the markers live in.
	 *
	 *   'showing'  the marker rests where *Gap* puts it and steps aside for
	 *              as long as the arrow is there — hovered or folded
	 *   'always'   no marker is ever laid in the arrow's room
	 *   'never'    the arrow is ignored, and the two can overlap
	 *
	 * The room is reserved in the indent under all three, because a slot that
	 * changed size would reflow the heading's text under the pointer. Only
	 * where the marker *rests* differs, so 'showing' costs no more width than
	 * 'always' — it spends the same room on the resting look instead.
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
 *            sizes the indent slot, so it must not under-report
 *   spacing  letter-spacing in em: a *run of marks* is counted rather than
 *            read, and needs air between the marks to be countable, where a
 *            word does not
 *   marks    true where the label is one mark repeated, which is the only
 *            kind of label that can be *arranged* — `H4` is a word and has
 *            one reading, where four dots are four things and it is only
 *            convention that puts them in a line
 *   leading  line height in em when they are stacked, per style because it
 *            is the glyph that decides: a dot is a speck in the middle of
 *            its em box and packs tightly, a hash nearly fills it
 */
const LABEL_STYLES = {
	letter: { of: (n) => 'H' + n, width: 0.64, spacing: 0.02, marks: false },
	number: { of: (n) => String(n), width: 0.64, spacing: 0.02, marks: false },
	hash: { of: (n) => '#'.repeat(n), width: 0.64, spacing: 0.02, marks: true, leading: 0.95 },
	dots: { of: (n) => '•'.repeat(n), width: 0.68, spacing: 0.18, marks: true, leading: 0.7 },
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
	},
	{
		key: 'reading',
		root: '.markdown-preview-view',
		arrow: ARROW_WIDTH.reading,
		host: (n) => '.markdown-preview-view h' + n,
		hover: (n) => '.markdown-preview-view h' + n + ':hover',
		folded: (n) => '.markdown-preview-view .is-collapsed > h' + n,
	},
];


/** What a label style costs, falling back to the default for an unknown one. */
function styleSpec(style) {
	return LABEL_STYLES[style] || LABEL_STYLES[DEFAULT_LABEL_STYLE];
}

/** The text a marker carries for one level. */
function labelFor(level, style) {
	return styleSpec(style).of(level);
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
function labelLines(level, style, height) {
	const spec = styleSpec(style);
	const label = spec.of(level);
	const rows = Math.max(1, Math.min(MAX_STACK, Math.floor(height) || 1));
	if (!spec.marks || rows < 2 || label.length < 2) return [label];

	const columns = Math.ceil(label.length / rows);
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
		/* `--hl-claim` is how much of the arrow's room this marker is taking
		 * at the moment: all of it, none of it, or none until the arrow is
		 * actually there. A right-aligned marker is pushed further from the
		 * text by what it claims; a left-aligned one starts at the column's
		 * left edge, so it gives the room back at the other end — which is
		 * why one reads `+ claim` and the other `arrow - claim`. */
		if (this.settings.align === 'left') {
			/* The column begins exactly where an indented heading's own
			 * padding begins, so there it needs no offset at all; in the
			 * margin that same edge is a whole slot left of the text. */
			return indented
				? 'left: calc(var(--hl-arrow) - var(--hl-claim))'
				: 'left: calc(0px - var(--hl-slot) + var(--hl-arrow) - var(--hl-claim))';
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
		 *   --hl-slot   that column plus the gap, which is what an indented
		 *               heading has to step over
		 * A left-aligned marker starts at the column's left edge and a
		 * right-aligned one ends at its right edge, so both are offsets into
		 * these two numbers rather than a third measurement. */
		const spec = styleSpec(s.label);
		/* The column has to hold the widest *row* now, not the longest label:
		 * stacked, six dots three rows tall are two marks wide. */
		const lines = {};
		for (const n of shown) lines[n] = labelLines(n, s.label, this.effectiveStackHeight());
		const widest = shown.reduce(
			(w, n) => Math.max(w, ...lines[n].map((line) => line.length)), 1);
		const stacked = shown.some((n) => lines[n].length > 1);
		const maxRows = shown.reduce((r, n) => Math.max(r, lines[n].length), 1);
		const pill = s.appearance === 'pill';

		/* Whether there is an arrow to get out of the way of at all, and how
		 * much of its room a marker rests in. Folding off is his own Obsidian
		 * setting, and with it off no arrow is ever drawn, so the room is not
		 * reserved either — the same question, asked once. */
		const folds = foldsHeadings !== false;
		const arrowRoom = folds && s.arrow !== 'never';
		const claimsAlways = arrowRoom && s.arrow === 'always';
		const renderers = RENDERERS.filter((r) => s[r.key]);
		const label = 'calc(' + s.size + 'px * ' + widest + ' * ' + spec.width +
			(pill ? ' + ' + s.size * 0.8 + 'px' : '') + ')';
		/* One height for every pill, taken from the deepest stack shown, so
		 * the pills are a column rather than a row of different sizes — plus
		 * the air the label sits in, which for a pill is inside the painted
		 * box. */
		const pillRows = stacked ? Math.round(maxRows * spec.leading * 100) / 100 : 1;
		const pillHeight = 'calc(' + pillRows + 'em + 0.3em)';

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
		 * number. The slot carries the arrow's room under every answer,
		 * because a slot that changed width would reflow the heading's text
		 * under the pointer; only `--hl-claim` — how much of that room the
		 * marker is resting in — tells the three apart. */
		for (const r of renderers) {
			out.push(r.root + ' {');
			out.push('\t--hl-arrow: ' + (arrowRoom ? r.arrow : 0) + 'px;');
			out.push('\t--hl-slot: calc(var(--hl-label) + var(--hl-gap) + var(--hl-arrow));');
			out.push('\t--hl-claim: ' + (claimsAlways ? 'var(--hl-arrow)' : '0px') + ';');
			out.push('}');
		}

		/* Stepping aside only while the arrow is there. The conditions are
		 * Obsidian's own, so the marker moves with the arrow rather than on a
		 * guess about when it might be drawn — including the hover media
		 * query, without which a device that cannot hover could leave a
		 * marker stuck aside for good. */
		if (arrowRoom && !claimsAlways) {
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

		for (const level of shown) {
			const selectors = this.selectorsFor(level);
			if (!selectors.length) continue;

			const host = selectors.join(',\n');
			const marker = selectors.map((sel) => sel + '::before').join(',\n');
			const colour = s.colourByLevel
				? 'var(--h' + level + '-color, var(--text-faint))'
				: 'var(--text-faint)';

			out.push('');
			out.push(host + ' {');
			out.push('\tposition: relative;');
			if (s.placement === 'indent') out.push('\tpadding-inline-start: var(--hl-slot);');
			out.push('}');

			out.push(marker + ' {');
			out.push('\tcontent: ' + quoteLines(lines[level]) + ';');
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
			if (pill) {
				/* A pill paints a background, and the background is painted
				 * on the box that carries the padding — so it cannot both
				 * inherit the heading's padding and hug its own label. It
				 * takes that padding on the block-start edge alone and is
				 * centred by auto margins, which split what is left over:
				 * with the padding all on one side, that lands the content on
				 * the text's centre exactly. Its width is the label column,
				 * so the room the label breathes in is inside the painted box
				 * rather than padding outside it. */
				out.push('\theight: ' + pillHeight + ';');
				out.push('\tmargin-block: auto;');
				out.push('\tpadding-block-start: inherit;');
				out.push('\twidth: var(--hl-label);');
				out.push('\tjustify-content: center;');
			} else {
				out.push('\tpadding-block: inherit;');
			}
			out.push('\tdisplay: flex;');
			out.push('\talign-items: center;');
			out.push('\tfont-family: var(--font-interface);');
			out.push('\tfont-size: var(--hl-size);');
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
			out.push('\tletter-spacing: ' + spec.spacing + 'em;');
			/* letter-spacing is added after the *last* character too, so it
			 * would sit between the marker and the heading and quietly widen
			 * the gap — by a hair for a word, visibly for spaced-out dots.
			 * A pill needs none of this: its box is the label column rather
			 * than the label, so the trailing space falls inside the pill
			 * instead of between the pill and the text, and taking the width
			 * back off would move the whole pill instead. */
			if (!pill) out.push('\tmargin-inline-end: -' + spec.spacing + 'em;');
			out.push('\tfont-variant-numeric: tabular-nums;');
			out.push('\tcolor: ' + colour + ';');
			out.push('\topacity: var(--hl-opacity);');
			out.push('\tpointer-events: none;');
			out.push('\tuser-select: none;');
			out.push('\t-webkit-user-select: none;');
			if (pill) {
				out.push('\tbackground: var(--background-modifier-hover);');
				/* The content box alone, or the background would reach up
				 * over the paragraph spacing that the inherited padding is
				 * standing in for. */
				out.push('\tbackground-clip: content-box;');
				/* Clipping to the content box takes the padding off the
				 * corner radii too, which would square off the top two
				 * corners; a radius larger than the pill is a stadium at
				 * every corner instead. */
				out.push('\tborder-radius: 999px;');
			}
			out.push('}');
		}

		return out.join('\n') + '\n';
	}
}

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

	display() {
		const containerEl = this.api.el;
		const s = this.api.settings;
		new Setting(containerEl).setName('What a marker says').setHeading();

		new Setting(containerEl)
			.setName('Label')
			.setDesc('How a level is spelled.')
			.addDropdown((d) => d
				.addOption('letter', 'H1, H2, H3 …')
				.addOption('number', '1, 2, 3 …')
				.addOption('hash', '#, ##, ### …')
				.addOption('dots', '•, ••, ••• …')
				.setValue(s.label)
				.onChange(async (v) => {
					s.label = v;
					await this.api.save();
					/* Stacking only exists for a run of marks, and an option
					 * that is listed and then quietly ignored is worse than
					 * one that is absent — so the tab is drawn again. */
					this.api.redraw();
				}));

		if (styleSpec(s.label).marks) {
			new Setting(containerEl)
				.setName('Stack the marks')
				.setDesc('Fold a long run into rows, so a deep level is narrow instead of wide. ' +
					'Off, every label stays on one row.')
				.addToggle((t) => t.setValue(s.stack).onChange(async (v) => {
					s.stack = v;
					await this.api.save();
					/* The height says nothing while they are not stacked, and
					 * an option that is listed and then quietly ignored is
					 * worse than one that is absent. */
					this.api.redraw();
				}));

			if (s.stack) {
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
				.setLimits(7, 20, 1)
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
				.setLimits(10, 100, 5)
				.setValue(s.opacity)
				.setDynamicTooltip()
				.onChange(async (v) => {
					s.opacity = v;
					await this.api.save();
				}));

		new Setting(containerEl).setName('Where a marker sits').setHeading();

		new Setting(containerEl)
			.setName('Where the marker sits')
			.setDesc('In the margin, a marker hangs outside the text column and nothing moves — ' +
				'but with readable line length off there is no margin to hang in and it is ' +
				'clipped. Indented, the heading makes room for it instead.')
			.addDropdown((d) => d
				.addOption('margin', 'In the margin, outside the text')
				.addOption('indent', 'Indented, inside the text column')
				.setValue(s.placement)
				.onChange(async (v) => {
					s.placement = v;
					await this.api.save();
				}));

		new Setting(containerEl)
			.setName('Alignment')
			.setDesc('Where a marker sits in its column. Only labels of unequal length — ' +
				'hashes and dots — look any different; H1…H6 are the same width either way.')
			.addDropdown((d) => d
				.addOption('right', 'Right — every marker ends the same distance from the text')
				.addOption('left', 'Left — every marker starts on the same column')
				.setValue(s.align)
				.onChange(async (v) => {
					s.align = v;
					await this.api.save();
				}));

		new Setting(containerEl)
			.setName('Gap')
			.setDesc('Distance between the marker and whatever is next to the heading, in ' +
				'pixels \u2014 the text, or the fold arrow when room is being kept for it.')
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
		 * saying two things \u2014 the space he wants, plus the width of something
		 * that is not his. This asks the question on its own. */
		new Setting(containerEl)
			.setName('Obsidian\u2019s fold arrow')
			.setDesc('Obsidian draws a fold arrow just left of a heading while you hover it, ' +
				'and leaves it there while the heading is folded \u2014 in the same strip as ' +
				'the markers. The room it needs is kept clear in the indent either way, so ' +
				'the only difference is where the marker rests.')
			.addDropdown((d) => d
				.addOption('showing', 'Step aside while it is showing')
				.addOption('always', 'Always keep its room clear')
				.addOption('never', 'Ignore it \u2014 they may overlap')
				.setValue(s.arrow)
				.onChange(async (v) => {
					s.arrow = v;
					await this.api.save();
				}));

		new Setting(containerEl).setName('Where markers are drawn').setHeading();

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

		new Setting(containerEl)
			.setName('Levels')
			.setDesc('Which levels carry a marker.');

		for (const level of LEVELS) {
			new Setting(containerEl)
				.setName('H' + level)
				.setClass('heading-levels-level-row')
				.addToggle((t) => t.setValue(s.levels[level - 1]).onChange(async (v) => {
					s.levels[level - 1] = v;
					await this.api.save();
				}));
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
	id: 'headings',
	name: 'Heading levels',
	icon: 'heading',
	desc: 'Writes the level of every heading — H1, H2, … H6 — in the margin to ' +
		'its left, in editing and in reading mode, without touching the note.',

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
		s.placement = oneOf(s.placement, ['margin', 'indent'], 'margin');
		s.align = oneOf(s.align, ['right', 'left'], 'right');

		s.colourByLevel = s.colourByLevel !== false;
		s.editing = s.editing !== false;
		s.reading = s.reading !== false;

		s.gap = clamp(s.gap, 2, 48, HEADING_DEFAULTS.gap);
		s.size = clamp(s.size, 7, 20, HEADING_DEFAULTS.size);
		s.opacity = clamp(s.opacity, 10, 100, HEADING_DEFAULTS.opacity);

		return s;
	},

	css(settings, host) {
		return new HeadingRules(settings).buildCss(host.foldsHeadings());
	},

	draw(el, api) {
		new HeadingControls(api).display();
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
			settings.globals[module.id] = out;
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
			const record = { on: held.on !== false, modules: {} };
			const heldModules = (held.modules && typeof held.modules === 'object')
				? held.modules : {};
			for (const module of MODULES) {
				const m = heldModules[module.id];
				if (!m || typeof m !== 'object') continue;
				const settingsForModule = module.normalise(m);
				settingsForModule.on = m.on !== false;
				record.modules[module.id] = settingsForModule;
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
	 * Whether one module runs under this theme.
	 *
	 * The record is fetched and checked again rather than inferred from
	 * `isThemeOn` having said yes. The two are independent readers of the same
	 * structure, and a reader that assumes another one's invariant is a reader
	 * that throws the day that invariant moves — which is exactly what a
	 * mutation of `isThemeOn` did: it crashed the suite instead of failing an
	 * assertion, hiding every other claim in it.
	 */
	isModuleOn(theme, id) {
		if (!this.isThemeOn(theme)) return false;
		const record = this.themeRecord(theme);
		if (!record || !record.modules) return false;
		const m = record.modules[id];
		return !!m && m.on !== false;
	}

	/** One module's settings under one theme, or null where it does not run. */
	settingsFor(theme, id) {
		const record = this.themeRecord(theme);
		const m = record && record.modules[id];
		return m || null;
	}

	/** One module's settings under the theme in use, or null. */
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
	ensureModule(theme, id) {
		const record = this.ensureTheme(theme);
		if (!record.modules[id]) {
			const module = MODULES.find((m) => m.id === id);
			const fresh = module.normalise(JSON.parse(JSON.stringify(module.defaults)));
			fresh.on = true;
			record.modules[id] = fresh;
		}
		return record.modules[id];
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

	async setModuleOn(theme, id, on) {
		if (on) this.ensureModule(theme, id).on = true;
		else {
			const record = this.themeRecord(theme);
			const m = record && record.modules[id];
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
	apiFor(theme, module, el, redraw) {
		return {
			host: this,
			app: this.app,
			theme: themeKey(theme),
			themeLabel: this.themeLabel(theme),
			settings: this.ensureModule(theme, module.id),
			globals: this.globalsFor(module.id),
			el: el,
			save: () => this.saveSettings(),
			redraw: redraw || (() => {}),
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
		this.headEl = null;
		this.tabsEl = null;
		this.panelEl = null;
		/* Whatever the open module mounted, kept across repaints. */
		this.mounted = null;
		this.shape = null;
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

	/**
	 * What decides the SHAPE of the screen, as against what any one control on
	 * it says. Everything in here changes which controls exist; nothing else
	 * does, so nothing else may cause a rebuild.
	 */
	shapeOf() {
		const host = this.host;
		const theme = host.activeTheme();
		return JSON.stringify([theme, host.isThemeOn(theme), this.moduleId]
			.concat(MODULES.map((m) => host.isModuleOn(theme, m.id))));
	}

	/** Called after every paint. Rebuilds only where the shape moved. */
	refresh() {
		if (this.shapeOf() === this.shape) return;
		this.rebuild();
	}

	rebuild() {
		if (!this.panelEl) return;
		this.shape = this.shapeOf();
		this.mounted = null;
		/* The title names the theme being edited, and a leaf only re-reads it
		 * when it is asked to. */
		if (this.leaf && typeof this.leaf.updateHeader === 'function') this.leaf.updateHeader();
		this.drawHead();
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
			if (host.isModuleOn(theme, module.id)) b.createSpan({ cls: 'at-panel-tab-dot' });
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

		/* The module's own switch, at the top of its tab: it is the first
		 * question the tab asks, and with it off there is nothing under it. */
		new Setting(el)
			.setClass('at-panel-switch')
			.setName(module.name)
			.setDesc(module.desc)
			.addToggle((t) => t
				.setValue(host.isModuleOn(theme, module.id))
				.onChange((value) => { host.setModuleOn(theme, module.id, value); }));

		if (host.isModuleOn(theme, module.id)) {
			const inner = el.createDiv('at-panel-module');
			const api = host.apiFor(theme, module, inner, () => this.rebuild());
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
			'its own caret and its own heading markers, and switching themes swaps all ' +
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

		for (const module of MODULES) {
			const on = plugin.isModuleOn(theme, module.id);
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
					await plugin.setModuleOn(theme, module.id, value);
					this.openModule = value ? module.id : null;
					this.redraw();
				}));

			if (open) {
				const inner = body.createDiv('at-module-body');
				module.draw(inner, this.apiFor(theme, module, inner));
			}
		}
	}

	/** What a module is handed to draw one theme's controls. The host owns it:
	 * there are two surfaces now, and a module must be handed the same thing by
	 * both or it would have to ask which one it was being drawn into. */
	apiFor(theme, module, el) {
		return this.plugin.apiFor(theme, module, el, () => this.redraw());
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
	MODULES, DEFAULT_SETTINGS, DEFAULT_THEME, themeKey, clamp, oneOf, cssRule,
	AugmentedThemesPlugin, AugmentedThemesSettingTab, STYLE_PREFIX,
	AugmentedThemesPanel, PANEL_VIEW_TYPE, PANEL_ICON,
	/* fonts */
	fontCss, fontSizeRules, slotFactor, describeFontBytes, readTables, readAxes,
	nameString, seedAxes, isUnseen, inkRatio, capsRatio, erosionGround, SLOTS, EMPTY_SLOT,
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
	/* heading levels */
	HeadingRules, HeadingControls, HEADING_DEFAULTS, LEVELS, LABEL_STYLES, MAX_STACK,
	MIN_STACK, ARROW_WIDTH, ARROW_MODES, DEFAULT_ARROW_MODE, DEFAULT_LABEL_STYLE,
	RENDERERS, labelFor, labelLines, styleSpec, quote, quoteLines,
};
