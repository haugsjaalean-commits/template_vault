/*
 * Dynamic Sticky Notes — written entirely by Claude for Leander.
 * Nothing in this folder is Leander's code, so the usual per-line "# Claude"
 * marking does not apply; the whole file is mine.
 *
 * Built 2026-09-01 from his note `Obsidian/Notes/Dynamic Sticky Notes.md`;
 * overhauled 2026-10-31 (v2.0.0) from `Dynamic Sticky Notes overhaul.md` and
 * its sub task `sticky notes as tab groups.md`.
 *
 * WHAT IT IS
 *   A right-sidebar panel of sticky notes. Its purpose is his sentence: *note
 *   first, organize later*. A thought arrives, you write it on the blank card
 *   waiting at the end of the panel, and a real note is created.
 *
 * THE DIRECTION OF THE LINK IS THE DESIGN, and it is his correction of himself:
 *
 *   > It is undoubtedly better for the notepads themselves to link to files.
 *
 *   So this plugin never writes into the file you are reading. A sticky note
 *   carries `attached to:` naming what it is stuck to — none, one, or several.
 *
 * ONLY FILTERS (v2.4.0, his note `slight overhaul for Dynamic Sticky Notes
 * filter`; the three modes of v2.0.0 are gone)
 *   - Following: only the notes attached to the active file / every note except
 *     those / ignored. Starts at *only*. A note made while it is *only* is
 *     attached to the active file; otherwise to nothing.
 *   - Pinned: on, pinned notes show whatever the other filters say; off, they
 *     are filtered like the rest. Starts on.
 *   - The seven fixed flags, each ignored / hidden / required. `old` starts hidden.
 *   One set, saved across restarts. The base is a link in the ⋮ menu. Pinned
 *   notes sit at the top; below them the order is the plugin's own list: a new
 *   note goes to its top, and a card is dragged by its handle to move it.
 *
 * A CARD'S TOP SECTION (v2.0.0)
 *   Row one: the notes it is attached to, as chips (click opens, × detaches),
 *   and a button attaching it to the active note. Row two: the five flags, and
 *   undo/redo arrows over the attachment and flag changes made to that card
 *   this session. The card's menu adds *Attach to all open tabs* and *Open all
 *   attached notes* — the tab-group sub task.
 *
 * WHAT IT WRITES, and where
 *   New sticky notes, from his `Sticky Note Template.md`. On an existing sticky
 *   note it writes four frontmatter keys — `attached to`, `flags`, `pinned` and
 *   `color` — through `processFrontMatter`, never a body. The bodies are written
 *   by Obsidian's own editor, because a card **is** one.
 *
 *   The one destructive act is garbage collection: an empty sticky note that
 *   nothing links to, that is not pinned, not on screen and not touched in ten
 *   seconds, goes through `fileManager.trashFile`. It can be switched off.
 *
 * A CARD IS A REAL OBSIDIAN EDITOR
 *   `app.embedRegistry.embedByExtension.md` returns two different classes, and
 *   `displayMode: true` is the whole switch: without it you get the file-backed
 *   editor canvas uses for its note cards. So cards are **never rebuilt, only
 *   added, removed and reordered** — a redraw would destroy the CodeMirror under
 *   the cursor — and `workspace.activeEditor` is set on focus.
 *
 * WHAT IT READS OF HIS SCHEMA
 *   Every property name is a setting, read straight out of the frontmatter.
 *   **`oof-objects` is not required and is never called.**
 */

'use strict';

const obsidian = require('obsidian');
const {
	Plugin, ItemView, PluginSettingTab, Setting, Menu, Notice,
	TFile, TFolder, setIcon, getFrontMatterInfo, normalizePath,
} = obsidian;

const VIEW_TYPE = 'dynamic-sticky-notes';

/*
 * The palette. Paper colours rather than screen colours. Each entry carries both
 * themes; the name is what goes in the frontmatter, the hexes never do.
 */
const DEFAULT_PALETTE = [
	{ name: 'Paper', light: '#faf6ea', dark: '#2b2823' },
	{ name: 'Yellow', light: '#fdf1c4', dark: '#4a3f13' },
	{ name: 'Orange', light: '#fbe1c9', dark: '#4d3418' },
	{ name: 'Pink', light: '#fadbe6', dark: '#4a2030' },
	{ name: 'Purple', light: '#e6dcfa', dark: '#332a55' },
	{ name: 'Blue', light: '#d9e6fa', dark: '#1f3450' },
	{ name: 'Cyan', light: '#d4eff0', dark: '#143f44' },
	{ name: 'Green', light: '#dbf0d5', dark: '#1e4023' },
	{ name: 'Grey', light: '#e9e7e2', dark: '#343330' },
];

const RANDOM = '__random__';

/*
 * The flags. Predetermined — his note: "the user cannot create their own". The
 * value is what goes in the frontmatter (and in `∘ flags`' `possible values`);
 * `repot` is read as `re-pot`, the spelling before 2026-10-31.
 */
const FLAGS = [
	{ value: 'urgent', icon: 'alert-triangle', cls: 'is-urgent' },
	{ value: 'old', icon: 'x', cls: 'is-old' },
	{ value: 'epic', icon: 'flag', cls: 'is-epic' },
	{ value: 're-pot', icon: 'sprout', cls: 'is-repot', aliases: ['repot'] },
	{ value: 'README', icon: 'file-text', cls: 'is-readme' },
	{ value: 'info', icon: 'info', cls: 'is-info' },
	{ value: 'draft', icon: 'pen', cls: 'is-draft-flag' },
];

/* What a card may be dragged to. Small enough to be a note, tall enough to be a page. */
const MIN_CARD_HEIGHT = 70;
const MAX_CARD_HEIGHT = 1200;

/* How long a sticky note is left alone after it was last written to. */
const COLLECT_GRACE = 10000;

/* At most one background sweep this often, driven by moving between notes. */
const SWEEP_INTERVAL = 60000;

/* How many steps each card's undo remembers. */
const HISTORY_LIMIT = 50;

function clampHeight(px) {
	if (!Number.isFinite(px)) return MIN_CARD_HEIGHT;
	return Math.max(MIN_CARD_HEIGHT, Math.min(MAX_CARD_HEIGHT, Math.round(px)));
}

function defaultState() {
	return {
		order: [],
		heights: {},
		collapsed: {},
		/* `only`, `hide` (every note except those) or null (ignored). */
		following: 'only',
		/* Pinned notes skip the filters. */
		pinsShow: true,
		/* flag → `hide` | `only`; an absent flag is ignored. */
		filter: { old: 'hide' },
	};
}

/*
 * Obsidian's own `--font-default` (1.14.5), copied rather than read: a theme can
 * redefine the variable, and the point is one font across themes (his pick, v2.5.0).
 */
const OBSIDIAN_FONT = 'ui-sans-serif, -apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", '
	+ '"Google Sans Flex", Roboto, "Inter Variable", "Inter", "Apple Color Emoji", "Segoe UI Emoji", '
	+ '"Segoe UI Symbol", sans-serif';

