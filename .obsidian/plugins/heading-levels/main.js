/*
 * Heading Levels — written entirely by Claude for Leander.
 * Nothing in this folder is Leander's code, so the usual per-line "# Claude"
 * marking does not apply; the whole file is mine.
 *
 * What it does
 *   Every heading gets its level written in the margin to its left — H1, H2,
 *   … H6 — in editing mode and in reading mode. Nothing is written into the
 *   note: the markers are ::before pseudo-elements, so they are not text, not
 *   selectable, not copied, and they leave the document untouched.
 *
 * Why it is only CSS
 *   The question "what level is this heading" is already answered in the DOM
 *   by both renderers: the editor puts `HyperMD-header-N` on the `.cm-line`
 *   and the reading renderer emits a real `hN`. So a CodeMirror extension or
 *   a markdown post-processor would be a second answer to a question already
 *   answered — and an editor extension is the one thing that cannot be
 *   unregistered once it throws (my note of 2026-09-03). One <style> element,
 *   rebuilt from the settings, is the whole plugin.
 *
 *   It goes in a runtime <style> rather than in a CSS snippet because the
 *   commonest failure in this vault is a snippet sitting there disabled.
 *
 * The one thing it asks of the layout
 *   A marker is absolutely positioned against the heading itself, which is
 *   why every decorated heading is given `position: relative` — an absolutely
 *   positioned child is a claim about its parent, and here the claim is made
 *   explicit rather than resolved against whatever ancestor happens to be
 *   positioned. In the margin it hangs off `right: 100%`, which is free space
 *   only while the text column is narrower than the pane; with readable line
 *   length off there is none, so *Where the marker sits* can indent the
 *   heading instead and put the marker in the room that makes.
 */

'use strict';

const obsidian = require('obsidian');
const { Plugin, PluginSettingTab, Setting } = obsidian;

const LEVELS = [1, 2, 3, 4, 5, 6];
const STYLE_ID = 'heading-levels-style';

