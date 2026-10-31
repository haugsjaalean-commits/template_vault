'use strict';

// Full Screen View — one switch between every part of the interface and only
// the notes (his note `make full screen view`, 2026-10-18).
//
// Full screen belongs to a WINDOW: the main window and every pop-out window
// each have their own. A window is in one of two modes:
//   'all' — the command: the interface goes, every pane in the window stays;
//   'one' — a note's button: the interface goes, and only that note stays.
//
// The state is written as classes on each window's own `.app-container`, never
// on <body>: Obsidian copies the main window's body classes into every pop-out
// at once (measured), which is how full screen once blanked the other windows.
// Turning it off puts back exactly what was there: no sidebar is collapsed and
// no Obsidian setting changes.

const { Plugin, PluginSettingTab, Setting, setIcon } = require('obsidian');

// The parts he named as open questions. Everything else (ribbon, sidebars,
// title bar) is always hidden in full screen.
const PARTS = [
	{ id: 'linkedMentions', name: 'Linked mentions' },
	{ id: 'tabBar', name: 'Tab bar' },
	{ id: 'viewHeader', name: 'View header' },
	{ id: 'inlineTitle', name: 'Inline title' },
	{ id: 'properties', name: 'Properties' },
	{ id: 'statusBar', name: 'Status bar' },
	{ id: 'scrollbar', name: 'Scrollbar' },
	{ id: 'leaveButton', name: 'Leave button' },
];

const DEFAULT_SETTINGS = {
	showButton: true,
	fillMonitor: false,
	hide: {
		linkedMentions: false,
		tabBar: true,
		viewHeader: true,
		inlineTitle: true,
		properties: true,
		statusBar: false,
		scrollbar: true,
		leaveButton: true,
	},
};

const ON = 'fsv-on';
const ONE = 'fsv-one';
const KEEP = 'data-fsv-keep'; // an attribute: Obsidian rewrites a tab group's class list on layout changes
const HOST = 'fsv-host';
const hideClass = (id) => 'fsv-hide-' + id;
const STATE_CLASSES = [ON, ONE, ...PARTS.map((p) => hideClass(p.id))];

// A reload once left an earlier instance's button in a pane, drawn over the
// new one. Anything of ours in a window is cleared when the plugin loads or
// unloads, not only the elements this instance holds.
function removeStrays(doc) {
	for (const el of doc.querySelectorAll('.fsv-button, .fsv-panel')) el.remove();
	for (const el of doc.querySelectorAll('.' + HOST)) el.removeClass(HOST);
	for (const el of doc.querySelectorAll('[' + KEEP + ']')) el.removeAttribute(KEEP);
	for (const el of doc.querySelectorAll('.app-container')) {
		for (const cls of STATE_CLASSES) el.removeClass(cls);
	}
}

class FullScreenView extends Plugin {
	async onload() {
		await this.loadSettings();

		// container (the main window's root, or a pop-out window) → {mode, leaf, ownsOs}
		// Never saved: Obsidian always opens with everything shown.
		this.states = new Map();
		this.buttons = new Map(); // leaf → button element

		this.addCommand({
			id: 'toggle',
			name: 'Toggle full screen (keep every pane in the window)',
			callback: () => this.toggleWindow(),
		});
		this.addCommand({
			id: 'toggle-note',
			name: 'Toggle full screen (only this note)',
			callback: () => {
				const leaf = this.app.workspace.getMostRecentLeaf();
				if (leaf && this.isNote(leaf)) this.toggleNote(leaf);
			},
		});
		for (const part of PARTS) {
			this.addCommand({
				id: 'hide-' + part.id,
				name: 'Hide in full screen: ' + part.name,
				callback: () => this.setHidden(part.id, !this.settings.hide[part.id]),
			});
		}

		// The menu Obsidian opens on the blank space beside a note (Readable line
		// length, Line numbers, Inline title). Fired in editing and reading mode.
		// It is about the note it was opened on, so it acts like that note's button.
		// While that note's window is in full screen it also holds what is hidden.
		this.registerEvent(this.app.workspace.on('markdown-viewport-menu', (menu, view) => {
			const leaf = view && view.leaf;
			const on = !!(leaf && this.stateOf(leaf));
			menu.addSections(['full-screen']);
			menu.addItem((item) => item
				.setSection('full-screen')
				.setTitle('Full screen')
				.setIcon('lucide-maximize-2')
				.setChecked(on)
				.onClick(() => leaf && this.toggleNote(leaf)));
			if (!on) return;
			menu.addItem((item) => {
				item.setSection('full-screen').setTitle('Hidden in full screen').setIcon('lucide-eye-off');
				const sub = item.setSubmenu();
				for (const part of PARTS) {
					sub.addItem((i) => i
						.setTitle(part.name)
						.setChecked(!!this.settings.hide[part.id])
						.onClick(() => this.setHidden(part.id, !this.settings.hide[part.id])));
				}
				sub.addSeparator();
				sub.addItem((i) => i
					.setTitle('Fill the monitor')
					.setChecked(this.settings.fillMonitor)
					.onClick(() => this.setFillMonitor(!this.settings.fillMonitor)));
			});
		}));

		this.registerEvent(this.app.workspace.on('layout-change', () => this.refresh()));
		this.registerEvent(this.app.workspace.on('active-leaf-change', (leaf) => {
			this.follow(leaf);
			this.refresh();
		}));
		this.registerEvent(this.app.workspace.on('css-change', () => this.refresh()));
		this.registerEvent(this.app.workspace.on('window-open', () => this.refresh()));
		this.registerEvent(this.app.workspace.on('window-close', () => this.refresh()));
		// At startup plugins load before the layout: rootSplit and floatingSplit
		// are null until then, so nothing may look for windows before this.
		this.app.workspace.onLayoutReady(() => {
			for (const doc of this.documents()) removeStrays(doc);
			this.refresh();
		});

		this.addSettingTab(new FullScreenSettingTab(this.app, this));
	}

