'use strict';

const { Plugin, PluginSettingTab, Setting, MarkdownView } = require('obsidian');

const DEFAULT_SETTINGS = {
	lines: 3,          // lines scrolled per press
	smooth: true,      // animate the scroll instead of jumping
	repeat: true,      // holding the key keeps scrolling
	cursorFollows: false, // editing mode: the cursor moves with the view
	holdImmediate: true, // holding scrolls at once, without the keyboard's repeat delay
	holdSpeed: 40,     // lines per second while held, with holdImmediate
};

const LINES = { min: 1, max: 40, step: 1 };
const SPEED = { min: 5, max: 200, step: 5 };
// Time constant of the smooth scroll: the distance left shrinks by e every TAU ms.
const TAU = 45;

class KeyboardScrollPlugin extends Plugin {
	async onload() {
		await this.loadSettings();
		this.animations = new WeakMap();
		this.hold = null;

		// The hold starts in the command callback (see keyEvent) and ends on that key's keyup.
		const watch = (win) => {
			this.registerDomEvent(win, 'keydown', (e) => { if (this.hold && e.code !== this.hold.code) this.stopHold(); }, { capture: true });
			this.registerDomEvent(win, 'keyup', (e) => { if (this.hold && e.code === this.hold.code) this.stopHold(); }, { capture: true });
			this.registerDomEvent(win, 'blur', () => this.stopHold());
		};
		watch(window);
		this.registerEvent(this.app.workspace.on('window-open', (w) => watch(w.win)));
		this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.stopHold()));

		const plugin = this;
		for (const [id, name, sign] of [['scroll-down', 'Scroll down', 1], ['scroll-up', 'Scroll up', -1]]) {
			this.addCommand({
				id,
				name,
				// Obsidian reads this off the command at every keydown, so a getter follows the setting.
				get repeatable() { return plugin.settings.repeat; },
				checkCallback: (checking) => {
					const view = this.app.workspace.getActiveViewOfType(MarkdownView);
					if (!view) return false;
					if (!checking) {
						const e = this.keyEvent();
						// The held key's own repeats: the steady scroll already covers them.
						if (e && e.repeat && this.hold && e.code === this.hold.code) return true;
						this.scroll(view, sign);
						if (e && !e.repeat && this.settings.repeat && this.settings.holdImmediate) this.startHold(view, sign, e.code);
					}
					return true;
				},
			});
		}

		this.addSettingTab(new KeyboardScrollSettingTab(this.app, this));
	}

	// The element that scrolls in the view's current mode, and the height of one line in it.
	scrollerOf(view) {
		if (view.getMode() === 'preview') {
			const el = view.previewMode.containerEl.querySelector(':scope > .markdown-preview-view');
			if (!el) return null;
			const style = getComputedStyle(el);
			const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5 || 24;
			return { el, line };
		}
		const cm = view.editor && view.editor.cm;
		if (!cm) return null;
		return { el: cm.scrollDOM, line: cm.defaultLineHeight || 24, cm };
	}

	scroll(view, sign) {
		const scroller = this.scrollerOf(view);
		if (!scroller) return;
		const { el, line, cm } = scroller;
		const lines = this.settings.lines;
		const max = Math.max(0, el.scrollHeight - el.clientHeight);

		if (this.settings.smooth) {
			const anim = this.animations.get(el);
			const from = anim ? anim.target : el.scrollTop;
			this.animateTo(el, clamp(from + sign * lines * line, 0, max));
		} else {
			this.animations.delete(el);
			el.scrollTop = clamp(el.scrollTop + sign * lines * line, 0, max);
		}

		if (cm && this.settings.cursorFollows) this.moveCursor(cm, sign * lines);
	}

	// Eases the scroll towards a target. Presses during the animation move the target, so
	// a held key never falls behind; a scroll from anything else (the wheel) stops it.
	animateTo(el, target) {
		const existing = this.animations.get(el);
		if (existing) { existing.target = target; return; }

		const anim = { target, written: el.scrollTop, last: performance.now() };
		this.animations.set(el, anim);
		const step = (now) => {
			if (this.animations.get(el) !== anim) return;
			if (Math.abs(el.scrollTop - anim.written) > 1) { this.animations.delete(el); return; }
			const dt = now - anim.last;
			anim.last = now;
			const left = anim.target - el.scrollTop;
			const stepBy = left * (1 - Math.exp(-dt / TAU));
			// scrollTop snaps to device pixels, so a step under a pixel would never land: finish instead.
			if (Math.abs(left - stepBy) < 1 || Math.abs(stepBy) < 1) {
				el.scrollTop = anim.target;
				anim.written = el.scrollTop;
				this.animations.delete(el);
				return;
			}
			el.scrollTop += stepBy;
			anim.written = el.scrollTop;
			window.requestAnimationFrame(step);
		};
		window.requestAnimationFrame(step);
	}

	// The keydown the command is running inside, if it was run by a hotkey. Obsidian's own
	// listener runs before any a plugin can add, so the event is read off the window that is
	// dispatching it rather than remembered by a listener of ours.
	keyEvent() {
		const e = activeWindow.event;
		return e instanceof activeWindow.KeyboardEvent && e.type === 'keydown' ? e : null;
	}

	// Scrolls at a steady speed until the key is released. The press itself has already
	// scrolled once, so a tap behaves exactly as before.
	startHold(view, sign, code) {
		this.stopHold();
		const scroller = this.scrollerOf(view);
		if (!scroller) return;
		const { el, line, cm } = scroller;
		const anim = this.animations.get(el);
		const hold = { code, pos: anim ? anim.target : el.scrollTop, last: performance.now(), lines: 0 };
		this.hold = hold;

		const step = (now) => {
			if (this.hold !== hold) return;
			if (this.app.workspace.getActiveViewOfType(MarkdownView) !== view || this.scrollerOf(view)?.el !== el) { this.stopHold(); return; }
			const dt = Math.min(now - hold.last, 100);
			hold.last = now;
			const max = Math.max(0, el.scrollHeight - el.clientHeight);
			const by = sign * this.settings.holdSpeed * line * dt / 1000;
			const pos = clamp(hold.pos + by, 0, max);
			if (cm && this.settings.cursorFollows) {
				hold.lines += (pos - hold.pos) / line;
				const whole = Math.trunc(hold.lines);
				if (whole) { this.moveCursor(cm, whole); hold.lines -= whole; }
			}
			hold.pos = pos;
			if (this.settings.smooth) this.animateTo(el, pos);
			else el.scrollTop = pos;
			window.requestAnimationFrame(step);
		};
		window.requestAnimationFrame(step);
	}

	stopHold() {
		this.hold = null;
	}

	// Moves every cursor by the same number of lines, keeping its column where the line allows.
	// Dispatched without scrollIntoView, so the view stays where the scroll put it.
	moveCursor(cm, by) {
		const { EditorSelection } = require('@codemirror/state');
		const doc = cm.state.doc;
		const ranges = cm.state.selection.ranges.map((r) => {
			const at = doc.lineAt(r.head);
			const target = doc.line(clamp(at.number + by, 1, doc.lines));
			return EditorSelection.cursor(target.from + Math.min(r.head - at.from, target.length));
		});
		cm.dispatch({ selection: EditorSelection.create(ranges, cm.state.selection.mainIndex), userEvent: 'select' });
	}

	onunload() {
		this.stopHold();
		this.animations = new WeakMap();
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
		this.settings.lines = clamp(Math.round(Number(this.settings.lines)) || DEFAULT_SETTINGS.lines, LINES.min, LINES.max);
		this.settings.holdSpeed = clamp(Math.round(Number(this.settings.holdSpeed)) || DEFAULT_SETTINGS.holdSpeed, SPEED.min, SPEED.max);
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}
}

