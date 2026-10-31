'use strict';
// Instant Spellcheck: underlines misspelled words the moment they are on screen,
// in English and French, in a colour of its own so it is never mistaken for
// Chrome's spellcheck.
//
// Dictionaries:
//   English  dictionaries/en_US.aff + en_US.dic (LibreOffice, see README_en_US.txt)
//   French   Chrome's own fr-FR-*.bdic in Obsidian's user data, read where it lives
//   Personal Chrome's custom word list, asked of Chrome itself, so "Add to
//            dictionary" here and in Obsidian's own menu is one list.
//
// Underlines are drawn in a CodeMirror layer over the text rather than as
// decorations: a span that comes and goes rebuilds the line, and Chrome drops its
// own underlines on rebuilt text.

const obsidian = require('obsidian');
const { Plugin, PluginSettingTab, Setting, Notice } = obsidian;

const DEFAULTS = {
	enabled: true, color: '#3d8bfd', style: 'wavy',
	noSuggestColor: '#a855f7', // an unknown word the dictionary has no correction for
	claudeOnlyUnsuggested: true, // Claude's word suggestions only for those words
	selectionAsk: true, // an "Ask Claude" chip under selected text, which starts a chat
	claudeMenuOnly: true, // no label pops up on a click or a selection: Claude is in the right-click menu
	copyDismisses: true, // Copy on an answer card dismisses that information about the word
	defineOneLine: true, // a definition is written on one line, with no line breaks
	claudeColor: '#f08c00', claudeUseAccent: true, claudeModel: 'haiku', claudeThinking: false, claudeWords: 'ahead', claudePath: '',
	checks: ['spelling', 'grammar', 'punctuation', 'wording'],
	modifiers: ['bilingual', 'informal', 'quebec'],
	claudeEnabled: true,
	claudeWholeNote: true, // a question about one word (or passage) carries the note it is in, up to 20,000 characters
	readingMarks: true, // Claude's marks drawn in reading mode too
	wordMenu: true,      // the built-in Spelling (dictionary) prompt: Claude's fix in the right-click menu
	wordAnalysis: true,  // … and the dictionary's words listed in an analysis
	// Named prompts about the word (or selection) he right-clicks. "menu": in
	// the right-click menu; "ahead" with a "filter": the words on screen that
	// match the filter are answered before he asks.
	quickPrompts: [
		{ id: 'define', name: 'Definition', kind: 'information', menu: true, ahead: true, filter: 'complex or rare words',
			text: 'Define what is pointed at as it is used in the sentence. If it is an expression or an idiom, or the word is part of one here (a fixed phrase, a phrasal verb, a saying), define the whole expression, naming it first, rather than the single word. Say what it is: its part of speech, or for an expression the kind it acts as (verbal expression, noun phrase, adverbial phrase…). Give a grammatical gender only when what you define is a noun or a noun phrase in a language with gender (masculine or feminine in French); a verbal expression such as « prendre la poudre d\'escampette » has no gender, even though a noun inside it does. If the word has other forms (masculine and feminine, singular and plural), start with all of them written out in full, separated by commas, masculine singular first, with no label: « prostré, prostrée, prostrés, prostrées », « heureux, heureuse, heureux, heureuses », « cheval, chevaux », « child, children ». Never shorten or abbreviate them yourself. For a conjugated verb, give its infinitive instead (« infinitive: prendre »). Leave the forms out for a word with no other forms and for an expression already given in its base form. Then a one-line definition.' },
		{ id: 'synonyms', name: 'Synonyms', kind: 'information', menu: true, ahead: true,
			text: 'Give up to eight synonyms that would fit in this sentence, closest first, on one line separated by commas.' },
	],
};

// ---------------------------------------------------------------- the engine

// One Hunspell dictionary: words with their flags, and the affix rules that
// generate the other forms. Only what checking needs is implemented: prefixes,
// suffixes, cross products, two-fold suffixes, NEEDAFFIX, FORBIDDENWORD. No
// compounding and no suggestions.
class HunspellDict {
	// opts: { affLines, words: [word, rawFlags][], aliases?: string[] (AF, 1-based) }
	constructor({ affLines, words, aliases }) {
		this.flagType = 'char';
		this.codes = new Map();
		for (const line of affLines) {
			const m = /^FLAG\s+(\S+)/.exec(line);
			if (m) this.flagType = m[1];
		}
		this.aliases = aliases || null;
		this.iconv = [];
		// What suggestions are built from: the letters to try, common misspellings
		// (REP), letters that differ only by an accent (MAP) and the keyboard (KEY).
		this.tryChars = '';
		this.rep = [];
		this.map = [];
		this.key = [];
		this.needAffix = this.forbidden = this.onlyInCompound = '';
		const special = { NEEDAFFIX: 'needAffix', FORBIDDENWORD: 'forbidden', ONLYINCOMPOUND: 'onlyInCompound' };
		this.sfx = new Map();
		this.pfx = new Map();
		this.maxSfx = 0;
		this.maxPfx = 0;
		const heads = new Map();
		for (const line of affLines) {
			const f = line.trim().split(/\s+/);
			if (special[f[0]] && f[1]) this[special[f[0]]] = this.flags(f[1]);
			else if (f[0] === 'ICONV' && f.length >= 3) this.iconv.push([f[1], f[2]]);
			else if (f[0] === 'TRY' && f[1]) this.tryChars = f[1];
			else if (f[0] === 'REP' && f.length >= 3) this.rep.push([f[1].replace(/_/g, ' '), f[2].replace(/_/g, ' ')]);
			else if (f[0] === 'MAP' && f[1] && !/^\d+$/.test(f[1])) this.map.push([...f[1]]);
			else if (f[0] === 'KEY' && f[1]) this.key = f[1].split('|');
			else if ((f[0] === 'SFX' || f[0] === 'PFX') && f.length >= 4) {
				const key = f[0] + ' ' + f[1];
				if (!heads.has(key)) { heads.set(key, f[2] === 'Y'); continue; }
				this.addRule(f, heads.get(key));
			}
		}
		this.contFlags = new Set();
		for (const index of [this.sfx, this.pfx])
			for (const rules of index.values())
				for (const r of rules) for (const c of r.cont) this.contFlags.add(c);
		this.words = new Map();
		for (const [word, raw] of words) {
			const flags = this.flags(raw);
			const prev = this.words.get(word);
			if (prev) prev.push(flags); else this.words.set(word, [flags]);
		}
	}

	// A raw flag field becomes a string of one private-use character per flag,
	// so membership is String.includes whatever FLAG type the file uses.
	flags(raw) {
		if (!raw) return '';
		if (this.aliases && /^\d+$/.test(raw)) return this.flags(this.aliases[+raw] || '');
		let tokens;
		if (this.flagType === 'long') tokens = raw.match(/[\s\S]{1,2}/g) || [];
		else if (this.flagType === 'num') tokens = raw.split(',');
		else tokens = [...raw];
		let out = '';
		for (const t of tokens) {
			let c = this.codes.get(t);
			if (!c) { c = String.fromCharCode(0xE000 + this.codes.size); this.codes.set(t, c); }
			out += c;
		}
		return out;
	}

	addRule(f, cross) {
		const [type, flag, strip, affixField, cond] = f;
		const slash = affixField.indexOf('/');
		const affix = slash < 0 ? affixField : affixField.slice(0, slash);
		const rule = {
			flag: this.flags(flag),
			cross,
			strip: strip === '0' ? '' : strip,
			affix: affix === '0' ? '' : affix,
			cont: slash < 0 ? '' : this.flags(affixField.slice(slash + 1)),
			cond: conditionRegex(cond, type === 'SFX'),
		};
		const index = type === 'SFX' ? this.sfx : this.pfx;
		if (!index.has(rule.affix)) index.set(rule.affix, []);
		index.get(rule.affix).push(rule);
		if (type === 'SFX') this.maxSfx = Math.max(this.maxSfx, rule.affix.length);
		else this.maxPfx = Math.max(this.maxPfx, rule.affix.length);
	}

	convert(word) {
		for (const [from, to] of this.iconv) if (word.includes(from)) word = word.split(from).join(to);
		return word;
	}

	// Is `root` in the dictionary carrying `need` (and `need2`)? With no flag
	// asked for, the bare word must be allowed to stand alone.
	has(root, need, need2) {
		const entries = this.words.get(root);
		if (!entries) return false;
		for (const fl of entries) {
			if (this.forbidden && fl.includes(this.forbidden)) continue;
			if (need) {
				if (!fl.includes(need)) continue;
				if (need2 && !fl.includes(need2)) continue;
				return true;
			}
			if (this.needAffix && fl.includes(this.needAffix)) continue;
			if (this.onlyInCompound && fl.includes(this.onlyInCompound)) continue;
			return true;
		}
		return false;
	}

	standsAlone(rule) {
		return !(this.needAffix && rule.cont.includes(this.needAffix));
	}

	check(word) {
		word = this.convert(word);
		return this.has(word) || this.suffixed(word, null) || this.prefixed(word);
	}

	// word = root + suffix, possibly under a prefix already stripped (pfx).
	suffixed(word, pfx) {
		const len = word.length;
		for (let i = Math.min(len, this.maxSfx); i >= 0; i--) {
			const rules = this.sfx.get(word.slice(len - i));
			if (!rules) continue;
			const stem = word.slice(0, len - i);
			for (const r of rules) {
				const root = stem + r.strip;
				if (!root || (r.cond && !r.cond.test(root))) continue;
				if (pfx) {
					// The prefix applies to the root alongside the suffix (cross
					// product), or to the suffixed form (the suffix's continuation).
					if (r.cross && pfx.cross && this.has(root, r.flag, pfx.flag)) return true;
					if (r.cont.includes(pfx.flag) && this.has(root, r.flag)) return true;
					continue;
				}
				if (this.standsAlone(r) && this.has(root, r.flag)) return true;
				if (this.contFlags.has(r.flag) && this.twofold(root, r.flag)) return true;
			}
		}
		return false;
	}

	// root2 + inner suffix (whose continuation allows `outer`) = word.
	twofold(word, outer) {
		const len = word.length;
		for (let i = Math.min(len, this.maxSfx); i >= 0; i--) {
			const rules = this.sfx.get(word.slice(len - i));
			if (!rules) continue;
			const stem = word.slice(0, len - i);
			for (const r of rules) {
				if (!r.cont.includes(outer)) continue;
				const root = stem + r.strip;
				if (!root || (r.cond && !r.cond.test(root))) continue;
				if (this.has(root, r.flag)) return true;
			}
		}
		return false;
	}

	prefixed(word) {
		for (let i = Math.min(word.length, this.maxPfx); i >= 0; i--) {
			const rules = this.pfx.get(word.slice(0, i));
			if (!rules) continue;
			const rest = word.slice(i);
			for (const r of rules) {
				const root = r.strip + rest;
				if (!root || (r.cond && !r.cond.test(root))) continue;
				if (this.standsAlone(r) && this.has(root, r.flag)) return true;
				if (this.suffixed(root, r)) return true;
			}
		}
		return false;
	}
}

// A Hunspell condition (`[^aeiou]y`, `.`) as a regex anchored where the affix
// attaches: the end of the root for a suffix, the start for a prefix.
function conditionRegex(cond, atEnd) {
	if (!cond || cond === '.') return null;
	let src = '';
	for (let i = 0; i < cond.length; i++) {
		const c = cond[i];
		if (c === '[') {
			const end = cond.indexOf(']', i);
			if (end < 0) return null;
			const body = cond.slice(i + 1, end).replace(/[\\\]\-]/g, '\\$&');
			src += body[0] === '^' ? '[^' + body.slice(1) + ']' : '[' + body + ']';
			i = end;
		} else if (c === '.') src += '[\\s\\S]';
		else src += c.replace(/[.*+?^${}()|[\]\\\/-]/g, '\\$&');
	}
	try { return new RegExp(atEnd ? '(?:' + src + ')$' : '^(?:' + src + ')', 'u'); }
	catch (e) { return null; }
}

function parseAff(text) { return text.split(/\r?\n/).filter(l => l && !l.startsWith('#')); }