	onunload() {
		// A load that never finished has no state, and before the layout there
		// are no windows to clean.
		if (this.states) for (const container of [...this.states.keys()]) this.setState(container, null);
		if (this.app.workspace.rootSplit) for (const doc of this.documents()) removeStrays(doc);
	}

	async loadSettings() {
		const stored = (await this.loadData()) || {};
		this.settings = Object.assign({}, DEFAULT_SETTINGS, stored);
		this.settings.hide = Object.assign({}, DEFAULT_SETTINGS.hide, stored.hide || {});
		delete this.settings.hidingPanel; // the panel is gone: its options are in the blank-space menu
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	// ---- windows and notes ----

	// The main window's root, then every pop-out window.
	containers() {
		const ws = this.app.workspace;
		return [ws.rootSplit, ...ws.floatingSplit.children];
	}

	documents() {
		return this.containers().map((c) => c.doc || document);
	}

	// A note pane in a window's main area (not in a sidebar). In the main window
	// that is a leaf whose root is the root split; a pop-out has no sidebars, and
	// its leaves' root is an inner split, not the window (measured).
	isNote(leaf) {
		if (!(leaf && leaf.view && leaf.view.getViewType() === 'markdown' && leaf.view.contentEl
			&& leaf.containerEl.isConnected)) return false;
		const ws = this.app.workspace;
		const container = leaf.getContainer();
		return container === ws.rootSplit ? leaf.getRoot() === container : ws.floatingSplit.children.includes(container);
	}

	notes() {
		const out = [];
		this.app.workspace.iterateAllLeaves((leaf) => {
			if (this.isNote(leaf)) out.push(leaf);
		});
		return out;
	}

	stateOf(leaf) {
		return this.states.get(leaf.getContainer()) || null;
	}

	// ---- switching ----

	// The command: the active window, keeping every pane in it.
	toggleWindow() {
		const leaf = this.app.workspace.getMostRecentLeaf();
		const container = leaf ? leaf.getContainer() : this.app.workspace.rootSplit;
		if (this.states.get(container)) this.setState(container, null);
		else this.setState(container, { mode: 'all', leaf: this.isNote(leaf) ? leaf : null });
	}

	// A note's button: only that note. Pressed again (or any button in a window
	// already in full screen), the window comes back.
	toggleNote(leaf) {
		const container = leaf.getContainer();
		if (this.states.get(container)) this.setState(container, null);
		else this.setState(container, { mode: 'one', leaf });
	}

	// Only one note: when another note in the same window becomes active (a link
	// opened in another tab or pane), full screen moves to it. Every other pane is
	// hidden, so a note can only become active this way, never by a click. A note
	// that was closed ends full screen instead (refresh), so this asks that the
	// old one is still open.
	follow(leaf) {
		if (!this.isNote(leaf)) return;
		const state = this.states.get(leaf.getContainer());
		if (!state || state.mode !== 'one' || state.leaf === leaf || !this.isNote(state.leaf)) return;
		state.leaf = leaf;
	}

	setState(container, state) {
		// Every note shown in the window keeps the line in its middle in place.
		const anchors = this.notes()
			.filter((leaf) => leaf.getContainer() === container && leaf.view.contentEl.getBoundingClientRect().width > 0)
			.map((leaf) => this.captureAnchor(leaf));
		const before = this.states.get(container);
		if (state) {
			state.ownsOs = before ? before.ownsOs : false;
			this.states.set(container, state);
		} else {
			this.states.delete(container);
		}
		this.syncOsFullScreen(container, state || before, !!state);
		if (!state && before) before.ownsOs = false;
		this.refresh();
		for (const anchor of anchors) this.restoreAnchor(anchor);
	}

	async setHidden(id, value) {
		this.settings.hide[id] = value;
		await this.saveSettings();
		this.refresh();
	}

	async setFillMonitor(value) {
		this.settings.fillMonitor = value;
		await this.saveSettings();
		for (const [container, state] of this.states) this.syncOsFullScreen(container, state, true);
		this.refresh();
	}

	async setShowButton(value) {
		this.settings.showButton = value;
		await this.saveSettings();
		this.refresh();
	}

	// Windows' own full screen for one window, only while that window is in
	// ours and the box is ticked; only undone if we started it.
	syncOsFullScreen(container, state, on) {
		const win = container.win && container.win.electronWindow;
		if (!win || !state) return;
		const want = on && this.settings.fillMonitor;
		if (want && !win.isFullScreen()) {
			win.setFullScreen(true);
			state.ownsOs = true;
		} else if (!want && state.ownsOs) {
			if (win.isFullScreen()) win.setFullScreen(false);
			state.ownsOs = false;
		}
	}

	// ---- drawing ----

	refresh() {
		if (!this.app.workspace.rootSplit) return; // the layout is not built yet
		const containers = this.containers();
		// A window that closed, or a note that left its window, ends its full screen.
		for (const [container, state] of [...this.states]) {
			const gone = !containers.includes(container)
				|| (state.mode === 'one' && (!this.isNote(state.leaf) || state.leaf.getContainer() !== container));
			if (gone) this.states.delete(container);
		}
		for (const container of containers) this.applyWindow(container);
		this.mountButtons();
	}

	applyWindow(container) {
		const doc = container.doc || document;
		const app = doc.querySelector('.app-container');
		const state = this.states.get(container);
		if (app) {
			app.toggleClass(ON, !!state);
			app.toggleClass(ONE, !!state && state.mode === 'one');
			for (const part of PARTS) app.toggleClass(hideClass(part.id), !!state && !!this.settings.hide[part.id]);
		}
		// Only one note: it and the tab groups and splits holding it are kept,
		// everything else in the window's main area is hidden by the stylesheet.
		for (const el of container.containerEl.querySelectorAll('[' + KEEP + ']')) el.removeAttribute(KEEP);
		if (state && state.mode === 'one') {
			for (let node = state.leaf.parent; node && node !== container; node = node.parent) {
				if (node.containerEl) node.containerEl.setAttribute(KEEP, '');
			}
		}
	}

	// Every note pane carries its own button. Two separate choices: Expand button
	// (the settings) outside full screen, Leave button (Hidden in full screen) inside it.
	mountButtons() {
		const notes = this.notes().filter((leaf) => (this.stateOf(leaf)
			? !this.settings.hide.leaveButton
			: this.settings.showButton));
		for (const [leaf, el] of [...this.buttons]) {
			if (!notes.includes(leaf) || el.parentElement !== leaf.view.contentEl) {
				el.remove();
				this.buttons.delete(leaf);
			}
		}
		for (const leaf of notes) {
			const host = leaf.view.contentEl;
			host.addClass(HOST);
			let el = this.buttons.get(leaf);
			if (!el) {
				el = host.createDiv({ cls: 'fsv-button clickable-icon' });
				el.addEventListener('click', (e) => {
					e.preventDefault();
					this.toggleNote(leaf);
				});
				this.buttons.set(leaf, el);
			}
			const on = !!this.stateOf(leaf);
			const icon = on ? 'minimize-2' : 'maximize-2';
			if (el.dataset.icon !== icon) {
				setIcon(el, icon);
				el.dataset.icon = icon;
			}
			el.setAttr('aria-label', on ? 'Leave full screen' : 'Full screen (only this note)');
			this.matchHeaderIconColour(leaf, el);
		}
	}

	// The button stands on the same ground as the view header, not on the note's
	// paper, so it takes the header's icon colours (a theme may give that ground
	// light icons). Read even while the header is hidden: custom properties still
	// compute on an element that is not displayed.
	matchHeaderIconColour(leaf, el) {
		const header = leaf.view.headerEl;
		if (!header) return;
		const style = header.ownerDocument.defaultView.getComputedStyle(header);
		for (const name of ['--icon-color', '--icon-color-hover', '--icon-color-active', '--icon-color-focused']) {
			const value = style.getPropertyValue(name).trim();
			if (value) el.style.setProperty(name, value);
			else el.style.removeProperty(name);
		}
	}

	// ---- keeping the reader's place ----

	scrollerOf(leaf) {
		if (!this.isNote(leaf)) return null;
		const view = leaf.view;
		return view.getMode() === 'preview'
			? view.contentEl.querySelector('.markdown-preview-view')
			: view.contentEl.querySelector('.cm-scroller');
	}

	// Entering or leaving full screen adds or removes the room above the note,
	// hides the header and so on: the line in the middle of the screen is noted
	// first, so it can be put back where it was.
	captureAnchor(leaf) {
		const scroller = this.scrollerOf(leaf);
		if (!scroller) return null;
		const box = scroller.getBoundingClientRect();
		const x = box.left + box.width / 2;
		const y = box.top + box.height / 2;
		const view = leaf.view;
		if (view.getMode() === 'source') {
			const cm = view.editor && view.editor.cm;
			const pos = cm && cm.posAtCoords({ x, y }, false);
			if (pos == null) return null;
			const at = cm.coordsAtPos(pos);
			return at ? { leaf, cm, pos, top: at.top } : null;
		}
		// Reading mode: the block nearest the middle of the screen (the middle
		// often falls in the margin between two blocks, which belongs to none).
		const sizer = view.contentEl.querySelector('.markdown-preview-sizer');
		if (!sizer) return null;
		let best = null;
		for (const el of sizer.children) {
			if (el.classList.contains('markdown-preview-pusher')) continue;
			const b = el.getBoundingClientRect();
			if (b.height === 0) continue;
			const distance = b.top > y ? b.top - y : b.bottom < y ? y - b.bottom : 0;
			if (!best || distance < best.distance) best = { el, top: b.top, distance };
		}
		return best ? { leaf, el: best.el, top: best.top } : null;
	}

	restoreAnchor(anchor) {
		if (!anchor) return;
		const put = () => {
			const scroller = this.scrollerOf(anchor.leaf);
			if (!scroller) return;
			let top = null;
			if (anchor.cm) {
				const at = anchor.cm.coordsAtPos(anchor.pos);
				if (at) top = at.top;
			} else if (anchor.el.isConnected) {
				top = anchor.el.getBoundingClientRect().top;
			}
			if (top != null) scroller.scrollTop += top - anchor.top;
		};
		// Once the new layout exists, after CodeMirror re-measures, and after
		// reading mode's own scroll restore (measured landing ~80ms later).
		// Each pass measures afresh, so a pass with nothing to fix moves nothing.
		const win = anchor.leaf.containerEl.ownerDocument.defaultView || window;
		win.requestAnimationFrame(() => {
			put();
			win.requestAnimationFrame(put);
		});
		win.setTimeout(put, 150);
		win.setTimeout(put, 300);
		// A pane that narrows (sidebars back, split view) rewraps its text, and
		// the editor's re-measure of that lands later still.
		win.setTimeout(put, 600);
	}
}

class FullScreenSettingTab extends PluginSettingTab {
	constructor(app, plugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display() {
		const { containerEl } = this;
		const plugin = this.plugin;
		containerEl.empty();

		new Setting(containerEl)
			.setName('Expand button')
			.setDesc('A button in the top right corner of every note that puts its window in full screen with only that note. Outside full screen only: in full screen, the Leave button choice below decides.')
			.addToggle((t) => t.setValue(plugin.settings.showButton).onChange((v) => plugin.setShowButton(v)));

		new Setting(containerEl).setName('Hidden in full screen').setHeading();
		containerEl.createEl('p', {
			cls: 'setting-item-description',
			text: 'The ribbon and both sidebars are always hidden. These are your choice, shared by every window. In full screen they are also under "Hidden in full screen" when you right-click the blank space beside a note.',
		});
		for (const part of PARTS) {
			new Setting(containerEl)
				.setName(part.name)
				.addToggle((t) => t.setValue(!!plugin.settings.hide[part.id]).onChange((v) => plugin.setHidden(part.id, v)));
		}

		new Setting(containerEl)
			.setName('Fill the monitor')
			.setDesc("Also put the window in Windows' own full screen, covering the taskbar.")
			.addToggle((t) => t.setValue(plugin.settings.fillMonitor).onChange((v) => plugin.setFillMonitor(v)));
	}
}

module.exports = FullScreenView;