class KeyboardScrollSettingTab extends PluginSettingTab {
	constructor(app, plugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display() {
		const { containerEl } = this;
		const s = this.plugin.settings;
		containerEl.empty();

		containerEl.createEl('p', {
			text: 'Choose the keys in Settings → Hotkeys, under "Keyboard Scroll: Scroll down" and "Keyboard Scroll: Scroll up".',
			cls: 'setting-item-description',
		});

		new Setting(containerEl)
			.setName('Lines per press')
			.setDesc('How far one press scrolls the note.')
			.addSlider((sl) => sl
				.setLimits(LINES.min, LINES.max, LINES.step)
				.setValue(s.lines)
				.setDynamicTooltip()
				.onChange(async (v) => { s.lines = v; await this.plugin.saveSettings(); }));

		new Setting(containerEl)
			.setName('Smooth scrolling')
			.setDesc('Glide to the new position instead of jumping there.')
			.addToggle((t) => t.setValue(s.smooth)
				.onChange(async (v) => { s.smooth = v; await this.plugin.saveSettings(); }));

		new Setting(containerEl)
			.setName('Hold to keep scrolling')
			.setDesc('Holding the key down repeats the scroll. Off, each press scrolls once.')
			.addToggle((t) => t.setValue(s.repeat)
				.onChange(async (v) => { s.repeat = v; await this.plugin.saveSettings(); this.display(); }));

		if (s.repeat) {
			new Setting(containerEl)
				.setName('Start scrolling immediately')
				.setDesc('Holding scrolls at a steady speed right away, without waiting for the keyboard to start repeating.')
				.addToggle((t) => t.setValue(s.holdImmediate)
					.onChange(async (v) => { s.holdImmediate = v; await this.plugin.saveSettings(); this.display(); }));

			if (s.holdImmediate) {
				new Setting(containerEl)
					.setName('Speed while held')
					.setDesc('Lines per second.')
					.addSlider((sl) => sl
						.setLimits(SPEED.min, SPEED.max, SPEED.step)
						.setValue(s.holdSpeed)
						.setDynamicTooltip()
						.onChange(async (v) => { s.holdSpeed = v; await this.plugin.saveSettings(); }));
			}
		}

		new Setting(containerEl)
			.setName('Cursor follows the scroll')
			.setDesc('In editing mode, move the cursor by the same number of lines.')
			.addToggle((t) => t.setValue(s.cursorFollows)
				.onChange(async (v) => { s.cursorFollows = v; await this.plugin.saveSettings(); }));
	}
}

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

module.exports = KeyboardScrollPlugin;
