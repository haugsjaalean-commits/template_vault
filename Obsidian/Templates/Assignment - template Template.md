---
is a:
  - "[[Assignment - template]]"
characteristics:
class views:
component fields:
type of:
views:
created: <% tp.date.now("YYYY-MM-DD HH:mm") %>
ext links:
related:
note rating:
rating:
evolution: Charmander
garden:
life stage: current
done: false
urgency:
what to do:
checkpoint: seen
dead: false
category:
subject:
active priority:
difficulty:
payoff:
activity:
goal type: "[[Project - template]]"
working towards:
percentage grade:
---

<%*
/*
 * OOF Class Manager: unique file name — a new note is named after the moment it was made.
 *
 * Only when it has no name of its own yet: a note created by following a
 * link arrives carrying that link's name, and renaming it would rewrite
 * the link that made it.
 *
 * Written by the plugin from its *Unique file name* setting. Edits here
 * are overwritten the next time that setting changes.
 */
const stamp = tp.date.now("YYYY-MM-DD dddd — HH.mm.ss");
if (tp.file.title.startsWith("Untitled")) {
	let name = stamp, n = 2;
	while (app.vault.getAbstractFileByPath(
			tp.file.path(true).replace(/[^/]*$/, name + ".md"))) {
		name = stamp + " " + n++;
	}
	await tp.file.rename(name);
}
-%>