function parseDic(text) {
	const lines = text.split(/\r?\n/);
	const out = [];
	for (let i = 1; i < lines.length; i++) {
		const line = lines[i].split('\t')[0].trim();
		if (!line) continue;
		// "word/flags"; a backslash escapes a slash inside the word.
		const m = /^((?:\\\/|[^/])+)(?:\/(\S*))?/.exec(line);
		if (m) out.push([m[1].replace(/\\\//g, '/'), m[2] || '']);
	}
	return out;
}

// Chrome's binary dictionary (BDict, see chromium third_party/hunspell/google/bdict.h).
// Returns the same shape as a parsed .aff/.dic: rule lines, AF aliases, words.
function readBdic(buf) {
	const u32 = o => buf.readUInt32LE(o), u16 = o => buf.readUInt16LE(o);
	if (u32(0) !== 0x63694442) throw new Error('not a .bdic file');
	const affOff = u32(8), dicOff = u32(12);
	const groupOff = u32(affOff), ruleOff = u32(affOff + 4), otherOff = u32(affOff + 12);
	const strings = off => {
		const out = [];
		for (;;) {
			const e = buf.indexOf(0, off);
			if (e < 0 || e === off) break;
			out.push(buf.toString('utf8', off, e));
			off = e + 1;
		}
		return out;
	};
	// groups[0] is the "AF n" header, so an affix id indexes it directly.
	const aliases = strings(groupOff).map(g => g.replace(/^AF\s*/, ''));
	const repFlat = strings(u32(affOff + 8)), repLines = [];
	for (let i = 0; i + 1 < repFlat.length; i += 2) repLines.push('REP ' + repFlat[i] + ' ' + repFlat[i + 1]);
	const affLines = strings(otherOff).concat(strings(ruleOff), repLines);
	const words = [];
	const emit = (bytes, ids) => {
		const word = Buffer.from(bytes).toString('utf8');
		if (!ids.length) ids = [0];
		for (const id of ids) words.push([word, id ? String(id) : '']);
	};
	const stack = [[dicOff, []]];
	while (stack.length) {
		const [off, prefix] = stack.pop();
		const id = buf[off];
		if ((id & 0x80) === 0) { // leaf
			let word = prefix, extra = 0;
			if ((id & 0xC0) === 0x40) {
				const e = buf.indexOf(0, off + 2);
				word = prefix.concat([...buf.subarray(off + 2, e)]);
				extra = e - (off + 2) + 1;
			}
			const first = ((id & 0x1F) << 8) + buf[off + 1], ids = [];
			if (first !== 0x1FFF) ids.push(first);
			if ((id & 0xA0) === 0x20 || first === 0x1FFF)
				for (let a = off + 2 + extra; ; a += 2) {
					const v = u16(a);
					if (v === 0xFFFF) break;
					ids.push(v);
				}
			emit(word, ids);
		} else if ((id & 0xFC) === 0xC0) { // lookup table
			const is32 = (id & 0x02) !== 0, has0 = (id & 0x01) !== 0;
			const first = buf[off + 1], n = buf[off + 2], size = is32 ? 4 : 2;
			const at = o => { const v = is32 ? u32(o) : u16(o); return v ? (is32 ? v : off + v) : 0; };
			let t = off + 3;
			if (has0) { const c = at(t); if (c) stack.push([c, prefix]); t += size; }
			for (let i = 0; i < n; i++) {
				const c = at(t + i * size);
				if (!c) continue;
				const ch = first + i;
				stack.push([c, ch ? prefix.concat([ch]) : prefix]);
			}
		} else if ((id & 0xE0) === 0xE0) { // list
			const n = id & 0x0F, wide = (id & 0xF0) === 0xF0, w = wide ? 3 : 2, kids = off + 1 + n * w;
			for (let i = 0; i < n; i++) {
				const ch = buf[off + 1 + i * w];
				const rel = wide ? u16(off + 2 + i * w) : buf[off + 2 + i * w];
				stack.push([kids + rel, ch ? prefix.concat([ch]) : prefix]);
			}
		} else throw new Error('corrupt .bdic node at ' + off);
	}
	return { affLines, aliases, words };
}

// The underline as a background along the bottom of a box, so a word gets one
// unbroken line whatever DOM its text is split across.
function underlinePaint(style, color) {
	if (style === 'wavy') {
		const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='8' height='5' viewBox='0 0 8 5'><path d='M0 2.5 Q2 0.5 4 2.5 T8 2.5' fill='none' stroke='${color}' stroke-width='1.5'/></svg>`;
		return `url("data:image/svg+xml,${encodeURIComponent(svg)}") repeat-x left bottom / 8px 5px`;
	}
	if (style === 'dotted') return `radial-gradient(circle, ${color} 1px, transparent 1.3px) round no-repeat left bottom / 4px 3px`;
	if (style === 'dashed') return `linear-gradient(90deg, ${color} 60%, transparent 0) repeat-x left bottom / 7px 1.5px`;
	return `linear-gradient(${color}, ${color}) no-repeat left bottom / 100% 1.5px`;
}

// ------------------------------------------------------------- the checker

const WORD = /[\p{L}\p{M}\p{N}]+(?:['’\-][\p{L}\p{M}\p{N}]+)*/gu;
const VOWELS = 'aeiouyéèêàâîôû';
// Letters without accents or case, to compare a word with its correction.
const fold = w => (w || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
// How much of a word a correction keeps: the shared start plus the shared end.
function overlap(a, b) {
	a = fold(a); b = fold(b);
	const n = Math.min(a.length, b.length);
	let p = 0, q = 0;
	while (p < n && a[p] === b[p]) p++;
	while (q < n - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++;
	return p + q;
}
const ELISIONS = new Set(['l', 'd', 'j', 'm', 'n', 's', 't', 'c', 'qu', 'jusqu', 'lorsqu', 'puisqu', 'quoiqu', 'presqu', 'quelqu']);

class Checker {
	constructor() {
		this.dicts = [];
		this.personal = new Set();
		this.cache = new Map();
		this.freq = new Map();
		// token -> whether suggest() found anything for it, filled by suggest().
		this.suggestion = new Map();
	}

	// The dictionaries or the personal list changed: every verdict is stale.
	forget() {
		this.cache.clear();
		this.suggestion.clear();
	}

	// How often he writes a word (counted over his vault): the dictionaries say
	// nothing about which words are common, and "the" should beat "tech".
	commonness(word) {
		// A split is only as common as its rarer half.
		const n = Math.min(...word.split(' ').map(p => this.freq.get(p.toLowerCase()) || 0));
		return 0.5 * Math.log10(1 + n);
	}

	countWords(text) {
		WORD.lastIndex = 0;
		let m;
		while ((m = WORD.exec(text))) {
			const w = m[0].toLowerCase().replace(/’/g, "'");
			this.freq.set(w, (this.freq.get(w) || 0) + 1);
		}
	}

	setPersonal(words) {
		this.personal = new Set();
		for (const w of words) { this.personal.add(w); this.personal.add(w.toLowerCase()); }
		this.forget();
	}

	known(word) {
		if (this.personal.has(word) || this.personal.has(word.toLowerCase())) return true;
		const lower = word.toLowerCase();
		const capital = word[0] + word.slice(1).toLowerCase();
		for (const d of this.dicts) {
			if (d.check(word)) return true;
			// A capital at the start of a sentence, or a whole word in capitals.
			if (word !== lower && word === capital && d.check(lower)) return true;
		}
		return false;
	}

	// Should this token be underlined?
	wrong(token) {
		const hit = this.cache.get(token);
		if (hit !== undefined) return hit;
		const verdict = !this.ok(token);
		if (this.cache.size > 50000) this.cache.clear();
		this.cache.set(token, verdict);
		return verdict;
	}

	ok(token) {
		if (/\p{N}/u.test(token)) return true;               // 3D, 2nd, v1.2
		const plain = token.replace(/’/g, "'");
		if ([...plain].length < 2) return true;
		if (plain === plain.toUpperCase()) return true;       // acronyms: ADN, HTML
		if (this.known(plain)) return true;
		// Elision: l'arbre, qu'il, jusqu'à.
		const apo = plain.indexOf("'");
		if (apo > 0) {
			const head = plain.slice(0, apo).toLowerCase(), rest = plain.slice(apo + 1);
			if (ELISIONS.has(head) && (rest.length < 2 || this.ok(rest))) return true;
			// Possessive: Leander's, the class's.
			if (/^'s$/i.test(plain.slice(apo)) && this.ok(plain.slice(0, apo))) return true;
		}
		// Hyphenated: every part is a word.
		if (plain.includes('-')) return plain.split('-').every(p => !p || this.ok(p));
		return false;
	}

	// Corrections for a misspelled token, best first. Every candidate one edit
	// away is checked against the dictionaries and the known ones are ranked by
	// how cheap the edit is and how much of the word they keep. Two edits away is
	// tried only when one edit found nothing: first the commonest double slips
	// (vowels, doubled letters), then anything, within a time budget.
	suggest(token, max = 7) {
		const plain = token.replace(/’/g, "'");
		const apo = plain.indexOf("'");
		if (apo > 0 && ELISIONS.has(plain.slice(0, apo).toLowerCase())) {
			const head = plain.slice(0, apo + 1);
			const out = this.suggest(plain.slice(apo + 1), max).map(s => head + s);
			this.suggestion.set(token, out.length > 0);
			return out;
		}
		const lower = plain.toLowerCase();
		const capitalised = plain !== lower && plain[0] + plain.slice(1).toLowerCase() === plain;
		const found = new Map(); // word -> score
		const tried = new Set([plain]);
		const consider = (w, cost) => {
			if (tried.has(w)) return;
			tried.add(w);
			let word = w;
			const ok = w.includes(' ') ? w.split(' ').every(p => p && this.known(p)) : this.known(w);
			if (!ok) {
				// A proper noun written in lower case: paris -> Paris.
				const cap = w[0].toUpperCase() + w.slice(1);
				if (w.includes(' ') || !this.known(cap) || this.known(w.toLowerCase())) return;
				word = cap;
				cost += 0.2;
			}
			const score = cost - 0.6 * overlap(lower, word) - (fold(word[0]) === fold(lower[0]) ? 0.5 : 0) - this.commonness(word);
			if (!found.has(word) || found.get(word) > score) found.set(word, score);
		};
		const t0 = performance.now();
		consider(lower, 0);
		for (const [w, cost] of this.edits1(lower)) consider(w, cost);
		if (!found.size && lower.length >= 4) {
			outer: for (const [e, c1] of this.slips(lower))
				for (const [w, c2] of this.slips(e)) {
					consider(w, c1 + c2);
					if (performance.now() - t0 > 250) break outer;
				}
		}
		if (!found.size && lower.length >= 4) {
			outer: for (const [e, c1] of this.edits1(lower, true))
				for (const [w, c2] of this.edits1(e, true)) {
					consider(w, c1 + c2);
					if (found.size >= max || performance.now() - t0 > 250) break outer;
				}
		}
		if (this.suggestion.size > 20000) this.suggestion.clear();
		this.suggestion.set(token, found.size > 0);
		return [...found].sort((x, y) => x[1] - y[1]).slice(0, max).map(([w]) =>
			capitalised && w === w.toLowerCase() ? w[0].toUpperCase() + w.slice(1) : w);
	}

	// Every [string, cost] one edit away. Common misspellings (REP) and accents
	// (MAP) cost least, then swapped and doubled letters, nearby keys, missing and
	// extra letters, other letters, and a word split in two. `light` skips the
	// tables and the split, for the two-edit search.
	*edits1(w, light) {
		const dicts = this.dicts, n = w.length;
		if (!light) {
			for (const d of dicts) for (const [a, b] of d.rep)
				for (let i = w.indexOf(a); i >= 0; i = w.indexOf(a, i + 1)) yield [w.slice(0, i) + b + w.slice(i + a.length), 0];
			for (const d of dicts) for (const group of d.map)
				for (let i = 0; i < n; i++) if (group.includes(w[i]))
					for (const c of group) if (c !== w[i] && c === c.toLowerCase()) yield [w.slice(0, i) + c + w.slice(i + 1), 0];
		}
		yield* this.slips(w);
		if (!light) for (const d of dicts) for (const row of d.key)
			for (let i = 0; i < n; i++) {
				const k = row.indexOf(w[i]);
				if (k > 0) yield [w.slice(0, i) + row[k - 1] + w.slice(i + 1), 2.2];
				if (k >= 0 && k < row.length - 1) yield [w.slice(0, i) + row[k + 1] + w.slice(i + 1), 2.2];
			}
		const letters = this.alphabet(light);
		for (let i = 0; i < n; i++) yield [w.slice(0, i) + w.slice(i + 1), 2];
		for (let i = 0; i <= n; i++) for (const c of letters) yield [w.slice(0, i) + c + w.slice(i), 2];
		for (let i = 0; i < n; i++) for (const c of letters) if (c !== w[i]) yield [w.slice(0, i) + c + w.slice(i + 1), 2.5];
		if (!light) for (let i = 2; i <= n - 2; i++) yield [w.slice(0, i) + ' ' + w.slice(i), 3.5];
	}

	// The cheapest slips, small enough to apply twice: swapped neighbours, a
	// doubled letter undone or added, one vowel for another.
	*slips(w) {
		const n = w.length;
		for (let i = 0; i < n - 1; i++) if (w[i] !== w[i + 1]) yield [w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2), 1];
		for (let i = 0; i < n - 1; i++) if (w[i] === w[i + 1]) yield [w.slice(0, i) + w.slice(i + 1), 1];
		for (let i = 0; i < n; i++) if (/\p{L}/u.test(w[i]) && w[i] !== w[i + 1]) yield [w.slice(0, i + 1) + w[i] + w.slice(i + 1), 1];
		for (let i = 0; i < n; i++) if (VOWELS.includes(w[i]))
			for (const v of VOWELS) if (v !== w[i]) yield [w.slice(0, i) + v + w.slice(i + 1), 1.5];
	}

	// Lower-case letters the dictionaries say are worth trying, commonest first.
	alphabet(light) {
		const key = light ? 'alphabetLight' : 'alphabetFull';
		if (this[key]) return this[key];
		const seen = new Set();
		for (const d of this.dicts) for (const c of d.tryChars) if (c === c.toLowerCase() && /\p{L}/u.test(c)) seen.add(c);
		for (const c of "abcdefghijklmnopqrstuvwxyz'-") seen.add(c);
		const all = [...seen];
		return (this[key] = light ? all.filter(c => /[a-zéèàêç]/.test(c)) : all);
	}

	// Misspelled [from, to) offsets in a piece of text starting at `base`.
	scan(text, base, out) {
		WORD.lastIndex = 0;
		let m;
		while ((m = WORD.exec(text))) if (this.wrong(m[0])) out.push([base + m.index, base + m.index + m[0].length]);
		return out;
	}
}

// --------------------------------------------------------------- the editor

// Syntax nodes whose text is not prose: code, links, URLs, tags, math,
// frontmatter, comments, HTML, and the markup itself.
const SKIP = /code|url|link|hashtag|(^|[ _])tag|math|frontmatter|comment|html|footref|formatting|escape|hr\b/;

// ------------------------------------------------------------------ Claude

// What the panel can ask Claude to look for.
const CHECKS = [
	['spelling', 'Spelling', 'misspelled words'],
	['grammar', 'Grammar', 'grammar errors, including agreement (gender, number) and verb conjugation'],
	['punctuation', 'Punctuation', 'punctuation and typography, including French spacing rules'],
	['wording', 'Word choice', 'wrong or confused words: homophones, false friends, anglicisms, a missing or doubled word'],
	['flow', 'Flow', 'awkward, hard-to-read or repetitive phrasing (suggest a smoother version)'],
];
CHECKS.push(['tone', 'Tone', 'tone and formality: wording too informal or too formal for the rest of the text, or a register that changes without reason (tu and vous, slang in formal writing)']);
const CHECK_NAMES = Object.fromEntries(CHECKS.map(([k, n]) => [k, n]));
// The correction modes as quick prompts: one way each of looking at a text.
// What Claude does falls in two kinds: corrections and suggestions, which are
// underlined, and information, which is marked with a small raised sign.
const KINDS = [['correction', 'Corrections and suggestions'], ['information', 'Information']];
const kindOf = q => q.kind === 'correction' ? 'correction' : 'information';
// Each prompt draws its marks in its own class, so it can have its own look.
const lookClass = id => 'isp-q-' + String(id).toLowerCase().replace(/[^a-z0-9]+/g, '-');
// Definitions on one line (v4.19.0, his ask, on by default). The Definition
// prompt (id 'define') is asked to write on one line wherever it is sent, and
// any line break that still comes back is folded into " · ", so the promise
// holds whatever the model does. Set from the plugin's settings.
const ONE_LINE = { on: true };
const isDefinition = q => !!q && q.id === 'define';
const qText = q => q.text.trim() + (ONE_LINE.on && isDefinition(q) ? ' Write the whole answer on one line, with no line breaks.' : '');
const oneLine = (q, answer) => ONE_LINE.on && isDefinition(q) ? String(answer).trim().replace(/[ \t]*(\r?\n)+[ \t]*/g, ' · ') : answer;
// Regular forms the short way (v4.22.0, his ask): Claude is asked for
// « prostré.e.s » but often writes the four forms out, so a definition's
// answer is folded here too. Only a run whose forms are the masculine
// singular plus regular endings is touched.
const shortForms = answer => String(answer).replace(/[\p{L}’'-]+(?:, [\p{L}’'-]+){1,3}/gu, run => {
	const forms = [...new Set(run.split(', '))];
	const base = forms.slice().sort((a, b) => a.length - b.length)[0];
	const ends = new Set(forms.map(f => f.startsWith(base) ? f.slice(base.length) : null));
	if (ends.has(null) || ends.size !== forms.length) return run;
	ends.delete('');
	const pluralAlready = /[sx]$/.test(base);
	const want = [...ends].sort().join(',');
	if (want === 'e,es,s' || (pluralAlready && want === 'e,es')) return base + '.e.s';
	if (want === 'e') return base + '.e';
	if (want === 's' || want === 'x') return base + '.' + want;
	if (want === 'es' && base.endsWith('e') === false) return run;
	return run;
});
const defAnswer = (q, answer) => isDefinition(q) ? oneLine(q, shortForms(answer)) : answer;
// A quick prompt written into a chat message: its prompt speaks of "this word"
// or "this sentence", so it says where it applies, from "Where to apply it".
const chatQuickText = q => {
	const where = (q.filter || '').trim();
	return where
		? `For each word or passage in the text that is one of these: ${where}. ${qText(q)}`
		: `${qText(q)} Apply it to the words or passages in the text where it is useful.`;
};
const BUILTIN_ID = 'dictionary';
const BUILTIN_NAME = 'Spelling (dictionary)';
const LINE_STYLES = { wavy: 'Wavy', dotted: 'Dotted', dashed: 'Dashed', solid: 'Solid' };
const SYMBOLS = { sparkle: 'Sparkle', i: 'i', '*': '*', '†': '†', '?': '?', '•': '•', custom: 'Other…' };
// The AI sparkle marking information: a large four-pointed star and a small
// one, used as a mask so it takes Claude's colour.
const SPARKLE = `url("data:image/svg+xml,${encodeURIComponent(
	"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'>" +
	"<path d='M10 2c.6 4.4 3.6 7.4 8 8-4.4.6-7.4 3.6-8 8-.6-4.4-3.6-7.4-8-8 4.4-.6 7.4-3.6 8-8z'/>" +
	"<path d='M19 13c.3 2 1.5 3.2 3.5 3.5-2 .3-3.2 1.5-3.5 3.5-.3-2-1.5-3.2-3.5-3.5 2-.3 3.2-1.5 3.5-3.5z'/></svg>")}")`;
const SMART_SPELLING = 'Look at every word, not only the ones the spelling dictionary underlines, and find words that are misspelled for the accepted languages and the rules given (a real word in the wrong place counts, such as their for there).';
const checkPrompt = ([k, n, d], analysis) => k === 'spelling'
	? { id: 'check-spelling', name: 'Smart spelling', text: SMART_SPELLING, menu: false, ahead: false, filter: '', analysis, kind: 'correction' }
	: { id: 'check-' + k, name: n, text: 'Look for ' + d + '.', menu: false, ahead: false, filter: '', analysis, kind: 'correction' };

// Modifiers change how Claude checks, whatever it checks for. Each is a short
// name for the panel and the sentence Claude is given.
const MODIFIERS = [
	['bilingual', 'Accept bilingual language',
		'The author writes in French and English and mixes them on purpose. A French word or phrase in an English sentence, or an English one in a French sentence, is deliberate: never correct it for being in the other language and never translate it. Only correct its spelling or grammar within its own language.'],
	['informal', 'Keep informal tone',
		'The author writes informally on purpose: casual wording, contractions, loose or short sentences, and slang where it fits. Keep that tone. Never make the text more formal, never report informality itself as a problem, and phrase every correction in the same informal register.'],
	['quebec', 'Québec French',
		'The author writes Québec French. Follow Québec usage and the conventions of the Office québécois de la langue française: Québec words and expressions (courriel, magasiner, fin de semaine, char, blonde, chum, etc.) are correct and must not be replaced by France French ones; spellings accepted in Québec, including the 1990 rectifications, are correct; and Québec typography applies, so no space is required before ? ! or ; (a space before : is kept).'],
];
// When a modifier means something: mixing needs both languages, Québec needs French.
const MODIFIER_NEEDS = {
	bilingual: L => L.en && L.fr ? '' : 'Needs both English and French',
	quebec: L => L.fr ? '' : 'Needs French',
};
// The languages are Obsidian's own spellcheck languages, written into the
// modifier list as 'english', 'french', 'american' and 'british' (see mods()).
function englishText(mods) {
	const us = mods.includes('american'), uk = mods.includes('british');
	if (us && uk) return 'American and British English spellings are both correct (color and colour, center and centre, organize and organise): never change one into the other.';
	if (uk) return 'Use British English spelling: change American spellings to British ones (color to colour, center to centre, traveled to travelled, program to programme where it means a plan or show). Both -ise and -ize are acceptable.';
	return 'Use American English spelling: change British spellings to American ones (colour to color, centre to center, travelled to traveled, organise to organize).';
}
const modifierText = mods => {
	mods = mods || [];
	const lines = MODIFIERS.filter(([k, , d]) => d && mods.includes(k)).map(([, , d]) => d);
	const en = mods.includes('english'), fr = mods.includes('french');
	if (en) lines.push(englishText(mods));
	if (en && !fr) lines.push('The text should be in English only: treat French words and sentences as mistakes (names and established loanwords excepted) and suggest English instead.');
	if (fr && !en) lines.push('The text should be in French only: treat English words and sentences as mistakes (names and established loanwords excepted) and suggest French instead.');
	return lines.join('\n');
};

// Claude through Claude Code (`claude -p`), so checks are covered by his Claude
// subscription instead of an API key. One call at a time; no tools, no MCP
// servers, no saved session, run from an empty folder so no CLAUDE.md is read.
class ClaudeRunner {
	constructor(plugin) {
		this.plugin = plugin;
		this.chain = Promise.resolve();
		this.fake = null; // tests: async (system, prompt) => reply text
	}

	exe() {
		const fs = require('fs'), path = require('path'), os = require('os');
		const set = this.plugin.settings.claudePath;
		if (set) return set;
		const local = path.join(os.homedir(), '.local', 'bin', 'claude.exe');
		if (fs.existsSync(local)) return local;
		// The copy the Claude desktop app keeps, newest version first. The app is a
		// Store package, so outside it that folder lives under Packages\Claude_*.
		const roots = [path.join(process.env.APPDATA || '', 'Claude', 'claude-code')];
		try {
			const pk = path.join(process.env.LOCALAPPDATA || '', 'Packages');
			for (const d of fs.readdirSync(pk)) if (/^Claude_/.test(d))
				roots.push(path.join(pk, d, 'LocalCache', 'Roaming', 'Claude', 'claude-code'));
		} catch (e) { /* no packages */ }
		for (const root of roots) {
			try {
				const versions = fs.readdirSync(root).sort((x, y) => y.localeCompare(x, undefined, { numeric: true }));
				for (const v of versions) for (const h of fs.readdirSync(path.join(root, v))) {
					const f = path.join(root, v, h, 'claude.exe');
					if (fs.existsSync(f)) return f;
				}
			} catch (e) { /* not here */ }
		}
		return 'claude';
	}

	// Resolves with Claude's reply as text.
	say(system, prompt) {
		const job = this.chain.then(() => this.call(system, prompt));
		this.chain = job.catch(() => {});
		return job;
	}

	// Resolves with the parsed JSON object Claude replied with.
	ask(system, prompt) {
		const job = this.chain.then(() => this.call(system, prompt));
		this.chain = job.catch(() => {});
		return job.then(parseReply);
	}

	// Stop the call in progress; it fails with "Cancelled".
	cancel() {
		this.cancelled = true;
		if (this.child) this.child.kill();
	}

	call(system, prompt) {
		this.cancelled = false;
		if (this.fake) return this.fake(system, prompt);
		const { spawn } = require('child_process'), path = require('path'), os = require('os'), fs = require('fs');
		const cwd = path.join(os.tmpdir(), 'obsidian-instant-spellcheck');
		fs.mkdirSync(cwd, { recursive: true });
		const args = ['-p', '--model', this.plugin.settings.claudeModel || 'haiku', '--output-format', 'json',
			'--tools', '', '--strict-mcp-config', '--no-session-persistence', '--system-prompt', system];
		return new Promise((resolve, reject) => {
			let child;
			// Claude Code lets Claude think before answering by default. For proofreading
			// that hidden reasoning was most of the wait (measured: 36 s with it, 8 s
			// without, on the same note), so it is off unless the setting says otherwise.
			const env = { ...process.env };
			if (!this.plugin.settings.claudeThinking) env.MAX_THINKING_TOKENS = '0';
			try { child = spawn(this.exe(), args, { cwd, env, windowsHide: true }); }
			catch (e) { reject(new Error('Could not start Claude Code: ' + e.message)); return; }
			let out = '', err = '';
			const timer = setTimeout(() => { child.kill(); reject(new Error('Claude took longer than 2 minutes')); }, 120000);
			child.stdout.on('data', d => out += d);
			child.stderr.on('data', d => err += d);
			child.on('error', e => {
				clearTimeout(timer);
				reject(new Error(e.code === 'ENOENT' ? 'Claude Code was not found (set its path in the settings)' : e.message));
			});
			child.on('close', () => {
				clearTimeout(timer);
				let res;
				try { res = JSON.parse(out); }
				catch (e) {
					reject(new Error(this.cancelled ? 'Cancelled' : (err || out || 'No reply from Claude Code').trim().slice(0, 300)));
					return;
				}
				if (res.is_error) reject(new Error(/not logged in/i.test(res.result || '')
					? 'Claude Code is not signed in: run claude once in a terminal and type /login'
					: String(res.result || 'Claude Code error')));
				else resolve(String(res.result || ''));
			});
			this.child = child;
			child.on('close', () => { if (this.child === child) this.child = null; });
			child.stdin.end(prompt);
		});
	}
}

// Claude's reply as JSON, tolerating a code fence or a sentence around it.
function parseReply(text) {
	const t = String(text);
	const a = t.indexOf('{'), b = t.lastIndexOf('}');
	if (a < 0 || b < a) throw new Error('Claude did not reply with JSON');
	return JSON.parse(t.slice(a, b + 1));
}

const MAX_CHATS = 30;
const WORD_SYSTEM = 'You correct one misspelled word in a note written in French, English or both. ' +
	'Reply with JSON only: {"suggestion": string, "reason": string}. "suggestion" is the corrected word (or words) exactly as it should appear in the sentence, with the same capitalisation. ' +
	'"reason" is at most 12 words, in the language of the sentence. ' +
	'If the word should stay as it is (a name, a rare or technical word, a borrowing, a deliberate coinage, an unusual but valid derivative or use of a word), return it unchanged and make "reason" say specifically what it is and why a dictionary may not know it, so the author can decide whether to keep it: for example "rare derivative of modularize, used as an adjective", "brand name" or "Québec word for weekend". Never answer only "looks intentional".';

const WORDS_SYSTEM = 'You correct misspelled words in a note written in French, English or both. Each numbered item gives a word and its sentence. ' +
	'Reply with JSON only: {"words": [{"n": number, "suggestion": string, "reason": string}]}, one entry per item. ' +
	'"suggestion" is the corrected word (or words) exactly as it should appear in its sentence, with the same capitalisation. "reason" is at most 12 words, in the language of the sentence. ' +
	'If a word should stay as it is (a name, a rare or technical word, a borrowing, a deliberate coinage, an unusual but valid derivative or use of a word), return it unchanged and make "reason" say specifically what it is and why a dictionary may not know it, so the author can decide whether to keep it: for example "rare derivative of modularize, used as an adjective", "brand name" or "Québec word for weekend". Never answer only "looks intentional".';

// Quick prompts: one call answers every prompt asked about one word or passage.
const QUICK_SYSTEM = 'You answer quick questions about a word or passage that the author points at in their note, written in French, English or both. ' +
	'Answer each question briefly in Markdown, a few lines at most, with no preamble. Answer in the language of the passage unless the question says otherwise. ' +
	'Reply with JSON only: {"answers": [{"n": number, "answer": string}]}, one entry per numbered question.';

// Ahead of time: one read of the text on screen finds what matches each
// prompt's filter and answers the prompt for it.
const QUICK_SCAN_SYSTEM = 'You read a passage of the author\'s note, written in French, English or both, and answer numbered questions ahead of time. ' +
	'Each question has a filter describing which words or short passages it is for, and is either a correction or information. For each question, find every word or short passage in the text that matches its filter, and answer the question about it as it is used in its sentence. ' +
	'Skip everything that does not match; finding nothing for a question is fine. ' +
	'Reply with JSON only: {"found": [...]}. Each item has "n" (the question\'s number) and "text" (the word or passage exactly as written in the text). ' +
	'For a correction, only report a real problem, with "text" the exact characters to replace (as short as possible), "before" (the 1 to 4 words immediately before it, verbatim, "" at the start of a line), "replacement" (what should stand in its place) and "explanation" (one short sentence, in the language of the passage). ' +
	'For information, add "answer": brief Markdown, a few lines at most, in the language of the passage unless the question says otherwise. ' +
	'Never correct names, technical terms, code, URLs or Markdown syntax.';

function wordPrompt(word, sentence) { return `Sentence: «${sentence}»\nWord to correct: «${word}»`; }

// The note a word is in, so Claude reads the word in context: at most
// NOTE_CONTEXT characters, centred on the middle of from…to.
const NOTE_CONTEXT = 20000;
function noteAround(doc, from, to) {
	if (doc.length <= NOTE_CONTEXT) return doc;
	const a = Math.min(Math.max(0, Math.round((from + to - NOTE_CONTEXT) / 2)), doc.length - NOTE_CONTEXT);
	return (a > 0 ? '…' : '') + doc.slice(a, a + NOTE_CONTEXT) + (a + NOTE_CONTEXT < doc.length ? '…' : '');
}
function noteBlock(name, doc, from, to) {
	return `<note name="${name}">\n${noteAround(doc, from, to)}\n</note>\nThe note is there as context only: answer only about what is asked below.\n\n`;
}

// Everything Claude does in the panel happens in a chat. A reply is text for the
// author plus, when asked for, corrections, which the plugin underlines and lists.
function chatSystem(target) {
	return 'You are Claude, helping the author of a note with their writing, in French, English or both. ' +
		'The text under discussion is given between tags before the conversation. ' +
		'Reply with JSON only: {"reply": string, "issues": [...], "information": [...]}. ' +
		'"reply" answers the author\'s last message, in Markdown, briefly, in the language they write to you in. ' +
		'Fill "issues" only when the author asks you to correct, proofread, fix or change the text; otherwise leave it empty. ' +
		'Fill "information" only when the request asks for information about words or passages (definitions, synonyms and the like); otherwise leave it empty. ' +
		'Each item is {"name": string, "text": string, "before": string, "answer": string}: "name" is the kind of information as named in the request, "text" the word or passage verbatim, "before" the 1 to 4 words immediately before it, verbatim, and "answer" brief Markdown. ' +
		'The corrections are shown to the author separately, so do not list them again in "reply": a sentence about them is enough. ' +
		'Each issue is {"text": string, "before": string, "replacement": string, "category": string, "explanation": string}. ' +
		'"text": the exact characters to replace, copied verbatim, as short as possible (usually one to four words). ' +
		'"before": the 1 to 4 words immediately before "text", verbatim ("" at the start of a line). ' +
		'"replacement": what should stand in its place. "category": the name of the kind of problem, as named in the request (for example Spelling or Grammar), or other. ' +
		'"explanation": one short sentence, in the language of the passage. ' +
		(target === 'clipboard'
			? 'Corrections apply only to the text inside <clipboard>; a <note> is there as context only. '
			: 'Corrections apply to the text inside <note>. ') +
		'Never correct names, technical terms, code, URLs, Markdown syntax, YAML frontmatter, or anything inside [[ ]] or backticks.';
}

// What the two buttons ask for, before anything he adds.
function analysisRequest(prompts, what, mods, info = []) {
	const how = modifierText(mods);
	const parts = [];
	if (prompts.length) parts.push(`Proofread ${what}. Report only real problems of these kinds:\n` +
		prompts.map(q => `- ${q.name.trim() || 'Check'}: ${qText(q)}` + ((q.filter || '').trim() ? ` Only for: ${q.filter.trim()}.` : '')).join('\n'));
	if (info.length) parts.push(`${prompts.length ? 'Also' : 'Then'}, for each kind of information below, find every word or passage in ${what} that its "For" describes, ` +
		`and add one item to "information" for each (name = the kind's name). Do not leave "information" empty when such words exist:\n` +
		info.map(q => `- ${q.name.trim() || 'Information'}: ${qText(q)} For: ${(q.filter || '').trim() || 'only the words or passages where it is useful'}.`).join('\n'));
	return parts.join('\n\n') + (how ? '\n' + how : '');
}

// A prompt is shown at three levels: what the buttons and the box ask; that
// with the text under discussion and the conversation so far (the whole
// message Claude gets); and that with the instructions Claude is given.
const PROMPT_LEVELS = [
	['Request', 'What the buttons and your words ask for'],
	['+ Text', 'The whole message Claude gets: the note and clipboard, the conversation so far, and the request'],
	['+ Instructions', 'Everything: the instructions Claude is given, then the whole message'],
];
function promptLayer(l, level) {
	if (level === 1 || !l.full) return (l.request || '(nothing yet)') + (level > 1 && !l.full ? '\n\n(The rest of this prompt is kept only until Obsidian restarts.)' : '');
	if (level === 2) return l.full;
	return '── Instructions ──\n' + l.system + '\n\n── Message ──\n' + l.full;
}

// Where Claude's "text" is in the document: the occurrence whose preceding words
// match "before", else the one nearest the last known place, else the first.
function locate(doc, issue, hint) {
	const { text } = issue;
	if (!text) return -1;
	const found = [];
	for (let i = doc.indexOf(text); i >= 0 && found.length < 200; i = doc.indexOf(text, i + 1)) if (wholeAt(doc, i, text)) found.push(i);
	if (!found.length) return -1;
	const norm = w => w.replace(/\s+/g, ' ').trim();
	const before = norm(issue.before || '');
	if (before) {
		const match = found.filter(i => norm(doc.slice(Math.max(0, i - before.length - 12), i)).endsWith(before));
		if (match.length) return nearest(match, hint);
	}
	return nearest(found, hint);
}
// Not glued to a letter on either side, where the text itself starts or ends
// with one: "wrong" stands alone, but not inside "wrongly".
const WORDCH = /[\p{L}\p{N}]/u;
function wholeAt(doc, at, text) {
	if (WORDCH.test(text[0]) && at > 0 && WORDCH.test(doc[at - 1])) return false;
	const end = at + text.length;
	if (WORDCH.test(text[text.length - 1]) && end < doc.length && WORDCH.test(doc[end])) return false;
	return true;
}
function nearest(list, hint) {
	if (hint == null) return list[0];
	return list.reduce((x, y) => Math.abs(y - hint) < Math.abs(x - hint) ? y : x);
}

// The sentence around a position, for context.
function sentenceAround(text, from, to) {
	let a = from, b = to;
	while (a > 0 && !/[.!?\n]/.test(text[a - 1]) && from - a < 300) a--;
	while (b < text.length && !/[.!?\n]/.test(text[b]) && b - to < 300) b++;
	return text.slice(a, Math.min(text.length, b + 1)).trim();
}

function applyAll(text, issues) {
	for (const i of [...issues].sort((x, y) => y.from - x.from)) text = text.slice(0, i.from) + i.replacement + text.slice(i.to);
	return text;
}

// --------------------------------------------------------------- the editor

function buildEditorExtension(plugin) {
	const { ViewPlugin, layer, RectangleMarker } = require('@codemirror/view');
	const { StateEffect, EditorSelection } = require('@codemirror/state');
	const { syntaxTree, ensureSyntaxTree } = require('@codemirror/language');
	plugin.syntaxTree = syntaxTree;
	plugin.ensureSyntaxTree = ensureSyntaxTree;
	const refresh = StateEffect.define();
	plugin.refreshEffect = refresh;

	// Which words are misspelled is worked out from the document alone, during
	// CodeMirror's update; the layer below draws them after the DOM is written.
	const words = ViewPlugin.fromClass(class {
		constructor(view) {
			this.view = view;
			this.words = [];
			this.claude = [];
			this.typingAt = -1;
			plugin.views.add(this);
			this.compute();
		}
		update(u) {
			// The word being typed is left alone until it is finished. Typing or
			// deleting sets where that is; any other cursor move (a click, a
			// right-click, an arrow key) clears it.
			if (u.docChanged && u.transactions.some(tr => tr.isUserEvent('input.type') || tr.isUserEvent('delete')))
				this.typingAt = u.state.selection.main.head;
			else if (u.selectionSet) this.typingAt = -1;
			if (u.docChanged) plugin.followEdits(u);
			if (u.docChanged || u.viewportChanged || u.selectionSet || u.focusChanged ||
				u.transactions.some(tr => tr.effects.some(e => e.is(refresh))) ||
				syntaxTree(u.startState) !== syntaxTree(u.state)) this.compute();
			if (u.docChanged) plugin.chips.hide(this.view);
			// A click on a word underlined in blue asks Claude about it.
			if (u.selectionSet && u.transactions.some(tr => tr.isUserEvent('select.pointer'))) {
				const sel = u.state.selection.main;
				const hit = sel.empty && this.words.find(([a, b]) => sel.head >= a && sel.head <= b);
				// With the popups kept to the right-click menu, a click shows nothing.
				if (hit && !plugin.settings.claudeMenuOnly) plugin.wordClicked(this.view, hit[0], hit[1]);
				else plugin.chips.hide(this.view);
			}
			if ((u.selectionSet || u.focusChanged) && !plugin.settings.claudeMenuOnly) plugin.selectionSoon(this.view);
		}
		file() { return this.view.state.field(obsidian.editorInfoField, false)?.file || null; }
		compute() {
			this.words = [];
			this.claude = [];
			this.info = [];
			if (!plugin.ready || !plugin.settings.enabled) return;
			const { state } = this.view;
			const tree = syntaxTree(state);
			const head = this.view.hasFocus && this.typingAt === state.selection.main.head ? this.typingAt : -1;
			for (const { from, to } of this.view.visibleRanges) {
				const skip = [];
				tree.iterate({ from, to, enter: n => { if (SKIP.test(n.name)) skip.push([n.from, n.to]); } });
				for (const [a, b] of plugin.checker.scan(state.sliceDoc(from, to), from, [])) {
					if (head >= a && head <= b) continue;                 // the word being typed
					if (skip.some(([s, e]) => a < e && b > s)) continue;
					// Third: the dictionary has no correction for it. Not known yet,
					// it is worked out in the background and redrawn then.
					const has = plugin.checker.suggestion.get(state.sliceDoc(a, b));
					if (has === undefined) plugin.queueSuggest(state.sliceDoc(a, b));
					this.words.push([a, b, has === false]);
				}
			}
			const f = this.file();
			if (f && plugin.settings.claudeEnabled) this.claude = plugin.issuesIn(f.path, state).filter(i => !i.dismissed);
			if (plugin.settings.claudeEnabled) this.info = plugin.infoMarksIn(state, this.view.visibleRanges, f && f.path);
			if (this.words.length) plugin.lookAheadSoon(this);
			plugin.quickScanSoon(this.view);
		}
		destroy() { plugin.views.delete(this); plugin.chips.hide(this.view); }
	});

	// The underlines are drawn in a layer over the text, one shape per word (per
	// line it wraps onto), the way CodeMirror draws a selection. Chrome's own
	// text-decoration restarts its wave at every text node, and CodeMirror is
	// free to split a word across two.
	const underlines = layer({
		above: true,
		class: 'instant-spellcheck-layer',
		update: u => u.docChanged || u.viewportChanged || u.geometryChanged || u.selectionSet || u.focusChanged ||
			u.transactions.some(tr => tr.effects.some(e => e.is(refresh))),
		markers: view => {
			const p = view.plugin(words);
			if (!p) return [];
			const out = [];
			for (const [a, b, none] of p.words)
				out.push(...RectangleMarker.forRange(view, none ? 'instant-spellcheck-mark is-nosugg' : 'instant-spellcheck-mark', EditorSelection.range(a, b)));
			for (const i of p.claude) if (i.to > i.from)
				out.push(...RectangleMarker.forRange(view, 'instant-spellcheck-mark is-claude ' + plugin.classFor(i.category), EditorSelection.range(i.from, i.to)));
			// Information: a soft box around the whole word, with a sparkle on its
			// corner. Drawn over the text, so the text itself is never wrapped.
			for (const [a, b, name] of p.info || []) if (b > a)
				out.push(...RectangleMarker.forRange(view, 'instant-spellcheck-mark is-info ' + plugin.classFor(name), EditorSelection.range(a, b)));
			return out;
		},
	});
	return [words, underlines];
}

// The small "Claude suggests …" label shown under a word when it is clicked.
// It lives in the scroller, so it scrolls with the text.
class Chips {
	constructor() { this.byView = new Map(); }

	// `at`: where it hangs, under that character (the word's start by default).
	show(view, from, to, render, at = from) {
		this.hide(view);
		const el = createDiv({ cls: 'instant-spellcheck-chip' });
		el.addEventListener('mousedown', e => e.preventDefault()); // keep the editor's selection
		view.scrollDOM.appendChild(el);
		this.byView.set(view, { el, from, to, draw: render });
		render(el);
		view.requestMeasure({
			read: () => ({ c: view.coordsAtPos(at, at > from ? -1 : 1), box: view.scrollDOM.getBoundingClientRect() }),
			write: ({ c, box }) => {
				if (!c) return this.hide(view);
				el.style.left = (c.left - box.left + view.scrollDOM.scrollLeft) + 'px';
				el.style.top = (c.bottom - box.top + view.scrollDOM.scrollTop + 6) + 'px';
			},
		});
	}

	// Redraw every chip from what is known now.
	refresh() { for (const [view, chip] of this.byView) if (chip.draw) { chip.el.empty(); chip.draw(chip.el); } }

	// Refill the chip in place, if it still belongs to this word.
	update(view, from, render) {
		const chip = this.byView.get(view);
		if (!chip || chip.from !== from) return;
		chip.el.empty();
		render(chip.el);
	}

	hide(view) {
		const chip = this.byView.get(view);
		if (chip) { chip.el.remove(); this.byView.delete(view); }
	}

	hideAll() { for (const v of [...this.byView.keys()]) this.hide(v); }
}

// ---------------------------------------------------------------- the panel

// The correction panel and the label under a clicked word.
const PANEL_CSS = (blue, orange) => `
.instant-spellcheck-chip { position: absolute; z-index: 200; display: flex; align-items: center; gap: 6px; padding: 3px 8px;
	background: var(--color-base-00, var(--background-primary)); border: 1px solid ${orange}; border-radius: var(--radius-s); box-shadow: var(--shadow-s);
	font-family: var(--font-interface); font-size: var(--font-ui-small); white-space: nowrap; }
.instant-spellcheck-chip .isp-chip-mark { color: ${orange}; }
.instant-spellcheck-chip .isp-chip-note { color: var(--text-muted); }
.instant-spellcheck-chip .isp-chip-btn { height: auto; padding: 1px 8px; font-size: inherit; color: ${orange}; font-weight: 600; }
.instant-spellcheck-panel { padding: 8px 10px; font-size: var(--font-ui-small); }
.instant-spellcheck-panel .isp-tabs { display: flex; gap: 4px; margin-bottom: 10px; }
.instant-spellcheck-panel .isp-tab { flex: 1; }
.instant-spellcheck-panel .isp-tab.is-active { background: var(--interactive-accent); color: var(--text-on-accent); }
.instant-spellcheck-panel .isp-tabs:not(.isp-parts) .isp-tab { display: flex; align-items: center; justify-content: center; gap: 8px; }
.instant-spellcheck-panel .isp-tab.is-off > span:last-child { opacity: .55; }
.instant-spellcheck-panel .isp-power { width: 12px; height: 12px; flex: none; border-radius: 50%; border: 2px solid currentColor; box-sizing: border-box; cursor: pointer; opacity: .7; }
.instant-spellcheck-panel .isp-power.is-on { background: currentColor; opacity: 1; }
.instant-spellcheck-panel .isp-power:hover { box-shadow: 0 0 0 3px color-mix(in srgb, currentColor 25%, transparent); }
.instant-spellcheck-panel .isp-parts { margin-top: -4px; }
.instant-spellcheck-panel .isp-parts .isp-tab { height: auto; padding: 3px 8px; font-size: var(--font-ui-smaller); }
.instant-spellcheck-panel .isp-parts .isp-tab.is-active { background: transparent; color: ${orange}; box-shadow: inset 0 -2px 0 ${orange}; }
.instant-spellcheck-panel .isp-summary, .instant-spellcheck-panel .isp-empty { color: var(--text-muted); margin: 8px 0; }
.instant-spellcheck-panel .isp-row { padding: 8px 0; border-top: 1px solid var(--background-modifier-border); }
.instant-spellcheck-panel .isp-row.is-off { opacity: .5; }
.instant-spellcheck-panel .isp-row.is-dismissed .isp-actions button { opacity: 1; }
.instant-spellcheck-panel .isp-remove { margin-left: auto; color: var(--text-faint); }
.instant-spellcheck-panel .isp-remove:hover { color: var(--text-error); }
.instant-spellcheck-panel .isp-remove svg { width: 14px; height: 14px; }
.instant-spellcheck-panel .isp-cat { font-size: var(--font-ui-smaller); text-transform: uppercase; letter-spacing: .05em; color: ${orange}; }
.instant-spellcheck-panel .isp-snippet { cursor: pointer; color: var(--text-muted); line-height: 1.4; }
.instant-spellcheck-panel .isp-word { color: var(--text-normal); font-weight: 600; }
.instant-spellcheck-panel .isp-word.is-dictionary { border-bottom: 2px solid ${blue}; }
.instant-spellcheck-panel .isp-word.is-claude { border-bottom: 2px solid ${orange}; text-decoration: line-through; }
.instant-spellcheck-panel .isp-fix { color: ${orange}; font-weight: 600; }
.instant-spellcheck-panel .isp-why { margin-top: 3px; }
.instant-spellcheck-panel .isp-actions { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 5px; align-items: center; }
.instant-spellcheck-panel .isp-sugg { height: auto; padding: 2px 8px; font-size: var(--font-ui-small); }
.instant-spellcheck-panel .isp-sugg.is-claude, .instant-spellcheck-panel .isp-sugg.is-ask { color: ${orange}; }
.instant-spellcheck-panel .isp-icon { height: auto; padding: 2px 6px; }
.instant-spellcheck-panel .isp-pending { color: var(--text-faint); }
.instant-spellcheck-panel .isp-checks { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 10px; margin-bottom: 10px; }
.instant-spellcheck-panel .isp-buttons { display: flex; flex-direction: column; gap: 6px; }
.instant-spellcheck-panel .isp-context { color: var(--text-muted); }
.instant-spellcheck-panel .isp-subtabs { margin-top: 14px; }
.instant-spellcheck-panel .isp-chat-area { margin-top: 14px; }
.instant-spellcheck-panel .isp-chat-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.instant-spellcheck-panel .isp-chat-head .mod-cta { width: 100%; }
.instant-spellcheck-panel .isp-chat-title { font-weight: 600; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.instant-spellcheck-panel .isp-chat-group { margin-top: 10px; }
.instant-spellcheck-panel .isp-chat-group-head { display: flex; align-items: center; gap: 6px; padding: 4px 2px; font-weight: 600; }
.instant-spellcheck-panel .isp-chat-group-head .internal-link { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.instant-spellcheck-panel .isp-chat-group-icon { display: flex; color: var(--text-muted); }
.instant-spellcheck-panel .isp-chat-group-icon svg { width: 14px; height: 14px; }
.instant-spellcheck-panel .isp-chat-count { margin-left: auto; color: var(--text-faint); font-weight: normal; font-size: var(--font-ui-smaller); }
.instant-spellcheck-panel .isp-chat-missing { color: var(--text-faint); flex: 1; }
.instant-spellcheck-panel .isp-chat-group .isp-chat-item { margin-left: 8px; }
.instant-spellcheck-panel .isp-chat-item { padding: 8px 6px; border-top: 1px solid var(--background-modifier-border); cursor: pointer; border-radius: var(--radius-s); }
.instant-spellcheck-panel .isp-chat-item:hover { background: var(--background-modifier-hover); }
.instant-spellcheck-panel .isp-chat-item-top { display: flex; align-items: center; gap: 6px; }
.instant-spellcheck-panel .isp-chat-date { color: var(--text-faint); font-size: var(--font-ui-smaller); }
.instant-spellcheck-panel .isp-chat-preview { color: var(--text-muted); margin-top: 2px; }
.instant-spellcheck-panel .isp-chat-context { color: var(--text-faint); margin-bottom: 8px; }
.instant-spellcheck-panel .isp-chat-log { display: flex; flex-direction: column; gap: 8px; max-height: 55vh; overflow-y: auto; padding-right: 2px; }
.instant-spellcheck-panel .isp-msg { padding: 6px 10px; border-radius: var(--radius-m); max-width: 92%; user-select: text; }
.instant-spellcheck-panel .isp-msg p { margin: 0.3em 0; }
.instant-spellcheck-panel .isp-msg ol, .instant-spellcheck-panel .isp-msg ul { padding-left: 1.4em; margin: 0.3em 0; }
.instant-spellcheck-panel .isp-msg.is-user { align-self: flex-end; background: var(--interactive-accent); color: var(--text-on-accent); white-space: pre-wrap; }
.instant-spellcheck-panel .isp-msg.is-assistant { align-self: flex-start; background: var(--background-secondary-alt, var(--background-modifier-hover)); border-left: 3px solid ${orange}; }
.instant-spellcheck-panel .isp-msg.is-error { color: var(--text-error); }
.instant-spellcheck-panel .isp-chat-form { display: flex; flex-direction: column; gap: 6px; margin-top: 10px; }
.instant-spellcheck-panel .isp-chat-form textarea { width: 100%; resize: vertical; font-size: var(--font-ui-small); }
.instant-spellcheck-panel .isp-mods { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; margin: -4px 0 10px; padding-top: 6px; border-top: 1px dashed var(--background-modifier-border); }
.instant-spellcheck-panel > div > .isp-mods-title { margin-bottom: 4px; }
.instant-spellcheck-panel .isp-mods-title { color: var(--text-faint); font-size: var(--font-ui-smaller); text-transform: uppercase; letter-spacing: .05em; }
.instant-spellcheck-panel .isp-options { margin-bottom: 10px; padding: 6px 8px; border: 1px solid var(--background-modifier-border); border-radius: var(--radius-s); }
.instant-spellcheck-panel .isp-options > summary { cursor: pointer; font-weight: 600; }
.instant-spellcheck-panel .isp-options[open] > summary { margin-bottom: 6px; }
.instant-spellcheck-panel .isp-options .isp-checks { margin-bottom: 6px; }
.instant-spellcheck-panel .isp-quick-row { display: flex; flex-direction: column; gap: 6px; margin: 6px 0; padding: 8px 10px;
	border: 1px solid var(--background-modifier-border); border-radius: var(--radius-m); background: var(--background-secondary); }
.instant-spellcheck-panel .isp-quick-row.is-collapsed { gap: 4px; padding: 6px 10px; }
.instant-spellcheck-panel .isp-fold-all { display: flex; gap: 4px; justify-content: flex-end; margin-bottom: 2px; }
.instant-spellcheck-panel .isp-quick-row.is-collapsed .isp-fold { display: none !important; }
.instant-spellcheck-panel .isp-fold-btn { display: flex; flex: none; cursor: pointer; color: var(--text-muted); transition: transform .12s ease; }
.instant-spellcheck-panel .isp-fold-btn svg { width: 14px; height: 14px; }
.instant-spellcheck-panel .isp-quick-row.is-collapsed .isp-fold-btn { transform: rotate(-90deg); }
.instant-spellcheck-panel .isp-quick-row.is-collapsed .isp-quick-name { background: transparent; border-color: transparent; }
.instant-spellcheck-panel .isp-quick-top { display: flex; gap: 6px; align-items: center; }
.instant-spellcheck-panel .isp-quick-name { flex: 1; min-width: 0; font-weight: 600; }
.instant-spellcheck-panel .isp-quick-text { width: 100%; resize: vertical; font-size: var(--font-ui-small); }
.instant-spellcheck-panel .isp-quick-opts { display: flex; flex-wrap: wrap; gap: 4px 14px; }
.instant-spellcheck-panel .isp-quick-filter { font-style: italic; }
.instant-spellcheck-panel .isp-quick-look { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
.instant-spellcheck-panel .isp-look-label { color: var(--text-muted); font-size: var(--font-ui-smaller); }
.instant-spellcheck-panel .isp-look-color { --swatch-width: 18px; --swatch-height: 18px; height: calc(var(--swatch-height) + 4px); width: calc(var(--swatch-width) + 4px); flex: none; }
.instant-spellcheck-panel .isp-look-select { height: auto; padding: 2px 22px 2px 6px; font-size: var(--font-ui-smaller); }
.instant-spellcheck-panel .isp-look-own { width: 44px; height: auto; padding: 2px 4px; font-size: var(--font-ui-smaller); }
.instant-spellcheck-panel .isp-cat.is-info { text-transform: none; letter-spacing: 0; font-style: italic; }
.instant-spellcheck-panel .isp-word.is-info { border-bottom: 1px dotted var(--text-muted); }
.instant-spellcheck-panel .isp-info-answer p { margin: 0.2em 0; }
.instant-spellcheck-panel .isp-quick-kind { flex: none; height: auto; padding: 2px 22px 2px 6px; font-size: var(--font-ui-smaller); }
.instant-spellcheck-panel .isp-kind-head { margin-top: 10px; }
.instant-spellcheck-panel .isp-quick-new { margin: 4px 0 2px; }
.instant-spellcheck-panel .isp-quick-row.is-builtin .isp-quick-name { flex: 1; padding: 4px 0; }
.instant-spellcheck-panel .isp-quick-lock { display: flex; color: var(--text-faint); }
.instant-spellcheck-panel .isp-quick-lock svg { width: 14px; height: 14px; }
.instant-spellcheck-panel .isp-quick-fixed { color: var(--text-muted); font-style: italic; }
.instant-spellcheck-panel .isp-quick-warn { color: var(--text-faint); font-size: var(--font-ui-smaller); }
.instant-spellcheck-panel .isp-quick-add { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 6px; }
.instant-spellcheck-panel .isp-quick-pick.is-on { background: var(--interactive-accent); color: var(--text-on-accent); }
.instant-spellcheck-chip.is-card { display: block; white-space: normal; max-width: 380px; min-width: 200px; padding: 6px 10px; }
.instant-spellcheck-chip .isp-card-head { display: flex; align-items: center; gap: 2px; margin-bottom: 4px; }
.instant-spellcheck-chip .isp-card-title { font-weight: 600; }
.instant-spellcheck-chip .isp-card-of { color: var(--text-muted); flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.instant-spellcheck-chip .isp-card-close { color: var(--text-muted); }
.instant-spellcheck-chip .isp-card-body { user-select: text; }
.instant-spellcheck-chip .isp-card-body p { margin: 0.2em 0; }
.instant-spellcheck-chip .isp-card-acts { display: flex; gap: 6px; justify-content: flex-end; margin-top: 4px; }
.instant-spellcheck-panel .isp-options-key { color: var(--text-faint); font-size: var(--font-ui-smaller); margin-bottom: 6px; }
.instant-spellcheck-panel .isp-claude-mark { color: ${orange}; }
.instant-spellcheck-panel .isp-mods-title.is-claude { color: ${orange}; }
.instant-spellcheck-panel .isp-mods-sub { text-transform: none; letter-spacing: 0; }
.instant-spellcheck-panel summary .isp-mods-sub { color: var(--text-faint); font-weight: normal; font-size: var(--font-ui-smaller); }
.instant-spellcheck-panel .isp-check.is-claude input { accent-color: ${orange}; }.instant-spellcheck-panel .isp-check.is-off { opacity: .45; }
.instant-spellcheck-panel .isp-composer { container-type: inline-size; }
.instant-spellcheck-panel .isp-compose-grid { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: 6px; }
@container (max-width: 320px) { .instant-spellcheck-panel .isp-compose-grid { grid-template-columns: minmax(0, 1fr); } }
.instant-spellcheck-panel .isp-compose-left { display: flex; flex-direction: column; gap: 6px; }
.instant-spellcheck-panel .isp-toggles { display: flex; gap: 4px; }
.instant-spellcheck-panel .isp-toggle { flex: 1; min-width: 0; height: auto; padding: 4px 4px; display: flex; flex-direction: column; align-items: center; gap: 2px;
	font-size: var(--font-ui-smaller); white-space: nowrap; }
.instant-spellcheck-panel .isp-toggle-icon { display: flex; }
.instant-spellcheck-panel .isp-toggle-icon svg { width: 15px; height: 15px; }
.instant-spellcheck-panel .isp-toggle.is-on { background: ${orange}; color: var(--text-on-accent); box-shadow: inset 0 1px 3px rgba(0,0,0,.35); }
.instant-spellcheck-panel .isp-toggle.is-locked { opacity: .85; cursor: default; }
.instant-spellcheck-panel .isp-go { width: 100%; }
.instant-spellcheck-panel .isp-extra { width: 100%; min-height: 100%; resize: vertical; font-size: var(--font-ui-small); }
.instant-spellcheck-panel .isp-attached { color: var(--text-muted); font-size: var(--font-ui-smaller); margin-top: 4px; }
.instant-spellcheck-panel .isp-attached .is-warn { color: var(--text-error); }
.instant-spellcheck-panel .isp-peek-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 6px; }
.instant-spellcheck-panel .isp-peek-label { color: var(--text-faint); font-size: var(--font-ui-smaller); }
.instant-spellcheck-panel .isp-peek-btn { height: auto; padding: 1px 6px; font-size: var(--font-ui-smaller); }
.instant-spellcheck-panel .isp-peek-btn.is-on, .instant-spellcheck-panel .isp-msg-peek.is-on { background: var(--interactive-accent); color: var(--text-on-accent); }
.instant-spellcheck-panel .isp-peek-text { margin: 6px 0 0; padding: 6px 8px; max-height: 40vh; overflow: auto; white-space: pre-wrap; word-break: break-word;
	font-size: var(--font-ui-smaller); background: var(--background-secondary); border-radius: var(--radius-s); user-select: text; }
.instant-spellcheck-panel .isp-msg-meta { align-self: flex-end; display: flex; align-items: center; gap: 4px; margin-top: -4px; }
.instant-spellcheck-panel .isp-msg-chip { font-size: var(--font-ui-smaller); color: var(--text-muted); padding: 0 6px; border: 1px solid var(--background-modifier-border); border-radius: 8px; }
.instant-spellcheck-panel .isp-msg-peek svg { width: 13px; height: 13px; }
.instant-spellcheck-panel .isp-msg-peek-area { align-self: stretch; }
.instant-spellcheck-panel .isp-msg-issues { margin: 0.3em 0; padding-left: 1.4em; }
.instant-spellcheck-panel .isp-msg-issues del { color: var(--text-muted); }
.instant-spellcheck-panel .isp-msg-note { color: var(--text-faint); font-size: var(--font-ui-smaller); margin-top: 2px; }
.instant-spellcheck-panel .isp-status { display: flex; align-items: center; gap: 8px; margin-top: 10px; padding: 8px 10px;
	border: 1px solid ${orange}; border-radius: var(--radius-s); color: ${orange}; }
.instant-spellcheck-panel .isp-status-text { flex: 1; }
.isp-spinner { display: inline-block; width: 12px; height: 12px; flex: none; border-radius: 50%;
	border: 2px solid ${orange}; border-right-color: transparent; animation: isp-spin .8s linear infinite; }
@keyframes isp-spin { to { transform: rotate(360deg); } }
.isp-status-busy { display: inline-flex; align-items: center; gap: 4px; margin-left: 6px; color: ${orange}; }
.isp-status-busy .isp-spinner { width: 9px; height: 9px; border-width: 1.5px; }
.instant-spellcheck-panel .isp-error { margin-top: 8px; color: var(--text-error); }
.instant-spellcheck-panel .isp-copy { margin-top: 10px; width: 100%; }
.instant-spellcheck-panel .isp-analysis-bar { display: flex; justify-content: flex-end; gap: 6px; margin-bottom: 8px; }
.instant-spellcheck-panel .isp-clear-all.is-armed { color: var(--text-error); }
`;

const PANEL = 'instant-spellcheck-panel';

class CorrectionPanel extends obsidian.ItemView {
	constructor(leaf, plugin) {
		super(leaf);
		this.plugin = plugin;
		this.tab = 'dictionary';
		this.claudePart = 'chat'; // inside the Claude tab: 'auto' or 'chat'
		this.drafts = new Map();   // chat id -> unsent text
		this.composeState = new Map(); // 'new' or chat id -> the composer's buttons and words
	}
	getViewType() { return PANEL; }
	getDisplayText() { return 'Corrections'; }
	getIcon() { return 'spell-check'; }

	async onOpen() {
		// Clicking into the panel makes it the active pane. Redrawing on that
		// would replace the button under the pointer between press and release,
		// and the click would be lost, so only a change of note redraws.
		this.registerEvent(this.app.workspace.on('active-leaf-change', () => {
			if ((this.plugin.target()?.file?.path || null) !== this.shownFor) this.refreshSoon();
		}));
		this.registerEvent(this.app.workspace.on('editor-change', () => this.refreshSoon(600)));
		this.registerDomEvent(this.contentEl, 'pointerdown', () => { this.pressed = true; });
		this.registerDomEvent(window, 'pointerup', () => {
			if (!this.pressed) return;
			this.pressed = false;
			if (this.waiting) { this.waiting = false; this.refreshSoon(); }
		});
		this.render();
	}

	refreshSoon(ms = 50) {
		clearTimeout(this.timer);
		this.timer = setTimeout(() => {
			if (this.pressed) { this.waiting = true; return; } // never under a held button
			this.render();
		}, ms);
	}

	render() {
		this.shownFor = this.plugin.target()?.file?.path || null;
		const el = this.contentEl;
		el.empty();
		el.addClass('instant-spellcheck-panel');
		const tabs = el.createDiv({ cls: 'isp-tabs' });
		// Each tab carries a round switch for what it is about: the dictionary's
		// blue underlines, or everything Claude does. Clicking the circle
		// switches it; clicking the rest of the tab opens it.
		const p = this.plugin;
		const power = {
			dictionary: { on: p.settings.enabled, flip: () => p.toggle(), what: 'the dictionary' },
			claude: { on: p.settings.claudeEnabled, flip: () => p.toggleClaude(), what: 'Claude' },
		};
		for (const [id, name] of [['dictionary', 'Dictionary'], ['claude', 'Claude']]) {
			const s = power[id];
			const t = tabs.createEl('button', { cls: 'isp-tab' + (this.tab === id ? ' is-active' : '') + (s.on ? '' : ' is-off') });
			const dot = t.createSpan({ cls: 'isp-power' + (s.on ? ' is-on' : ''),
				attr: { role: 'switch', 'aria-checked': String(s.on), 'aria-label': (s.on ? 'Turn off ' : 'Turn on ') + s.what } });
			t.createSpan({ text: name });
			dot.onclick = async e => { e.stopPropagation(); await s.flip(); this.render(); };
			t.onclick = () => { this.tab = id; this.render(); };
		}
		if (this.tab === 'dictionary') return this.renderDictionary(el.createDiv());
		// Claude has two parts: what it does on its own or on right-click, and the chats.
		const parts = el.createDiv({ cls: 'isp-tabs isp-parts' });
		for (const [id, name] of [['auto', 'Analysis options'], ['analysis', 'Analysis'], ['chat', 'Chat']]) {
			const t = parts.createEl('button', { text: name, cls: 'isp-tab' + (this.claudePart === id ? ' is-active' : '') });
			t.onclick = () => { this.claudePart = id; this.render(); };
		}
		if (this.claudePart === 'auto') this.renderAutomatic(el.createDiv());
		else if (this.claudePart === 'analysis') { this.renderStatus(el); this.renderCorrections(el.createDiv()); }
		else this.renderClaude(el.createDiv());
	}

	renderDictionary(el) {
		const p = this.plugin;
		const target = p.target();
		const box = el.createEl('details', { cls: 'isp-options' });
		box.open = p.settings.languagesOpen !== false;
		box.addEventListener('toggle', () => {
			if (p.settings.languagesOpen === box.open) return;
			p.settings.languagesOpen = box.open;
			p.saveData(p.settings);
		});
		const sum = box.createEl('summary', { cls: 'isp-options-title', text: 'Languages' });
		sum.createSpan({ cls: 'isp-mods-sub', text: ' · Obsidian\'s spellcheck languages' });
		this.renderLanguages(box, false);
		if (!p.ready) return el.createDiv({ cls: 'isp-empty', text: 'Loading dictionaries…' });
		if (!target) return el.createDiv({ cls: 'isp-empty', text: 'Open a note to see its misspelled words.' });
		const hits = p.allWords(target.cm);
		el.createDiv({ cls: 'isp-summary', text: hits.length
			? `${hits.length} word${hits.length > 1 ? 's' : ''} not in the dictionary in ${target.file.basename}`
			: `No unknown words in ${target.file.basename}.` });
		const doc = target.cm.state.doc.toString();
		for (const h of hits.slice(0, 300)) {
			const row = el.createDiv({ cls: 'isp-row' });
			const snip = row.createDiv({ cls: 'isp-snippet' });
			const suggestions = p.checker.suggest(h.word, 3);
			snippet(snip, doc, h.from, h.to, suggestions.length ? 'is-dictionary' : 'is-dictionary is-nosugg');
			snip.onclick = () => p.reveal(target.cm, h.from, h.to);
			const acts = row.createDiv({ cls: 'isp-actions' });
			for (const s of suggestions) {
				const b = acts.createEl('button', { text: s, cls: 'isp-sugg' });
				b.onclick = () => { p.replace(target.cm, h, s); this.refreshSoon(); };
			}
			const cached = p.cachedWord(doc, h.from, h.to);
			if (cached && cached.suggestion) {
				const b = acts.createEl('button', { text: '✦ ' + cached.suggestion, cls: 'isp-sugg is-claude',
					attr: { 'aria-label': 'Suggested by Claude' + (cached.reason ? ': ' + cached.reason : '') } });
				b.onclick = () => { p.replace(target.cm, h, cached.suggestion); this.refreshSoon(); };
			} else if (cached && cached.pending) {
				acts.createSpan({ text: '✦ asking Claude…', cls: 'isp-pending' });
			} else if (cached && cached.error) {
				acts.createSpan({ text: '✦ ' + cached.error, cls: 'isp-pending' });
			} else {
				const b = acts.createEl('button', { text: '✦ Ask Claude', cls: 'isp-sugg is-ask' });
				b.onclick = () => { p.askWord(target.cm, h.from, h.to).finally(() => this.refreshSoon()); this.refreshSoon(); };
			}
			const add = acts.createEl('button', { cls: 'isp-icon', attr: { 'aria-label': `Add “${h.word}” to dictionary` } });
			obsidian.setIcon(add, 'book-plus');
			add.onclick = () => { p.addWord(h.word); this.refreshSoon(); };
		}
	}

	// The automatic part: what Claude looks at on its own or on right-click,
	// and how it reads the text.
	renderAutomatic(el) {
		this.renderQuickPrompts(el);
		this.renderOptions(el);
	}

	// The chat part: questions about the note, or anything else.
	renderClaude(el) {
		const p = this.plugin;
		const open = p.openChatId ? p.settings.chats.find(c => c.id === p.openChatId) : null;
		this.renderComposer(el, open || null);
		this.renderStatus(el);
		this.renderChats(el.createDiv({ cls: 'isp-chat-area' }));
	}

	// Claude at work, with a way to stop it, or the last error.
	renderStatus(el) {
		const p = this.plugin;
		if (p.job) {
			const st = el.createDiv({ cls: 'isp-status' });
			st.createSpan({ cls: 'isp-spinner' });
			const line = st.createSpan({ cls: 'isp-status-text' });
			const tick = () => line.setText(`Claude is ${p.job || ''}… ${Math.round((Date.now() - p.jobStart) / 1000)} s`);
			tick();
			clearInterval(this.ticker);
			this.ticker = window.setInterval(() => { if (!p.job || !line.isConnected) clearInterval(this.ticker); else tick(); }, 1000);
			const cancel = st.createEl('button', { text: 'Cancel', cls: 'isp-sugg' });
			cancel.onclick = () => p.claude.cancel();
		}
		if (p.claudeError) el.createDiv({ cls: 'isp-error', text: p.claudeError });
	}

	// Languages: Obsidian's spellcheck languages, so both modes and Chrome's
	// own underlines follow them. Drawn in both tabs, since both use them.
	renderLanguages(box, heading = true) {
		const p = this.plugin;
		const L = p.languages();
		if (heading) {
			const head = box.createDiv({ cls: 'isp-mods-title' });
			head.appendText('Languages');
			head.createSpan({ cls: 'isp-mods-sub', text: ' · Obsidian\'s spellcheck languages' });
		}
		const langs = box.createDiv({ cls: 'isp-checks' });
		const lang = (label, checked, disabled, tip, next) => {
			const lab = langs.createEl('label', { cls: 'isp-check' + (disabled ? ' is-off' : '') });
			const cb = lab.createEl('input', { type: 'checkbox' });
			cb.checked = checked;
			cb.disabled = disabled;
			if (tip) lab.setAttr('aria-label', tip);
			cb.onchange = () => {
				const want = next(cb.checked);
				if (!want.us && !want.gb && !want.fr) {
					cb.checked = !cb.checked;
					new Notice('At least one language has to stay ticked.');
					return;
				}
				p.setLanguages(want); // Obsidian's setter, which tells the plugin
				this.render();
			};
			lab.appendText(' ' + label);
		};
		lang('English', L.en, false, '', on => ({ us: on ? (L.us || !L.gb) : false, gb: on ? L.gb : false, fr: L.fr }));
		lang('French', L.fr, false, '', on => ({ us: L.us, gb: L.gb, fr: on }));
		lang('American English', L.us, !L.en, L.en ? '' : 'Tick English first', on => ({ us: on, gb: L.gb, fr: L.fr }));
		lang('British English', L.gb, !L.en, L.en ? '' : 'Tick English first', on => ({ us: L.us, gb: on, fr: L.fr }));
	}

	// Languages and modifiers: how every quick prompt and analysis is read.
	// Folds away; whether it is open is remembered.
	renderOptions(el) {
		const p = this.plugin;
		const box = el.createEl('details', { cls: 'isp-options' });
		box.open = p.settings.optionsOpen !== false;
		box.addEventListener('toggle', () => {
			if (p.settings.optionsOpen === box.open) return;
			p.settings.optionsOpen = box.open;
			p.saveData(p.settings);
		});
		box.createEl('summary', { cls: 'isp-options-title', text: 'Languages and modifiers' });
		const key = box.createDiv({ cls: 'isp-options-key' });
		key.createSpan({ cls: 'isp-claude-mark', text: '✦' });
		key.appendText(' Claude only. The languages are used by the dictionary and by Claude.');

		this.renderLanguages(box);
		const L = p.languages(); // which modifiers apply

		const claudeHead = text => {
			const h = box.createDiv({ cls: 'isp-mods-title is-claude' });
			h.createSpan({ cls: 'isp-claude-mark', text: '✦ ' });
			h.appendText(text);
		};
		claudeHead('Modifiers');
		box.createDiv({ cls: 'isp-options-key', text: 'How every quick prompt and analysis is answered.' });
		const mods = box.createDiv({ cls: 'isp-checks' });
		for (const [k, name] of MODIFIERS) {
			const why = MODIFIER_NEEDS[k] ? MODIFIER_NEEDS[k](L) : '';
			const lab = mods.createEl('label', { cls: 'isp-check is-claude' + (why ? ' is-off' : '') });
			const cb = lab.createEl('input', { type: 'checkbox' });
			cb.checked = p.settings.modifiers.includes(k);
			cb.disabled = !!why; // kept as he set it, for when the language comes back
			if (why) lab.setAttr('aria-label', why);
			cb.onchange = async () => {
				p.settings.modifiers = MODIFIERS.map(([x]) => x).filter(x => x === k ? cb.checked : p.settings.modifiers.includes(x));
				p.wordCache.clear(); // the words were judged under the old modifiers
				await p.saveData(p.settings);
				p.recheck();
				this.refreshPeek();
			};
			lab.appendText(' ' + name);
		}
	}

	// Quick prompts: a name and a prompt each, with whether it is in the
	// right-click menu and whether it is asked ahead of time. Typing saves
	// without redrawing, so the field keeps its cursor.
	renderQuickPrompts(el) {
		const p = this.plugin;
		const box = el.createEl('details', { cls: 'isp-options isp-quick' });
		box.open = p.settings.quickOpen !== false;
		box.addEventListener('toggle', () => {
			if (p.settings.quickOpen === box.open) return;
			p.settings.quickOpen = box.open;
			p.saveData(p.settings);
		});
		const sum = box.createEl('summary', { cls: 'isp-options-title' });
		sum.createSpan({ cls: 'isp-claude-mark', text: '✦ ' });
		sum.appendText('Quick prompts');
		box.createDiv({ cls: 'isp-options-key', text: 'Each one is a way of looking at text. Right-click menu: asked about the word or selection you right-click. Ahead of time: the words on screen matching the filter are answered before you ask, one request per screenful. Use for analysis: part of what the Analysis button in a chat asks for.' });
		const folding = box.createDiv({ cls: 'isp-fold-all' });
		const foldAll = folded => {
			p.settings.builtinFolded = folded;
			for (const q of p.settings.quickPrompts) q.folded = folded;
			p.saveData(p.settings);
			this.render();
		};
		folding.createEl('button', { cls: 'isp-peek-btn', text: 'Fold all' }).onclick = () => foldAll(true);
		folding.createEl('button', { cls: 'isp-peek-btn', text: 'Unfold all' }).onclick = () => foldAll(false);
		const list = p.settings.quickPrompts;
		const correctionHead = box.createDiv({ cls: 'isp-mods-title is-claude isp-kind-head', text: KINDS[0][1] });
		box.createDiv({ cls: 'isp-options-key', text: 'Underlined in the text, each in its own colour and line.' });
		const correctionGroup = box.createDiv();
		// Built in: the words the ordinary spellchecker underlines. Shown so it
		// can be switched like the others, but its name and prompt are fixed.
		{
			const row = correctionGroup.createDiv({ cls: 'isp-quick-row is-builtin' });
			const top = row.createDiv({ cls: 'isp-quick-top' });
			const lock = top.createSpan({ cls: 'isp-quick-lock', attr: { 'aria-label': 'Built in: cannot be edited or deleted' } });
			obsidian.setIcon(lock, 'lock');
			top.createSpan({ cls: 'isp-quick-name', text: 'Spelling (dictionary)' });
			this.foldButton(row, top, p.settings, 'builtinFolded');
			row.createDiv({ cls: 'isp-quick-fixed isp-fold', text: 'Only for words underlined in blue by the spelling dictionary: Claude suggests the right word, or says why it can stay.' });
			p.settings.builtinLook = p.settings.builtinLook || {};
			this.lookRow(row, p.settings.builtinLook, 'correction');
			const opts = row.createDiv({ cls: 'isp-quick-opts' });
			const check = (label, on, tip, set) => {
				const lab = opts.createEl('label', { cls: 'isp-check' });
				const cb = lab.createEl('input', { type: 'checkbox' });
				cb.checked = on;
				if (tip) lab.setAttr('aria-label', tip);
				cb.onchange = async () => { set(cb.checked); await p.saveData(p.settings); if (cb.checked) p.recheck(); this.render(); };
				lab.appendText(' ' + label);
			};
			check('Right-click menu', p.settings.wordMenu !== false, 'Claude\'s suggestion in the right-click menu of a blue word', v => { p.settings.wordMenu = v; });
			check('Ahead of time', p.settings.claudeWords === 'ahead', 'Every blue word on screen is asked about before you click it',
				v => { p.settings.claudeWords = v ? 'ahead' : (p.settings.claudeWords === 'manual' ? 'manual' : 'click'); });
			check('Use for analysis', p.settings.wordAnalysis !== false, 'An analysis lists the blue words for Claude to correct', v => { p.settings.wordAnalysis = v; });
			check('Only when the dictionary has no suggestion', p.settings.claudeOnlyUnsuggested !== false,
				'Claude looks on its own only at the words the dictionary cannot correct (their own underline colour). The others can still be asked about from the right-click menu.',
				v => { p.settings.claudeOnlyUnsuggested = v; if (!v) p.recheck(); }); // off: more words to look at
		}
		const drawRow = (into, q) => {
			const row = into.createDiv({ cls: 'isp-quick-row' });
			const top = row.createDiv({ cls: 'isp-quick-top' });
			const name = top.createEl('input', { type: 'text', cls: 'isp-quick-name', attr: { placeholder: 'Name' } });
			name.value = q.name;
			name.oninput = () => { q.name = name.value; p.saveSoon(); };
			this.foldButton(row, top, q, 'folded');
			const kind = top.createEl('select', { cls: 'dropdown isp-quick-kind isp-fold', attr: { 'aria-label': 'What this prompt gives' } });
			for (const [k, label] of KINDS) kind.createEl('option', { value: k, text: k === 'correction' ? 'Correction' : 'Information' });
			kind.value = kindOf(q);
			kind.onchange = () => { q.kind = kind.value; p.saveData(p.settings); this.render(); };
			const del = top.createEl('button', { cls: 'isp-icon isp-fold', attr: { 'aria-label': 'Delete this quick prompt' } });
			obsidian.setIcon(del, 'trash-2');
			del.onclick = () => { p.settings.quickPrompts = p.settings.quickPrompts.filter(x => x !== q); p.saveData(p.settings); this.render(); };
			const text = row.createEl('textarea', { cls: 'isp-quick-text isp-fold', attr: { rows: 2, placeholder: 'The prompt' } });
			text.value = q.text;
			text.oninput = () => { q.text = text.value; p.saveSoon(); };
			this.lookRow(row, q, kindOf(q));
			const opts = row.createDiv({ cls: 'isp-quick-opts' });
			const check = (label, on, disabled, tip, set) => {
				const lab = opts.createEl('label', { cls: 'isp-check' + (disabled ? ' is-off' : '') });
				const cb = lab.createEl('input', { type: 'checkbox' });
				cb.checked = on;
				cb.disabled = disabled;
				if (tip) lab.setAttr('aria-label', tip);
				cb.onchange = () => { set(cb.checked); p.saveData(p.settings); this.render(); };
				lab.appendText(' ' + label);
			};
			check('Right-click menu', q.menu, false, '', v => { q.menu = v; });
			check('Ahead of time', q.ahead, !q.menu, q.menu ? '' : 'Only for prompts in the right-click menu', v => { q.ahead = v; });
			check('Use for analysis', !!q.analysis, false, kindOf(q) === 'correction'
				? 'Part of what the Analysis button asks for in a chat'
				: 'Also asked for in an analysis (for the words its filter describes), and listed under Analysis', v => { q.analysis = v; });
			// Where the prompt applies: used ahead of time (where it is required)
			// and in an analysis (where empty means everywhere).
			const ahead = q.menu && q.ahead;
			{ // always shown, whatever is ticked
				const f = row.createEl('textarea', { cls: 'isp-quick-text isp-quick-filter isp-fold',
					attr: { rows: 1, placeholder: 'Where to apply it, e.g. complex or rare words' } });
				f.value = q.filter || '';
				f.setAttr('aria-label', 'Only the words or passages matching this are looked at, ahead of time and in an analysis. Choosing the prompt from the menu always answers.');
				const warn = row.createDiv({ cls: 'isp-quick-warn isp-fold', text: 'Ahead of time needs this: without it, nothing is answered ahead.' });
				warn.toggle(ahead && !f.value.trim());
				f.oninput = () => { q.filter = f.value; warn.toggle(ahead && !f.value.trim()); p.saveSoon(); };
			}
		};
		for (const [k, label] of KINDS) {
			const head = (k === 'correction' ? correctionHead : box.createDiv({ cls: 'isp-mods-title is-claude isp-kind-head' }));
			if (k !== 'correction') { head.setText(label); box.createDiv({ cls: 'isp-options-key', text: 'Boxed in the text, each with its own colour and raised symbol.' }); }
			const group = k === 'correction' ? correctionGroup : box.createDiv();
			for (const q of list.filter(q => kindOf(q) === k)) drawRow(group, q);
			const add = group.createEl('button', { cls: 'isp-sugg isp-quick-new', text: k === 'correction' ? '+ New correction' : '+ New information prompt' });
			add.onclick = () => {
				list.push({ id: Date.now().toString(36), name: '', text: '', kind: k, menu: true, ahead: k === 'information', filter: '', analysis: false });
				p.saveData(p.settings);
				this.render();
			};
		}
	}

	// Each quick prompt is a box that folds. Folded, only its name and its
	// checkboxes show; everything marked .isp-fold is hidden. Remembered on
	// the prompt (or the settings, for the built-in one).
	foldButton(row, top, holder, key) {
		const p = this.plugin;
		row.toggleClass('is-collapsed', !!holder[key]);
		const b = top.createSpan({ cls: 'isp-fold-btn', attr: { role: 'button', 'aria-label': holder[key] ? 'Show this prompt' : 'Fold this prompt' } });
		obsidian.setIcon(b, 'chevron-down');
		b.onclick = () => {
			holder[key] = !holder[key];
			row.toggleClass('is-collapsed', holder[key]);
			b.setAttr('aria-label', holder[key] ? 'Show this prompt' : 'Fold this prompt');
			p.saveSoon();
		};
		top.prepend(b);
	}

	// How a prompt's marks look. A correction: colour and line; information:
	// colour and the raised symbol. Seen in the note as it changes.
	lookRow(row, look, kind) {
		const p = this.plugin;
		const el = row.createDiv({ cls: 'isp-quick-look isp-fold' });
		const apply = () => { p.applyStyle(); p.saveSoon(); };
		el.createSpan({ cls: 'isp-look-label', text: 'Colour' });
		const color = el.createEl('input', { type: 'color', cls: 'isp-look-color' });
		// a colour input takes only #rrggbb, so the resolved accent is converted
		const hex = c => { const m = String(c).match(/\d+(\.\d+)?/g); return m && m.length >= 3 && !c.startsWith('#') ? '#' + m.slice(0, 3).map(n => Math.round(+n).toString(16).padStart(2, '0')).join('') : c; };
		color.value = look.color || hex(p.claudeMarkColor());
		color.oninput = () => { look.color = color.value; apply(); };
		if (kind === 'correction') {
			el.createSpan({ cls: 'isp-look-label', text: 'Line' });
			const sel = el.createEl('select', { cls: 'dropdown isp-look-select' });
			for (const [k, v] of Object.entries(LINE_STYLES)) sel.createEl('option', { value: k, text: v });
			sel.value = look.style || p.settings.style;
			sel.onchange = () => { look.style = sel.value; apply(); };
		} else {
			el.createSpan({ cls: 'isp-look-label', text: 'Symbol' });
			const sel = el.createEl('select', { cls: 'dropdown isp-look-select' });
			for (const [k, v] of Object.entries(SYMBOLS)) sel.createEl('option', { value: k, text: v });
			sel.value = look.symbol || 'sparkle';
			const own = el.createEl('input', { type: 'text', cls: 'isp-look-own', attr: { maxlength: 3, placeholder: '✱' } });
			own.value = look.symbolText || '';
			own.toggle(sel.value === 'custom');
			sel.onchange = () => { look.symbol = sel.value; own.toggle(sel.value === 'custom'); apply(); };
			own.oninput = () => { look.symbolText = own.value; apply(); };
		}
	}

	compose(key) {
		if (!this.composeState.has(key)) this.composeState.set(key, { text: '', clip: null, note: false, analysis: false, quick: [], show: 0 });
		return this.composeState.get(key);
	}

	// One way to talk to Claude. Three buttons say what goes with the message:
	// the clipboard, the open note, a request to analyse. The box adds his own
	// words. In an open chat the big button sends; anywhere else it starts a
	// chat. The buttons let go once the message is sent.
	renderComposer(el, chat) {
		const p = this.plugin;
		const key = chat ? chat.id : 'new';
		const st = this.compose(key);
		const wrap = el.createDiv({ cls: 'isp-composer' });
		const grid = wrap.createDiv({ cls: 'isp-compose-grid' });
		const left = grid.createDiv({ cls: 'isp-compose-left' });
		const row = left.createDiv({ cls: 'isp-toggles' });
		const toggle = (icon, label, on, tip, click, locked) => {
			const b = row.createEl('button', { cls: 'isp-toggle' + (on ? ' is-on' : '') + (locked ? ' is-locked' : ''),
				attr: { 'aria-label': tip, 'aria-pressed': String(!!on) } });
			obsidian.setIcon(b.createSpan({ cls: 'isp-toggle-icon' }), icon);
			b.createSpan({ text: label });
			b.onclick = locked ? null : click;
		};
		toggle('clipboard', 'Clipboard', !!st.clip,
			st.clip ? 'The clipboard is attached as it was when you pressed this. Click to take it off' : 'Attach the text on the clipboard now', async () => {
				if (st.clip) st.clip = null;
				else {
					let text = '';
					try { text = await navigator.clipboard.readText(); } catch (e) { /* refused */ }
					if (!text.trim()) { new Notice('The clipboard has no text'); return; }
					st.clip = { text };
				}
				this.render();
			});
		const fixed = !!(chat && chat.path);
		toggle('file-text', 'Note', fixed || st.note,
			fixed ? `This chat is about “${chat.name}”: the note goes with every message` : st.note ? 'Click to leave the note out' : 'Attach the open note',
			() => { st.note = !st.note; this.render(); }, fixed);
		toggle('scan-search', 'Analysis', st.analysis, 'Ask Claude to proofread, with the analysis options above',
			() => { st.analysis = !st.analysis; this.render(); });
		const go = left.createEl('button', { text: chat ? 'Send' : 'New chat', cls: 'mod-cta isp-go' });
		go.disabled = !!p.job;
		const box = grid.createEl('textarea', { cls: 'isp-extra',
			attr: { rows: 3, placeholder: chat ? 'Message Claude…' : 'Add to the prompt (optional)…' } });
		box.value = st.text;

		// What is attached, in words.
		const att = wrap.createDiv({ cls: 'isp-attached' });
		const t = p.target();
		if (st.clip) att.createDiv({ text: `Clipboard: “${st.clip.text.replace(/\s+/g, ' ').trim().slice(0, 60)}${st.clip.text.length > 60 ? '…' : ''}” (${st.clip.text.length} characters)` });
		if (!fixed && st.note) att.createDiv({ cls: t ? '' : 'is-warn', text: t ? `Note: ${t.file.basename}` : 'Note: no note is open' });
		if (st.analysis) att.createDiv({ text: `Analysis: ${p.checkList() || 'no quick prompt is used for analysis'}` });
		const quick = p.settings.quickPrompts.filter(q => q.name.trim() && q.text.trim());
		if (quick.length) {
			const qr = wrap.createDiv({ cls: 'isp-quick-add' });
			qr.createSpan({ cls: 'isp-peek-label', text: 'Quick prompts:' });
			// Switches like the three above: one that is on goes with the next
			// message, behind the scenes, and lets go once it is sent.
			st.quick = st.quick || [];
			for (const q of quick) {
				const on = st.quick.includes(q.id);
				const b = qr.createEl('button', { cls: 'isp-peek-btn isp-quick-pick' + (on ? ' is-on' : ''), text: q.name,
					attr: { 'aria-pressed': String(on), 'aria-label': (on ? 'Goes with the next message: ' : 'Send with the next message: ') + chatQuickText(q) } });
				b.onclick = () => {
					st.quick = on ? st.quick.filter(id => id !== q.id) : [...st.quick, q.id];
					this.render();
					this.refreshPeek();
				};
			}
		}

		const send = () => {
			if (p.job) return;
			const o = { text: box.value.trim(), clip: st.clip, note: !!st.note, analysis: st.analysis, quick: [...(st.quick || [])] };
			const before = { ...st };
			Object.assign(st, { text: '', clip: null, note: false, analysis: false, quick: [] });
			if (!p.compose(chat, o)) { Object.assign(st, before); return; } // refused: nothing lost
			this.render();
		};
		go.onclick = send;
		box.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } };
		box.oninput = () => { st.text = box.value; this.refreshPeek(250); };
		if (this.composeFocus === key) { box.focus(); box.setSelectionRange(box.value.length, box.value.length); }
		box.onfocus = () => { this.composeFocus = key; };
		box.onblur = () => { if (this.composeFocus === key) this.composeFocus = null; };

		// The prompt this would send, at the level he picks.
		this.peek = null;
		this.peekBar(wrap, st.show, level => { st.show = level; this.render(); }, pre => {
			this.peek = { pre, chat, st };
			this.refreshPeek(0);
		});
	}

	// A row of level buttons; clicking the open level closes it.
	peekBar(el, level, set, fill) {
		const bar = el.createDiv({ cls: 'isp-peek-bar' });
		bar.createSpan({ cls: 'isp-peek-label', text: 'See the prompt:' });
		PROMPT_LEVELS.forEach(([name, tip], i) => {
			const b = bar.createEl('button', { text: name, cls: 'isp-peek-btn' + (level === i + 1 ? ' is-on' : ''), attr: { 'aria-label': tip } });
			b.onclick = () => set(level === i + 1 ? 0 : i + 1);
		});
		if (level) fill(el.createEl('pre', { cls: 'isp-peek-text', text: '…' }));
	}

	refreshPeek(ms = 0) {
		clearTimeout(this.peekTimer);
		this.peekTimer = setTimeout(async () => {
			const k = this.peek;
			if (!k || !k.pre.isConnected) return;
			const { chat, st } = k;
			const l = await this.plugin.previewPrompt(chat, { text: st.text, clip: st.clip, note: st.note, analysis: st.analysis, quick: st.quick });
			if (k.pre.isConnected) k.pre.setText(promptLayer(l, st.show));
		}, ms);
	}

	renderCorrections(el) {
		const p = this.plugin;
		const target = p.target();
		let any = false;
		this.analysisBar(el, target);
		if (target) {
			const issues = p.issuesIn(target.file.path, target.cm.state);
			const docText = target.cm.state.doc.toString();
			if (p.claudeDone.has(target.file.path) || issues.length) {
				any = true;
				const live = issues.filter(i => !i.dismissed).length, off = issues.length - live;
				el.createDiv({ cls: 'isp-summary', text: (live
					? `${live} suggestion${live > 1 ? 's' : ''} from Claude in ${target.file.basename}`
					: `Nothing to correct in ${target.file.basename}`) + (off ? ` (${off} dismissed)` : '.') });
				for (const i of issues) this.issueRow(el, docText, i, {
					jump: () => p.reveal(target.cm, i.from, i.to),
					apply: () => { p.applyIssue(target.cm, target.file.path, i); this.refreshSoon(); },
					dismiss: () => { p.dismissIssue(target.file.path, i, !i.dismissed); this.refreshSoon(); },
					remove: () => { p.removeIssue(target.file.path, i); this.refreshSoon(); },
				});
			}
		}
		if (target) {
			const infos = p.infoIn(target.file.path, target.cm.state);
			if (infos.length) {
				any = true;
				const docText = target.cm.state.doc.toString();
				el.createDiv({ cls: 'isp-summary', text: `Information about ${target.file.basename}` });
				for (const i of infos) this.infoRow(el, docText, i, () => p.reveal(target.cm, i.from, i.to), () => { p.dismissInfo(target.file.path, i, !i.dismissed); this.refreshSoon(); },
					() => { p.removeInfo(target.file.path, i); this.refreshSoon(); });
			}
		}
		const c = p.clipboard;
		if (c) {
			any = true;
			el.createDiv({ cls: 'isp-summary', text: c.issues.length
				? `Clipboard: ${c.issues.length} suggestion${c.issues.length > 1 ? 's' : ''}`
				: 'Clipboard: nothing to correct.' });
			for (const i of c.issues) this.issueRow(el, c.text, i, { toggle: () => { i.accepted = !i.accepted; p.saveCorrections(); this.render(); },
				remove: () => { c.issues = c.issues.filter(x => x !== i); p.saveCorrections(); this.render(); } });
			if (c.issues.length) {
				const b = el.createEl('button', { text: 'Copy corrected text', cls: 'mod-cta isp-copy' });
				b.onclick = async () => {
					await navigator.clipboard.writeText(applyAll(c.text, c.issues.filter(i => i.accepted)));
					new Notice('Corrected text copied');
				};
			}
			if ((c.info || []).length) {
				el.createDiv({ cls: 'isp-summary', text: 'Information about the clipboard' });
				for (const i of c.info) this.infoRow(el, c.text, i, null, () => { p.dismissInfo(null, i, !i.dismissed); this.refreshSoon(); },
					() => { p.removeInfo(null, i); this.refreshSoon(); });
			}
		}
		if (!any) el.createDiv({ cls: 'isp-empty', text: 'Nothing yet. Corrections and information appear here when Claude finds something: from an analysis in Chat, or ahead of time.' });
	}

	// Dismiss all / Restore all and Clear all (v4.20.0, his ask), over everything
	// the Analysis part shows: the open note's corrections and information,
	// and the clipboard's. Clear all cannot be undone, so it asks for a second
	// click within a few seconds rather than acting on the first.
	analysisBar(el, target) {
		const p = this.plugin;
		const path = target && target.file.path;
		const items = p.analysisItems(path, target && target.cm.state);
		const c = p.clipboard;
		if (!items.length && !c) return;
		const bar = el.createDiv({ cls: 'isp-analysis-bar' });
		if (items.length) {
			const allOff = items.every(i => i.dismissed);
			const b = bar.createEl('button', { text: allOff ? 'Restore all' : 'Dismiss all', cls: 'isp-sugg' });
			b.onclick = () => { p.dismissAll(path, !allOff); this.refreshSoon(); };
		}
		const clear = bar.createEl('button', { text: 'Clear all', cls: 'isp-sugg isp-clear-all' });
		let armed = 0;
		clear.onclick = () => {
			if (!armed) {
				clear.setText('Click again to clear');
				clear.addClass('is-armed');
				armed = window.setTimeout(() => { armed = 0; if (clear.isConnected) { clear.setText('Clear all'); clear.removeClass('is-armed'); } }, 4000);
				return;
			}
			window.clearTimeout(armed); armed = 0;
			p.clearAll(path);
			this.refreshSoon();
		};
	}

	renderChats(el) {
		const p = this.plugin;
		const chat = p.openChatId && p.settings.chats.find(c => c.id === p.openChatId);
		if (chat) return this.renderChat(el, chat);
		if (!p.settings.chats.length) {
			el.createDiv({ cls: 'isp-empty', text: 'No chats yet. Press New chat above to start one.' });
			return;
		}
		// Grouped by what each chat corrects: a note (linked), or the clipboard.
		// The group with the latest activity first; inside it, newest first.
		const groups = new Map();
		for (const c of p.settings.chats) {
			const key = c.path || (c.target === 'clipboard' ? '\u0001clipboard' : '\u0001none');
			if (!groups.has(key)) groups.set(key, []);
			groups.get(key).push(c);
		}
		const latest = list => Math.max(...list.map(c => c.updated || c.created));
		const ordered = [...groups].sort((x, y) => latest(y[1]) - latest(x[1]));
		for (const [key, list] of ordered) {
			list.sort((x, y) => (y.updated || y.created) - (x.updated || x.created));
			const g = el.createDiv({ cls: 'isp-chat-group' });
			const h = g.createDiv({ cls: 'isp-chat-group-head' });
			if (key === '\u0001clipboard') {
				obsidian.setIcon(h.createSpan({ cls: 'isp-chat-group-icon' }), 'clipboard');
				h.createSpan({ text: 'Clipboard' });
			} else if (key === '\u0001none') {
				h.createSpan({ text: 'No note' });
			} else {
				obsidian.setIcon(h.createSpan({ cls: 'isp-chat-group-icon' }), 'file-text');
				const file = this.app.vault.getAbstractFileByPath(key);
				const name = file ? file.basename : list[0].name || key;
				if (file) {
					const a = h.createEl('a', { cls: 'internal-link', text: name, href: key, attr: { 'data-href': key } });
					a.onclick = e => { e.preventDefault(); this.app.workspace.openLinkText(key, '', obsidian.Keymap.isModEvent(e)); };
					a.onmouseover = e => this.app.workspace.trigger('hover-link', { event: e, source: PANEL, hoverParent: this, targetEl: a, linktext: key });
				} else h.createSpan({ cls: 'isp-chat-missing', text: name + ' (not found)' });
			}
			h.createSpan({ cls: 'isp-chat-count', text: String(list.length) });
			for (const c of list) this.chatRow(g, c);
		}
	}

	chatRow(el, c) {
		const p = this.plugin;
		{
			const row = el.createDiv({ cls: 'isp-chat-item' });
			row.onclick = () => { p.openChatId = c.id; this.render(); };
			const top = row.createDiv({ cls: 'isp-chat-item-top' });
			// The group heading names the note, so "Analysis of “Note”" is just "Analysis".
			const title = c.target === 'clipboard'
				? (c.path ? 'Clipboard analysis' : c.title.replace(/^Analysis of the clipboard$/, 'Analysis'))
				: c.title.replace(/^Analysis of “.*”$/, 'Analysis');
			top.createSpan({ cls: 'isp-chat-title', text: title });
			top.createSpan({ cls: 'isp-chat-date', text: window.moment(c.updated || c.created).fromNow() });
			const last = c.messages[c.messages.length - 1];
			if (last) row.createDiv({ cls: 'isp-chat-preview', text: last.text.replace(/[*_#>`]/g, '').slice(0, 90) });
			const del = top.createEl('button', { cls: 'isp-icon', attr: { 'aria-label': 'Delete this chat' } });
			obsidian.setIcon(del, 'trash-2');
			del.onclick = e => { e.stopPropagation(); p.deleteChat(c.id); this.render(); };
		}
	}

	renderChat(el, chat) {
		const p = this.plugin;
		const head = el.createDiv({ cls: 'isp-chat-head' });
		const back = head.createEl('button', { cls: 'isp-icon', attr: { 'aria-label': 'All chats' } });
		obsidian.setIcon(back, 'arrow-left');
		back.onclick = () => { p.openChatId = null; this.render(); };
		head.createSpan({ cls: 'isp-chat-title', text: chat.title });
		if (chat.contextName) el.createDiv({ cls: 'isp-chat-context', text: 'About: ' + chat.contextName });
		if (chat.selection) el.createDiv({ cls: 'isp-chat-context', text: `Selection: “${chat.selection.length > 120 ? chat.selection.slice(0, 120) + '…' : chat.selection}”` });

		const log = el.createDiv({ cls: 'isp-chat-log' });
		for (const m of chat.messages) {
			const b = log.createDiv({ cls: 'isp-msg is-' + m.role + (m.error ? ' is-error' : '') });
			if (m.role === 'assistant' && !m.error) {
				if (m.text) obsidian.MarkdownRenderer.render(this.app, m.text, b, chat.path || '', this);
				if (m.issues && m.issues.length) {
					const list = b.createEl('ol', { cls: 'isp-msg-issues' });
					for (const i of m.issues) {
						const li = list.createEl('li');
						li.createEl('del', { text: i.text });
						li.appendText(' → ');
						li.createEl('strong', { cls: 'isp-fix', text: i.replacement || '(remove)' });
						if (i.explanation) li.appendText(' — ' + i.explanation);
					}
					b.createDiv({ cls: 'isp-msg-note', text: 'Underlined in the text and listed under Analysis.' });
				}
				if (m.info && m.info.length) {
					const list = b.createEl('ul', { cls: 'isp-msg-issues' });
					for (const i of m.info) {
						const li = list.createEl('li');
						li.createEl('strong', { text: i.text });
						li.appendText(` (${i.name}): ${i.answer.replace(/\s+/g, ' ')}`);
					}
					b.createDiv({ cls: 'isp-msg-note', text: 'Marked with a sparkle in the text and listed under Analysis.' });
				}
			} else b.setText(m.text || (m.attached && m.attached.length ? '(attachments only)' : ''));
			if (m.role === 'user') {
				const meta = log.createDiv({ cls: 'isp-msg-meta' });
				const names = { note: 'note', clipboard: 'clipboard', analysis: 'analysis', quick: 'quick prompt' };
				for (const a of m.attached || []) meta.createSpan({ cls: 'isp-msg-chip', text: a.startsWith('quick:') ? a.slice(6) : (names[a] || a) });
				const peekBtn = meta.createEl('button', { cls: 'isp-icon isp-msg-peek', attr: { 'aria-label': 'See the prompt Claude was sent' } });
				obsidian.setIcon(peekBtn, 'eye');
				const level = this.msgPeek && this.msgPeek.m === m ? this.msgPeek.level : 0;
				peekBtn.toggleClass('is-on', !!level);
				peekBtn.onclick = () => { this.msgPeek = level ? null : { m, level: 1 }; this.render(); };
				if (level) {
					const area = log.createDiv({ cls: 'isp-msg-peek-area' });
					this.peekBar(area, level, l => { this.msgPeek = l ? { m, level: l } : null; this.render(); },
						pre => pre.setText(promptLayer(p.sentPrompts.get(m) || { request: m.prompt || m.text }, level)));
				}
			}
		}
		if (!chat.messages.length) log.createDiv({ cls: 'isp-empty', text: 'Write to Claude in the box above.' });
		if (p.chatBusy === chat.id) log.createDiv({ cls: 'isp-msg is-assistant is-thinking' }).createSpan({ cls: 'isp-spinner' });

		// Newest message in view.
		if (!this.msgPeek) window.requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });
	}

	// A small × at the end of a row: gone for good, as Dismiss used to be.
	removeButton(acts, remove) {
		const x = acts.createEl('button', { cls: 'isp-icon isp-remove', attr: { 'aria-label': 'Remove for good' } });
		obsidian.setIcon(x, 'x');
		x.onclick = remove;
	}

	infoRow(el, text, i, jump, dismiss, remove) {
		const row = el.createDiv({ cls: 'isp-row' + (i.dismissed ? ' is-off is-dismissed' : '') });
		row.createDiv({ cls: 'isp-cat is-info', text: i.name });
		const snip = row.createDiv({ cls: 'isp-snippet' });
		snippet(snip, text, i.from, i.to, 'is-info');
		if (jump) snip.onclick = jump;
		const q = this.plugin.settings.quickPrompts.find(q => (q.name || '').trim() === String(i.name).trim());
		obsidian.MarkdownRenderer.render(this.app, q ? defAnswer(q, i.answer) : i.answer, row.createDiv({ cls: 'isp-why isp-info-answer' }), '', this);
		const acts = row.createDiv({ cls: 'isp-actions' });
		acts.createEl('button', { text: i.dismissed ? 'Restore' : 'Dismiss', cls: 'isp-sugg' }).onclick = dismiss;
		if (remove) this.removeButton(acts, remove);
	}

	issueRow(el, text, i, act) {
		const row = el.createDiv({ cls: 'isp-row' + ((act.toggle && !i.accepted) || i.dismissed ? ' is-off' : '') + (i.dismissed ? ' is-dismissed' : '') });
		row.createDiv({ cls: 'isp-cat', text: CHECK_NAMES[i.category] || i.category || 'Claude' });
		const snip = row.createDiv({ cls: 'isp-snippet' });
		snippet(snip, text, i.from, i.to, 'is-claude', i.replacement);
		if (act.jump) snip.onclick = act.jump;
		if (i.explanation) row.createDiv({ cls: 'isp-why', text: i.explanation });
		const acts = row.createDiv({ cls: 'isp-actions' });
		if (act.apply && !i.dismissed) acts.createEl('button', { text: 'Apply', cls: 'isp-sugg is-claude' }).onclick = act.apply;
		if (act.dismiss) acts.createEl('button', { text: i.dismissed ? 'Restore' : 'Dismiss', cls: 'isp-sugg' }).onclick = act.dismiss;
		if (act.toggle) acts.createEl('button', { text: i.accepted ? 'Keep original' : 'Use correction', cls: 'isp-sugg' }).onclick = act.toggle;
		if (act.remove) this.removeButton(acts, act.remove);
	}
}

// "…words before [word → fix] words after…"
function contextName(chat) {
	if (chat.clipboard && chat.path) return `the clipboard, with “${chat.name}”`;
	if (chat.clipboard) return 'the clipboard';
	return chat.name;
}

// A DOM Range over characters a..b of text nodes laid end to end.
function rangeIn(nodes, a, b) {
	const find = pos => {
		for (let k = nodes.length - 1; k >= 0; k--) if (nodes[k][1] <= pos) return [nodes[k][0], pos - nodes[k][1]];
		return null;
	};
	const s = find(a), e = find(b - 1);
	if (!s || !e) return null;
	const r = document.createRange();
	r.setStart(s[0], Math.min(s[1], s[0].length));
	r.setEnd(e[0], Math.min(e[1] + 1, e[0].length));
	return r;
}

function snippet(el, text, from, to, cls, replacement) {
	const a = Math.max(0, from - 40), b = Math.min(text.length, to + 40);
	el.appendText((a > 0 ? '…' : '') + text.slice(a, from).replace(/\s+/g, ' '));
	el.createSpan({ cls: 'isp-word ' + cls, text: text.slice(from, to) });
	if (replacement != null) { el.appendText(' → '); el.createSpan({ cls: 'isp-fix', text: replacement || '(remove)' }); }
	el.appendText(text.slice(to, b).replace(/\s+/g, ' ') + (b < text.length ? '…' : ''));
}

// -------------------------------------------------------------- the plugin

class InstantSpellcheck extends Plugin {
	async onload() {
		this.settings = Object.assign({}, DEFAULTS, await this.loadData());
		ONE_LINE.on = this.settings.defineOneLine !== false;
		this.checker = new Checker();
		this.views = new Set();
		this.ready = false;
		this.claude = new ClaudeRunner(this);
		this.chips = new Chips();
		this.issues = new Map();       // note path -> Claude's findings
		this.issueDoc = new Map();     // note path -> the document their positions belong to
		this.infos = new Map();        // note path -> information Claude gave for the Analysis list
		this.claudeDone = new Set();   // notes Claude has read this session
		this.analysed = new Map();     // note path -> checks + text Claude last read
		this.wordCache = new Map();    // word + sentence -> Claude's suggestion
		this.clipboard = null;
		this.job = null;
		this.panelSub = 'corrections';
		this.openChatId = null;
		this.chatBusy = null;
		this.sentPrompts = new WeakMap();
		if (!Array.isArray(this.settings.chats)) this.settings.chats = [];
		this.settings.quickPrompts = (Array.isArray(this.settings.quickPrompts) ? this.settings.quickPrompts : DEFAULTS.quickPrompts)
			.map(q => ({ ...q })); // a copy, so an edit never reaches DEFAULTS
		// Filters arrived after the first prompts: his Definition takes the one
		// he described, once (an empty filter he sets later is kept).
		for (const q of this.settings.quickPrompts) if (q.filter === undefined) q.filter = q.id === 'define' ? 'complex or rare words' : '';
		// The correction modes are quick prompts now, ticked "Use for analysis"
		// as the old checkboxes were. Done once; after that the list is his.
		if (!this.settings.checksConverted) {
			for (const q of this.settings.quickPrompts) if (q.analysis === undefined) q.analysis = false;
			const had = Array.isArray(this.settings.checks) ? this.settings.checks : DEFAULTS.checks;
			for (const c of CHECKS) if (!this.settings.quickPrompts.some(q => q.id === 'check-' + c[0]))
				this.settings.quickPrompts.push(checkPrompt(c, had.includes(c[0])));
			this.settings.checksConverted = true;
			this.saveData(this.settings);
		}
		// Every prompt has a kind: the converted correction modes are corrections,
		// the rest information. Set once; after that it is his choice.
		for (const q of this.settings.quickPrompts) if (!q.kind) q.kind = q.id.startsWith('check-') ? 'correction' : 'information';
		// The converted Spelling, untouched since, becomes Smart spelling once.
		if (!this.settings.smartSpelling) {
			const old = this.settings.quickPrompts.find(q => q.id === 'check-spelling');
			if (old && old.name === 'Spelling' && old.text === 'Look for misspelled words.') { old.name = 'Smart spelling'; old.text = SMART_SPELLING; }
			this.settings.smartSpelling = true;
			this.saveData(this.settings);
		}
		this.quickCache = new Map(); // prompt + text + sentence -> Claude's answer
		this.settings.modifiers = [...(this.settings.modifiers || [])]; this.settings.checks = [...this.settings.checks];
		// American and British English moved to the languages, which are Obsidian's.
		this.settings.modifiers = this.settings.modifiers.filter(k => MODIFIERS.some(([x]) => x === k));
		this.watchLanguages();
		const seen = new Set(this.settings.seenModifiers || ['bilingual']);
		const fresh = MODIFIERS.map(([k]) => k).filter(k => !seen.has(k));
		if (fresh.length) {
			for (const k of fresh) if (DEFAULTS.modifiers.includes(k) && !this.settings.modifiers.includes(k)) this.settings.modifiers.push(k);
			this.settings.seenModifiers = MODIFIERS.map(([k]) => k);
			this.saveData(this.settings);
		}
		// Before v3.3.0 this was claudeOnClick: auto or manual. He asked for
		// suggestions ahead of time, so "auto" becomes "ahead".
		if ('claudeOnClick' in this.settings) {
			this.settings.claudeWords = this.settings.claudeOnClick === 'manual' ? 'manual' : 'ahead';
			delete this.settings.claudeOnClick;
			this.saveData(this.settings);
		}
		this.restoreCorrections();
		this.styleEl = document.head.createEl('style', { attr: { id: 'instant-spellcheck-style' } });
		this.applyStyle();

		// Obsidian's own spellcheck (was the Spellcheck Indicator plugin). It holds
		// no state: it reads the app's setting and toggles it with the app's command.
		this.nativeStatus = this.addStatusBarItem();
		this.nativeStatus.addClass('mod-clickable', 'instant-spellcheck-native');
		this.registerDomEvent(this.nativeStatus, 'click', () =>
			this.app.commands.executeCommandById('editor:toggle-spellcheck'));
		this.registerEvent(this.app.vault.on('config-changed', key => {
			if (key === 'spellcheck') this.paintNativeStatus();
		}));
		this.paintNativeStatus();

		this.status = this.addStatusBarItem();
		this.status.addClass('mod-clickable', 'instant-spellcheck-status');
		this.registerDomEvent(this.status, 'click', () => this.toggle());
		this.claudeStatus = this.addStatusBarItem();
		this.claudeStatus.addClass('mod-clickable', 'instant-spellcheck-status', 'is-claude-status');
		this.registerDomEvent(this.claudeStatus, 'click', () => this.toggleClaude());
		this.paintStatus();
		// Shown only while a note is in front, by the word count's own rule:
		// asked on file-open, so clicking into a sidebar keeps them.
		this.registerEvent(this.app.workspace.on('file-open', () => this.showStatusForNote()));
		this.app.workspace.onLayoutReady(() => this.showStatusForNote());

		this.addCommand({ id: 'toggle', name: 'Toggle instant spellcheck', callback: () => this.toggle() });
		this.addCommand({ id: 'toggle-claude', name: 'Toggle Claude corrections', callback: () => this.toggleClaude() });
		this.registerView(PANEL, leaf => new CorrectionPanel(leaf, this));
		this.addRibbonIcon('spell-check', 'Open the correction panel', () => this.openPanel());
		this.addCommand({ id: 'open-panel', name: 'Open the correction panel', callback: () => this.openPanel() });
		this.addCommand({ id: 'analyse-document', name: 'Analyse the whole document with Claude', callback: () => this.analyseDocument() });
		this.addCommand({ id: 'analyse-clipboard', name: 'Analyse the clipboard with the open note, with Claude', callback: () => this.analyseClipboard('', true) });
		this.addCommand({ id: 'analyse-clipboard-only', name: 'Analyse the clipboard only, with Claude', callback: () => this.analyseClipboard('', false) });
		this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.trackMarkdown()));
		this.registerEvent(this.app.vault.on('rename', (file, oldPath) => this.movedNote(file, oldPath)));
		this.registerEvent(this.app.vault.on('delete', file => this.deletedNote(file)));
		this.addSettingTab(new SettingsTab(this.app, this));

		// Registered unconditionally and inert while off: a CodeMirror extension
		// cannot be taken back out of a live editor safely.
		this.registerEditorExtension(buildEditorExtension(this));

		this.registerEvent(this.app.workspace.on('editor-menu', (menu, editor) => this.addMenuItem(menu, editor)));
		for (const ev of ['layout-change', 'active-leaf-change', 'file-open', 'css-change'])
			this.registerEvent(this.app.workspace.on(ev, () => this.readingSoon()));
		// The accent can change with the theme or a Style Settings value, and
		// the marks hold it as a resolved colour, so they are repainted.
		this.registerEvent(this.app.workspace.on('css-change', () => { if (this.settings.claudeUseAccent !== false) this.applyStyle(); }));
		this.registerDomEvent(document, 'contextmenu', e => {
			this.lastContextMenu = { x: e.clientX, y: e.clientY, target: e.target, at: performance.now() };
		}, true);
		this.app.workspace.onLayoutReady(() => { this.trackMarkdown(); this.loadDictionaries(); });
	}

	onunload() {
		clearTimeout(this.correctionTimer);
		if (this.correctionWrite) this.correctionWrite(); // a save still waiting
		this.chips.hideAll();
		this.styleEl?.remove();
		this.watcher?.close();
		clearTimeout(this.readTimer);
		clearTimeout(this.suggestTimer);
		clearTimeout(this.selTimer);
		for (const stop of (this.readingHosts || new Map()).values()) stop();
		document.querySelectorAll('.isp-reading-layer').forEach(l => l.remove());
	}

	async loadDictionaries() {
		const fs = require('fs'), path = require('path');
		const dir = path.join(this.app.vault.adapter.getBasePath(), this.manifest.dir, 'dictionaries');
		this.loaded = [];
		this.problems = [];
		const t0 = performance.now();
		this.dictionaries = {};
		for (const [key, name] of [['en_US', 'American English'], ['en_GB', 'British English']]) {
			try {
				const aff = fs.readFileSync(path.join(dir, key + '.aff'), 'utf8').replace(/^\uFEFF/, '');
				const dic = fs.readFileSync(path.join(dir, key + '.dic'), 'utf8').replace(/^\uFEFF/, '');
				this.dictionaries[key] = { name, dict: new HunspellDict({ affLines: parseAff(aff), words: parseDic(dic) }) };
			} catch (e) { if (key === 'en_US') this.problems.push(name + ': ' + e.message); }
		}
		try {
			const file = this.chromeFrenchDictionary();
			if (!file) throw new Error('no fr-FR dictionary in Chrome\'s folder (turn on French spellcheck once)');
			this.dictionaries.fr = { name: 'French', dict: new HunspellDict(readBdic(fs.readFileSync(file))) };
		} catch (e) { this.problems.push('French: ' + e.message); }
		this.chooseDictionaries();
		this.loadMs = Math.round(performance.now() - t0);
		await this.refreshPersonal();
		this.watchPersonal();
		this.ready = true;
		this.paintStatus();
		this.recheck();
		this.countVault();
	}

	// The languages accepted are Obsidian's own spellcheck languages (Settings →
	// Editor), so Chrome's red underlines, the blue ones and Claude follow one
	// list. Any English other than British counts as American.
	languages() {
		let list = (this.app.getSpellcheckLanguages && this.app.getSpellcheckLanguages()) || [];
		if (!list.length) { // Obsidian then uses the system's language
			try { list = require('@electron/remote').getCurrentWebContents().session.getSpellCheckerLanguages(); } catch (e) { /* none */ }
		}
		const us = list.some(c => /^en(?!-GB)/i.test(c)), gb = list.some(c => /^en-GB/i.test(c)), fr = list.some(c => /^fr/i.test(c));
		return { us, gb, fr, en: us || gb, list };
	}

	// Writes English and French into Obsidian's list, leaving any other
	// language there alone.
	setLanguages({ us, gb, fr }) {
		const now = this.languages();
		const others = now.list.filter(c => !/^(en|fr)(-|$)/i.test(c));
		const frCode = now.list.find(c => /^fr/i.test(c)) || 'fr';
		this.app.setSpellcheckLanguages([...(us ? ['en-US'] : []), ...(gb ? ['en-GB'] : []), ...(fr ? [frCode] : []), ...others]);
	}

	// Obsidian's own settings change the list through the same method, so
	// wrapping it is how a change made there reaches the dictionaries.
	watchLanguages() {
		const app = this.app, orig = app.setSpellcheckLanguages;
		if (typeof orig !== 'function') return;
		const self = this;
		const wrapped = function (...args) { const r = orig.apply(this, args); self.languagesChanged(); return r; };
		app.setSpellcheckLanguages = wrapped;
		this.register(() => { if (app.setSpellcheckLanguages === wrapped) app.setSpellcheckLanguages = orig; });
	}

	languagesChanged() {
		this.wordCache.clear(); // judged under the old languages
		this.chooseDictionaries();
		this.recheck();
		this.refreshPanels();
	}

	// The modifiers Claude is given: his ticked ones that apply to the
	// languages in use, and the languages themselves.
	mods() {
		const L = this.languages();
		const out = this.settings.modifiers.filter(k => !(MODIFIER_NEEDS[k] && MODIFIER_NEEDS[k](L)));
		if (L.en) out.push('english');
		if (L.us) out.push('american');
		if (L.gb) out.push('british');
		if (L.fr) out.push('french');
		return out;
	}

	// The dictionaries in use follow the languages. With British on but its
	// dictionary missing, American stands in, and the status bar says so.
	chooseDictionaries() {
		const d = this.dictionaries || {}, L = this.languages();
		const use = [];
		if (L.us && d.en_US) use.push(d.en_US);
		if (L.gb) {
			if (d.en_GB) use.push(d.en_GB);
			else if (!use.includes(d.en_US) && d.en_US) use.push(d.en_US);
		}
		if (L.fr && d.fr) use.push(d.fr);
		this.problems = (this.problems || []).filter(x => !x.startsWith('British English') && !x.startsWith('Languages'));
		if (!use.length) {
			// Neither English nor French in Obsidian's list: check with everything
			// rather than call every word a mistake.
			for (const k of ['en_US', 'fr']) if (d[k]) use.push(d[k]);
			this.problems.push('Languages: neither English nor French is in Obsidian\'s spellcheck languages');
		}
		this.checker.dicts = use.map(x => x.dict);
		this.checker.forget();
		this.loaded = use.map(x => x.name);
		if (L.gb && !d.en_GB) this.problems.push('British English: dictionary not downloaded yet, American is used instead');
		if (this.ready) this.paintStatus();
	}

	// Word counts for ranking suggestions, read in the background a few notes at a time.
	async countVault() {
		const files = this.app.vault.getMarkdownFiles();
		for (let i = 0; i < files.length; i++) {
			try { this.checker.countWords(await this.app.vault.cachedRead(files[i])); } catch (e) { /* skip */ }
			if (i % 50 === 49) await new Promise(r => setTimeout(r, 0));
		}
	}

	userData() {
		try { return require('@electron/remote').app.getPath('userData'); }
		catch (e) { return null; }
	}

	// Chrome names its dictionaries fr-FR-<major>-<minor>.bdic; take the newest.
	chromeFrenchDictionary() {
		const fs = require('fs'), path = require('path');
		const base = this.userData();
		if (!base) return null;
		const dir = path.join(base, 'Dictionaries');
		let files = [];
		try { files = fs.readdirSync(dir).filter(f => /^fr-FR.*\.bdic$/i.test(f)); } catch (e) { return null; }
		if (!files.length) return null;
		files.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
		return path.join(dir, files[files.length - 1]);
	}

	session() {
		try { return require('@electron/remote').getCurrentWebContents().session; }
		catch (e) { return null; }
	}

	async refreshPersonal() {
		const s = this.session();
		if (!s) return;
		try { this.checker.setPersonal(await s.listWordsInSpellCheckerDictionary()); }
		catch (e) { /* keep the list we had */ }
	}

	// Chrome saves the list when a word is added from its own menu; follow it.
	watchPersonal() {
		const base = this.userData();
		if (!base) return;
		try {
			const file = require('path').join(base, 'Custom Dictionary.txt');
			let timer = null;
			this.watcher = require('fs').watch(file, () => {
				clearTimeout(timer);
				timer = setTimeout(async () => { await this.refreshPersonal(); this.recheck(); }, 300);
			});
		} catch (e) { /* no file yet: the list is still read on load */ }
	}

	// The word under the pointer, from the right-click that opened the menu;
	// the cursor is only a fallback, since a right-click need not move it.
	wordAt(cm) {
		return this.wordAtPos(cm, this.menuPos(cm));
	}

	// Where the right-click landed, else the cursor.
	menuPos(cm) {
		let pos = null;
		const ev = this.lastContextMenu;
		if (ev && performance.now() - ev.at < 1000 && cm.contentDOM.contains(ev.target)) pos = cm.posAtCoords({ x: ev.x, y: ev.y });
		return pos == null ? cm.state.selection.main.head : pos;
	}

	wordAtPos(cm, pos) {
		const line = cm.state.doc.lineAt(pos);
		WORD.lastIndex = 0;
		let m;
		while ((m = WORD.exec(line.text))) {
			const from = line.from + m.index, to = from + m[0].length;
			if (pos >= from && pos <= to) return { word: m[0], from, to };
		}
		return null;
	}

	// Only a word this plugin underlines gets the menu: misspelled, and in prose
	// rather than code, a link or a tag. Asked afresh, since the right-click
	// itself may have just moved the cursor into the word.
	inProse(cm, from, to) {
		let prose = true;
		this.syntaxTree(cm.state).iterate({ from, to, enter: n => { if (SKIP.test(n.name) && n.from < to && n.to > from) prose = false; } });
		return prose;
	}

	addMenuItem(menu, editor) {
		this.addInfoItems(menu, editor.cm);
		this.addQuickItems(menu, editor.cm);
		if (!this.ready || !this.settings.enabled) return;
		const cm = editor.cm;
		if (!cm) return;
		const claude = this.settings.claudeEnabled;
		// Selected text: the same as its chip, a chat about the selection.
		const sel = cm.state.selection.main;
		if (claude && this.settings.selectionAsk !== false && !sel.empty && cm.state.selection.ranges.length === 1 &&
			/\p{L}/u.test(cm.state.sliceDoc(sel.from, sel.to)))
			menu.addItem(item => item.setTitle('Ask Claude about the selection').setIcon('message-square').setSection('instant-spellcheck')
				.onClick(() => this.askAboutSelection(cm, sel.from, sel.to)));
		const hit = this.wordAt(cm);
		const found = claude && this.issueAt(cm, this.menuPos(cm));
		if (found) {
			const { path, issue } = found;
			menu.addItem(item => item.setTitle(issue.replacement || '(remove)').setIcon('sparkles').setSection('instant-spellcheck')
				.onClick(() => this.applyIssue(cm, path, issue)));
			if (issue.explanation) menu.addItem(item => item.setTitle('Claude: ' + issue.explanation).setDisabled(true).setSection('instant-spellcheck'));
			menu.addItem(item => item.setTitle('Dismiss Claude\'s suggestion').setIcon('eye-off').setSection('instant-spellcheck')
				.onClick(() => this.dismissIssue(path, issue)));
		}
		if (!hit || !this.checker.wrong(hit.word) || !this.inProse(cm, hit.from, hit.to)) return;
		const asked = this.cachedWord(cm.state.doc.toString(), hit.from, hit.to);
		if (!claude || this.settings.wordMenu === false) { /* the dictionary's suggestions only */ }
		else if (asked && asked.suggestion && !asked.same)
			menu.addItem(item => item.setTitle(asked.suggestion + '  ·  Claude').setIcon('sparkles').setSection('instant-spellcheck')
				.onClick(() => this.replace(cm, hit, asked.suggestion)));
		else if (!asked) menu.addItem(item => item.setTitle('Ask Claude').setIcon('sparkles').setSection('instant-spellcheck')
			.onClick(() => this.wordClickedFromMenu(cm, hit)));
		// What the label under the word would have said, for when it is not shown.
		else if (asked.pending) menu.addItem(item => item.setTitle('Claude is thinking…').setIcon('sparkles').setDisabled(true).setSection('instant-spellcheck'));
		else if (asked.same) menu.addItem(item => item.setTitle('Claude: ' + (asked.reason || 'keep as it is')).setIcon('sparkles').setDisabled(true).setSection('instant-spellcheck'));
		const t0 = performance.now();
		const suggestions = this.checker.suggest(hit.word);
		this.lastSuggestMs = performance.now() - t0;
		if (!suggestions.length) menu.addItem(item => item.setTitle('No suggestions').setDisabled(true).setSection('instant-spellcheck'));
		for (const s of suggestions) {
			menu.addItem(item => item
				.setTitle(s)
				.setIcon('spell-check')
				.setSection('instant-spellcheck')
				.onClick(() => this.replace(cm, hit, s)));
		}
		menu.addItem(item => item
			.setTitle(`Add “${hit.word}” to dictionary`)
			.setIcon('book-plus')
			.setSection('instant-spellcheck')
			.onClick(() => this.addWord(hit.word)));
	}

	// A word boxed with information (v4.21.0, his ask): right-clicking it shows
	// what Claude said, at the top of the menu, one line per kind; clicking
	// one opens it in a card under the word, with Copy and Open in a chat.
	// The answer is read from where it was kept, not asked again: a listed
	// piece of information, or this session's answer for that sentence.
	addInfoItems(menu, cm) {
		if (!cm || !this.settings.claudeEnabled) return;
		const pos = this.menuPos(cm);
		for (const info of this.infoAt(cm, pos)) {
			const short = info.answer.replace(/\s+/g, ' ').replace(/\*\*/g, '').trim();
			menu.addItem(item => item
				.setTitle(`${info.name}: ${short.length > 90 ? short.slice(0, 90) + '…' : short}`)
				.setIcon('sparkles')
				.setSection('instant-spellcheck-info')
				.onClick(() => this.showInfo(cm, info)));
		}
		// Hiding one is dismissing it (v4.23.0, his ask): its box leaves the
		// note and its row in Analysis turns grey, ready to restore.
		const path = cm.state.field(obsidian.editorInfoField, false)?.file?.path;
		if (path) for (const info of this.infoAt(cm, pos))
			menu.addItem(item => item
				.setTitle(`Dismiss ${info.name.toLowerCase()}`)
				.setIcon('eye-off')
				.setSection('instant-spellcheck-info')
				.onClick(() => this.dismissInfoAt(path, info)));
	}

	// The listed record of a boxed word's information is what Dismiss marks,
	// and it hides that kind for the same word everywhere in the note. A box
	// known only from this session gets a record, already dismissed.
	dismissInfoAt(path, info) {
		const listed = (this.infos.get(path) || []).find(o => o.name === info.name && o.text === info.text);
		if (listed) return this.dismissInfo(path, listed);
		this.listInfo(path, { name: info.name, text: info.text, before: '', answer: info.answer, from: info.from, to: info.to, hint: info.from, dismissed: true });
		this.recheck();
	}

	infoAt(cm, pos) {
		const state = cm.state;
		const path = state.field(obsidian.editorInfoField, false)?.file?.path;
		const line = state.doc.lineAt(pos);
		const doc = state.doc.toString();
		const found = [], seen = new Set();
		const add = (from, to, name, answer) => {
			const key = name + '\u0001' + from + ',' + to;
			if (!answer || seen.has(key)) return;
			seen.add(key);
			const q = this.settings.quickPrompts.find(q => (q.name || '').trim() === String(name).trim());
			found.push({ from, to, text: doc.slice(from, to), name, answer: q ? defAnswer(q, answer) : answer });
		};
		// listed for this note
		if (path) for (const i of this.infoIn(path, state))
			if (!i.dismissed && pos >= i.from && pos <= i.to) add(i.from, i.to, i.name, i.answer);
		// answered this session (the box comes from the same index)
		for (const [from, to, name] of this.infoMarksIn(state, [{ from: line.from, to: line.to }], path)) {
			if (pos < from || pos > to) continue;
			const sentence = sentenceAround(doc, from, to), text = doc.slice(from, to);
			const names = name ? [name] : [];
			const idx = this.infoIndex && this.infoIndex.get(text);
			if (idx && idx.get(sentence)) names.push(idx.get(sentence));
			for (const n of names) {
				const q = this.settings.quickPrompts.find(q => (q.name || '').trim() === n.trim());
				let answer = '';
				if (q) for (const [k, e] of this.quickCache) {
					const [id, , t, s2] = k.split('\u0001');
					if (id === q.id && t === text && s2 === sentence && e && !e.pending && e.answer) { answer = e.answer; break; }
				}
				add(from, to, n, answer);
			}
		}
		return found;
	}

	// The card a quick prompt shows, filled with an answer already known.
	showInfo(cm, info) {
		const t = { from: info.from, to: info.to, text: info.text };
		const q = this.settings.quickPrompts.find(q => (q.name || '').trim() === info.name.trim()) || { id: 'info', name: info.name, text: '' };
		const sentence = sentenceAround(cm.state.doc.toString(), t.from, t.to);
		this.quickCache.set(this.quickKey(q, t, sentence), { answer: info.answer, pending: false });
		this.showQuick(cm, t, q);
	}

	wordClickedFromMenu(cm, hit) {
		const mode = this.settings.claudeWords;
		this.settings.claudeWords = 'click';
		try { this.wordClicked(cm, hit.from, hit.to); } finally { this.settings.claudeWords = mode; }
	}

	// Replace the word only if it is still what was right-clicked.
	replace(cm, hit, text) {
		if (cm.state.sliceDoc(hit.from, hit.to) !== hit.word) return;
		cm.dispatch({ changes: { from: hit.from, to: hit.to, insert: text }, userEvent: 'input.spellcheck' });
		cm.focus();
	}

	async addWord(word) {
		const s = this.session();
		const plain = word.replace(/’/g, "'");
		if (s) s.addWordToSpellCheckerDictionary(plain);
		this.checker.personal.add(plain);
		this.checker.personal.add(plain.toLowerCase());
		this.checker.forget();
		this.recheck();
	}

	// Whether the dictionary has a correction for a blue word is worked out in
	// the background, a few words at a time: a word with none tries two edits
	// and can take a few hundred milliseconds. The words with none are redrawn
	// in their own colour, and may be handed to Claude, once known.
	queueSuggest(token) {
		this.suggestQueue = this.suggestQueue || new Set();
		this.suggestQueue.add(token);
		if (!this.suggestTimer) this.suggestTimer = setTimeout(() => this.pumpSuggest(), 50);
	}

	pumpSuggest() {
		this.suggestTimer = null;
		if (!this.ready) return;
		const t0 = performance.now();
		let found = false;
		for (const token of this.suggestQueue) {
			this.suggestQueue.delete(token);
			if (this.checker.suggestion.has(token) || !this.checker.wrong(token)) continue;
			if (!this.checker.suggest(token, 1).length) found = true;
			if (performance.now() - t0 > 30) break;
		}
		if (this.suggestQueue.size) this.suggestTimer = setTimeout(() => this.pumpSuggest(), 30);
		if (found) this.recheck();
	}

	// May Claude be asked about this blue word on its own? With "only when the
	// dictionary has nothing" on, only a word it has no correction for.
	claudeMayAsk(word) {
		if (!this.settings.claudeOnlyUnsuggested) return true;
		if (!this.checker.suggestion.has(word)) this.checker.suggest(word, 1);
		return this.checker.suggestion.get(word) === false;
	}

	// Ask every editor to work its words out again and redraw.
	recheck() {
		for (const v of this.views) v.view.dispatch({ effects: this.refreshEffect.of(null) });
		this.readingSoon();
	}

	// ------------------------------------------------------- reading mode

	// Reading mode has no editor to draw in, so Claude's marks are placed over
	// the rendered text: each item is found by its text (and the words before
	// it), measured with a Range, and drawn as the same boxes in a layer inside
	// the reading view's scroller. The scroller is the view's own; the
	// sections inside it belong to Obsidian, which renders them as they scroll
	// into view, so a re-render redraws the layer.
	readingSoon(ms = 150) {
		clearTimeout(this.readTimer);
		this.readTimer = setTimeout(() => this.paintReading(), ms);
	}

	paintReading() {
		this.readingHosts = this.readingHosts || new Map();
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			const view = leaf.view, file = view.file;
			const host = view.previewMode && view.previewMode.containerEl && view.previewMode.containerEl.querySelector('.markdown-preview-view');
			if (!host) continue;
			let layer = host.querySelector(':scope > .isp-reading-layer');
			const on = file && view.getMode && view.getMode() === 'preview' && this.settings.claudeEnabled && this.settings.readingMarks !== false;
			if (!on) { if (layer) layer.remove(); continue; }
			this.watchReading(host);
			const marks = [
				...(this.issues.get(file.path) || []).filter(i => !i.dismissed).map(i => ({ text: i.text, before: i.before, cls: 'is-claude ' + this.classFor(i.category) })),
				...(this.infos.get(file.path) || []).filter(i => !i.dismissed).map(i => ({ text: i.text, before: i.before, cls: 'is-info ' + this.classFor(i.name) })),
			];
			if (!layer) layer = host.createDiv({ cls: 'instant-spellcheck-layer isp-reading-layer' });
			layer.empty();
			const sizer = host.querySelector('.markdown-preview-sizer');
			if (!marks.length || !sizer) continue;
			// The rendered prose as one string, with where each piece came from.
			const nodes = [];
			let all = '';
			const walker = document.createTreeWalker(sizer, NodeFilter.SHOW_TEXT, { acceptNode: n =>
				n.parentElement && n.parentElement.closest('.metadata-container, .inline-title, .mod-header, pre, code, .math, .internal-embed')
					? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
			for (let n; (n = walker.nextNode());) { nodes.push([n, all.length]); all += n.data; }
			const box = host.getBoundingClientRect();
			for (const m of marks) {
				const at = locate(all, m, null);
				if (at < 0) continue; // not rendered yet, or not in prose
				const range = rangeIn(nodes, at, at + m.text.length);
				if (!range) continue;
				for (const r of range.getClientRects()) {
					if (!r.width) continue;
					const d = layer.createDiv({ cls: 'instant-spellcheck-mark ' + m.cls });
					d.style.left = (r.left - box.left + host.scrollLeft) + 'px';
					d.style.top = (r.top - box.top + host.scrollTop) + 'px';
					d.style.width = r.width + 'px';
					d.style.height = r.height + 'px';
				}
			}
		}
	}

	// Redraw when the reading view renders more of the note or changes size.
	watchReading(host) {
		if (this.readingHosts.has(host)) return;
		const mo = new MutationObserver(recs => {
			if (recs.every(r => r.target.closest && r.target.closest('.isp-reading-layer'))) return; // our own drawing
			this.readingSoon(200);
		});
		mo.observe(host, { childList: true, subtree: true, characterData: true });
		const ro = new ResizeObserver(() => this.readingSoon(200));
		ro.observe(host);
		this.readingHosts.set(host, () => { mo.disconnect(); ro.disconnect(); });
	}

	// ------------------------------------------------------------ Claude

	// The note the panel is about: the last Markdown editor he was in, since
	// clicking the panel makes the panel the active view.
	target() {
		if (!this.lastMarkdown || !this.lastMarkdown.containerEl.isConnected) this.trackMarkdown();
		const v = this.lastMarkdown;
		if (!v || !v.file || !v.editor?.cm || !v.containerEl.isConnected) return null;
		return { view: v, cm: v.editor.cm, file: v.file, leaf: v.leaf };
	}

	trackMarkdown() {
		let v = this.app.workspace.getActiveViewOfType(obsidian.MarkdownView);
		// The panel may be what is focused; then the note is the latest in the main area.
		if (!v) {
			const leaf = this.app.workspace.getMostRecentLeaf(this.app.workspace.rootSplit);
			if (leaf && leaf.view instanceof obsidian.MarkdownView) v = leaf.view;
		}
		if (v) this.lastMarkdown = v;
	}

	// Every word the dictionaries do not know in the whole note, not only on screen.
	allWords(cm) {
		const { state } = cm;
		const tree = this.ensureSyntaxTree(state, state.doc.length, 200) || this.syntaxTree(state);
		const skip = [];
		tree.iterate({ enter: n => { if (SKIP.test(n.name)) skip.push([n.from, n.to]); } });
		const out = [];
		for (const [a, b] of this.checker.scan(state.doc.toString(), 0, []))
			if (!skip.some(([s, e]) => a < e && b > s)) out.push({ from: a, to: b, word: state.sliceDoc(a, b) });
		return out;
	}

	reveal(cm, from, to) {
		const t = this.target();
		if (t && t.cm === cm) this.app.workspace.setActiveLeaf(t.leaf, { focus: true });
		cm.dispatch({ selection: { anchor: from, head: to }, scrollIntoView: true });
		cm.focus();
	}

	wordKey(doc, from, to) { return doc.slice(from, to) + '\u0001' + sentenceAround(doc, from, to); }

	cachedWord(doc, from, to) { return this.wordCache.get(this.wordKey(doc, from, to)) || null; }

	// The whole note as context for a question about from…to, or nothing when
	// "Give Claude the whole note" is off.
	noteContext(view, doc, from, to) {
		if (this.settings.claudeWholeNote === false) return '';
		const name = view.state.field(obsidian.editorInfoField, false)?.file?.basename || 'note';
		return noteBlock(name, doc, from, to);
	}

	// Claude's correction for one underlined word, asked once per word and sentence.
	askWord(cm, from, to) {
		const doc = cm.state.doc.toString();
		const key = this.wordKey(doc, from, to);
		const have = this.wordCache.get(key);
		if (have) return have.promise || Promise.resolve(have);
		const word = doc.slice(from, to);
		const entry = { pending: true };
		this.wordCache.set(key, entry);
		const how = modifierText(this.mods()); // the same rules as the look ahead
		entry.promise = this.claude.ask(WORD_SYSTEM + (how ? ' ' + how : ''), this.noteContext(cm, doc, from, to) + wordPrompt(word, sentenceAround(doc, from, to))).then(r => {
			entry.suggestion = String(r.suggestion || '').trim();
			entry.reason = String(r.reason || '').trim();
			entry.same = !entry.suggestion || entry.suggestion === word;
			this.saveCorrections();
		}).catch(e => {
			entry.error = e.message;
			this.claudeError = e.message;
			this.wordCache.delete(key); // so it can be asked again
		}).then(() => {
			entry.pending = false;
			delete entry.promise;
			this.refreshPanels();
			return entry;
		});
		this.refreshPanels();
		return entry.promise;
	}

	// Claude looks at the blue words on screen before he clicks them: a moment
	// after typing stops, every word on screen that has no suggestion yet goes
	// to Claude in one call. Each gets a pending entry at once, so a click while
	// the call runs waits for it instead of asking a second time.
	lookAheadSoon(wordsView) {
		if (this.settings.claudeWords !== 'ahead' || !this.settings.claudeEnabled) return;
		clearTimeout(this.lookTimer);
		this.lookTimer = setTimeout(() => this.lookAhead(wordsView), 1500);
	}

	async lookAhead(wordsView) {
		if (this.settings.claudeWords !== 'ahead' || !this.settings.claudeEnabled || !this.ready || !this.settings.enabled) return;
		if (this.job || this.looking) { this.lookAheadSoon(wordsView); return; } // an analysis or a look is under way
		if (Date.now() < (this.lookPausedUntil || 0)) return; // Claude failed a moment ago
		const view = wordsView.view;
		if (!view.dom.isConnected) return;
		const doc = view.state.doc.toString();
		const items = [], seen = new Set();
		for (const [a, b, none] of wordsView.words) {
			if (this.settings.claudeOnlyUnsuggested && !none) continue; // the dictionary has a correction
			const key = this.wordKey(doc, a, b);
			if (this.wordCache.has(key) || seen.has(key)) continue;
			seen.add(key);
			items.push({ key, from: a, to: b, word: doc.slice(a, b), sentence: sentenceAround(doc, a, b) });
			if (items.length >= 15) break;
		}
		if (!items.length) return;
		let done;
		const batch = new Promise(r => { done = r; });
		for (const it of items) {
			const entry = { pending: true };
			entry.promise = batch.then(() => entry);
			this.wordCache.set(it.key, entry);
		}
		this.looking = true;
		this.paintClaudeStatus();
		this.refreshPanels();
		try {
			const note = this.noteContext(view, doc, Math.min(...items.map(it => it.from)), Math.max(...items.map(it => it.to)));
			const prompt = note + items.map((it, n) => `${n + 1}. Sentence: «${it.sentence}»\n   Word: «${it.word}»`).join('\n');
			const how = modifierText(this.mods());
			const r = await this.claude.ask(WORDS_SYSTEM + (how ? ' ' + how : ''), prompt);
			const answers = new Map((Array.isArray(r.words) ? r.words : []).map(w => [Number(w.n), w]));
			items.forEach((it, n) => {
				const entry = this.wordCache.get(it.key), w = answers.get(n + 1);
				if (!entry) return;
				if (!w) { this.wordCache.delete(it.key); return; } // left out: ask again later
				entry.suggestion = String(w.suggestion || '').trim();
				entry.reason = String(w.reason || '').trim();
				entry.same = !entry.suggestion || entry.suggestion === it.word;
			});
			this.saveCorrections();
		} catch (e) {
			for (const it of items) this.wordCache.delete(it.key); // so a click can still ask
			this.lookPausedUntil = Date.now() + 60000; // not signed in, offline…: wait before trying again
		} finally {
			for (const it of items) { const e = this.wordCache.get(it.key); if (e) { e.pending = false; delete e.promise; } }
			this.looking = false;
			this.paintClaudeStatus();
			done();
			this.refreshPanels();
			this.chips.refresh();
			// More words than one call takes, or words that appeared meanwhile.
			this.lookAheadSoon(wordsView);
		}
	}

	// A click on a blue word: Claude's suggestion appears under it, or, when
	// Claude is set to manual, a button to ask.
	wordClicked(view, from, to) {
		if (!this.ready || !this.settings.enabled || !this.settings.claudeEnabled) return;
		const draw = el => {
			const doc = view.state.doc.toString();
			if (doc.slice(from, to) === '') return;
			const e = this.cachedWord(doc, from, to);
			el.createSpan({ cls: 'isp-chip-mark', text: '✦' });
			if (e && e.pending) { el.createSpan({ text: 'Claude is thinking…', cls: 'isp-chip-note' }); return; }
			if (e && e.suggestion && !e.same) {
				const b = el.createEl('button', { text: e.suggestion, cls: 'isp-chip-btn' });
				b.onclick = () => { this.replace(view, { word: doc.slice(from, to), from, to }, e.suggestion); this.chips.hide(view); };
				el.createSpan({ text: e.reason ? `Claude · ${e.reason}` : 'Claude', cls: 'isp-chip-note' });
				return;
			}
			if (e && e.same) { el.createSpan({ text: `Claude: ${e.reason || 'keep as it is'}`, cls: 'isp-chip-note' }); return; }
			const ask = el.createEl('button', { text: 'Ask Claude', cls: 'isp-chip-btn' });
			ask.onclick = () => this.askAndShow(view, from, to, draw);
			if (this.settings.claudeWords !== 'manual' && !this.claudeMayAsk(doc.slice(from, to)))
				el.createSpan({ text: 'The dictionary has suggestions: right-click', cls: 'isp-chip-note' });
		};
		this.chips.show(view, from, to, draw);
		const doc = view.state.doc.toString();
		if (this.settings.claudeWords !== 'manual' && !this.cachedWord(doc, from, to) && this.claudeMayAsk(doc.slice(from, to)))
			this.askAndShow(view, from, to, draw);
	}

	askAndShow(view, from, to, draw) {
		const p = this.askWord(view, from, to);
		this.chips.update(view, from, draw);
		p.then(() => this.chips.update(view, from, draw));
	}

	// Claude's findings for a note, placed in its current text. A finding whose
	// text is no longer there (he fixed it himself) is dropped.
	// Where each finding is now. While the positions belong to this very
	// document (followEdits kept them up to date), a finding is only checked
	// where it is, and dropped if its text was changed there. Otherwise (fresh
	// from Claude, after a restart, after an edit in another pane) each is found
	// again by its text.
	issuesIn(path, state) {
		const list = this.issues.get(path);
		if (!list || !list.length) return [];
		const doc = state.doc.toString();
		const trusted = this.issueDoc.get(path) === state.doc;
		const kept = [];
		for (const i of list) {
			if (trusted) {
				if (i.to - i.from === i.text.length && doc.slice(i.from, i.to) === i.text && wholeAt(doc, i.from, i.text)) { i.hint = i.from; kept.push(i); }
				continue;
			}
			const at = locate(doc, i, i.hint);
			if (at < 0) continue;
			i.from = i.hint = at;
			i.to = at + i.text.length;
			kept.push(i);
		}
		this.issueDoc.set(path, state.doc);
		if (kept.length !== list.length) this.saveCorrections();
		this.issues.set(path, kept);
		return kept;
	}

	// Carry the findings' positions through an edit. Text typed against either
	// edge stays outside (and a letter glued on fails the whole-word check).
	// Only the pane whose document the positions belong to moves them, so a note
	// open twice is not moved twice.
	followEdits(u) {
		const f = u.state.field(obsidian.editorInfoField, false)?.file;
		if (!f || this.issueDoc.get(f.path) !== u.startState.doc) return;
		for (const i of this.issues.get(f.path) || []) {
			i.from = u.changes.mapPos(i.from, 1);
			i.to = Math.max(i.from, u.changes.mapPos(i.to, -1));
			i.hint = i.from;
		}
		this.issueDoc.set(f.path, u.state.doc);
	}

	issueAt(cm, pos) {
		const f = cm.state.field(obsidian.editorInfoField, false)?.file;
		if (!f) return null;
		const hit = this.issuesIn(f.path, cm.state).find(i => !i.dismissed && pos >= i.from && pos <= i.to);
		return hit ? { path: f.path, issue: hit } : null;
	}

	applyIssue(cm, path, i) {
		if (cm.state.sliceDoc(i.from, i.to) !== i.text) return;
		cm.dispatch({ changes: { from: i.from, to: i.to, insert: i.replacement }, userEvent: 'input.spellcheck' });
		this.issues.set(path, (this.issues.get(path) || []).filter(x => x !== i)); // applied: gone for good
		this.saveCorrections();
		this.recheck();
		this.refreshPanels();
	}

	// Removed: gone from the list and the note for good.
	removeIssue(path, i) {
		this.issues.set(path, (this.issues.get(path) || []).filter(x => x !== i));
		this.saveCorrections();
		this.recheck();
		this.refreshPanels();
	}

	// Dismissed: greyed in the Analysis list and gone from the note, until restored.
	dismissIssue(path, i, dismissed = true) {
		i.dismissed = dismissed;
		this.saveCorrections();
		this.recheck();
		this.refreshPanels();
	}

	// What Dismiss all reaches: the note's corrections and information, and the
	// clipboard's information (a clipboard correction is ticked, not dismissed).
	analysisItems(path, state) {
		const out = [];
		if (path && state) out.push(...this.issuesIn(path, state), ...this.infoIn(path, state));
		if (this.clipboard) out.push(...(this.clipboard.info || []));
		return out;
	}

	// One save and one redraw for the lot, rather than one per row.
	dismissAll(path, dismissed = true) {
		if (path) for (const i of [...(this.issues.get(path) || []), ...(this.infos.get(path) || [])]) i.dismissed = dismissed;
		if (this.clipboard) for (const i of this.clipboard.info || []) i.dismissed = dismissed;
		this.saveCorrections();
		this.recheck();
		this.refreshPanels();
	}

	// Gone for good, as each row's x is: the note's corrections and
	// information, this session's record of that information (or its boxes
	// would stay in the note), and the clipboard analysis.
	clearAll(path) {
		if (path) {
			for (const i of this.infos.get(path) || []) {
				const sentences = this.infoIndex && this.infoIndex.get(i.text);
				if (!sentences) continue;
				for (const [s, name] of [...sentences]) if (!name || name === i.name) sentences.delete(s);
				if (!sentences.size) this.infoIndex.delete(i.text);
			}
			this.issues.delete(path);
			this.infos.delete(path);
		}
		this.clipboard = null;
		this.saveCorrections();
		this.recheck();
		this.refreshPanels();
	}

	// New corrections replace the old ones at the same place; one that Claude
	// suggests again (same text, same fix) keeps being dismissed if it was.
	mergeIssues(old, found) {
		for (const n of found) {
			const o = old.find(o => o.text === n.text && o.replacement === n.replacement && n.from < o.to + 40 && n.to > o.from - 40);
			if (o && o.dismissed) n.dismissed = true;
		}
		return old.filter(o => !found.some(n => n.from < o.to && n.to > o.from)).concat(found).sort((x, y) => x.from - y.from);
	}

	// Claude's issues, with the ones it got wrong (a "text" that is not in the
	// input, or a "fix" that changes nothing) left out.
	cleanIssues(raw, text) {
		const out = [], seen = new Set();
		for (const r of Array.isArray(raw) ? raw : []) {
			const i = {
				text: String(r.text || ''), before: String(r.before || ''),
				replacement: String(r.replacement ?? ''), category: String(r.category || ''),
				explanation: String(r.explanation || ''), accepted: true,
			};
			if (!i.text || i.replacement === i.text) continue;
			const at = locate(text, i, null);
			if (at < 0 || seen.has(at)) continue;
			seen.add(at);
			i.from = i.hint = at;
			i.to = at + i.text.length;
			out.push(i);
		}
		return out.sort((x, y) => x.from - y.from);
	}

	// -------------------------------------------------------- quick prompts

	menuPrompts() { return this.settings.claudeEnabled ? this.settings.quickPrompts.filter(q => q.menu && q.text.trim()) : []; }
	// Ahead of time needs a filter: answering every word on screen would cost far too much.
	aheadPrompts() { return this.menuPrompts().filter(q => q.ahead && (q.filter || '').trim()); }

	// What a quick prompt is about: the selection, when the pointer is inside
	// it, else the word under the pointer.
	quickTarget(cm, pos) {
		const sel = cm.state.selection.main;
		if (!sel.empty && pos >= sel.from && pos <= sel.to && sel.to - sel.from <= 400) {
			const text = cm.state.sliceDoc(sel.from, sel.to).trim();
			if (text) return { text, from: sel.from, to: sel.to };
		}
		const w = this.wordAtPos(cm, pos);
		return w ? { text: w.word, from: w.from, to: w.to } : null;
	}

	// Words with information attached, by text and sentence, for the raised marks.
	noteInfo(text, sentence, name) {
		this.infoIndex = this.infoIndex || new Map();
		if (!this.infoIndex.has(text)) this.infoIndex.set(text, new Map());
		this.infoIndex.get(text).set(sentence, name || '');
	}

	// The class a mark is drawn with: that of the prompt whose name it carries.
	classFor(name) {
		const n = String(name || '').trim().toLowerCase();
		if (!n) return '';
		if (n === BUILTIN_NAME.toLowerCase()) return lookClass(BUILTIN_ID);
		const q = this.settings.quickPrompts.find(q => (q.name || '').trim().toLowerCase() === n);
		return q ? lookClass(q.id) : '';
	}

	infoMarksIn(state, ranges, path) {
		const out = [];
		// The information listed for this note (kept across restarts)…
		const off = new Set();
		if (path) for (const i of this.infoIn(path, state)) {
			if (i.dismissed) { off.add(i.name + '\u0001' + i.text); continue; }
			if (ranges.some(r => i.from < r.to && i.to > r.from)) out.push([i.from, i.to, i.name]);
		}
		// …and any answered this session elsewhere in the same sentence.
		if (!this.infoIndex || !this.infoIndex.size) return out;
		const doc = state.doc.toString();
		for (const [text, sentences] of this.infoIndex) {
			for (const { from, to } of ranges) {
				for (let i = doc.indexOf(text, from); i >= 0 && i + text.length <= to; i = doc.indexOf(text, i + 1)) {
					if (!wholeAt(doc, i, text)) continue;
					const s = sentenceAround(doc, i, i + text.length);
					if (sentences.has(s) && !off.has(sentences.get(s) + '\u0001' + text)) out.push([i, i + text.length, sentences.get(s)]);
				}
			}
		}
		const seen = new Set(); // one box per word, however many kinds of information it has
		return out.filter(([a, b]) => !seen.has(a + ',' + b) && seen.add(a + ',' + b));
	}

	quickKey(q, t, sentence) { return q.id + '\u0001' + q.text + '\u0001' + t.text + '\u0001' + sentence; }

	// Ask every prompt in `prompts` about one target, in one call; answers are
	// cached, and a prompt already asked is not asked again.
	askQuick(cm, t, prompts) {
		const doc = cm.state.doc.toString();
		const sentence = sentenceAround(doc, t.from, t.to);
		const todo = prompts.filter(q => !this.quickCache.has(this.quickKey(q, t, sentence)));
		const entries = new Map(prompts.map(q => [q.id, this.quickCache.get(this.quickKey(q, t, sentence))]));
		if (!todo.length) return { sentence, entries };
		const fresh = todo.map(q => {
			const e = { pending: true };
			this.quickCache.set(this.quickKey(q, t, sentence), e);
			entries.set(q.id, e);
			return [q, e];
		});
		if (this.quickCache.size > 400) for (const k of [...this.quickCache.keys()].slice(0, 100)) this.quickCache.delete(k);
		const prompt = this.noteContext(cm, doc, t.from, t.to) + `Passage pointed at: «${t.text}»\nIn the sentence: «${sentence}»\n\nQuestions:\n` +
			fresh.map(([q], i) => `${i + 1}. ${qText(q)}`).join('\n');
		const how = modifierText(this.mods());
		const done = this.claude.ask(QUICK_SYSTEM + (how ? ' ' + how : ''), prompt).then(r => {
			const byN = new Map((Array.isArray(r.answers) ? r.answers : []).map(a => [Number(a.n), String(a.answer || '').trim()]));
			fresh.forEach(([q, e], i) => {
				e.answer = defAnswer(q, byN.get(i + 1) || '(no answer)');
				e.pending = false;
				if (kindOf(q) === 'information') {
					this.noteInfo(t.text, sentence, q.name);
					// Every piece of information about a note is listed under Analysis,
					// however it was asked for.
					const f = cm.state.field && cm.state.field(obsidian.editorInfoField, false)?.file;
					if (f) this.listInfo(f.path, { name: q.name.trim() || 'Information', text: t.text, before: '', answer: e.answer, from: t.from, to: t.to, hint: t.from });
				}
			});
			this.recheck();
		}, err => {
			// A failure is not remembered, so the next try asks again.
			for (const [q, e] of fresh) { e.pending = false; e.error = err.message; this.quickCache.delete(this.quickKey(q, t, sentence)); }
		});
		for (const [, e] of fresh) e.promise = done;
		return { sentence, entries };
	}

	addQuickItems(menu, cm) {
		const prompts = cm && this.menuPrompts();
		if (!prompts || !prompts.length) return;
		const ev = this.lastContextMenu;
		let pos = null;
		if (ev && performance.now() - ev.at < 1000 && cm.contentDOM.contains(ev.target)) pos = cm.posAtCoords({ x: ev.x, y: ev.y });
		if (pos == null) pos = cm.state.selection.main.head;
		const t = this.quickTarget(cm, pos);
		if (!t) return;
		const { sentence, entries } = this.askQuickPeek(cm, t, prompts);
		for (const q of prompts) {
			const e = entries.get(q.id);
			const ready = e && !e.pending && e.answer;
			menu.addItem(item => item
				.setTitle(q.name + (ready ? '' : '…'))
				.setIcon('sparkles')
				.setSection('instant-spellcheck-quick')
				.onClick(() => this.showQuick(cm, t, q)));
		}
	}

	// What is known already, without asking.
	askQuickPeek(cm, t, prompts) {
		const sentence = sentenceAround(cm.state.doc.toString(), t.from, t.to);
		return { sentence, entries: new Map(prompts.map(q => [q.id, this.quickCache.get(this.quickKey(q, t, sentence))])) };
	}

	// The answer, in a card under the word; asked now if it was not ready.
	showQuick(cm, t, q) {
		const { sentence, entries } = this.askQuick(cm, t, [q]);
		const e = entries.get(q.id);
		const draw = el => {
			el.addClass('is-card');
			const head = el.createDiv({ cls: 'isp-card-head' });
			head.createSpan({ cls: 'isp-chip-mark', text: '✦ ' });
			head.createSpan({ cls: 'isp-card-title', text: q.name });
			head.createSpan({ cls: 'isp-card-of', text: ` · ${t.text.length > 40 ? t.text.slice(0, 40) + '…' : t.text}` });
			const close = head.createEl('button', { cls: 'isp-chip-btn isp-card-close', text: '×', attr: { 'aria-label': 'Close' } });
			close.onclick = () => this.chips.hide(cm);
			const body = el.createDiv({ cls: 'isp-card-body' });
			if (e.pending) { body.createSpan({ cls: 'isp-spinner' }); body.appendText(' Asking Claude…'); return; }
			if (e.error) { body.setText(e.error); return; }
			obsidian.MarkdownRenderer.render(this.app, e.answer, body, cm.state.field(obsidian.editorInfoField, false)?.file?.path || '', this);
			const acts = el.createDiv({ cls: 'isp-card-acts' });
			acts.createEl('button', { cls: 'isp-chip-btn', text: 'Copy' }).onclick = async () => {
				await navigator.clipboard.writeText(e.answer);
				// Copying an answer is using it (v4.17.0, his ask): the card
				// closes, and the same information about this word in this note
				// (its box, its row in Analysis) is dismissed. Restore brings it back.
				this.chips.hide(cm);
				if (this.settings.copyDismisses === false) { new Notice('Copied'); return; }
				const path = cm.state.field(obsidian.editorInfoField, false)?.file?.path;
				const name = q.name.trim() || 'Information';
				const item = path && (this.infos.get(path) || []).find(o => o.name === name && o.text === t.text && !o.dismissed);
				if (item) this.dismissInfo(path, item);
				new Notice(item ? `Copied. The ${name.toLowerCase()} is dismissed.` : 'Copied');
			};
			acts.createEl('button', { cls: 'isp-chip-btn', text: 'Open in a chat' }).onclick = () => {
				this.chips.hide(cm);
				this.quickToChat(cm, t, q, sentence, e.answer);
			};
		};
		this.chips.show(cm, t.from, t.to, draw);
		if (e.pending) e.promise.then(() => this.chips.update(cm, t.from, draw));
	}

	// A chat that starts with the quick prompt and its answer, to go on from.
	quickToChat(cm, t, q, sentence, answer) {
		const f = cm.state.field(obsidian.editorInfoField, false)?.file;
		const chat = this.newChat(f ? { title: `${q.name}: ${t.text.slice(0, 30)}`, target: 'note', path: f.path, name: f.basename }
			: { title: `${q.name}: ${t.text.slice(0, 30)}`, target: 'none' });
		chat.messages.push(
			{ role: 'user', text: `${q.name}: «${t.text}»`, prompt: `${qText(q)}\n\nAbout «${t.text}» in the sentence «${sentence}».`, attached: ['quick'] },
			{ role: 'assistant', text: answer, issues: [] });
		chat.updated = Date.now();
		this.saveChats();
		this.openPanel();
		this.refreshPanels();
	}

	// A selection with words in it gets the same chip as a blue word, with
	// "Ask Claude": a chat about the note that carries the selected passage,
	// ready for his question. Shown once the selection stops moving, so a drag
	// does not make it flicker.
	selectionSoon(view) {
		clearTimeout(this.selTimer);
		this.selTimer = setTimeout(() => this.selectionChip(view), 350);
	}

	selectionChip(view) {
		const chip = this.chips.byView.get(view);
		const mine = chip && chip.el.hasClass('is-selection');
		const sel = view.state.selection.main;
		const text = sel.empty ? '' : view.state.sliceDoc(sel.from, sel.to);
		const on = this.settings.selectionAsk !== false && this.settings.claudeEnabled && view.dom.isConnected && view.hasFocus;
		if (!on || !/\p{L}/u.test(text) || view.state.selection.ranges.length > 1) { if (mine) this.chips.hide(view); return; }
		if (mine && chip.from === sel.from && chip.to === sel.to) return; // already there
		const { from, to } = sel;
		this.chips.show(view, from, to, el => {
			el.addClass('is-selection');
			el.createSpan({ cls: 'isp-chip-mark', text: '✦' });
			const b = el.createEl('button', { text: 'Ask Claude', cls: 'isp-chip-btn',
				attr: { 'aria-label': 'Start a chat about the selected text' } });
			b.onclick = () => this.askAboutSelection(view, from, to);
		}, to);
	}

	async askAboutSelection(view, from, to) {
		const text = view.state.sliceDoc(from, to);
		this.chips.hide(view);
		if (!text.trim()) return;
		const f = view.state.field(obsidian.editorInfoField, false)?.file;
		const flat = text.replace(/\s+/g, ' ').trim();
		const title = `About “${flat.length > 30 ? flat.slice(0, 30) + '…' : flat}”`;
		const chat = this.newChat(f ? { title, target: 'note', path: f.path, name: f.basename, selection: text }
			: { title, target: 'none', selection: text });
		await this.openPanel();
		// The panel may have just been made: show this chat, its box ready for the question.
		for (const leaf of this.app.workspace.getLeavesOfType(PANEL))
			if (leaf.view instanceof CorrectionPanel) { leaf.view.tab = 'claude'; leaf.view.claudePart = 'chat'; leaf.view.composeFocus = chat.id; }
		this.refreshPanels();
		return chat;
	}

	// Ahead of time: 1.5 s after the text on screen stops changing, the lines
	// not read yet (for these prompts and filters) go to Claude in one call,
	// which answers each prompt for the words that match its filter. A line
	// is read once; scrolling back costs nothing. Code, links, tags and the
	// frontmatter are left out, as for the blue words.
	quickScanSoon(view) {
		if (!this.aheadPrompts().length) return;
		clearTimeout(this.scanTimer);
		this.scanTimer = setTimeout(() => this.quickScan(view), 1500);
	}

	async quickScan(view) {
		const prompts = this.aheadPrompts();
		if (!prompts.length || !view.dom.isConnected) return;
		if (this.scanning) { this.quickScanSoon(view); return; }
		const config = prompts.map(q => q.id + '\u0002' + q.text + '\u0002' + q.filter).join('\u0003');
		this.scannedLines = this.scannedLines || new Set();
		const state = view.state, doc = state.doc.toString();
		const tree = this.syntaxTree(state);
		const lines = [];
		let chars = 0;
		for (const { from, to } of view.visibleRanges) {
			const skip = [];
			tree.iterate({ from, to, enter: n => { if (SKIP.test(n.name)) skip.push([n.from, n.to]); } });
			for (let pos = from; pos <= to && chars < 4000;) {
				const line = state.doc.lineAt(pos);
				pos = line.to + 1;
				let text = '';
				for (let i = line.from; i < line.to; i++) text += skip.some(([a, b]) => i >= a && i < b) ? ' ' : doc[i];
				text = text.replace(/\s+/g, ' ').trim();
				if (text.length < 3 || !/\p{L}{3}/u.test(text)) continue;
				const key = config + '\u0001' + text;
				if (this.scannedLines.has(key)) continue;
				lines.push({ key, text, from: line.from, to: line.to });
				chars += text.length;
			}
		}
		if (!lines.length) return;
		this.scanning = true;
		this.paintClaudeStatus();
		try {
			const prompt = 'Questions:\n' + prompts.map((q, i) => `${i + 1}. (${kindOf(q)}) For: ${q.filter.trim()}. Question: ${qText(q)}`).join('\n') +
				'\n\nText:\n' + lines.map(l => l.text).join('\n');
			const how = modifierText(this.mods());
			const r = await this.claude.ask(QUICK_SCAN_SYSTEM + (how ? ' ' + how : ''), prompt);
			for (const l of lines) this.scannedLines.add(l.key);
			if (this.scannedLines.size > 3000) this.scannedLines = new Set([...this.scannedLines].slice(-2000));
			// Information is filed under every place its text stands on those
			// lines, exactly as a right-click there would look it up, and marks
			// the word. Corrections join Claude's other corrections, underlined.
			const now = view.state.doc.toString();
			const fixes = [];
			for (const f of Array.isArray(r.found) ? r.found : []) {
				const q = prompts[Number(f.n) - 1], text = String(f.text || '').trim();
				if (!q || !text) continue;
				if (kindOf(q) === 'correction') {
					if (f.replacement != null) fixes.push({ text: String(f.text || ''), before: String(f.before || ''), replacement: String(f.replacement),
						category: q.name.trim() || 'Correction', explanation: String(f.explanation || '') });
					continue;
				}
				const answer = defAnswer(q, String(f.answer || '').trim());
				if (!answer) continue;
				for (const l of lines) {
					for (let i = now.indexOf(text, l.from); i >= 0 && i < l.to; i = now.indexOf(text, i + 1)) {
						if (!wholeAt(now, i, text)) continue;
						const sentence = sentenceAround(now, i, i + text.length);
						const key = this.quickKey(q, { text }, sentence);
						if (!this.quickCache.has(key)) this.quickCache.set(key, { answer, pending: false });
						this.noteInfo(text, sentence, q.name);
					}
				}
				const file = view.state.field(obsidian.editorInfoField, false)?.file;
				const at = now.indexOf(text, lines[0].from);
				if (file && at >= 0) this.listInfo(file.path, { name: q.name.trim() || 'Information', text, before: '', answer, from: at, to: at + text.length, hint: at });
			}
			const file = view.state.field(obsidian.editorInfoField, false)?.file;
			if (fixes.length && file) {
				const found = this.cleanIssues(fixes, now);
				this.issues.set(file.path, this.mergeIssues(this.issues.get(file.path) || [], found));
				this.issueDoc.delete(file.path);
				this.saveCorrections();
			}
			this.recheck();
			this.lastScan = { lines: lines.length, found: Array.isArray(r.found) ? r.found.length : 0 };
		} catch (e) {
			this.lastScan = { error: e.message }; // the lines stay unread, so the next settle tries again
		} finally {
			this.scanning = false;
			this.paintClaudeStatus();
		}
	}

	saveSoon() {
		clearTimeout(this.saveTimer);
		this.saveTimer = setTimeout(() => this.saveData(this.settings), 400);
	}

	// ------------------------------------------------------------- chats

	// The chat as it would be after this message's attachments, what the chat
	// shows for the message, and what Claude is asked.
	plan(chat, o) {
		const t = this.target();
		const d = chat ? { path: chat.path, name: chat.name, clipboard: chat.clipboard, target: chat.target, messages: chat.messages, selection: chat.selection || '' }
			: { path: '', name: '', clipboard: '', target: 'none', messages: [] };
		if (o.note && !d.path && t) { d.path = t.file.path; d.name = t.file.basename; }
		if (o.clip) d.clipboard = o.clip.text;
		// Corrections go to the clipboard when it comes with this message,
		// else to what the chat was already correcting, else to the note.
		d.target = o.clip ? 'clipboard' : d.target && d.target !== 'none' ? d.target : d.path ? 'note' : 'none';
		const onClip = d.target === 'clipboard';
		const text = (o.text || '').trim();
		const quick = (o.quick || []).map(id => this.settings.quickPrompts.find(q => q.id === id)).filter(Boolean);
		const quickText = quick.map(chatQuickText).join('\n');
		const quickNames = quick.map(q => q.name.trim()).join(', ');
		const plain = text || (quick.length ? quickNames : '');
		const shown = o.analysis ? this.requestText(onClip ? 'the clipboard' : 'the whole note', text) : plain;
		const dict = o.analysis ? this.dictionaryPrompt(onClip ? d.clipboard : this.openText(d.path)) : null;
		const request = o.analysis
			? analysisRequest([...(dict ? [dict] : []), ...this.analysisPrompts()], onClip ? 'the text in <clipboard>' : 'the whole note', this.mods(), this.infoAnalysisPrompts()) + (quickText ? '\n\n' + quickText : '') + (text ? '\n\n' + text : '')
			: [quickText, text].filter(Boolean).join('\n\n');
		return { d, text: text || quickText, shown, request };
	}

	// The prompt in its layers; the same for the preview and the real send.
	async layers(d, request, history) {
		const note = d.path ? await this.noteText(d.path) : null;
		let context = '';
		if (note != null) context += `<note name="${d.name}">\n${note}\n</note>\n`;
		if (d.clipboard) context += `<clipboard>\n${d.clipboard}\n</clipboard>\n`;
		// A chat started from a selection: the passage the author is asking about.
		if (d.selection) context += `<selection>\nThe passage the author selected${note != null ? ' in the note' : ''} and is asking about:\n${d.selection}\n</selection>\n`;
		const past = history.filter(m => !m.error)
			.map(m => (m.role === 'user' ? 'Author: ' : 'You: ') + (m.prompt || m.text)).join('\n\n');
		const full = context + '\n' + (past ? 'The conversation so far:\n\n' + past + '\n\n' : '') + 'The author now says:\n' + request;
		return { system: chatSystem(d.target), request, full, note };
	}

	previewPrompt(chat, o) {
		const { d, request } = this.plan(chat, o);
		return this.layers(d, request, d.messages);
	}

	// Start a chat (chat null) or send in one. Returns false when refused, so
	// the panel keeps what he had set.
	compose(chat, o) {
		const { d, text, shown, request } = this.plan(chat, o);
		if (o.note && !d.path) { new Notice('Open a note to attach it'); return false; }
		if (o.analysis) {
			if (!this.analysisPrompts().length && !this.infoAnalysisPrompts().length && !this.settings.wordAnalysis) { new Notice('Tick "Use for analysis" on at least one quick prompt'); return false; }
			if (d.target === 'none') { new Notice('Attach the note or the clipboard for Claude to analyse'); return false; }
		}
		const attached = [o.clip && 'clipboard', o.note && 'note', o.analysis && 'analysis',
			...(o.quick || []).map(id => this.settings.quickPrompts.find(q => q.id === id)).filter(Boolean).map(q => 'quick:' + q.name.trim())].filter(Boolean);
		if (!o.analysis && !text) {
			if (chat) { new Notice('Write something to send, or press Analysis'); return false; }
			// A chat with nothing said yet, waiting for his first message.
			this.newChat({ target: d.target, path: d.path, name: d.name, clipboard: d.clipboard });
			return true;
		}
		// The same note, read for the same things, would give the same answer.
		let key = null;
		if (o.analysis && d.target === 'note') {
			const now = this.openText(d.path);
			if (now != null) key = (this.settings.wordAnalysis ? 'dict,' : '') + [...this.analysisPrompts(), ...this.infoAnalysisPrompts()].map(q => q.id + '\u0002' + q.text).join(',') + '\u0001' + this.mods().join(',') + '\u0001' + text + '\u0001' + now;
			if (key && this.analysed.get(d.path) === key) {
				new Notice(`Nothing new to analyse: “${d.name}” has not changed since Claude read it.`);
				return false;
			}
		}
		if (!chat) {
			chat = this.newChat({
				title: o.analysis ? (d.target === 'clipboard' ? 'Analysis of the clipboard' : `Analysis of “${d.name}”`) : 'New chat',
				target: d.target, path: d.path, name: d.name, clipboard: d.clipboard,
			});
		} else {
			Object.assign(chat, { path: d.path, name: d.name, clipboard: d.clipboard, target: d.target });
			chat.contextName = contextName(chat);
		}
		this.sendChat(chat, shown, request === shown ? undefined : request, attached).then(ok => {
			if (ok && key) { this.analysed.set(d.path, key); this.claudeDone.add(d.path); this.saveCorrections(); this.refreshPanels(); }
		});
		return true;
	}

	openText(path) {
		for (const v of this.views) {
			const f = v.file();
			if (f && f.path === path) return v.view.state.doc.toString();
		}
		return null;
	}

	// The commands: the same composer, with the buttons pressed for him.
	analyseDocument(extra = '') { return this.compose(null, { note: true, analysis: true, text: extra }); }

	async analyseClipboard(extra = '', withNote = true) {
		let text = '';
		try { text = await navigator.clipboard.readText(); } catch (e) { /* refused */ }
		if (!text.trim()) { new Notice('The clipboard has no text'); return false; }
		return this.compose(null, { clip: { text }, note: withNote, analysis: true, text: extra });
	}

	// What the chat shows for a button's request: short, with his addition.
	requestText(what, extra) {
		const m = this.mods();
		const mods = MODIFIERS.filter(([k]) => m.includes(k)).map(([, n]) => /[A-Z]/.test(n.slice(1)) ? n : n[0].toLowerCase() + n.slice(1));
		const L = this.languages();
		const langs = [L.us && 'American English', L.gb && 'British English', L.fr && 'French'].filter(Boolean);
		if (langs.length) mods.push('in ' + (langs.length > 1 ? langs.slice(0, -1).join(', ') + ' or ' + langs[langs.length - 1] : langs[0]));
		return `Analyse ${what} for ${this.checkList()}` + (mods.length ? `, ${mods.join(', ')}` : '') + '.' + (extra ? '\n\n' + extra : '');
	}

	analysisPrompts() { return this.settings.quickPrompts.filter(q => q.analysis && kindOf(q) === 'correction' && q.text.trim()); }
	infoAnalysisPrompts() { return this.settings.quickPrompts.filter(q => q.analysis && kindOf(q) === 'information' && q.text.trim()); }

	// The built-in Spelling (dictionary) prompt in an analysis: the words the
	// dictionary does not know in that text, for Claude to correct or keep.
	dictionaryPrompt(text) {
		if (!this.settings.wordAnalysis || !this.ready || text == null) return null;
		const words = [...new Set(this.checker.scan(text, 0, []).map(([a, b]) => text.slice(a, b)))].slice(0, 80);
		if (!words.length) return null;
		return { name: 'Spelling (dictionary)', text: 'These words are not in the spelling dictionary: ' + words.join(', ') +
			'. Correct the ones that are misspelled; leave names, technical terms and intentional words.' };
	}

	checkList() {
		const names = [...(this.settings.wordAnalysis ? ['dictionary spelling'] : []),
			...[...this.analysisPrompts(), ...this.infoAnalysisPrompts()].map(q => (q.name.trim() || 'check').toLowerCase())];
		return names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0];
	}

	// A chat about the open note, unless told otherwise.
	newChat(opts = {}) {
		if (!opts.target) {
			const t = this.target();
			Object.assign(opts, t ? { target: 'note', path: t.file.path, name: t.file.basename } : { target: 'none' });
		}
		const chat = {
			id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
			title: opts.title || 'New chat', created: Date.now(), updated: Date.now(),
			target: opts.target, path: opts.path || '', name: opts.name || '', clipboard: opts.clipboard || '',
			messages: [],
		};
		if (opts.selection) chat.selection = opts.selection;
		chat.contextName = contextName(chat);
		this.settings.chats.unshift(chat);
		this.settings.chats = this.settings.chats.slice(0, MAX_CHATS);
		this.openChatId = chat.id;
		this.panelSub = 'chats';
		// The new chat is shown: Claude tab, Chat part.
		for (const leaf of this.app.workspace.getLeavesOfType(PANEL))
			if (leaf.view instanceof CorrectionPanel) { leaf.view.tab = 'claude'; leaf.view.claudePart = 'chat'; }
		this.saveChats();
		this.refreshPanels();
		return chat;
	}

	deleteChat(id) {
		this.settings.chats = this.settings.chats.filter(c => c.id !== id);
		if (this.openChatId === id) this.openChatId = null;
		this.saveChats();
	}

	saveChats() { this.saveData(this.settings); }

	// Corrections are kept in data.json beside the chats, so the orange
	// underlines, the Corrections list and Claude's word suggestions are still
	// there after a restart. Positions are not trusted across a restart: each
	// finding is found again by its text, as on every redraw.
	saveCorrections() {
		clearTimeout(this.correctionTimer);
		this.correctionWrite = () => {
			this.correctionWrite = null;
			const plain = i => ({ dismissed: i.dismissed || undefined, text: i.text, before: i.before, replacement: i.replacement, category: i.category,
				explanation: i.explanation, hint: i.hint, accepted: i.accepted });
			const notes = {};
			for (const [path, list] of this.issues) if (list.length) notes[path] = list.map(plain);
			const plainInfo = i => ({ dismissed: i.dismissed || undefined, name: i.name, text: i.text, before: i.before, answer: i.answer, hint: i.hint });
			const info = {};
			for (const [path, list] of this.infos) if (list.length) info[path] = list.map(plainInfo);
			const words = {};
			for (const [key, e] of this.wordCache) if (!e.pending && !e.error && e.suggestion != null)
				words[key] = { suggestion: e.suggestion, reason: e.reason, same: e.same };
			this.settings.corrections = {
				notes, info, read: [...this.claudeDone],
				clipboard: this.clipboard ? { text: this.clipboard.text, issues: this.clipboard.issues.map(i => ({ ...plain(i), from: i.from, to: i.to })),
					info: (this.clipboard.info || []).map(i => ({ ...plainInfo(i), from: i.from, to: i.to })) } : null,
				words: Object.fromEntries(Object.entries(words).slice(-500)),
			};
			this.saveData(this.settings);
		};
		this.correctionTimer = setTimeout(this.correctionWrite, 500);
	}

	restoreCorrections() {
		const c = this.settings.corrections;
		if (!c || typeof c !== 'object') return;
		for (const [path, list] of Object.entries(c.notes || {})) if (Array.isArray(list)) this.issues.set(path, list.map(i => ({ ...i })));
		for (const path of c.read || []) this.claudeDone.add(path);
		if (c.clipboard && c.clipboard.text) this.clipboard = { text: c.clipboard.text, issues: (c.clipboard.issues || []).map(i => ({ ...i })), info: (c.clipboard.info || []).map(i => ({ ...i })) };
		for (const [path, list] of Object.entries(c.info || {})) if (Array.isArray(list)) this.infos.set(path, list.map(i => ({ ...i })));
		for (const [key, e] of Object.entries(c.words || {})) {
			if (e.same && /^looks intentional\.?$/i.test(String(e.reason || '').trim())) continue; // too vague: asked again
			this.wordCache.set(key, { ...e, pending: false });
		}
	}

	// A renamed note keeps its corrections; a deleted one loses them.
	movedNote(file, oldPath) {
		let changed = false;
		if (this.issues.has(oldPath)) { this.issues.set(file.path, this.issues.get(oldPath)); this.issues.delete(oldPath); this.issueDoc.delete(oldPath); changed = true; }
		if (this.claudeDone.delete(oldPath)) { this.claudeDone.add(file.path); changed = true; }
		if (this.infos.has(oldPath)) { this.infos.set(file.path, this.infos.get(oldPath)); this.infos.delete(oldPath); changed = true; }
		for (const c of this.settings.chats) if (c.path === oldPath) { c.path = file.path; c.name = file.basename; changed = true; }
		if (changed) this.saveCorrections();
	}

	deletedNote(file) {
		if (this.issues.delete(file.path) | this.claudeDone.delete(file.path) | this.infos.delete(file.path)) this.saveCorrections();
	}

	// The note's text now: from its editor if it is open, else from disk.
	async noteText(path) {
		for (const v of this.views) {
			const f = v.file();
			if (f && f.path === path) return v.view.state.doc.toString();
		}
		const f = this.app.vault.getAbstractFileByPath(path);
		return f instanceof obsidian.TFile ? this.app.vault.cachedRead(f) : null;
	}

	// One message in a chat. Each call is a fresh Claude Code run, so Claude gets
	// the text under discussion (the note as it is now; the clipboard as it was
	// when the chat began) and everything said so far. `prompt` is what Claude is
	// sent when it differs from what the chat shows.
	async sendChat(chat, text, prompt, attached) {
		const msg = { role: 'user', text, prompt: prompt || undefined, attached: attached && attached.length ? attached : undefined };
		chat.messages.push(msg);
		if (chat.title === 'New chat') chat.title = text.length > 40 ? text.slice(0, 40) + '…' : text;
		chat.updated = Date.now();
		this.saveChats();
		this.job = chat.target === 'clipboard' ? 'reading the clipboard' : chat.name ? `reading “${chat.name}”` : 'replying';
		this.jobStart = Date.now();
		this.chatBusy = chat.id;
		this.claudeError = null;
		this.refreshPanels();
		this.paintStatus();
		let ok = false;
		try {
			const l = await this.layers(chat, prompt || text, chat.messages.slice(0, -1));
			this.sentPrompts.set(msg, l); // for "See the prompt", until Obsidian restarts
			const note = l.note;
			const r = await this.claude.ask(l.system, l.full);
			const reply = String(r.reply || '').trim();
			const corrected = chat.target === 'clipboard' ? chat.clipboard : note;
			const issues = corrected != null ? this.cleanIssues(r.issues, corrected) : [];
			this.takeIssues(chat, issues);
			const infos = corrected != null ? this.cleanInfo(r.information, corrected) : [];
			this.takeInfo(chat, infos, corrected);
			chat.messages.push({
				role: 'assistant', text: reply || (issues.length || infos.length ? '' : 'Nothing to correct.'),
				issues: issues.map(i => ({ text: i.text, replacement: i.replacement, explanation: i.explanation, category: i.category })),
				info: infos.map(i => ({ name: i.name, text: i.text, answer: i.answer })),
			});
			ok = true;
		} catch (e) {
			if (e.message !== 'Cancelled') this.claudeError = e.message;
			chat.messages.push({ role: 'assistant', error: true, text: e.message === 'Cancelled' ? 'Cancelled.' : e.message });
		} finally {
			this.job = null;
			this.chatBusy = null;
			chat.updated = Date.now();
			this.saveChats();
			this.refreshPanels();
			this.paintStatus();
		}
		return ok;
	}

	// Claude's information about words, with the ones it got wrong (a "text"
	// that is not in the input) left out.
	cleanInfo(raw, text) {
		const out = [];
		for (const r of Array.isArray(raw) ? raw : []) {
			const i = { name: String(r.name || 'Information'), text: String(r.text || ''), before: String(r.before || ''), answer: String(r.answer || '').trim() };
			if (!i.text || !i.answer) continue;
			const at = locate(text, i, null);
			if (at < 0) continue;
			i.from = i.hint = at;
			i.to = at + i.text.length;
			out.push(i);
		}
		return out;
	}

	// Information joins what is listed for that text (the same kind about the
	// same word replaces the old), marks the word, and is ready in the menu.
	takeInfo(chat, infos, text) {
		if (!infos.length || text == null) return;
		const same = (a, b) => a.name === b.name && a.text === b.text;
		for (const i of infos) {
			const sentence = sentenceAround(text, i.from, i.to);
			this.noteInfo(i.text, sentence, i.name);
			const q = this.settings.quickPrompts.find(q => (q.name || '').trim() === i.name.trim());
			if (q) i.answer = defAnswer(q, i.answer);
			if (q) this.quickCache.set(this.quickKey(q, { text: i.text }, sentence), { answer: i.answer, pending: false });
		}
		if (chat.target === 'clipboard') {
			if (!this.clipboard || this.clipboard.text !== chat.clipboard) this.clipboard = { text: chat.clipboard, issues: [], info: [] };
			this.clipboard.info = (this.clipboard.info || []).filter(o => !infos.some(n => same(n, o))).concat(infos);
		} else if (chat.path) {
			this.infos.set(chat.path, (this.infos.get(chat.path) || []).filter(o => !infos.some(n => same(n, o))).concat(infos));
		}
		this.saveCorrections();
		this.recheck();
	}

	// Where each piece of information about a note is now, found by its text.
	infoIn(path, state) {
		const list = this.infos.get(path);
		if (!list || !list.length) return [];
		const doc = state.doc.toString(), kept = [];
		for (const i of list) {
			const at = locate(doc, i, i.hint);
			if (at < 0) continue;
			i.from = i.hint = at;
			i.to = at + i.text.length;
			kept.push(i);
		}
		if (kept.length !== list.length) { this.infos.set(path, kept); this.saveCorrections(); }
		return kept.sort((x, y) => x.from - y.from);
	}

	// One piece of information in a note's Analysis list; the same kind about
	// the same word replaces the old one.
	listInfo(path, item) {
		const old = (this.infos.get(path) || []).find(o => o.name === item.name && o.text === item.text);
		if (old && old.dismissed) item.dismissed = true;
		this.infos.set(path, (this.infos.get(path) || []).filter(o => o !== old).concat([item]));
		this.saveCorrections();
		this.refreshPanels();
	}

	// Dismissed information stays listed, greyed, and its mark leaves the note
	// (the answer stays in the right-click menu). Restoring brings the mark back.
	removeInfo(path, i) {
		if (path) this.infos.set(path, (this.infos.get(path) || []).filter(x => x !== i));
		else if (this.clipboard) this.clipboard.info = (this.clipboard.info || []).filter(x => x !== i);
		// and this session's record of it, or its box would stay in the note
		const sentences = this.infoIndex && this.infoIndex.get(i.text);
		if (sentences) {
			for (const [s, name] of [...sentences]) if (!name || name === i.name) sentences.delete(s);
			if (!sentences.size) this.infoIndex.delete(i.text);
		}
		this.saveCorrections();
		this.recheck();
		this.refreshPanels();
	}

	dismissInfo(path, i, dismissed = true) {
		i.dismissed = dismissed;
		this.recheck();
		this.saveCorrections();
		this.refreshPanels();
	}

	// Corrections from a reply join the ones already shown for that text; a new
	// one at the same place replaces the old.
	takeIssues(chat, issues) {
		if (chat.target === 'clipboard') {
			const same = this.clipboard && this.clipboard.text === chat.clipboard;
			const old = same ? this.clipboard.issues.filter(o => !issues.some(n => n.from < o.to && n.to > o.from)) : [];
			this.clipboard = { text: chat.clipboard, issues: old.concat(issues).sort((x, y) => x.from - y.from), info: same ? (this.clipboard.info || []) : [] };
			this.saveCorrections();
		} else if (chat.path) {
			this.issues.set(chat.path, this.mergeIssues(this.issues.get(chat.path) || [], issues));
			this.issueDoc.delete(chat.path);
			this.saveCorrections();
			this.recheck();
		}
	}

	async openPanel() {
		let leaf = this.app.workspace.getLeavesOfType(PANEL)[0];
		if (!leaf) {
			leaf = this.app.workspace.getRightLeaf(false);
			await leaf.setViewState({ type: PANEL, active: true });
		}
		this.app.workspace.revealLeaf(leaf);
	}

	refreshPanels() {
		for (const leaf of this.app.workspace.getLeavesOfType(PANEL))
			if (leaf.view instanceof CorrectionPanel) leaf.view.refreshSoon();
	}

	async testClaude() {
		new Notice('Asking Claude…');
		try {
			const t0 = performance.now();
			const r = await this.claude.ask(WORD_SYSTEM, wordPrompt('ballence', 'She lost control or ballence.'));
			new Notice(`Claude works (${((performance.now() - t0) / 1000).toFixed(1)} s): ballence → ${r.suggestion}`);
		} catch (e) {
			new Notice('Claude failed: ' + e.message, 10000);
		}
	}

	async toggle() {
		this.settings.enabled = !this.settings.enabled;
		await this.saveData(this.settings);
		this.paintStatus();
		this.recheck();
		this.refreshPanels();
	}

	// Claude's colour (v4.16.0). With "Use the theme's accent" on, it is the
	// accent: the panel takes var(--interactive-accent) live, so it follows a
	// theme that changes the accent per region (a dark sidebar); the marks are
	// partly SVG data URIs, which cannot read a variable, so they get the
	// accent resolved to a plain colour on the body.
	claudeMarkColor() {
		if (this.settings.claudeUseAccent === false) return this.settings.claudeColor;
		const probe = document.body.createDiv();
		probe.style.color = 'var(--interactive-accent)';
		const c = getComputedStyle(probe).color;
		probe.remove();
		return c || this.settings.claudeColor;
	}
	claudePanelColor() {
		return this.settings.claudeUseAccent === false ? this.settings.claudeColor : 'var(--interactive-accent)';
	}

	applyStyle() {
		const { color, style } = this.settings;
		const claude = this.claudeMarkColor();
		this.styleEl.textContent =
			`.instant-spellcheck-layer { pointer-events: none; }\n` +
			`.isp-reading-layer { position: absolute; top: 0; left: 0; width: 0; height: 0; z-index: 1; }\n` +
			`.instant-spellcheck-mark { position: absolute; box-sizing: content-box; padding-bottom: 4px; background: ${underlinePaint(style, color)}; }\n` +
			`.instant-spellcheck-mark.is-nosugg { background: ${underlinePaint(style, this.settings.noSuggestColor)}; }\n` +
			`.instant-spellcheck-mark.is-claude { background: ${underlinePaint(style, claude)}; }\n` +
			`.instant-spellcheck-mark.is-info { padding: 0 1px; margin-left: -1px; border-radius: 4px; pointer-events: none;
				background: color-mix(in srgb, ${claude} 13%, transparent);
				box-shadow: inset 0 0 0 1px color-mix(in srgb, ${claude} 45%, transparent); }\n` +
			`.instant-spellcheck-mark.is-info::after { content: ''; position: absolute; right: -0.42em; top: -0.42em; width: 0.72em; height: 0.72em;
				background: ${claude}; -webkit-mask: ${SPARKLE} center / contain no-repeat; mask: ${SPARKLE} center / contain no-repeat; }\n` +
			this.lookCss() +
			PANEL_CSS(color, this.claudePanelColor()) +
			`.instant-spellcheck-panel .isp-word.is-dictionary.is-nosugg { border-bottom-color: ${this.settings.noSuggestColor}; }\n` +
			`.instant-spellcheck-status { display: flex; align-items: center; gap: 5px; }\n` +
			`.instant-spellcheck-status .is-swatch { width: 18px; height: 5px; background-origin: border-box; background: ${underlinePaint(style, color)}; }\n` +
			`.instant-spellcheck-status .is-swatch.is-claude { background: ${underlinePaint(style, claude)}; }\n` +
			`.instant-spellcheck-status.is-claude-status .isp-spinner { width: 9px; height: 9px; border-width: 1.5px; }\n` +
			`.instant-spellcheck-status.is-off { color: var(--text-faint); }\n` +
			`.instant-spellcheck-status.is-off .is-swatch { opacity: .4; }\n` +
			`.instant-spellcheck-native { display: flex; align-items: center; gap: 4px; }\n` +
			`.instant-spellcheck-native .is-icon { display: flex; }\n` +
			`.instant-spellcheck-native .is-icon svg { width: 13px; height: 13px; }\n` +
			`.instant-spellcheck-native.is-off { color: var(--text-faint); }`;
	}

	// Each prompt's own look: a correction's line colour and style, and an
	// information prompt's colour and raised symbol. Unset means the defaults.
	lookCss() {
		const base = this.claudeMarkColor(), style = this.settings.style;
		const rules = [];
		const line = (cls, look) => rules.push(`.instant-spellcheck-mark.is-claude.${cls} { background: ${underlinePaint(look.style || style, look.color || base)}; }`);
		line(lookClass(BUILTIN_ID), this.settings.builtinLook || {});
		for (const q of this.settings.quickPrompts) {
			const cls = lookClass(q.id), c = q.color || base;
			if (kindOf(q) === 'correction') { line(cls, q); continue; }
			rules.push(`.instant-spellcheck-mark.is-info.${cls} { background: color-mix(in srgb, ${c} 13%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, ${c} 45%, transparent); }`);
			const sym = q.symbol === 'custom' ? (q.symbolText || '').trim().slice(0, 3) : (q.symbol || 'sparkle');
			if (!sym || sym === 'sparkle') rules.push(`.instant-spellcheck-mark.is-info.${cls}::after { background: ${c}; }`);
			else rules.push(`.instant-spellcheck-mark.is-info.${cls}::after { content: ${JSON.stringify(sym)}; background: none; -webkit-mask: none; mask: none; ` +
				`width: auto; height: auto; top: -0.55em; right: -0.45em; font-size: 0.7em; font-weight: 700; line-height: 1; color: ${c}; }`);
		}
		return rules.join('\n') + '\n';
	}

	paintNativeStatus() {
		const el = this.nativeStatus;
		const on = !!this.app.vault.getConfig('spellcheck');
		el.empty();
		obsidian.setIcon(el.createSpan({ cls: 'is-icon' }), 'spell-check');
		el.createSpan({ text: on ? 'Spellcheck on' : 'Spellcheck off' });
		el.toggleClass('is-off', !on);
		el.setAttr('aria-label', on ? 'Click to turn spellcheck off' : 'Click to turn spellcheck on');
	}

	// The word count's test, read off the asar: the active file view holds a
	// markdown file, or is a text view showing plain text.
	showStatusForNote() {
		const view = this.app.workspace.getActiveFileView();
		const note = !!(view && view.file && (view.file.extension === 'md' || view.isPlaintext));
		for (const el of [this.nativeStatus, this.status, this.claudeStatus]) el?.toggle(note);
	}

	paintStatus() {
		const on = this.settings.enabled;
		this.status.empty();
		this.status.createSpan({ cls: 'is-swatch' });
		this.status.createSpan({ text: on ? (this.ready ? 'Instant spellcheck on' : 'Instant spellcheck loading…') : 'Instant spellcheck off' });
		this.status.toggleClass('is-off', !on);
		let tip = on ? 'Click to turn instant spellcheck off' : 'Click to turn instant spellcheck on';
		if (this.ready) tip += `\nDictionaries: ${this.loaded.join(', ') || 'none'}` + (this.problems.length ? `\n${this.problems.join('\n')}` : '');
		this.status.setAttr('aria-label', tip);
		this.paintClaudeStatus();
	}

	paintClaudeStatus() {
		const el = this.claudeStatus;
		if (!el) return;
		const on = this.settings.claudeEnabled;
		el.empty();
		if (this.job || this.looking || this.scanning) el.createSpan({ cls: 'isp-spinner' });
		else el.createSpan({ cls: 'is-swatch is-claude' });
		el.createSpan({ text: on ? 'Claude on' : 'Claude off' });
		el.toggleClass('is-off', !on);
		el.setAttr('aria-label', (on ? 'Click to turn Claude off' : 'Click to turn Claude on') +
			'\nOff hides Claude\'s orange underlines and the labels under blue words, and stops Claude looking at blue words by itself. The panel still works when you use it.' +
			(this.job ? `\nClaude is ${this.job}…` : this.looking ? '\nClaude is looking at the blue words…' : ''));
	}

	async toggleClaude() {
		this.settings.claudeEnabled = !this.settings.claudeEnabled;
		await this.saveData(this.settings);
		if (!this.settings.claudeEnabled) this.chips.hideAll();
		this.paintClaudeStatus();
		this.recheck(); // redraws without the orange, or with it, and starts a look ahead
		this.refreshPanels();
	}
}

class SettingsTab extends PluginSettingTab {
	constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }
	display() {
		const p = this.plugin, el = this.containerEl;
		el.empty();
		new Setting(el).setName('Underline words as they appear')
			.setDesc('Instant spellcheck, separate from Obsidian\'s own spellcheck.')
			.addToggle(t => t.setValue(p.settings.enabled).onChange(async () => { await p.toggle(); }));
		new Setting(el).setName('Underline colour')
			.setDesc('Pick one Chrome does not use, so the two are never confused.')
			.addColorPicker(c => c.setValue(p.settings.color).onChange(async v => {
				p.settings.color = v; await p.saveData(p.settings); p.applyStyle();
			}));
		new Setting(el).setName('Colour for words with no suggestion')
			.setDesc('An unknown word the dictionary has no correction for is underlined in this colour instead.')
			.addColorPicker(c => c.setValue(p.settings.noSuggestColor).onChange(async v => {
				p.settings.noSuggestColor = v; await p.saveData(p.settings); p.applyStyle();
			}));
		new Setting(el).setName('Underline style')
			.addDropdown(d => d.addOptions({ wavy: 'Wavy', dotted: 'Dotted', dashed: 'Dashed', solid: 'Solid' })
				.setValue(p.settings.style).onChange(async v => {
					p.settings.style = v; await p.saveData(p.settings); p.applyStyle(); p.paintStatus();
				}));
		new Setting(el).setName('Claude').setHeading();
		new Setting(el).setName('Claude\'s suggestions for blue words')
			.setDesc('Ahead of time: a moment after you stop typing, Claude looks at the blue words on screen in one go, so a click shows its suggestion at once. This uses more of your subscription. When I click: Claude is asked when you click a word. Only when I ask: the label under a word offers "Ask Claude".')
			.addDropdown(d => d.addOptions({ ahead: 'Ahead of time', click: 'When I click one', manual: 'Only when I ask' })
				.setValue(p.settings.claudeWords).onChange(async v => { p.settings.claudeWords = v; await p.saveData(p.settings); if (v === 'ahead') p.recheck(); }));
		new Setting(el).setName('Only words the dictionary cannot correct')
			.setDesc('Claude is asked on its own (ahead of time or on a click) only about the blue words the dictionary has no suggestion for, underlined in their own colour. The others can still be asked about from the right-click menu. Saves your subscription.')
			.addToggle(t => t.setValue(p.settings.claudeOnlyUnsuggested !== false).onChange(async v => {
				p.settings.claudeOnlyUnsuggested = v; await p.saveData(p.settings); p.recheck(); p.refreshPanels();
			}));
		new Setting(el).setName('Claude only in the right-click menu')
			.setDesc('No label pops up when you click a blue word or select text. Claude\'s suggestions, "Ask Claude" and "Ask Claude about the selection" are in the right-click menu instead. Answers you ask for from the menu still show under the word.')
			.addToggle(t => t.setValue(!!p.settings.claudeMenuOnly).onChange(async v => {
				p.settings.claudeMenuOnly = v; await p.saveData(p.settings); if (v) p.chips.hideAll();
			}));
		new Setting(el).setName('Copying an answer dismisses it')
			.setDesc('When you press Copy on an answer under a word (a definition, for example), the same information about that word is dismissed: its box leaves the note and its row in Analysis turns grey, ready to restore. Off, Copy only copies and closes the card.')
			.addToggle(t => t.setValue(p.settings.copyDismisses !== false).onChange(async v => {
				p.settings.copyDismisses = v; await p.saveData(p.settings);
			}));
		new Setting(el).setName('Definitions on one line')
			.setDesc('Claude writes a definition with no line breaks: the word, its forms and its meaning on one line. Any line break that still comes back is joined with a dot.')
			.addToggle(t => t.setValue(p.settings.defineOneLine !== false).onChange(async v => {
				p.settings.defineOneLine = v; ONE_LINE.on = v; await p.saveData(p.settings);
			}));
		new Setting(el).setName('"Ask Claude" for selected text')
			.setDesc('When you select some words, "Ask Claude about the selection" is in the right-click menu, and a small "Ask Claude" button appears under them unless Claude is kept to the right-click menu. It starts a chat about the note with the selection attached, ready for your question.')
			.addToggle(t => t.setValue(p.settings.selectionAsk !== false).onChange(async v => {
				p.settings.selectionAsk = v; await p.saveData(p.settings); if (!v) p.chips.hideAll();
			}));
		new Setting(el).setName('Model')
			.setDesc('Haiku is the lightest and fastest, and uses the least of your subscription.')
			.addDropdown(d => d.addOptions({ haiku: 'Haiku', sonnet: 'Sonnet', opus: 'Opus' })
				.setValue(p.settings.claudeModel).onChange(async v => { p.settings.claudeModel = v; await p.saveData(p.settings); }));
		new Setting(el).setName('Show Claude\'s marks in reading mode')
			.setDesc('Corrections and information are underlined and boxed in reading mode as well as in editing mode.')
			.addToggle(t => t.setValue(p.settings.readingMarks !== false).onChange(async v => { p.settings.readingMarks = v; await p.saveData(p.settings); p.paintReading(); }));
		new Setting(el).setName('Let Claude think before answering')
			.setDesc('Claude reasons silently before it replies. It can catch subtler mistakes, but makes every answer several times slower (a proofread went from 8 s to 36 s).')
			.addToggle(t => t.setValue(!!p.settings.claudeThinking).onChange(async v => { p.settings.claudeThinking = v; await p.saveData(p.settings); }));
		new Setting(el).setName('Give Claude the whole note')
			.setDesc('When Claude is asked about one word or passage (a blue or purple word, a quick prompt), it reads the note around it too, up to 20,000 characters, for better answers. Off sends only the sentence, which is faster on long notes.')
			.addToggle(t => t.setValue(p.settings.claudeWholeNote !== false).onChange(async v => { p.settings.claudeWholeNote = v; await p.saveData(p.settings); }));
		new Setting(el).setName('Use the theme\'s accent for Claude')
			.setDesc('Claude\'s underlines, labels and panel controls take the theme\'s accent colour, and follow it when it changes. Off uses the colour below.')
			.addToggle(t => t.setValue(p.settings.claudeUseAccent !== false).onChange(async v => {
				p.settings.claudeUseAccent = v; await p.saveData(p.settings); p.applyStyle(); this.display();
			}));
		new Setting(el).setName('Claude\'s underline colour')
			.setDesc(p.settings.claudeUseAccent !== false ? 'Not used while the theme\'s accent is on.' : '')
			.addColorPicker(c => c.setValue(p.settings.claudeColor).setDisabled(p.settings.claudeUseAccent !== false).onChange(async v => {
				p.settings.claudeColor = v; await p.saveData(p.settings); p.applyStyle();
			}));
		new Setting(el).setName('Claude Code')
			.setDesc('Leave empty to find it automatically. Found: ' + p.claude.exe())
			.addText(t => t.setPlaceholder('path to claude.exe').setValue(p.settings.claudePath)
				.onChange(async v => { p.settings.claudePath = v.trim(); await p.saveData(p.settings); }))
			.addButton(b => b.setButtonText('Test').onClick(() => p.testClaude()));
		const info = p.ready
			? `Loaded: ${p.loaded.join(', ') || 'nothing'} in ${p.loadMs} ms; ${p.checker.personal.size ? 'your personal dictionary from Chrome' : 'no personal dictionary found'}.` + (p.problems.length ? ' ' + p.problems.join(' ') : '')
			: 'Loading dictionaries…';
		el.createEl('p', { text: info, cls: 'setting-item-description' });
	}
}

module.exports = InstantSpellcheck;
module.exports.HunspellDict = HunspellDict;
module.exports.Checker = Checker;
module.exports.readBdic = readBdic;
module.exports.parseAff = parseAff;
module.exports.parseDic = parseDic;
module.exports.locate = locate;
module.exports.parseReply = parseReply;
module.exports.applyAll = applyAll;
module.exports.chatSystem = chatSystem;
module.exports.analysisRequest = analysisRequest;
