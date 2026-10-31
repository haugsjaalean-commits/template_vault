'use strict';

// Line Indent: a marker at the start of a line (`<<<` by default) is drawn as
// a blank space of a set width, in live preview and in reading mode. The file
// keeps the marker; only the drawing changes. Source mode shows it raw.

const { Plugin, PluginSettingTab, Setting, editorLivePreviewField } = require('obsidian');
const { ViewPlugin, Decoration, WidgetType, EditorView } = require('@codemirror/view');
const { RangeSetBuilder } = require('@codemirror/state');
const { syntaxTree } = require('@codemirror/language');

const DEFAULT_SETTINGS = {
	marker: '<<<',
	width: 1.5, // em
	reveal: 'line', // 'line' | 'click' | 'never'
};

const WIDTH = { min: 0, max: 4, step: 0.25 };

const REVEAL_MODES = {
	line: 'When the cursor is on the line',
	click: 'When the indent is clicked (like bullet points)',
	never: 'Never',
};

// Quote markers, then an optional list marker (bullet, number, task box).
// A marker counts only right after this prefix, so a marker in the middle of
// a sentence is left alone.
const PREFIX = /^(?:[ \t]*>[ \t]?)*(?:[ \t]*(?:[-*+]|\d+[.)])[ \t]+(?:\[[^\]]\][ \t]+)?)?/;

// Where the marker is on a line, or null. Like a bullet, the marker counts
// only once a space follows it. `end` includes that space, so the indent is
// not followed by an extra gap.
function matchLine(text, marker) {
	if (!marker) return null;
	const start = PREFIX.exec(text)[0].length;
	if (!text.startsWith(marker, start)) return null;
	const end = start + marker.length;
	if (text[end] !== ' ') return null;
	return { start, end: end + 1 };
}

class IndentWidget extends WidgetType {
	constructor(width) {
		super();
		this.width = width;
	}
	eq(other) {
		return other.width === this.width;
	}
	toDOM() {
		return makeSpacer(this.width);
	}
	// Let CodeMirror place the cursor on a click, which is what reveals the
	// marker in the 'click' mode.
	ignoreEvent() {
		return false;
	}
}

function makeSpacer(width, doc = document) {
	const el = doc.createElement('span');
	el.className = 'line-indent-space';
	el.setAttribute('aria-hidden', 'true');
	// An inline box (not an inline-block) holding a zero-width space: an empty
	// box is 0px tall and the editor sizes the cursor beside it from that box,
	// which drew the cursor flat. An inline box is exactly as tall as the
	// letters around it, and the padding gives the indent its width.
	el.style.paddingInlineStart = `${width}em`;
	el.textContent = '​';
	// Not selectable, so copying from reading mode does not pick it up.
	el.style.userSelect = 'none';
	return el;
}

function inCodeOrFrontmatter(state, pos) {
	for (let node = syntaxTree(state).resolveInner(pos, 1); node; node = node.parent) {
		if (/codeblock|frontmatter|math/i.test(node.name)) return true;
	}
	return false;
}

function buildExtension(plugin) {
	const viewPlugin = ViewPlugin.fromClass(class {
		constructor(view) {
			this.build(view);
		}

		update(update) {
			const modeChanged = update.startState.field(editorLivePreviewField, false)
				!== update.state.field(editorLivePreviewField, false);
			if (update.docChanged || update.viewportChanged || update.selectionSet
				|| modeChanged || this.version !== plugin.version) {
				this.build(update.view);
			}
		}

		build(view) {
			this.version = plugin.version;
			const { marker, width, reveal } = plugin.settings;
			this.atomic = reveal === 'never';
			const builder = new RangeSetBuilder();
			const state = view.state;
			if (marker && state.field(editorLivePreviewField, false)) {
				const ranges = state.selection.ranges;
				for (const { from, to } of view.visibleRanges) {
					let pos = from;
					while (pos <= to) {
						const line = state.doc.lineAt(pos);
						const m = matchLine(line.text, marker);
						if (m && !inCodeOrFrontmatter(state, line.from)) {
							const a = line.from + m.start;
							const b = line.from + m.end;
							// 'click' works like a bullet: the marker text alone counts,
							// not the space after it, so typing that space hides it at
							// once and only a cursor touching the marker shows it again.
							const markerEnd = a + marker.length;
							const shown = reveal === 'line'
								? ranges.some(r => r.from <= line.to && r.to >= line.from)
								: reveal === 'click'
									? ranges.some(r => r.from <= markerEnd && r.to >= a)
									: false;
							if (!shown) builder.add(a, b, Decoration.replace({ widget: new IndentWidget(width) }));
						}
						pos = line.to + 1;
					}
				}
			}
			this.decorations = builder.finish();
		}
	}, {
		decorations: v => v.decorations,
		// 'Never' makes the marker one unit for the cursor, so Backspace
		// deletes it whole instead of walking through hidden characters.
		provide: p => EditorView.atomicRanges.of(view => {
			const inst = view.plugin(p);
			return inst && inst.atomic ? inst.decorations : Decoration.none;
		}),
	});
	return [viewPlugin];
}