const DEFAULT_SETTINGS = {
	/** Master switch, so the command has something to throw. */
	enabled: true,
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
	 * How many rows tall a run of marks may be before it starts a new column.
	 * 1 is a single row, which is what a label has always been.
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

class HeadingLevelsPlugin extends Plugin {
	async onload() {
		await this.loadSettings();

		/* The element is ours and lives in <head>; nothing else writes to it. */
		this.styleEl = document.createElement('style');
		this.styleEl.id = STYLE_ID;
		document.head.appendChild(this.styleEl);
		this.register(() => this.styleEl.remove());

		this.addSettingTab(new HeadingLevelsSettingTab(this.app, this));

		this.addCommand({
			id: 'toggle-heading-level-markers',
			name: 'Toggle heading level markers',
			callback: async () => {
				this.settings.enabled = !this.settings.enabled;
				await this.saveSettings();
			},
		});

		this.paint();
	}

	async loadSettings() {
		const stored = (await this.loadData()) || {};
		this.settings = Object.assign({}, DEFAULT_SETTINGS, stored);
		/* A stored list from an older version may be the wrong length, or not a
		 * list at all; a missing entry means that level is marked, which is the
		 * default for every level. */
		const levels = Array.isArray(this.settings.levels) ? this.settings.levels : [];
		this.settings.levels = LEVELS.map((n) => levels[n - 1] !== false);
	}

	async saveSettings() {
		await this.saveData(this.settings);
		this.paint();
	}

	/** Which levels are actually drawn, given the master switch and the toggles. */
	shownLevels() {
		if (!this.settings.enabled) return [];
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
		if (this.settings.align === 'left') {
			/* The column begins exactly where an indented heading's own
			 * padding begins, so there it needs no offset at all; in the
			 * margin that same edge is a whole slot left of the text. */
			return indented ? 'left: 0' : 'left: calc(0px - var(--hl-slot))';
		}
		return indented
			? 'right: calc(100% - var(--hl-slot) + var(--hl-gap))'
			: 'right: calc(100% + var(--hl-gap))';
	}

	buildCss() {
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
		for (const n of shown) lines[n] = labelLines(n, s.label, s.stackHeight);
		const widest = shown.reduce(
			(w, n) => Math.max(w, ...lines[n].map((line) => line.length)), 1);
		const stacked = shown.some((n) => lines[n].length > 1);
		const pill = s.appearance === 'pill';
		const label = 'calc(' + s.size + 'px * ' + widest + ' * ' + spec.width +
			(pill ? ' + ' + s.size * 0.8 + 'px' : '') + ')';

		const out = [];
		out.push('/* Heading Levels — generated from the plugin\'s settings. */');
		out.push('body {');
		out.push('\t--hl-gap: ' + s.gap + 'px;');
		out.push('\t--hl-size: ' + s.size + 'px;');
		out.push('\t--hl-opacity: ' + (s.opacity / 100) + ';');
		out.push('\t--hl-label: ' + label + ';');
		out.push('\t--hl-slot: calc(var(--hl-label) + var(--hl-gap));');
		out.push('}');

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
			/* Two ways to sit on the middle of a heading, whatever that
			 * heading's font size is — and, for one that wraps, on the middle
			 * of the block. Plain, the marker is stretched top to bottom and
			 * its content centred in it; a pill cannot be, because the strip
			 * is what carries the background, so it is a box centred on the
			 * half-way line instead. Each writes `top` once: a rule that
			 * declares a property twice keeps the last quietly, and the
			 * stacked `white-space` is what that costs when it goes wrong. */
			if (pill) {
				out.push('\ttop: 50%;');
				out.push('\ttransform: translateY(-50%);');
			} else {
				out.push('\ttop: 0;');
				out.push('\tbottom: 0;');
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
			 * the gap — by a hair for a word, visibly for spaced-out dots. */
			out.push('\tmargin-inline-end: -' + spec.spacing + 'em;');
			out.push('\tfont-variant-numeric: tabular-nums;');
			out.push('\tcolor: ' + colour + ';');
			out.push('\topacity: var(--hl-opacity);');
			out.push('\tpointer-events: none;');
			out.push('\tuser-select: none;');
			out.push('\t-webkit-user-select: none;');
			if (pill) {
				out.push('\tpadding: 0.15em 0.4em;');
				out.push('\tbackground: var(--background-modifier-hover);');
				out.push('\tborder-radius: var(--radius-s);');
			}
			out.push('}');
		}

		return out.join('\n') + '\n';
	}

	paint() {
		if (this.styleEl) this.styleEl.textContent = this.buildCss();
	}
}

class HeadingLevelsSettingTab extends PluginSettingTab {
	constructor(app, plugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display() {
		const { containerEl } = this;
		const s = this.plugin.settings;
		containerEl.empty();

		new Setting(containerEl)
			.setName('Show the markers')
			.setDesc('The command "Toggle heading level markers" throws this same switch.')
			.addToggle((t) => t.setValue(s.enabled).onChange(async (v) => {
				s.enabled = v;
				await this.plugin.saveSettings();
			}));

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
					await this.plugin.saveSettings();
					/* Stacking only exists for a run of marks, and an option
					 * that is listed and then quietly ignored is worse than
					 * one that is absent — so the tab is drawn again. */
					this.display();
				}));

		if (styleSpec(s.label).marks) {
			new Setting(containerEl)
				.setName('Stack height')
				.setDesc('How many marks tall a label may be before it starts another column, ' +
					'which is what makes a deep level narrow. 1 keeps them all on one row. ' +
					'A tall stack on a deep heading reaches into the lines above and below it.')
				.addSlider((sl) => sl
					.setLimits(1, MAX_STACK, 1)
					.setValue(s.stackHeight)
					.setDynamicTooltip()
					.onChange(async (v) => {
						s.stackHeight = v;
						await this.plugin.saveSettings();
					}));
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
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName('Colour each marker like its heading')
			.setDesc('Off, every marker is drawn in the faint text colour instead.')
			.addToggle((t) => t.setValue(s.colourByLevel).onChange(async (v) => {
				s.colourByLevel = v;
				await this.plugin.saveSettings();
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
					await this.plugin.saveSettings();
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
					await this.plugin.saveSettings();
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
					await this.plugin.saveSettings();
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
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName('Gap')
			.setDesc('Distance between the marker and the heading, in pixels. In reading mode ' +
				'this is also the space Obsidian draws its own fold arrow in, so a small gap ' +
				'puts the two on top of each other while a heading is hovered.')
			.addSlider((sl) => sl
				.setLimits(2, 48, 1)
				.setValue(s.gap)
				.setDynamicTooltip()
				.onChange(async (v) => {
					s.gap = v;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl).setName('Where markers are drawn').setHeading();

		new Setting(containerEl)
			.setName('Editing mode')
			.setDesc('Live preview and source mode.')
			.addToggle((t) => t.setValue(s.editing).onChange(async (v) => {
				s.editing = v;
				await this.plugin.saveSettings();
			}));

		new Setting(containerEl)
			.setName('Reading mode')
			.setDesc('Also reaches embedded notes and hover previews, which use the same renderer.')
			.addToggle((t) => t.setValue(s.reading).onChange(async (v) => {
				s.reading = v;
				await this.plugin.saveSettings();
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
					await this.plugin.saveSettings();
				}));
		}
	}
}

module.exports = HeadingLevelsPlugin;

/* The pieces the test suite drives. It loads this very file, so a test cannot
 * pass against logic that is not the shipped logic. */
module.exports.__test = {
	DEFAULT_SETTINGS, LEVELS, LABEL_STYLES, MAX_STACK,
	labelFor, labelLines, styleSpec, quote, quoteLines, HeadingLevelsPlugin,
};