/* The family a typed name asks for, with Obsidian's list behind it. Empty is Obsidian's default. */
function cleanFontName(name) {
	return String(name || '').replace(/[;{}<>\\]/g, '').trim();
}
const MIN_FONT_SIZE = 10;
const MAX_FONT_SIZE = 24;
function clampFontSize(v) {
	const n = Number(v);
	return Number.isFinite(n) ? Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(n))) : 14;
}
function cardFontStack(name) {
	const clean = cleanFontName(name);
	if (!clean) return OBSIDIAN_FONT;
	return (/[,"']/.test(clean) ? clean : '"' + clean + '"') + ', ' + OBSIDIAN_FONT;
}

/*
 * Whether the first family a name asks for really renders: an unmatched family
 * falls back to the generic and measures exactly like it, so a difference from
 * any one generic is proof (Augmented Themes' `some`, not `every`).
 */
function fontRenders(name) {
	const first = cleanFontName(name).split(',')[0].replace(/["']/g, '').trim();
	if (!first) return true;
	const ctx = document.createElement('canvas').getContext('2d');
	if (!ctx) return true;
	const sample = 'mmmmmmmmmmlli WwQ 0O';
	return ['monospace', 'serif', 'sans-serif'].some((g) => {
		ctx.font = '72px ' + g;
		const base = ctx.measureText(sample).width;
		ctx.font = '72px "' + first + '", ' + g;
		return Math.abs(ctx.measureText(sample).width - base) > 0.5;
	});
}

const DEFAULT_SETTINGS = {
	/* the schema, read off his notes — see the header */
	isAProperty: 'is a',
	stickyClass: 'Sticky Note',
	fileProperty: 'attached to',
	colorProperty: 'color',
	pinnedProperty: 'pinned',
	flagsProperty: 'flags',

	/* where things are */
	templatePath: 'Obsidian/Templates/Sticky Note Template.md',
	/* opened in a new tab from the ⋮ menu */
	basePath: 'Obsidian/Bases/Class Bases/Sticky Note Base.base',
	folder: 'Obsidian/Notes',
	nameFormat: 'YYYY-MM-DD dddd — HH.mm.ss',

	/* the notes view */
	columns: 1,
	cardHeight: 190,
	/* No blank card: a sticky note is made only with + (his rule, v2.3.0). */
	plusOnly: true,
	highlightStuck: true,
	/* One font in every card whatever the theme; empty is Obsidian's default (v2.5.0). */
	cardFont: true,
	cardFontName: '',
	/* The card text's size in px, whether or not the font is fixed. 14 is the nearest to the 14.4px Obsidian gave a sidebar note before (v2.5.1). */
	cardFontSize: 14,

	/* colour */
	newColour: RANDOM,
	palette: DEFAULT_PALETTE.map((c) => Object.assign({}, c)),

	/* housekeeping */
	collectGarbage: true,
	/*
	 * Whether being stuck to a file is enough to keep an empty sticky note. Off
	 * by default: "not linked to by any other note" is about links coming in,
	 * and the reading that deletes less is the safer default.
	 */
	collectAttached: false,

	/* state, not preferences */
	state: defaultState(),
};

/* ------------------------------------------------------------------ helpers */

/* A frontmatter value as a list. Absent, null and '' are all "nothing there". */
function toList(v) {
	if (v === null || v === undefined || v === '') return [];
	if (Array.isArray(v)) return v.filter((x) => x !== null && x !== undefined && x !== '');
	return [v];
}

/* The name inside a frontmatter entry, whether it is a wikilink or a bare word. */
function linkName(value) {
	let s = String(value == null ? '' : value).trim();
	const m = s.match(/^\[\[([^\]]+)\]\]$/);
	if (m) s = m[1];
	const bar = s.indexOf('|');
	if (bar >= 0) s = s.slice(0, bar);
	const slash = s.lastIndexOf('/');
	if (slash >= 0) s = s.slice(slash + 1);
	return s.replace(/\.md$/i, '').trim();
}

/* The link target of a frontmatter entry, kept whole so it can be resolved. */
function linkPath(value) {
	let s = String(value == null ? '' : value).trim();
	const m = s.match(/^\[\[([^\]]+)\]\]$/);
	if (m) s = m[1];
	const bar = s.indexOf('|');
	if (bar >= 0) s = s.slice(0, bar);
	const hash = s.indexOf('#');
	if (hash >= 0) s = s.slice(0, hash);
	return s.trim();
}

function eq(a, b) {
	return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
}

function sameList(a, b) {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
	return true;
}

/* A list written back: empty is `null`, which Obsidian writes as `key:` like the template. */
function listOrNull(list) {
	return list.length ? list : null;
}

/* The flag an entry names, or null for anything that is not one of the five. */
function flagOf(value) {
	const s = String(value == null ? '' : value).trim().toLowerCase();
	if (!s) return null;
	return FLAGS.find((f) => f.value.toLowerCase() === s
		|| (f.aliases || []).indexOf(s) >= 0) || null;
}

/* The flags a note carries, canonical spelling, each once. */
function flagValues(raw) {
	const out = [];
	for (const v of toList(raw)) {
		const f = flagOf(v);
		if (f && out.indexOf(f.value) < 0) out.push(f.value);
	}
	return out;
}

/* A frontmatter checkbox. Obsidian writes a boolean; a hand-typed `true` counts too. */
function isTrue(v) {
	return v === true || eq(v, 'true');
}

/* A flag list with one flag toggled; entries that are not flags are kept as they are. */
function toggleFlag(raw, value) {
	const list = toList(raw);
	const has = list.some((v) => { const f = flagOf(v); return f && f.value === value; });
	if (has) return list.filter((v) => { const f = flagOf(v); return !(f && f.value === value); });
	return list.concat([value]);
}

/* ------------------------------------------------------ the rules of the filters */

/*
 * The three states a flag button in the filter bar cycles through: nothing
 * said (absent), `hide` (notes carrying it are left out) and `only` (notes
 * without it are left out).
 */
function nextFilterState(state) {
	if (!state) return 'hide';
	if (state === 'hide') return 'only';
	return null;
}

/* Whether a note's flags get it past a filter. Several `only` flags must all be carried. */
function passesFlags(flags, filter) {
	for (const [value, state] of Object.entries(filter || {})) {
		const has = flags.indexOf(value) >= 0;
		if (state === 'hide' && has) return false;
		if (state === 'only' && !has) return false;
	}
	return true;
}

/* A stored flag filter, keeping only flags that exist and states that mean something. */
function cleanFilter(raw) {
	const out = {};
	for (const [k, v] of Object.entries(raw || {})) {
		const f = flagOf(k);
		if (f && (v === 'hide' || v === 'only')) out[f.value] = v;
	}
	return out;
}

/* Whether a note gets past the Following filter. With no active note, *only* lets nothing through. */
function passesFollowing(targets, activePath, following) {
	if (following === 'only') return !!activePath && targets.indexOf(activePath) >= 0;
	if (following === 'hide') return !activePath || targets.indexOf(activePath) < 0;
	return true;
}

/*
 * Which sticky notes the filters let through. With `pinsShow`, a pinned note
 * skips them all (his answer, 2026-10-31); a note made a moment ago that has
 * nowhere else to be shown (`keep`) always does.
 */
function visiblePaths(records, opts) {
	const o = opts || {};
	const out = [];
	for (const r of records) {
		if ((o.pinsShow && r.pinned) || (o.keep && o.keep.has(r.path))) {
			out.push(r.path);
			continue;
		}
		if (!passesFollowing(r.targets, o.activePath || null, o.following || null)) continue;
		if (!passesFlags(r.flags, o.filter)) continue;
		out.push(r.path);
	}
	return out;
}

/*
 * The plugin's order, kept whole: a path it has never seen goes to the top
 * (newest created first among several), and a path no longer a sticky note
 * leaves it. Returns the new order; `ctimeOf` breaks ties among newcomers.
 */
function reconcileOrder(order, paths, ctimeOf) {
	const known = new Set(paths);
	const kept = order.filter((p) => known.has(p));
	const seen = new Set(kept);
	const fresh = paths.filter((p) => !seen.has(p));
	fresh.sort((a, b) => (ctimeOf(b) || 0) - (ctimeOf(a) || 0));
	return fresh.concat(kept);
}

/* Pinned first, then each group in the order's sequence. */
function sortByOrder(paths, order, pinnedSet) {
	const rank = new Map(order.map((p, i) => [p, i]));
	const r = (p) => (rank.has(p) ? rank.get(p) : -1);
	return paths.slice().sort((a, b) => {
		const pa = pinnedSet.has(a) ? 0 : 1;
		const pb = pinnedSet.has(b) ? 0 : 1;
		if (pa !== pb) return pa - pb;
		return r(a) - r(b);
	});
}

/* `path` moved to just before (or after) `target` in the order. */
function moveInOrder(order, path, target, after) {
	if (path === target) return order.slice();
	const out = order.filter((p) => p !== path);
	let i = out.indexOf(target);
	if (i < 0) return [path].concat(out);
	if (after) i++;
	out.splice(i, 0, path);
	return out;
}

/* "It contains no text": the body, once the frontmatter is taken off. */
function bodyIsEmpty(raw) {
	const info = getFrontMatterInfo(raw);
	return raw.slice(info.contentStart).trim() === '';
}

/*
 * The template's body, poured into the file the instant it exists. Pour first,
 * then write frontmatter, because Templater merges a list-valued key by
 * concatenating and would otherwise append a null to a list just written.
 */
async function pourTemplate(app, template, file) {
	const tp = app.plugins && app.plugins.plugins['templater-obsidian'];
	const templater = tp && tp.templater;
	if (templater && typeof templater.write_template_to_file === 'function') {
		await templater.write_template_to_file(template, file);
		return;
	}
	const raw = await app.vault.read(template);
	const info = getFrontMatterInfo(raw);
	const body = raw.slice(info.contentStart);
	if (body.trim()) await app.vault.process(file, (c) => c + body);
}

/* ------------------------------------------------------------------- index */

/*
 * Which notes are sticky notes, and what each one is stuck to, pinned to and
 * flagged with. Rebuilt lazily behind a dirty flag: the whole answer is a walk
 * of the frontmatter Obsidian already holds in memory.
 */
class Index {
	constructor(plugin) {
		this.plugin = plugin;
		this.app = plugin.app;
		this.dirty = true;
		this.notes = new Map(); /* path -> record */
	}

	invalidate() {
		this.dirty = true;
	}

	get settings() {
		return this.plugin.settings;
	}

	build() {
		this.notes = new Map();
		const s = this.settings;
		const templateFolder = s.templatePath ? s.templatePath.replace(/[^/]*$/, '') : '';
		for (const file of this.app.vault.getMarkdownFiles()) {
			if (file.path === s.templatePath) continue;
			/* A class's template is an instance of it by every frontmatter test. */
			if (templateFolder && file.path.startsWith(templateFolder)) continue;
			const cache = this.app.metadataCache.getFileCache(file);
			const fm = cache && cache.frontmatter;
			if (!fm) continue;
			const isa = toList(fm[s.isAProperty]);
			if (!isa.some((v) => eq(linkName(v), s.stickyClass))) continue;
			const attached = this.attachedOf(file, fm);
			this.notes.set(file.path, {
				path: file.path,
				file,
				attached,
				targets: attached.map((a) => a.path).filter(Boolean),
				pinned: isTrue(fm[s.pinnedProperty]),
				flags: flagValues(fm[s.flagsProperty]),
			});
		}
		this.dirty = false;
	}

	ensure() {
		if (this.dirty) this.build();
	}

	/* Every entry of the stuck-to property, resolved where it can be. */
	attachedOf(file, fm) {
		const out = [];
		for (const entry of toList(fm[this.settings.fileProperty])) {
			const dest = this.app.metadataCache.getFirstLinkpathDest(linkPath(entry), file.path);
			out.push({ raw: String(entry), path: dest ? dest.path : null, name: dest ? dest.basename : linkName(entry) });
		}
		return out;
	}

	all() {
		this.ensure();
		return Array.from(this.notes.values()).map((r) => r.file);
	}

	records() {
		this.ensure();
		return Array.from(this.notes.values());
	}

	has(path) {
		this.ensure();
		return this.notes.has(path);
	}

	record(path) {
		this.ensure();
		return this.notes.get(path) || null;
	}

	fileAt(path) {
		const rec = this.record(path);
		return rec ? rec.file : null;
	}

	targetsFor(path) {
		const rec = this.record(path);
		return rec ? rec.targets : [];
	}

	/* Every sticky note stuck to this file, newest first. */
	stickiesFor(file) {
		this.ensure();
		if (!file) return [];
		const out = [];
		for (const rec of this.notes.values()) {
			if (rec.targets.indexOf(file.path) >= 0) out.push(rec.file);
		}
		out.sort((a, b) => b.stat.mtime - a.stat.mtime);
		return out;
	}
}

/* -------------------------------------------------------------------- card */

/*
 * One sticky note on the screen. Owns its editor and its element, and is
 * destroyed only when the note actually leaves the view — never on a redraw.
 * The top section is redrawn at `refresh()`; it sits outside the editor.
 */
class Card {
	constructor(view, file) {
		this.view = view;
		this.plugin = view.plugin;
		this.app = view.app;
		this.file = file;
		this.embed = null;
		this.fallback = null;
		this.el = createDiv('dsn-card');
		this.build();
	}

	get path() {
		return this.file.path;
	}

	build() {
		const head = this.el.createDiv('dsn-card-head');

		const row1 = head.createDiv('dsn-card-row');
		/*
		 * Collapsing hides the body except its first H1 (his note, v2.2.0). Kept in
		 * the plugin's state beside the height, never in the note.
		 */
		this.foldEl = row1.createDiv('clickable-icon dsn-card-fold');
		this.foldEl.addEventListener('click', (e) => {
			e.preventDefault();
			this.plugin.setCollapsed(this.path, !this.plugin.isCollapsed(this.path));
		});
		this.handleEl = row1.createDiv('clickable-icon dsn-card-handle');
		setIcon(this.handleEl, 'grip-vertical');
		this.handleEl.setAttribute('aria-label', 'Drag to reorder');
		this.chipsEl = row1.createDiv('dsn-chips');
		this.actionsEl = row1.createDiv('dsn-card-actions');

		const row2 = head.createDiv('dsn-card-row dsn-card-row-flags');
		this.flagsEl = row2.createDiv('dsn-card-flags');
		this.historyEl = row2.createDiv('dsn-card-history');

		this.bodyEl = this.el.createDiv('dsn-card-body');

		/*
		 * The resize grip, bottom right. A resized sticky note is remembered per
		 * note in the plugin's state, not in frontmatter — there is no `∘ height`.
		 */
		this.gripEl = this.el.createDiv('dsn-card-grip');
		this.gripEl.setAttribute('aria-label', 'Drag to resize');
		this.gripEl.addEventListener('pointerdown', (e) => this.startResize(e));
		this.gripEl.addEventListener('dblclick', (e) => {
			e.preventDefault();
			this.view.setHeight(this.path, null);
		});

		this.el.addEventListener('contextmenu', (e) => {
			if (e.target.closest('.dsn-card-body')) return; /* Obsidian's own */
			e.preventDefault();
			this.menu(e);
		});

		this.buildDrag();
		this.buildActions();
		this.refresh();
		this.mount();
	}

	/*
	 * Reordering. The card is draggable only while the handle is held, so a drag
	 * that starts in the text is still a text selection. The drop itself is the
	 * view's (see `StickyView.onCardDragOver`).
	 */
	buildDrag() {
		this.handleEl.addEventListener('pointerdown', () => { this.el.draggable = true; });
		this.handleEl.addEventListener('pointerup', () => { this.el.draggable = false; });
		this.el.addEventListener('dragstart', (e) => {
			if (!this.el.draggable) return;
			this.view.draggingPath = this.path;
			this.el.addClass('is-dragging');
			if (e.dataTransfer) {
				e.dataTransfer.effectAllowed = 'move';
				e.dataTransfer.setData('text/plain', this.file.basename);
			}
		});
		this.el.addEventListener('dragend', () => {
			this.el.draggable = false;
			this.el.removeClass('is-dragging');
			this.view.endDrag();
		});
		/* Capture, so the embedded CodeMirror never sees a card being dropped on it. */
		this.el.addEventListener('dragover', (e) => this.view.onCardDragOver(e, this), true);
		this.el.addEventListener('drop', (e) => this.view.onCardDrop(e, this), true);
	}

	buildActions() {
		const add = (parent, icon, cls, tip, fn) => {
			const b = parent.createDiv('clickable-icon dsn-card-button ' + cls);
			setIcon(b, icon);
			b.setAttribute('aria-label', tip);
			b.addEventListener('click', (e) => {
				e.stopPropagation();
				fn(e);
			});
			return b;
		};
		this.attachEl = add(this.actionsEl, 'link', 'dsn-attach', 'Attach to the active note',
			() => this.plugin.attachToActive(this.file));
		this.pinEl = add(this.actionsEl, 'pin', 'dsn-pin', 'Pin', () => this.plugin.togglePinned(this.file));
		this.colourEl = add(this.actionsEl, 'palette', 'dsn-colour', 'Colour', (e) => this.colourMenu(e));
		add(this.actionsEl, 'more-vertical', 'dsn-more', 'More', (e) => this.menu(e));

		this.flagEls = new Map();
		for (const f of FLAGS) {
			const b = add(this.flagsEl, f.icon, 'dsn-flag ' + f.cls, f.value,
				() => this.plugin.toggleFlag(this.file, f.value));
			this.flagEls.set(f.value, b);
		}
		this.undoEl = add(this.historyEl, 'undo-2', 'dsn-undo', 'Undo', () => this.plugin.undo(this.file));
		this.redoEl = add(this.historyEl, 'redo-2', 'dsn-redo', 'Redo', () => this.plugin.redo(this.file));
	}

	refresh() {
		const rec = this.plugin.index.record(this.path);
		const attached = rec ? rec.attached : [];
		const active = this.plugin.currentFile();

		this.chipsEl.empty();
		if (!attached.length) {
			this.chipsEl.createSpan({ cls: 'dsn-chip-none', text: 'Not attached' });
		}
		for (const a of attached) {
			const chip = this.chipsEl.createSpan('dsn-chip');
			chip.toggleClass('is-missing', !a.path);
			chip.toggleClass('is-active', !!a.path && !!active && a.path === active.path);
			const name = chip.createSpan({ cls: 'dsn-chip-name', text: a.name || a.raw });
			name.setAttribute('aria-label', a.path || `${a.raw} — no such note`);
			name.addEventListener('click', (e) => {
				e.stopPropagation();
				if (a.path) this.plugin.openPath(a.path, e.ctrlKey || e.metaKey);
			});
			const x = chip.createSpan('dsn-chip-x');
			setIcon(x, 'x');
			x.setAttribute('aria-label', 'Detach');
			x.addEventListener('click', (e) => {
				e.stopPropagation();
				this.plugin.detach(this.file, a);
			});
		}

		const canAttach = !!active && active.path !== this.path
			&& !attached.some((a) => a.path === active.path);
		this.attachEl.toggleClass('is-disabled', !canAttach);
		this.attachEl.setAttribute('aria-label', !active ? 'No active note to attach to'
			: canAttach ? `Attach to ${active.basename}` : `Already attached to ${active.basename}`);

		const pinned = !!(rec && rec.pinned);
		this.el.toggleClass('is-pinned', pinned);
		setIcon(this.pinEl, pinned ? 'pin-off' : 'pin');
		this.pinEl.setAttribute('aria-label', pinned ? 'Unpin' : 'Pin');

		const flags = rec ? rec.flags : [];
		for (const [value, el] of this.flagEls) {
			const on = flags.indexOf(value) >= 0;
			el.toggleClass('is-on', on);
			el.setAttribute('aria-label', on ? `Remove “${value}”` : `Flag as “${value}”`);
		}
		this.el.toggleClass('has-flags', flags.length > 0);

		const h = this.plugin.historyOf(this.path);
		this.undoEl.toggleClass('is-disabled', !h.past.length);
		this.redoEl.toggleClass('is-disabled', !h.future.length);

		this.applyHeight(this.view.heightOf(this.path));

		const collapsed = this.plugin.isCollapsed(this.path);
		this.el.toggleClass('is-collapsed', collapsed);
		const foldIcon = collapsed ? 'chevron-right' : 'chevron-down';
		if (this.foldEl.dataset.icon !== foldIcon) {
			setIcon(this.foldEl, foldIcon);
			this.foldEl.dataset.icon = foldIcon;
		}
		this.foldEl.setAttribute('aria-label', collapsed ? 'Expand' : 'Collapse');

		const stuck = this.view.stuckPaths.has(this.path);
		this.el.toggleClass('is-stuck', stuck && this.plugin.settings.highlightStuck);

		this.paint();
	}

	/* A card's own height, or none — in which case it inherits the grid's. */
	applyHeight(px) {
		if (px) this.el.style.setProperty('--dsn-card-height', px + 'px');
		else this.el.style.removeProperty('--dsn-card-height');
		this.el.toggleClass('is-resized', !!px);
	}

	startResize(evt) {
		evt.preventDefault();
		evt.stopPropagation();
		const startY = evt.clientY;
		const startH = this.el.getBoundingClientRect().height;

		this.view.resizing = true;
		this.el.addClass('is-resizing');
		document.body.addClass('dsn-resizing');
		try {
			this.gripEl.setPointerCapture(evt.pointerId);
		} catch (e) { /* a mouse without capture still works through the listeners */ }

		let height = clampHeight(startH);
		const move = (ev) => {
			height = clampHeight(startH + (ev.clientY - startY));
			this.el.style.setProperty('--dsn-card-height', height + 'px');
		};
		const done = (ev) => {
			this.gripEl.removeEventListener('pointermove', move);
			try {
				this.gripEl.releasePointerCapture(ev.pointerId);
			} catch (e) { /* never captured */ }
			this.view.resizing = false;
			this.el.removeClass('is-resizing');
			document.body.removeClass('dsn-resizing');
			this.view.setHeight(this.path, height);
		};
		this.gripEl.addEventListener('pointermove', move);
		this.gripEl.addEventListener('pointerup', done, { once: true });
		this.gripEl.addEventListener('pointercancel', done, { once: true });
	}

	/* The colour is a name in the frontmatter; the hexes never leave the settings. */
	paint() {
		const cache = this.app.metadataCache.getFileCache(this.file);
		const fm = cache && cache.frontmatter;
		const name = fm ? String(fm[this.plugin.settings.colorProperty] || '') : '';
		const entry = this.plugin.colourNamed(name);
		if (entry) {
			this.el.style.setProperty('--dsn-light', entry.light);
			this.el.style.setProperty('--dsn-dark', entry.dark);
			this.el.addClass('has-colour');
		} else {
			this.el.style.removeProperty('--dsn-light');
			this.el.style.removeProperty('--dsn-dark');
			this.el.removeClass('has-colour');
		}
	}

	/* ---------------------------------------------------------- the editor */

	mount() {
		if (this.mountEmbed()) return;
		this.mountFallback();
	}

	mountEmbed() {
		const registry = this.app.embedRegistry;
		const creator = registry && registry.embedByExtension && registry.embedByExtension.md;
		if (typeof creator !== 'function') return false;
		try {
			/* No `displayMode` — that field is the switch to the read-only embed. */
			const embed = creator({
				app: this.app,
				containerEl: this.bodyEl,
				depth: 0,
				linktext: this.file.path,
				sourcePath: this.file.path,
			}, this.file, '');
			if (!embed || typeof embed.showEditor !== 'function') return false;
			embed.editable = true;
			this.view.addChild(embed);
			this.embed = embed;
			/*
			 * A card reads until it is clicked, and reads again when you click off it
			 * (his rule, v2.1.0). The embed already knows both halves: `showEditor(at)`
			 * puts the cursor at the clicked point, and `showPreview(true)` saves
			 * before it leaves — the pair Obsidian's own canvas cards use.
			 */
			Promise.resolve(embed.loadFile && embed.loadFile()).then(() => {
				this.loaded = true;
				/* Asked to edit before the note was in (a card just made with +). */
				if (this.wantEdit) {
					this.wantEdit = false;
					this.focusEnd();
					return;
				}
				try {
					if (!embed.editMode) embed.showPreview();
				} catch (e) { /* still readable */ }
			}).catch(() => {});
			this.bodyEl.addEventListener('mousedown', (evt) => this.onBodyDown(evt), true);
			this.bodyEl.addEventListener('focusin', () => {
				this.app.workspace.activeEditor = embed;
			});
			return true;
		} catch (e) {
			console.error('Dynamic Sticky Notes: embedded editor unavailable', e);
			return false;
		}
	}

	get editing() {
		return !!(this.embed && this.embed.editMode);
	}

	/*
	 * A click in a reading card edits it, except on what reading mode answers
	 * itself: a link opens, a checkbox ticks (his picks).
	 */
	onBodyDown(evt) {
		if (evt.button !== 0 || !this.embed || this.editing) return;
		const t = evt.target;
		if (t instanceof Element && t.closest('a, .internal-link, .external-link, .tag, input, button, .task-list-item-checkbox')) return;
		evt.preventDefault();
		/* A click on a collapsed card's heading expands it and edits there (his pick). */
		if (this.plugin.isCollapsed(this.path)) this.plugin.setCollapsed(this.path, false);
		this.startEditing({ x: evt.clientX, y: evt.clientY });
	}

	startEditing(at) {
		if (!this.embed || this.editing) return;
		try {
			this.embed.showEditor(at);
			this.app.workspace.activeEditor = this.embed;
		} catch (e) { /* stays readable */ }
		/* The card being edited pops out of the panel (his rule, v2.4.4). */
		this.el.toggleClass('is-editing', this.editing);
	}

	stopEditing() {
		if (!this.editing) return;
		try {
			this.embed.showPreview(true);
		} catch (e) { /* the editor is gone either way */ }
		this.el.toggleClass('is-editing', this.editing);
		if (this.app.workspace.activeEditor === this.embed) this.app.workspace.activeEditor = null;
	}

	/* The insurance: a textarea bound to the same file. */
	mountFallback() {
		const ta = this.bodyEl.createEl('textarea', { cls: 'dsn-fallback' });
		this.fallback = ta;
		this.app.vault.read(this.file).then((raw) => {
			const info = getFrontMatterInfo(raw);
			ta.value = raw.slice(info.contentStart).replace(/^\n+/, '');
			this.fallbackBody = ta.value;
		});
		let timer = null;
		ta.addEventListener('input', () => {
			window.clearTimeout(timer);
			timer = window.setTimeout(() => this.saveFallback(), 600);
		});
		ta.addEventListener('blur', () => this.saveFallback());
	}

	async saveFallback() {
		if (!this.fallback) return;
		const body = this.fallback.value;
		if (body === this.fallbackBody) return;
		this.fallbackBody = body;
		await this.app.vault.process(this.file, (raw) => {
			const info = getFrontMatterInfo(raw);
			return raw.slice(0, info.contentStart) + body;
		});
	}

	focusEnd() {
		if (this.embed && !this.loaded) {
			this.wantEdit = true;
			return;
		}
		if (this.embed && !this.editing) this.startEditing();
		if (this.embed && this.embed.editor) {
			const ed = this.embed.editor;
			try {
				ed.focus();
				const last = ed.lastLine();
				ed.setCursor({ line: last, ch: ed.getLine(last).length });
			} catch (e) { /* focus is a nicety */ }
			return;
		}
		if (this.fallback) {
			this.fallback.focus();
			this.fallback.setSelectionRange(this.fallback.value.length, this.fallback.value.length);
		}
	}

	/* ----------------------------------------------------------- the menus */

	colourMenu(evt) {
		const menu = new Menu();
		menu.addItem((i) => i.setTitle('Random').setIcon('dices')
			.onClick(() => this.plugin.setColour(this.file, this.plugin.randomColour().name)));
		menu.addSeparator();
		for (const c of this.plugin.settings.palette) {
			menu.addItem((i) => {
				i.setTitle(c.name);
				i.onClick(() => this.plugin.setColour(this.file, c.name));
				const dot = createDiv('dsn-swatch');
				dot.style.setProperty('--dsn-light', c.light);
				dot.style.setProperty('--dsn-dark', c.dark);
				const iconEl = i.iconEl || (i.dom && i.dom.querySelector('.menu-item-icon'));
				if (iconEl) {
					iconEl.empty();
					iconEl.appendChild(dot);
				}
			});
		}
		menu.addSeparator();
		menu.addItem((i) => i.setTitle('No colour').setIcon('ban')
			.onClick(() => this.plugin.setColour(this.file, '')));
		menu.showAtMouseEvent(evt);
	}

	menu(evt) {
		const menu = new Menu();
		const rec = this.plugin.index.record(this.path);
		const targets = rec ? rec.targets : [];

		menu.addItem((i) => i.setTitle('Open sticky note').setIcon('file')
			.onClick(() => this.openNote(false)));
		menu.addItem((i) => i.setTitle('Open in a new tab').setIcon('file-plus')
			.onClick(() => this.openNote(true)));
		menu.addSeparator();

		/* The tab-group sub task: a sticky note as a saved set of tabs. */
		const tabs = this.plugin.openTabFiles();
		menu.addItem((i) => i
			.setTitle(tabs.length ? `Attach to all open tabs (${tabs.length})` : 'Attach to all open tabs — none open')
			.setIcon('copy-plus')
			.setDisabled(!tabs.length)
			.onClick(() => this.plugin.attachToAll(this.file, tabs)));
		const pinnedTabs = this.plugin.openTabFiles(true);
		menu.addItem((i) => i
			.setTitle(pinnedTabs.length ? `Attach to all pinned tabs (${pinnedTabs.length})` : 'Attach to all pinned tabs — none pinned')
			.setIcon('pin')
			.setDisabled(!pinnedTabs.length)
			.onClick(() => this.plugin.attachToAll(this.file, pinnedTabs)));
		menu.addItem((i) => i
			.setTitle(targets.length ? `Open all attached notes (${targets.length})` : 'Open all attached notes — none')
			.setIcon('panels-top-left')
			.setDisabled(!targets.length)
			.onClick(() => this.plugin.openAllAttached(this.file)));
		menu.addSeparator();

		const pinned = !!(rec && rec.pinned);
		menu.addItem((i) => i.setTitle(pinned ? 'Unpin' : 'Pin').setIcon(pinned ? 'pin-off' : 'pin')
			.onClick(() => this.plugin.togglePinned(this.file)));
		menu.addItem((i) => i.setTitle('Colour…').setIcon('palette')
			.onClick(() => this.colourMenu(evt)));
		if (this.view.heightOf(this.path)) {
			menu.addItem((i) => i.setTitle('Reset the height').setIcon('chevrons-down-up')
				.onClick(() => this.view.setHeight(this.path, null)));
		}
		menu.addSeparator();
		menu.addItem((i) => i.setTitle('Delete the note').setIcon('trash-2')
			.onClick(() => this.plugin.deleteSticky(this.file)));
		menu.showAtMouseEvent(evt);
	}

	openNote(newTab) {
		const leaf = this.app.workspace.getLeaf(newTab ? 'tab' : false);
		leaf.openFile(this.file);
	}

	destroy() {
		if (this.embed) {
			try {
				if (this.app.workspace.activeEditor === this.embed) this.app.workspace.activeEditor = null;
				this.view.removeChild(this.embed);
			} catch (e) { /* already gone */ }
			this.embed = null;
		}
		if (this.fallback) this.saveFallback();
		this.el.detach();
	}
}

/* -------------------------------------------------------------------- view */

/*
 * NOTHING HERE MAY BE CALLED `open`, `actionsEl` OR `headerEl` — or anything else
 * a View already owns. `this.open = []` once shadowed `View.prototype.open` and
 * the panel came up blank with no error. Hence `openPaths`, `toolbarEl`,
 * `topEl`.
 */
class StickyView extends ItemView {
	constructor(leaf, plugin) {
		super(leaf, plugin.app);
		this.plugin = plugin;
		this.cards = new Map();
		this.stuckPaths = new Set();
		/* Notes made here that have nowhere else to show until you move on. */
		this.keepPaths = new Set();
		this.resizing = false;
		this.draggingPath = null;
		this.draftEl = null;
		this.focusAfter = null;
	}

	getViewType() { return VIEW_TYPE; }
	getDisplayText() { return 'Dynamic Sticky Notes'; }
	getIcon() { return 'sticky-note'; }

	async onOpen() {
		this.containerEl.addClass('dsn-panel');
		this.plugin.applyCardFont(this);
		const root = this.contentEl;
		root.empty();
		root.addClass('dsn-root');
		/* The top bar: the filters, then the buttons. */
		this.topEl = root.createDiv('dsn-header');
		this.filterEl = this.topEl.createDiv('dsn-filterbar');
		this.toolbarEl = this.topEl.createDiv('dsn-actions');
		this.bodyEl = root.createDiv('dsn-body');
		this.destroyCards();
		this.gridEl = null;
		this.emptyEl = null;
		this.draftEl = null;

		this.syncStuck();
		this.render();

		/*
		 * Clicking off a card sends it back to reading. Off means outside the card:
		 * its own buttons, its menus and the link suggester keep it editing, and
		 * switching to another app is not a click at all (his picks).
		 */
		if (!this.clickOffBound) {
			this.clickOffBound = true;
			const off = (evt) => {
				const t = evt.target;
				if (!(t instanceof Node)) return;
				if (t instanceof Element && t.closest('.menu, .suggestion-container, .modal-container')) return;
				for (const card of this.cards.values()) {
					if (card.editing && !card.el.contains(t)) card.stopEditing();
				}
			};
			this.registerDomEvent(document, 'mousedown', off, true);
			this.registerDomEvent(document, 'focusin', off, true);
			this.registerEvent(this.app.workspace.on('active-leaf-change', (leaf) => {
				if (leaf === this.leaf) return;
				for (const card of this.cards.values()) card.stopEditing();
			}));
		}
	}

	async onClose() {
		this.destroyCards();
	}

	/* ------------------------------------------------------------- state */

	heightOf(path) {
		const h = this.plugin.settings.state.heights[path];
		return typeof h === 'number' && h > 0 ? h : 0;
	}

	setHeight(path, px) {
		const heights = this.plugin.settings.state.heights;
		if (px) heights[path] = px;
		else delete heights[path];
		this.plugin.queueSave();
		const card = this.cards.get(path);
		if (card) card.applyHeight(this.heightOf(path));
	}

	syncStuck() {
		const stuck = this.plugin.index.stickiesFor(this.plugin.currentFile()).map((f) => f.path);
		this.stuckPaths = new Set(stuck);
	}

	/* ------------------------------------------------------------ header */

	buildHeader() {
		this.toolbarEl.empty();
		const add = (icon, tip, fn) => {
			const b = this.toolbarEl.createDiv('clickable-icon dsn-action');
			setIcon(b, icon);
			b.setAttribute('aria-label', tip);
			b.addEventListener('click', fn);
			return b;
		};
		const target = this.newTarget();
		add('plus', target ? `New sticky note attached to ${target.basename}` : 'New sticky note',
			() => this.plugin.newSticky(this.newTarget()));

		/* One toggle over the cards on screen: collapse them all if any is open. */
		const shown = Array.from(this.cards.keys());
		const anyOpen = shown.some((p) => !this.plugin.isCollapsed(p));
		const fold = add(anyOpen ? 'chevrons-down-up' : 'chevrons-up-down',
			anyOpen ? 'Collapse all' : 'Expand all',
			() => this.plugin.setCollapsedMany(Array.from(this.cards.keys()), anyOpen));
		fold.addClass('dsn-fold-all');
		fold.toggleClass('is-disabled', !shown.length);

		add('more-vertical', 'More', (e) => this.moreMenu(e));

		this.buildFilterBar();
	}

	/* Where a new note goes: attached to the active note while Following is *only*. */
	newTarget() {
		return this.plugin.settings.state.following === 'only' ? this.plugin.currentFile() : null;
	}

	/*
	 * The filters: Following and Pinned, then each flag. Following and the flags
	 * cycle ignored → hidden → only; Pinned is on or off.
	 */
	buildFilterBar() {
		this.filterEl.empty();
		const st = this.plugin.settings.state;
		const button = (icon, cls, state, tip, fn) => {
			const b = this.filterEl.createDiv('clickable-icon dsn-filter ' + cls);
			setIcon(b, icon);
			b.toggleClass('is-hide', state === 'hide');
			b.toggleClass('is-only', state === 'only');
			b.setAttribute('aria-label', tip);
			b.addEventListener('click', fn);
			return b;
		};

		const active = this.plugin.currentFile();
		const on = active ? active.basename : 'the active note';
		button('locate', 'is-following', st.following,
			st.following === 'only' ? `Following: only notes attached to ${on} — click to ignore`
				: st.following === 'hide' ? `Following: every note except those attached to ${on} — click to show only these`
					: 'Following: ignored — click to hide the notes attached to the active note',
			() => this.plugin.cycleFollowing());
		button('pin', 'is-pins', st.pinsShow ? 'only' : null,
			st.pinsShow ? 'Pinned: always shown — click to filter them like the rest'
				: 'Pinned: filtered like the rest — click to always show them',
			() => this.plugin.togglePinsShow());
		this.filterEl.createSpan('dsn-filter-sep');

		const filter = st.filter;
		for (const f of FLAGS) {
			const state = filter[f.value] || null;
			button(f.icon, f.cls, state, state === 'hide' ? `${f.value}: hidden — click to show only these`
				: state === 'only' ? `${f.value}: only these — click to ignore`
					: `${f.value}: ignored — click to hide`,
			() => this.plugin.cycleFilter(f.value));
		}
		if (Object.keys(filter).length) {
			const clear = this.filterEl.createDiv('clickable-icon dsn-filter-clear');
			setIcon(clear, 'filter-x');
			clear.setAttribute('aria-label', 'Clear the flag filters');
			clear.addEventListener('click', () => this.plugin.clearFilter());
		}
	}

	moreMenu(evt) {
		const menu = new Menu();
		menu.addItem((i) => i.setTitle('Open the base in a new tab').setIcon('layout-list')
			.onClick(() => this.plugin.openBaseInTab()));
		menu.addSeparator();
		menu.addItem((i) => i.setTitle('Collect the empty sticky notes').setIcon('trash-2')
			.onClick(() => this.plugin.collectGarbage(false)));
		menu.showAtMouseEvent(evt);
	}

	/* ------------------------------------------------------------ render */

	/* The cards first: the collapse-all button reads which are on screen. */
	render() {
		this.renderNotes();
		this.buildHeader();
	}

	/* Cards are reconciled, never redrawn — each one owns a live CodeMirror. */
	renderNotes() {
		const grid = this.ensureGrid();
		const want = this.plugin.visibleFor(this.keepPaths);

		for (const [path, card] of Array.from(this.cards)) {
			if (want.indexOf(path) < 0) {
				card.destroy();
				this.cards.delete(path);
			}
		}
		for (const path of want) {
			if (!this.cards.has(path)) {
				const file = this.plugin.index.fileAt(path);
				if (file) this.cards.set(path, new Card(this, file));
			}
		}
		for (const path of want) {
			const card = this.cards.get(path);
			if (card) card.refresh();
		}

		/*
		 * Reorder only when the order differs. `appendChild` on a node already in
		 * place is still a remove and an insert, which blurs a focused editor.
		 */
		const els = want.map((p) => this.cards.get(p)).filter(Boolean).map((c) => c.el);
		const current = Array.from(grid.children).filter((el) => el.hasClass('dsn-card') && !el.hasClass('is-draft'));
		if (!this.resizing && !sameList(current, els)) els.forEach((el) => grid.appendChild(el));

		this.renderEmptyState(grid, want.length);
		this.renderDraft(grid);

		/*
		 * A note just made is not a sticky note to the index until Obsidian has read
		 * its properties, so its card can arrive a render later. The request waits
		 * for it, for a few seconds at most.
		 */
		if (this.focusAfter) {
			const card = this.cards.get(this.focusAfter);
			if (!this.focusAfterAt) this.focusAfterAt = Date.now();
			if (card || Date.now() - this.focusAfterAt > 5000) {
				this.focusAfter = null;
				this.focusAfterAt = 0;
			}
			if (card) window.setTimeout(() => card.focusEnd(), 30);
		}
	}

	/*
	 * The blank sticky note, always last (his answer, 2026-10-31). A textarea
	 * because there is no file yet; the first keystroke makes the note — attached
	 * to the active file while Following is *only*, to nothing otherwise.
	 */
	renderDraft(grid) {
		const active = this.newTarget();
		const want = !this.plugin.settings.plusOnly && !this.creatingDraft;
		if (!want) {
			if (this.draftEl) {
				this.draftEl.detach();
				this.draftEl = null;
			}
			return;
		}
		const label = active ? `New — attaches to ${active.basename}` : 'New sticky note';
		if (this.draftEl) {
			this.draftTitleEl.setText(label);
			if (grid.lastElementChild !== this.draftEl) grid.appendChild(this.draftEl);
			return;
		}
		const el = createDiv('dsn-card is-draft');
		this.draftEl = el;
		if (this.draftHeight) el.style.setProperty('--dsn-card-height', this.draftHeight + 'px');
		const head = el.createDiv('dsn-card-head');
		this.draftTitleEl = head.createDiv('dsn-card-row dsn-draft-title');
		this.draftTitleEl.setText(label);
		const body = el.createDiv('dsn-card-body');
		const ta = body.createEl('textarea', { cls: 'dsn-fallback' });
		ta.placeholder = 'Write a thought…';
		const colour = this.plugin.colourForNew();
		if (colour) {
			el.style.setProperty('--dsn-light', colour.light);
			el.style.setProperty('--dsn-dark', colour.dark);
			el.addClass('has-colour');
		}
		ta.addEventListener('input', () => this.promoteDraft(ta, colour));

		const grip = el.createDiv('dsn-card-grip');
		grip.setAttribute('aria-label', 'Drag to resize');
		grip.addEventListener('pointerdown', (e) => this.resizeDraft(e, el, grip));

		grid.appendChild(el);
	}

	resizeDraft(evt, el, grip) {
		evt.preventDefault();
		const startY = evt.clientY;
		const startH = el.getBoundingClientRect().height;
		this.resizing = true;
		el.addClass('is-resizing');
		document.body.addClass('dsn-resizing');
		try {
			grip.setPointerCapture(evt.pointerId);
		} catch (e) { /* no capture; the listeners still fire */ }
		const move = (ev) => {
			this.draftHeight = clampHeight(startH + (ev.clientY - startY));
			el.style.setProperty('--dsn-card-height', this.draftHeight + 'px');
		};
		const done = (ev) => {
			grip.removeEventListener('pointermove', move);
			try {
				grip.releasePointerCapture(ev.pointerId);
			} catch (e) { /* never captured */ }
			this.resizing = false;
			el.removeClass('is-resizing');
			document.body.removeClass('dsn-resizing');
		};
		grip.addEventListener('pointermove', move);
		grip.addEventListener('pointerup', done, { once: true });
		grip.addEventListener('pointercancel', done, { once: true });
	}

	async promoteDraft(ta, colour) {
		if (this.creatingDraft) return;
		this.creatingDraft = true;
		const target = this.newTarget();
		try {
			const file = await this.plugin.createSticky(target, colour ? colour.name : '');
			const text = ta.value;
			if (text.trim()) {
				await this.app.vault.process(file, (raw) => {
					const info = getFrontMatterInfo(raw);
					const head = raw.slice(0, info.contentStart);
					return head + (head.endsWith('\n') ? '' : '\n') + text;
				});
			}
			this.plugin.index.invalidate();
			if (this.draftEl) {
				this.draftEl.detach();
				this.draftEl = null;
			}
			this.creatingDraft = false;
			if (this.draftHeight) {
				this.plugin.settings.state.heights[file.path] = this.draftHeight;
				this.draftHeight = 0;
			}
			this.plugin.placeNew(file.path);
			/* Shown until you move on, whatever the filters say. */
			this.keepPaths.add(file.path);
			this.focusAfter = file.path;
			this.syncStuck();
			this.render();
		} catch (e) {
			this.creatingDraft = false;
			console.error('Dynamic Sticky Notes: could not create the sticky note', e);
			new Notice('Dynamic Sticky Notes: could not create the sticky note — see the console.');
		}
	}

	renderEmptyState(grid, count) {
		if (this.emptyEl) {
			this.emptyEl.detach();
			this.emptyEl = null;
		}
		if (count) return;
		const st = this.plugin.settings.state;
		const flagged = Object.keys(st.filter).length > 0;
		let text;
		if (st.following === 'only' && !this.plugin.currentFile()) text = 'Open a note to see its sticky notes.';
		else if (flagged) text = 'No sticky note matches the filters.';
		else if (st.following === 'only') text = 'No sticky note attached to this note.';
		else if (st.following === 'hide') text = 'No sticky note outside this note.';
		else text = 'No sticky notes yet.';
		this.emptyEl = grid.createDiv('dsn-empty');
		this.emptyEl.setText(text);
	}

	/* "Is it still in *this* body" — a detached subtree still has parents. */
	ensureGrid() {
		if (this.gridEl && this.gridEl.parentElement !== this.bodyEl) this.gridEl = null;
		if (!this.gridEl) {
			this.bodyEl.empty();
			this.emptyEl = null;
			this.draftEl = null;
			this.gridEl = this.bodyEl.createDiv('dsn-grid');
		}
		this.gridEl.style.setProperty('--dsn-cols', String(this.plugin.settings.columns));
		this.gridEl.style.setProperty('--dsn-card-height', this.plugin.settings.cardHeight + 'px');
		return this.gridEl;
	}

	/* ------------------------------------------------------ drag to reorder */

	onCardDragOver(e, card) {
		if (!this.draggingPath) return;
		e.preventDefault();
		e.stopPropagation();
		if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
		const after = this.dropAfter(e, card);
		for (const c of this.cards.values()) {
			c.el.toggleClass('is-drop-before', c === card && !after && c.path !== this.draggingPath);
			c.el.toggleClass('is-drop-after', c === card && after && c.path !== this.draggingPath);
		}
	}

	onCardDrop(e, card) {
		if (!this.draggingPath) return;
		e.preventDefault();
		e.stopPropagation();
		const path = this.draggingPath;
		const after = this.dropAfter(e, card);
		this.endDrag();
		if (path !== card.path) this.plugin.moveCard(path, card.path, after);
	}

	dropAfter(e, card) {
		const r = card.el.getBoundingClientRect();
		return e.clientY > r.top + r.height / 2;
	}

	endDrag() {
		this.draggingPath = null;
		for (const c of this.cards.values()) {
			c.el.removeClass('is-drop-before');
			c.el.removeClass('is-drop-after');
		}
	}

	destroyCards() {
		for (const card of this.cards.values()) card.destroy();
		this.cards.clear();
	}

	/* -------------------------------------------------- what moves the view */

	onActiveFileChanged() {
		this.keepPaths.clear();
		this.syncStuck();
		this.render();
	}

	renamePath(oldPath, newPath) {
		if (oldPath === newPath) return;
		if (this.keepPaths.has(oldPath)) {
			this.keepPaths.delete(oldPath);
			this.keepPaths.add(newPath);
		}
		const card = this.cards.get(oldPath);
		if (card) {
			this.cards.delete(oldPath);
			this.cards.set(newPath, card);
		}
	}

	onVaultChanged() {
		this.syncStuck();
		for (const p of Array.from(this.keepPaths)) if (!this.plugin.index.has(p)) this.keepPaths.delete(p);
		this.render();
	}
}

/* ---------------------------------------------------------------- settings */

class StickySettingsTab extends PluginSettingTab {
	constructor(app, plugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display() {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl).setName('The notes view').setHeading();

		new Setting(containerEl)
			.setName('Columns')
			.setDesc('How many sticky notes sit side by side in the grid.')
			.addSlider((s) => s.setLimits(1, 4, 1).setValue(this.plugin.settings.columns).setDynamicTooltip()
				.onChange(async (v) => {
					this.plugin.settings.columns = v;
					await this.plugin.saveSettings();
					this.plugin.eachView((view) => view.render());
				}));

		new Setting(containerEl)
			.setName('Sticky note height')
			.setDesc('In pixels, for a card nobody has dragged yet — the corner grip resizes one '
				+ 'card on its own, and double-clicking the grip gives it back to this.')
			.addSlider((s) => s.setLimits(100, 500, 10).setValue(this.plugin.settings.cardHeight).setDynamicTooltip()
				.onChange(async (v) => {
					this.plugin.settings.cardHeight = v;
					await this.plugin.saveSettings();
					this.plugin.eachView((view) => view.render());
				}));

		new Setting(containerEl)
			.setName('Make sticky notes only with the + button')
			.setDesc('On: no blank card waits in the panel; press + to make a sticky note, attached to '
				+ 'the active note while Following is set to only, and to nothing otherwise. Off: a blank '
				+ 'card waits at the end of the panel and becomes a note when you write in it.')
			.addToggle((t) => t.setValue(this.plugin.settings.plusOnly).onChange(async (v) => {
				this.plugin.settings.plusOnly = v;
				await this.plugin.saveSettings();
				this.plugin.eachView((view) => view.render());
			}));

		new Setting(containerEl)
			.setName("Highlight the active note's sticky notes")
			.addToggle((t) => t.setValue(this.plugin.settings.highlightStuck).onChange(async (v) => {
				this.plugin.settings.highlightStuck = v;
				await this.plugin.saveSettings();
				this.plugin.eachView((view) => view.render());
			}));

		new Setting(containerEl).setName('Font').setHeading();

		const sample = createDiv('dsn-font-sample');
		const drawSample = () => {
			const st = this.plugin.settings;
			sample.toggle(!!st.cardFont);
			sample.style.fontFamily = cardFontStack(st.cardFontName);
			sample.empty();
			sample.createDiv({ text: 'The quick brown fox — àéîôü ç 0123' });
			const name = cleanFontName(st.cardFontName);
			const ok = fontRenders(name);
			sample.createDiv({
				cls: 'dsn-font-sample-note' + (ok ? '' : ' is-missing'),
				text: !name ? "Obsidian's default font."
					: ok ? 'This font is installed.'
					: "This font was not found, so Obsidian's default is used instead.",
			});
		};
		const refreshFont = () => {
			drawSample();
			this.plugin.eachView((view) => this.plugin.applyCardFont(view));
		};

		new Setting(containerEl)
			.setName('Use one font for sticky notes')
			.setDesc('The text in every card uses the font below, whatever the theme. Code keeps its own font.')
			.addToggle((t) => t.setValue(this.plugin.settings.cardFont).onChange(async (v) => {
				this.plugin.settings.cardFont = v;
				await this.plugin.saveSettings();
				fontRow.settingEl.toggle(v);
				refreshFont();
			}));

		const fontRow = new Setting(containerEl)
			.setName('Font name')
			.setDesc("The font's name, as installed. Leave it empty for Obsidian's default font.")
			.addText((t) => t.setPlaceholder("Obsidian's default").setValue(this.plugin.settings.cardFontName)
				.onChange(async (v) => {
					this.plugin.settings.cardFontName = v;
					await this.plugin.saveSettings();
					refreshFont();
				}));
		fontRow.settingEl.toggle(!!this.plugin.settings.cardFont);

		new Setting(containerEl)
			.setName('Font size')
			.setDesc('The size of the text in every card, in pixels. Headings and code grow and shrink with it.')
			.addSlider((sl) => sl.setLimits(MIN_FONT_SIZE, MAX_FONT_SIZE, 1)
				.setValue(clampFontSize(this.plugin.settings.cardFontSize)).setDynamicTooltip()
				.onChange(async (v) => {
					this.plugin.settings.cardFontSize = v;
					await this.plugin.saveSettings();
					sample.style.fontSize = v + 'px';
					this.plugin.eachView((view) => this.plugin.applyCardFont(view));
				}));
		containerEl.appendChild(sample);
		sample.style.fontSize = clampFontSize(this.plugin.settings.cardFontSize) + 'px';
		drawSample();

		new Setting(containerEl).setName('Colour').setHeading();

		new Setting(containerEl)
			.setName('Colour of a new sticky note')
			.addDropdown((d) => {
				d.addOption(RANDOM, 'Random');
				d.addOption('', 'No colour');
				for (const c of this.plugin.settings.palette) d.addOption(c.name, c.name);
				d.setValue(this.plugin.settings.newColour);
				d.onChange(async (v) => {
					this.plugin.settings.newColour = v;
					await this.plugin.saveSettings();
				});
			});

		const pal = containerEl.createDiv('dsn-palette-settings');
		this.plugin.settings.palette.forEach((c, idx) => {
			const row = new Setting(pal).setClass('dsn-palette-row');
			row.addText((t) => t.setPlaceholder('Name').setValue(c.name).onChange(async (v) => {
				c.name = v;
				await this.plugin.saveSettings();
			}));
			row.addColorPicker((p) => p.setValue(c.light).onChange(async (v) => {
				c.light = v;
				await this.plugin.saveSettings();
				this.plugin.eachView((view) => view.render());
			}));
			row.addColorPicker((p) => p.setValue(c.dark).onChange(async (v) => {
				c.dark = v;
				await this.plugin.saveSettings();
				this.plugin.eachView((view) => view.render());
			}));
			row.addExtraButton((b) => b.setIcon('trash-2').setTooltip('Remove').onClick(async () => {
				this.plugin.settings.palette.splice(idx, 1);
				await this.plugin.saveSettings();
				this.display();
			}));
		});
		new Setting(pal).addButton((b) => b.setButtonText('Add a colour').onClick(async () => {
			this.plugin.settings.palette.push({ name: 'New', light: '#eeeeee', dark: '#333333' });
			await this.plugin.saveSettings();
			this.display();
		}));
		pal.createDiv('setting-item-description').setText(
			'The name is what goes in the frontmatter — the two swatches are the light and the dark '
			+ 'theme. Adding these names under `possible values` on your ∘ color note is what makes '
			+ 'them offered when you type the property by hand; this plugin never writes there.');

		new Setting(containerEl).setName('Housekeeping').setHeading();

		new Setting(containerEl)
			.setName('Collect the empty sticky notes')
			.setDesc('A sticky note with no text, stuck to nothing, not pinned and linked to by nothing is '
				+ 'deleted once it is off the screen. It goes to your usual deleted-files destination.')
			.addToggle((t) => t.setValue(this.plugin.settings.collectGarbage).onChange(async (v) => {
				this.plugin.settings.collectGarbage = v;
				await this.plugin.saveSettings();
			}));

		new Setting(containerEl)
			.setName('Collect them even when they are stuck to a file')
			.setDesc('Off, an empty sticky note is kept for ever once it is stuck to something. On, only '
				+ 'the text matters.')
			.addToggle((t) => t.setValue(this.plugin.settings.collectAttached).onChange(async (v) => {
				this.plugin.settings.collectAttached = v;
				await this.plugin.saveSettings();
			}));

		new Setting(containerEl).setName('Where things are').setHeading();

		const text = (name, desc, key, ph) => new Setting(containerEl).setName(name).setDesc(desc)
			.addText((t) => t.setPlaceholder(ph || '').setValue(this.plugin.settings[key])
				.onChange(async (v) => {
					this.plugin.settings[key] = v.trim();
					this.plugin.index.invalidate();
					await this.plugin.saveSettings();
				}));

		text('Folder for new sticky notes', 'Left empty, they go to the vault root.', 'folder');
		text('Template', 'Poured into every new sticky note, Templater commands included.', 'templatePath');
		text('Base', 'The base that the ⋮ menu of the panel opens in a new tab.', 'basePath');
		text('Name format', 'A Moment format. New sticky notes are named after the moment they were made.',
			'nameFormat');

		new Setting(containerEl).setName('The schema').setHeading();
		containerEl.createDiv('setting-item-description').setText(
			'What this plugin reads out of your notes. These are the OOF names, and nothing here '
			+ 'depends on the OOF plugins being installed.');

		text('Class property', 'The property naming a note\'s class.', 'isAProperty', 'is a');
		text('Sticky note class', 'The class a sticky note is an instance of.', 'stickyClass', 'Sticky Note');
		text('Attached-to property', 'The property on a sticky note linking to what it is attached to.',
			'fileProperty', 'attached to');
		text('Colour property', 'Where the colour name is kept.', 'colorProperty', 'color');
		text('Pinned property', 'A checkbox. Pinned sticky notes are always shown, at the top.',
			'pinnedProperty', 'pinned');
		text('Flags property', 'A list holding the flags: ' + FLAGS.map((f) => f.value).join(', ') + '.',
			'flagsProperty', 'flags');
	}
}

/* ------------------------------------------------------------------ plugin */

module.exports = class DynamicStickyNotesPlugin extends Plugin {
	async onload() {
		await this.loadSettings();
		this.index = new Index(this);
		this.activeFile = this.app.workspace.getActiveFile();
		/* path -> { past, future }; this session only (his answer, 2026-10-31). */
		this.histories = new Map();

		this.registerView(VIEW_TYPE, (leaf) => new StickyView(leaf, this));
		this.addSettingTab(new StickySettingsTab(this.app, this));

		this.addRibbonIcon('sticky-note', 'Dynamic Sticky Notes', () => this.activateView());

		this.addCommand({
			id: 'open-panel',
			name: 'Open the panel',
			callback: () => this.activateView(),
		});
		this.addCommand({
			id: 'new-for-current-file',
			name: 'New sticky note for the current file',
			callback: () => this.newSticky(this.app.workspace.getActiveFile()),
		});
		this.addCommand({
			id: 'new-sticky',
			name: 'New sticky note',
			callback: () => this.newSticky(null),
		});
		this.addCommand({
			id: 'collect-garbage',
			name: 'Collect the empty sticky notes',
			callback: () => this.collectGarbage(false),
		});

		/*
		 * Two events, one guard. Clicking back into a note you already have open
		 * fires no `file-open` — only the leaf changed.
		 */
		this.registerEvent(this.app.workspace.on('file-open', () => this.onActiveChanged()));
		this.registerEvent(this.app.workspace.on('active-leaf-change', (leaf) => {
			if (this.isNoteLeaf(leaf)) this.onActiveChanged();
		}));

		this.registerEvent(this.app.metadataCache.on('changed', (file) => this.onVaultChanged(file)));
		this.registerEvent(this.app.vault.on('delete', () => this.onVaultChanged(null)));
		this.registerEvent(this.app.vault.on('rename', (file, oldPath) => {
			this.renamePath(oldPath, file.path);
			this.onVaultChanged(null);
		}));
		this.registerEvent(this.app.vault.on('create', () => this.index.invalidate()));

		this.app.workspace.onLayoutReady(() => {
			this.index.invalidate();
			this.onActiveChanged();
			/* Registered and guarded: a bare `setTimeout` outlives `onunload`, and this one deletes. */
			this.registerInterval(window.setTimeout(() => {
				if (this._loaded) this.collectGarbage(true);
			}, 6000));
		});
	}

	onunload() {
		window.clearTimeout(this.saveTimer);
		window.clearTimeout(this.changeTimer);
	}

	/* ------------------------------------------------------------ settings */

	/*
	 * v2.0.0 retired three pieces of state — `open`, `pinned` and `trash` — with
	 * the Notes and Trash views. A pin is the note's own `pinned:` now.
	 */
	async loadSettings() {
		const data = await this.loadData();
		this.settings = Object.assign({}, DEFAULT_SETTINGS, data || {});
		delete this.settings.trashLimit;
		/* `blankCard` is retired rather than read: v2.3.0 asks for the opposite by default. */
		delete this.settings.blankCard;
		const old = (data && data.state) || {};
		const st = defaultState();
		if (Array.isArray(old.order)) st.order = old.order.slice();
		if (old.heights && typeof old.heights === 'object') st.heights = Object.assign({}, old.heights);
		if (old.collapsed && typeof old.collapsed === 'object') st.collapsed = Object.assign({}, old.collapsed);
		if ('following' in old) st.following = old.following === 'only' || old.following === 'hide' ? old.following : null;
		if (typeof old.pinsShow === 'boolean') st.pinsShow = old.pinsShow;
		if (old.filter && typeof old.filter === 'object') st.filter = cleanFilter(old.filter);
		/*
		 * v2.4.0 retired the modes. What was on screen is kept: Filter mode is
		 * Following ignored, Follow (and Base) is Following *only*, and the set of
		 * flag filters of that mode becomes the one set.
		 */
		if (old.mode && !('following' in old)) {
			st.following = old.mode === 'filter' ? null : 'only';
			const set = old.filters && old.filters[old.mode === 'follow' ? 'follow' : 'filter'];
			if (set && typeof set === 'object') st.filter = cleanFilter(set);
		}
		this.settings.state = st;
		if (!Array.isArray(this.settings.palette) || !this.settings.palette.length) {
			this.settings.palette = DEFAULT_PALETTE.map((c) => Object.assign({}, c));
		}
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	/* State changes are frequent and worth nothing individually. */
	queueSave() {
		window.clearTimeout(this.saveTimer);
		this.saveTimer = window.setTimeout(() => this.saveSettings(), 500);
	}

	/* ---------------------------------------------------------------- view */

	eachView(fn) {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
			if (leaf.view instanceof StickyView) fn(leaf.view);
		}
	}

	/*
	 * A class and a variable on the view's own container, read by styles.css,
	 * rather than a <style> of ours: styles.css is in every window, so a panel
	 * moved to a pop-out keeps the font.
	 */
	applyCardFont(view) {
		const on = !!this.settings.cardFont;
		view.containerEl.toggleClass('dsn-font-on', on);
		if (on) view.containerEl.style.setProperty('--dsn-card-font', cardFontStack(this.settings.cardFontName));
		else view.containerEl.style.removeProperty('--dsn-card-font');
		view.containerEl.style.setProperty('--dsn-card-size', clampFontSize(this.settings.cardFontSize) + 'px');
	}

	renderViews() {
		this.eachView((view) => view.render());
	}

	async activateView() {
		const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE);
		if (existing.length) {
			this.app.workspace.revealLeaf(existing[0]);
			return existing[0].view;
		}
		const leaf = this.app.workspace.getRightLeaf(false);
		await leaf.setViewState({ type: VIEW_TYPE, active: true });
		this.app.workspace.revealLeaf(leaf);
		return leaf.view;
	}

	/* The file the panel is about; a null is filled in once, from whatever the workspace had. */
	currentFile() {
		if (!this.activeFile) this.activeFile = this.app.workspace.getActiveFile();
		return this.activeFile;
	}

	isNoteLeaf(leaf) {
		const view = leaf && leaf.view;
		if (!view || !(view.file instanceof TFile)) return false;
		if (typeof leaf.getRoot !== 'function') return true;
		return leaf.getRoot() === this.app.workspace.rootSplit;
	}

	onActiveChanged() {
		this.sweepSoon();
		const file = this.app.workspace.getActiveFile();
		/* No active file is a sidebar leaf becoming active, not you leaving the note. */
		if (!file) return;
		/* A sticky note opened in the main area does not become the note the panel follows. */
		if (this.index.has(file.path)) return;
		this.activeFile = file;
		this.eachView((view) => view.onActiveFileChanged());
	}

	onVaultChanged() {
		this.index.invalidate();
		window.clearTimeout(this.changeTimer);
		this.changeTimer = window.setTimeout(() => {
			this.eachView((view) => view.onVaultChanged());
		}, 120);
	}

	/* ------------------------------------------------------ filters, order */

	cycleFilter(value) {
		const filter = this.settings.state.filter;
		const next = nextFilterState(filter[value]);
		if (next) filter[value] = next;
		else delete filter[value];
		this.queueSave();
		this.renderViews();
	}

	clearFilter() {
		this.settings.state.filter = {};
		this.queueSave();
		this.renderViews();
	}

	/* Ignored → every note except those → only those, like a flag. */
	cycleFollowing() {
		const st = this.settings.state;
		st.following = nextFilterState(st.following);
		this.queueSave();
		this.renderViews();
	}

	togglePinsShow() {
		const st = this.settings.state;
		st.pinsShow = !st.pinsShow;
		this.queueSave();
		this.renderViews();
	}

	/* The paths the filters let through, in the order they are drawn. */
	visibleFor(keep) {
		const records = this.index.records();
		const order = reconcileOrder(this.settings.state.order, records.map((r) => r.path),
			(p) => { const f = this.index.fileAt(p); return f ? f.stat.ctime : 0; });
		if (!sameList(order, this.settings.state.order)) {
			this.settings.state.order = order;
			this.queueSave();
		}
		const active = this.currentFile();
		const st = this.settings.state;
		const paths = visiblePaths(records, {
			activePath: active ? active.path : null,
			following: st.following,
			pinsShow: st.pinsShow,
			filter: st.filter,
			keep,
		});
		const pinned = new Set(records.filter((r) => r.pinned).map((r) => r.path));
		return sortByOrder(paths, order, pinned);
	}

	/* A new note goes to the top of the order. */
	placeNew(path) {
		const order = this.settings.state.order.filter((p) => p !== path);
		order.unshift(path);
		this.settings.state.order = order;
		this.queueSave();
	}

	moveCard(path, target, after) {
		this.settings.state.order = moveInOrder(this.settings.state.order, path, target, after);
		this.queueSave();
		this.renderViews();
	}

	isCollapsed(path) {
		return !!this.settings.state.collapsed[path];
	}

	setCollapsed(path, on) {
		this.setCollapsedMany([path], on);
	}

	/* The cards are refreshed in place, and the header so the collapse-all button turns over. */
	setCollapsedMany(paths, on) {
		const st = this.settings.state;
		for (const path of paths) {
			if (on) st.collapsed[path] = true;
			else delete st.collapsed[path];
		}
		this.queueSave();
		this.eachView((view) => {
			for (const path of paths) {
				const card = view.cards.get(path);
				if (!card) continue;
				if (on) card.stopEditing();
				card.refresh();
			}
			view.buildHeader();
		});
	}

	renamePath(oldPath, newPath) {
		if (oldPath === newPath) return;
		const st = this.settings.state;
		const i = st.order.indexOf(oldPath);
		if (i >= 0) st.order[i] = newPath;
		if (st.heights[oldPath]) {
			st.heights[newPath] = st.heights[oldPath];
			delete st.heights[oldPath];
		}
		if (st.collapsed[oldPath]) {
			st.collapsed[newPath] = true;
			delete st.collapsed[oldPath];
		}
		if (this.histories.has(oldPath)) {
			this.histories.set(newPath, this.histories.get(oldPath));
			this.histories.delete(oldPath);
		}
		this.eachView((view) => view.renamePath(oldPath, newPath));
		this.queueSave();
	}

	/* -------------------------------------------------- attachments and flags */

	historyOf(path) {
		let h = this.histories.get(path);
		if (!h) {
			h = { past: [], future: [] };
			this.histories.set(path, h);
		}
		return h;
	}

	/* What undo restores: the two lists, exactly as written in the frontmatter. */
	snapshot(fm) {
		const s = this.settings;
		return {
			attached: toList(fm[s.fileProperty]).map(String),
			flags: toList(fm[s.flagsProperty]).map(String),
		};
	}

	/*
	 * Every attachment or flag change goes through here, so each one is a step
	 * undo can take back. The "before" is read inside `processFrontMatter`, off
	 * the file itself, so two quick clicks can never record a stale state.
	 */
	async changeSticky(file, mutate) {
		let before = null;
		let after = null;
		await this.app.fileManager.processFrontMatter(file, (fm) => {
			before = this.snapshot(fm);
			mutate(fm);
			after = this.snapshot(fm);
		});
		if (before && after && JSON.stringify(before) !== JSON.stringify(after)) {
			const h = this.historyOf(file.path);
			h.past.push(before);
			if (h.past.length > HISTORY_LIMIT) h.past.shift();
			h.future = [];
		}
		this.afterWrite();
	}

	async stepHistory(file, from, to) {
		const h = this.historyOf(file.path);
		const snap = h[from].pop();
		if (!snap) return;
		const s = this.settings;
		await this.app.fileManager.processFrontMatter(file, (fm) => {
			h[to].push(this.snapshot(fm));
			fm[s.fileProperty] = listOrNull(snap.attached);
			fm[s.flagsProperty] = listOrNull(snap.flags);
		});
		this.afterWrite();
	}

	undo(file) { return this.stepHistory(file, 'past', 'future'); }
	redo(file) { return this.stepHistory(file, 'future', 'past'); }

	afterWrite() {
		this.index.invalidate();
		this.eachView((view) => view.onVaultChanged());
	}

	linkTo(target, from) {
		return `[[${this.app.metadataCache.fileToLinktext(target, from.path)}]]`;
	}

	resolves(entry, sourcePath) {
		const dest = this.app.metadataCache.getFirstLinkpathDest(linkPath(entry), sourcePath);
		return dest ? dest.path : null;
	}

	/* Several targets in one step, so one undo takes them all back. */
	attach(sticky, targets) {
		const s = this.settings;
		return this.changeSticky(sticky, (fm) => {
			const list = toList(fm[s.fileProperty]);
			for (const t of targets) {
				if (!t || t.path === sticky.path) continue;
				if (list.some((v) => this.resolves(v, sticky.path) === t.path)) continue;
				list.push(this.linkTo(t, sticky));
			}
			fm[s.fileProperty] = listOrNull(list);
		});
	}

	attachToActive(sticky) {
		const active = this.currentFile();
		if (!active) {
			new Notice('Dynamic Sticky Notes: there is no active note to attach to.');
			return;
		}
		return this.attach(sticky, [active]);
	}

	attachToAll(sticky, files) {
		return this.attach(sticky, files || this.openTabFiles());
	}

	/* `entry` is a record from `Index.attachedOf` — resolved by path, or by its raw text. */
	detach(sticky, entry) {
		const s = this.settings;
		return this.changeSticky(sticky, (fm) => {
			const list = toList(fm[s.fileProperty]).filter((v) => (entry.path
				? this.resolves(v, sticky.path) !== entry.path
				: String(v) !== entry.raw));
			fm[s.fileProperty] = listOrNull(list);
		});
	}

	/* Kept for the commands' old wording: one link added or removed. */
	setStuck(sticky, target, stick) {
		if (stick) return this.attach(sticky, [target]);
		return this.detach(sticky, { path: target.path, raw: '' });
	}

	toggleFlag(sticky, value) {
		const key = this.settings.flagsProperty;
		return this.changeSticky(sticky, (fm) => {
			fm[key] = listOrNull(toggleFlag(fm[key], value));
		});
	}

	async togglePinned(sticky) {
		const key = this.settings.pinnedProperty;
		await this.app.fileManager.processFrontMatter(sticky, (fm) => {
			fm[key] = !isTrue(fm[key]);
		});
		this.afterWrite();
	}

	/* ------------------------------------------------------------- tab groups */

	/*
	 * Every note open in a tab of the main area or a pop-out window — deferred
	 * tabs included, which is why the file is read off the view state when the
	 * view has not been built. Sidebars and sticky notes themselves are left out.
	 * `pinnedOnly`: only the tabs pinned in Obsidian.
	 */
	openTabFiles(pinnedOnly) {
		const ws = this.app.workspace;
		const out = [];
		const seen = new Set();
		ws.iterateAllLeaves((leaf) => {
			const root = typeof leaf.getRoot === 'function' ? leaf.getRoot() : null;
			if (root && (root === ws.leftSplit || root === ws.rightSplit)) return;
			const vs = typeof leaf.getViewState === 'function' ? leaf.getViewState() : null;
			if (pinnedOnly && !(leaf.pinned || (vs && vs.pinned))) return;
			let file = leaf.view && leaf.view.file instanceof TFile ? leaf.view.file : null;
			if (!file) {
				const p = vs && vs.state && vs.state.file;
				const f = p ? this.app.vault.getAbstractFileByPath(p) : null;
				if (f instanceof TFile) file = f;
			}
			if (!file || file.extension !== 'md' || seen.has(file.path)) return;
			if (this.index.has(file.path)) return;
			seen.add(file.path);
			out.push(file);
		});
		return out;
	}

	/* Opens each attached note in a new tab, unless it is open already. */
	openAllAttached(sticky) {
		const open = new Set(this.openTabFiles().map((f) => f.path));
		let n = 0;
		for (const p of this.index.targetsFor(sticky.path)) {
			if (open.has(p)) continue;
			const f = this.app.vault.getAbstractFileByPath(p);
			if (!(f instanceof TFile)) continue;
			this.app.workspace.getLeaf('tab').openFile(f, { active: false });
			n++;
		}
		if (!n) new Notice('Dynamic Sticky Notes: every attached note is already open.');
	}

	openPath(path, newTab) {
		const f = this.app.vault.getAbstractFileByPath(path);
		if (f instanceof TFile) this.app.workspace.getLeaf(newTab ? 'tab' : false).openFile(f);
	}

	/* -------------------------------------------------------------- colour */

	colourNamed(name) {
		if (!name) return null;
		return this.settings.palette.find((c) => eq(c.name, linkName(name))) || null;
	}

	randomColour() {
		const p = this.settings.palette;
		return p[Math.floor(Math.random() * p.length)];
	}

	colourForNew() {
		const choice = this.settings.newColour;
		if (choice === RANDOM) return this.randomColour();
		if (!choice) return null;
		return this.colourNamed(choice);
	}

	async setColour(file, name) {
		await this.app.fileManager.processFrontMatter(file, (fm) => {
			if (name) fm[this.settings.colorProperty] = name;
			else delete fm[this.settings.colorProperty];
		});
		this.index.invalidate();
		this.renderViews();
	}

	/* --------------------------------------------------- creating and linking */

	async ensureFolder(path) {
		if (!path) return;
		const p = normalizePath(path);
		if (this.app.vault.getAbstractFileByPath(p) instanceof TFolder) return;
		try {
			await this.app.vault.createFolder(p);
		} catch (e) { /* raced, or exists */ }
	}

	uniqueName() {
		const fmt = this.settings.nameFormat || 'YYYY-MM-DD HH.mm.ss';
		const stamp = window.moment().format(fmt);
		const folder = this.settings.folder ? normalizePath(this.settings.folder) + '/' : '';
		let name = stamp;
		let n = 2;
		while (this.app.vault.getAbstractFileByPath(folder + name + '.md')) name = stamp + ' ' + (n++);
		return folder + name + '.md';
	}

	/* Create, pour the template, then write the keys that are ours. */
	async createSticky(target, colourName) {
		await this.ensureFolder(this.settings.folder);
		const path = this.uniqueName();
		const file = await this.app.vault.create(path, '');

		const tplPath = this.settings.templatePath;
		const tpl = tplPath ? this.app.vault.getAbstractFileByPath(normalizePath(tplPath)) : null;
		if (tpl instanceof TFile) {
			try {
				await pourTemplate(this.app, tpl, file);
			} catch (e) {
				console.error('Dynamic Sticky Notes: the template could not be poured', e);
			}
		}

		const s = this.settings;
		await this.app.fileManager.processFrontMatter(file, (fm) => {
			const isa = toList(fm[s.isAProperty]);
			if (!isa.some((v) => eq(linkName(v), s.stickyClass))) {
				isa.push(`[[${s.stickyClass}]]`);
				fm[s.isAProperty] = isa;
			}
			if (target) {
				const list = toList(fm[s.fileProperty]);
				list.push(this.linkTo(target, file));
				fm[s.fileProperty] = list;
			}
			if (colourName) fm[s.colorProperty] = colourName;
		});
		this.index.invalidate();
		return file;
	}

	/* The button and the commands: make one, and put it at the top of the view. */
	async newSticky(target) {
		const colour = this.colourForNew();
		let file;
		try {
			file = await this.createSticky(target, colour ? colour.name : '');
		} catch (e) {
			console.error('Dynamic Sticky Notes: could not create the sticky note', e);
			new Notice('Dynamic Sticky Notes: could not create the sticky note — see the console.');
			return;
		}
		await this.activateView();
		this.index.invalidate();
		this.placeNew(file.path);
		this.eachView((v) => {
			/* Shown until you move on, whatever the filters say. */
			v.keepPaths.add(file.path);
			v.syncStuck();
			v.focusAfter = file.path;
			v.render();
		});
		return file;
	}

	async deleteSticky(file) {
		await this.app.fileManager.trashFile(file);
		this.afterWrite();
	}

	/* ------------------------------------------------------------ the base */

	openBaseInTab() {
		const path = this.settings.basePath;
		const file = path ? this.app.vault.getAbstractFileByPath(normalizePath(path)) : null;
		if (!(file instanceof TFile)) {
			new Notice(`Dynamic Sticky Notes: no base at ${path || '(nothing named)'}.`);
			return;
		}
		this.app.workspace.getLeaf('tab').openFile(file);
	}

	/* ------------------------------------------------- garbage collection */

	/* Every path something in the vault links to, built once per sweep. */
	incomingSet() {
		const resolved = this.app.metadataCache.resolvedLinks || {};
		const to = new Set();
		for (const from of Object.keys(resolved)) {
			const links = resolved[from];
			if (!links) continue;
			for (const target of Object.keys(links)) {
				if (target !== from) to.add(target);
			}
		}
		return to;
	}

	/*
	 * His sentence: "If a notepad is not linked to by any other note and it
	 * contains no text, then the garbage collection of the plugin will delete it."
	 * A sticky note; empty; stuck to nothing (unless the setting says otherwise);
	 * not pinned; linked to by nothing; not on the screen; untouched for ten seconds.
	 */
	async collectable(path, incoming) {
		if (!this.settings.collectGarbage) return false;
		const rec = this.index.record(path);
		if (!rec) return false;
		const file = rec.file;
		if (rec.pinned) return false;
		if (Date.now() - file.stat.mtime < COLLECT_GRACE) return false;
		if (!this.settings.collectAttached && rec.attached.length) return false;
		if ((incoming || this.incomingSet()).has(path)) return false;

		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			if (leaf.view && leaf.view.file && leaf.view.file.path === path) return false;
		}
		let onScreen = false;
		this.eachView((view) => {
			if (view.cards.has(path)) onScreen = true;
		});
		if (onScreen) return false;

		const raw = await this.app.vault.cachedRead(file);
		return bodyIsEmpty(raw);
	}

	/* A sweep rides his navigation, throttled, and says what it did. */
	sweepSoon() {
		if (!this.settings.collectGarbage) return;
		const now = Date.now();
		if (now - (this.lastSweep || 0) < SWEEP_INTERVAL) return;
		this.lastSweep = now;
		this.registerInterval(window.setTimeout(() => {
			if (this._loaded) this.collectGarbage(true, true);
		}, 400));
	}

	async collectGarbage(silent, announce) {
		if (!this.settings.collectGarbage) {
			if (!silent) new Notice('Dynamic Sticky Notes: collection is switched off in the settings.');
			return 0;
		}
		this.index.invalidate();
		const paths = this.index.all().map((f) => f.path);
		const incoming = this.incomingSet();
		let n = 0;
		for (const p of paths) {
			if (await this.collectable(p, incoming)) {
				const file = this.index.fileAt(p);
				if (file) {
					await this.app.fileManager.trashFile(file);
					n++;
				}
			}
		}
		if (n) this.afterWrite();
		if (!silent) {
			new Notice(n
				? `Dynamic Sticky Notes: ${n} empty sticky note${n === 1 ? '' : 's'} collected.`
				: 'Dynamic Sticky Notes: nothing to collect.');
		} else if (announce && n) {
			new Notice(`Dynamic Sticky Notes: ${n} empty sticky note${n === 1 ? '' : 's'} collected.`);
		}
		return n;
	}
};

/* Exposed for the test harness in `claude_vault/tools/dsn-tests/`. */
module.exports.__test = {
	toList, linkName, linkPath, eq, sameList, bodyIsEmpty, listOrNull,
	flagOf, flagValues, toggleFlag, isTrue,
	nextFilterState, passesFlags, passesFollowing, cleanFilter, visiblePaths, reconcileOrder, sortByOrder, moveInOrder,
	clampHeight, MIN_CARD_HEIGHT, MAX_CARD_HEIGHT,
	OBSIDIAN_FONT, cleanFontName, cardFontStack, clampFontSize, MIN_FONT_SIZE, MAX_FONT_SIZE,
	Index, DEFAULT_SETTINGS, DEFAULT_PALETTE, RANDOM, VIEW_TYPE, FLAGS, defaultState,
};