// Reading mode. A line inside a paragraph starts after a <br>; a paragraph,
// list item or quote starts its block. Text nodes at such a start that begin
// with the marker lose it and get a spacer instead.
const LINE_START_SKIP = '.list-collapse-indicator, .collapse-indicator, .list-bullet, input.task-list-item-checkbox';
const BLOCKS = new Set(['P', 'LI', 'BLOCKQUOTE']);

function startsALine(textNode) {
	let prev = textNode.previousSibling;
	while (prev && ((prev.nodeType === 3 && !prev.data.trim())
		|| (prev.nodeType === 1 && prev.matches(LINE_START_SKIP)))) {
		prev = prev.previousSibling;
	}
	if (prev) return prev.nodeName === 'BR';
	return BLOCKS.has(textNode.parentNode && textNode.parentNode.nodeName);
}

function processReading(el, settings) {
	const marker = settings.marker;
	if (!marker) return;
	const doc = el.ownerDocument;
	const walker = doc.createTreeWalker(el, 4 /* NodeFilter.SHOW_TEXT */);
	const hits = [];
	for (let n = walker.nextNode(); n; n = walker.nextNode()) {
		const lead = /^\s*/.exec(n.data)[0].length;
		if (!n.data.startsWith(marker, lead)) continue;
		if (n.data[lead + marker.length] !== ' ') continue;
		if (n.parentElement && n.parentElement.closest('pre, code, h1, h2, h3, h4, h5, h6, .frontmatter')) continue;
		if (startsALine(n)) hits.push([n, lead]);
	}
	for (const [n, lead] of hits) {
		n.data = n.data.slice(lead + marker.length + 1);
		n.parentNode.insertBefore(makeSpacer(settings.width, doc), n);
	}
}

class LineIndentPlugin extends Plugin {
	async onload() {
		this.version = 0;
		await this.loadSettings();
		this.registerEditorExtension(buildExtension(this));
		this.registerMarkdownPostProcessor(el => processReading(el, this.settings));
		this.addSettingTab(new LineIndentSettingTab(this.app, this));
	}

	async loadSettings() {
		const s = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
		s.marker = typeof s.marker === 'string' ? s.marker.trim() : DEFAULT_SETTINGS.marker;
		const w = Number(s.width);
		s.width = Number.isFinite(w) ? Math.min(WIDTH.max, Math.max(WIDTH.min, w)) : DEFAULT_SETTINGS.width;
		if (!(s.reveal in REVEAL_MODES)) s.reveal = DEFAULT_SETTINGS.reveal;
		this.settings = s;
	}

	async saveSettings() {
		await this.saveData(this.settings);
		this.redraw();
	}

	// Editors rebuild on the next update once the version moves; reading
	// views have to render again to see a new marker or width.
	redraw() {
		this.version++;
		this.app.workspace.iterateAllLeaves(leaf => {
			const view = leaf.view;
			if (!view || view.getViewType() !== 'markdown') return;
			const cm = view.editor && view.editor.cm;
			if (cm) cm.dispatch({});
			if (view.previewMode) view.previewMode.rerender(true);
		});
	}
}

class LineIndentSettingTab extends PluginSettingTab {
	constructor(app, plugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display() {
		const { containerEl } = this;
		containerEl.empty();
		const plugin = this.plugin;

		let saveTimer = null;
		new Setting(containerEl)
			.setName('Marker')
			.setDesc('The characters that start an indented line. Spaces at either end are ignored; leave it empty to turn the plugin off.')
			.addText(text => text
				.setPlaceholder(DEFAULT_SETTINGS.marker)
				.setValue(plugin.settings.marker)
				.onChange(value => {
					plugin.settings.marker = value.trim();
					window.clearTimeout(saveTimer);
					saveTimer = window.setTimeout(() => plugin.saveSettings(), 400);
				}));

		const widthSetting = new Setting(containerEl)
			.setName('Indentation')
			.setDesc(`Width of the indent: ${plugin.settings.width} em.`)
			.addSlider(slider => slider
				.setLimits(WIDTH.min, WIDTH.max, WIDTH.step)
				.setValue(plugin.settings.width)
				.setDynamicTooltip()
				.onChange(async value => {
					plugin.settings.width = value;
					widthSetting.setDesc(`Width of the indent: ${value} em.`);
					await plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName('Show the marker while editing')
			.setDesc('In live preview, when the marker appears as text instead of the indent. Source mode always shows it.')
			.addDropdown(dd => {
				for (const [key, label] of Object.entries(REVEAL_MODES)) dd.addOption(key, label);
				dd.setValue(plugin.settings.reveal).onChange(async value => {
					plugin.settings.reveal = value;
					await plugin.saveSettings();
				});
			});
	}
}

module.exports = LineIndentPlugin;
module.exports.matchLine = matchLine;
module.exports.processReading = processReading;
