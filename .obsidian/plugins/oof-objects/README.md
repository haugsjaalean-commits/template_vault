# OOF Class Manager

A panel over the **classes** of the vault — the notes that act as classes.
Edit a class's name, characteristics and parents in one place; press
**Update**, and the consequences are pushed out to the ordinary notes, the
templates and the characteristic notes.

This is the plugin described in `OOF 0.3`.

## The model

| | where | shape |
|---|---|---|
| **class** | `Obsidian/Notes/` | `#class`, `characteristics:`, `type of:` |
| **characteristic** | `Obsidian/Characteristics/` | named `∘ <name>`; `characteristic meaning:`, `property type:`, `possible values:`, and a [defaults table](#the-defaults-table) in the body |
| **template** | `Obsidian/Templates/` | `is a: [[Class]]` + one key per characteristic |
| **instance** | anywhere | `is a: [[Class]]` + the same keys, filled in |

Person declares `children`, `location`, `relation to me`. Artist inherits from
Person and adds `domain`. So Artist's template carries **all four**. Producing
that flattening by hand is the chore this plugin removes.

Two rules:

- **Nothing is implicit** — unless you ask for it. By default no parent is ever
  added on your behalf, and a class inherits exactly what its own note says, so
  the files are the whole truth. Setting a **root class** trades that for brevity:
  see below.
- Parents are **`type of`** links, not `is a`. `is a` is instantiation, so an
  *instance* uses it to name its class; `type of` is subclassing, so a *class*
  uses it to name its parent. The panel, the generated bases and the
  [base functions](#in-base-queries) all draw that same line.

### A root class

**Its own template writes `is a` empty.** The root has nothing to point at — a
note made from its template is a root note without saying so, which is the whole
setting — but the key is still written. An absent property and an empty one look
nothing alike in the properties view, and the empty one is there to fill in with
something narrower the moment the note becomes more than a note.

**It reaches the notes folder only.** A note that names no class is one of the
root's without saying so anywhere — but only inside `Obsidian/Notes`. An entry
note or a readme living at the root of the vault is not swept in.

An explicit `is a` is a statement you made, and is honoured wherever you made it
— **except in the three folders that describe the system**: the templates, the
characteristics and the generated bases. A note filed with the bases is about
the bases. A template names its class and is regenerated rather than patched.
Nothing in those folders is ever treated as an instance.


**Root class** (settings, empty by default) names a class every note belongs to
without saying so. Everything is a root note and a type of one; **no link is
written anywhere**, which is the point — the boilerplate disappears rather than
being generated.

It reaches everything at once: the panel, generated templates, the instance pass,
and `file.isA()`. There is one function deciding what sits above a note, so a
generated base cannot disagree with the card beside it.

Two consequences worth knowing before you switch it on:

- **A note that names no class becomes one of the root's**, and gains what the
  root carries. That is the feature, but it means ordinary notes are touched.
- **Frontmatter stops explaining itself.** A class note showing an empty
  `type of:` still inherits. That is the price of the brevity, and it is why this
  is off by default.

Characteristic notes and templates are never swept up — they describe the system
rather than belonging to it.

### Entries that say nothing new

`is a` and `type of` are tidied on Update when an entry adds nothing:

| | example | why it goes |
|---|---|---|
| blank | `type of: [[Artist]], ` | an empty list item |
| repeated | `is a: [[Artist]], [[Artist]]` | named twice |
| implied | `is a: [[Artist]], Person` | Artist is a `type of` Person, so Person is already reached |

The last is safe for the same reason as the root links: **what is removed is still
true afterwards.** `file.isA("Person")` keeps answering yes, through the entry
that stays.

Two classes that reach *each other* — a cycle — are both kept, because there is no
saying which of them is the redundant one. Two unrelated classes are both kept
too; that is a note being two things at once, not a mistake.

**A blank entry is reported on its own terms.** The closing sentence — *what is
left still says everything the list said* — was written for a dropped **class**,
where the point is that the entry left over still reaches it. Read underneath
*Removed: an empty entry* it says the surviving class is the redundant one, which
is the opposite of what is happening. An empty entry never said anything, so
there is nothing for the rest of the list to be saying instead; the line there is
*nothing else changes*, and the label names the empty entry outright.

**Existing links to the root are removed.** An `is a: "[[Obsidian Note]]"` written
before you set the root says exactly what the setting now says, so Update takes it
out — keeping any other entries in the same list. This is the only place a
property holding a value is rewritten rather than reported, and it is safe for a
narrow reason: the value being removed is the value the setting puts back.

**The root's own template writes no `is a`.** A note made from it is a root note
without saying so, so the line would be the very clutter the setting removes.
Every other template keeps its `is a` — that is what tells a new note which class
it belongs to.

**The root sits at the top of the panel**, above the alphabetical run rather than
inside it, badged *root* and outlined in the accent colour — it is what the list
hangs from, not one of the list.

### Two inheritances, not one

Both links carry characteristics, and they carry them to different places:

| | what it means | who ends up with the properties |
|---|---|---|
| `A is a B` | A **is** one of B's | **A itself** — A's frontmatter gains B's characteristics |
| `A type of B` | A is a kind of B | **instances of A** — they gain A's own *and* B's. A itself gains nothing |

A class card shows both, each under the row that causes it:

```
is a             Obsidian Note
  carries        related, note rating, rating, created   ← on this note
characteristics  test attribute
  inherited      —                                       ← for its instances
type of          —
```

A class note may legitimately have both links, and usually wants them: `is a`
gives the class note itself the properties every note has, and `type of` passes
them on to its instances. If one is set and the other is not, the card says so
underneath.

#### Or let `is a` hand them down too

**Instances inherit what their class carries** (settings, off by default) removes
the need for the second link. With it on, an instance also receives whatever its
class carries through its own `is a`, so a chain of `is a` passes characteristics
all the way down and `type of` becomes a statement of meaning rather than a
requirement.

Off is the stricter reading and the original one: `is a` gives properties to the
note that declares it and stops there. Switching it on changes what **every**
instance in the vault is expected to hold, so read the Update plan afterwards.

**The setting reaches `file.isA()` too.** With it on, that function follows the
`is a` chain as well, so a generated base contains exactly the notes the panel
says belong to the class. One hierarchy, one answer, wherever you ask.

`file.inheritsFrom()` is deliberately left strict — it asks "is this a *subclass*
of that?", which stays a different question however characteristics are handed
down.

### Changing what a note is

A note created from a template says so explicitly:

```yaml
is a: "[[Note]]"
```

To make it something else, delete that and put the class you want:

```yaml
is a: "[[Artist]]"
```

The next **Update** brings the note into line — adding the properties Artist
carries, and removing the ones it no longer has (empty ones only; anything
holding a value is reported as a conflict instead).

`Note` is an ordinary class like any other. If you want Artists to carry what
Notes carry, say so: give `Artist.md` a `type of: "[[Note]]"`.

### Or apply the class from the panel

Editing the frontmatter by hand is one way. The other is the **☑ apply** icon on
a class's row: it makes the note you currently have open an instance of that
class.

Because that writes into a note you were not necessarily thinking about, it asks
first — **yes or no, with the diff underneath**, produced by the same
`changePreview` the discrepancy view uses. So a yes is a yes to lines you have
read, not to a description of them:

```
      created: "2026-08-16 14:42"
      is a:
[-]     - "[[Artist]]"
[+]     - "[[Visual Artist]]"
      related:
[+]   medium:
[+]   visual domain:
[+]   art domain:
```

Above the diff it says what is being displaced (*It is currently an Artist. That
is replaced.*), what arrives, and what the old class leaves behind.

Three things it deliberately does **not** do:

- **It does not remove the old class's properties.** They stay, with their
  values, and the next Update decides — under the rules it already has, where an
  empty one goes and a populated one is a conflict you are asked about. One
  confirmation should not smuggle in another.
- **It does not overwrite a value.** A property the note already has keeps what
  is in it; only missing ones arrive, and they arrive empty.
- **It does not reorder the frontmatter.** Putting the keys in inheritance order
  would rewrite every line the note already had, and in a diff those moves look
  exactly like deletions — on a real note it turned a 3-line change into a
  15-line one. Order is Update's business.

It refuses, with a reason, when there is no note open, when the open note **is**
that class, and when the open note is a class at all — putting one class under
another is what `type of` is for, and writing `is a` between two classes is the
mistake the two-relations design exists to prevent.

## `#class`, and the four tags that close a pipeline

A class carries the tag `#class`. Update adds it to any class that lacks it,
keeping the tags you already had. The tag also counts as evidence on its own: a
note tagged `#class` is a class even if it declares nothing yet.

**Four more tags are optional, and each one closes a pipeline into the class.**
Put any of them on a class note *on top of* `#class`. With none of them, every
pipeline is open — which is every class that has not asked to be otherwise.

| tag | the class is | what it forbids |
|---|---|---|
| `#abstract` | neither made nor composed | `is a: "[[X]]"`, and a component field holding `X` |
| `#component` | composed, never made | `is a: "[[X]]"` |
| `#whole` | made, never composed | a component field holding `X` |
| `#Final` | the end of its branch | `type of: "[[X]]"` on another class |

`#abstract` is exactly `#component` and `#whole` together — it exists so you do
not have to write both. Any combination is legal and the union is what holds, so
two tags closing one pipeline is one sentence said twice, not a contradiction.

`#Final` is matched case-insensitively, like every tag here, so `#final` works
too.

### What each one costs the class

| | ordinary | `#component` / `#abstract` | `#whole` | `#Final` |
|---|---|---|---|---|
| template | generated | **none** — an existing one is trashed | generated | generated |
| *New X*, *Apply to the open note* | offered | refused, naming the tag | offered | offered |
| *New subclass of X…* | offered | offered | offered | refused, naming the tag |
| offered by a component field | yes | yes | **no** | yes |
| in the panel | | a badge per tag | a badge | a badge |

A class that cannot be instantiated has **no template**, and that is the
mechanism rather than a consequence: without a template there is nothing to make
a note from, so the class drops out of every `+ New` menu in the vault without
any of them knowing what a component is.

### How it decides

**You write the tag on the class note. That is the whole rule.**

Nothing infers any of them. A class is not made a component by being named in
some characteristic's `possible values`, by being used as a component field's
value, or by anything else the vault happens to contain — only by its own note
saying so. To close a pipeline, tag it; to open it again, untag it.

**And nothing is inherited.** A tag says what may be written about *that note*,
and a subclass answers for itself. That is what makes `#abstract` mean what it
means everywhere else: `Person` abstract and `Teacher` concrete is only sayable
if the tag stops at `Person`. `#Final` is the proof rather than the exception —
a tag whose whole job is to control subclassing is what tells you the other
three say nothing about it. (`#component` did travel down `type of` in v3.1.0,
under the previous rule that a class and a component are separate trees. That
rule is gone, so if you had a subtree tagged by Update, only the notes you want
blocked need to keep the tag.)

### What the tags do *not* change

**The base functions are untouched.** `file.isA()`, `file.hasA()` and
`file.inheritsFrom()` return exactly what they returned before. A tag is about
what may be *written* into another note's frontmatter, not about what may be
*read* — so an abstract `Person` still collects its subclasses' instances
through `file.isA("Person")`, which is the whole reason abstract classes are
worth having. Nothing in your bases changes on the day you tag a class.

The one place a base does change is a **new** generated one: a class nothing can
be `is a` — not it, and not anything below it — gets `file.hasA("X")` instead,
because the ordinary reading would open empty and stay empty with no error. It
is a fallback, not a second stream added alongside, and existing bases are never
rewritten by Update; *Class base → Through component fields* is the one-click
fix for one already on disk.

### When a line breaks one

Three discrepancies, one per pipeline, all insolvable and all naming both ways
out — change the line, or take the tag off:

- a note whose `is a` names a class nothing is made from;
- a component field holding a class nothing is built out of;
- a class whose `type of` names a `#Final` one.

Nothing is written in any of these cases. The plugin removes the routes it owns
— no template, no button, no suggestion — and reports the frontmatter you can
always type by hand.

A card above the classes lists the **base characteristics** — the properties the
system reasons with, as opposed to the ones that merely describe a subject:

```
is a             instantiation: this note is one of these
characteristics  what this class's instances carry
type of          subclassing: this class is a kind of that one
views            the bases this class's instances are looked at through
```

Every class below gets **one editable row per entry**.

**The list belongs to the plugin, not to you.** The card is read-only: no ×, no
+. Adding a base characteristic is an edit to `BASE_CHARACTERISTICS` in
`main.js`, and a stored settings file naming anything else is overwritten on
every load. That is deliberate — a base characteristic is a property the engine
reasons *with*, so it is only ever added alongside the code that reasons with it.

The four are named by settings of their own — `isAProperty`,
`characteristicsProperty`, `inheritsProperty` and `viewsProperty` — so you can
rename them, and each chip's tooltip says what its property is for.

**Their values are three different kinds of thing**, and the row you edit knows
which:

| property | its values are | shown as |
|---|---|---|
| `characteristics` | characteristic names, linked `[[∘ domain]]` | `domain` |
| `is a`, `type of` | class names | the class |
| `views` | a base, and past a `#` one view inside it | the view's name |

A `views` row therefore opens the base a chip names, and keeps the entry exactly
as written — `[[Improvement Base.base#dynamic project]]` — rather than reducing it
to a note name.

**Its `+` is picked from, not typed into.** A class name is short, known and
spellable, so the inline box with its Tab-completion is right for one; a base
view is long, exact and something you are *choosing*, so the `+` opens a fuzzy
list of every base in the vault and every view inside it. That is the same
prompt [Dynamic Viewer](../dynamic-viewer/README.md) gives for the same list —
deliberately, since it is the same question.

The view names come from reading each `.base`, cached in the background because a
base's body is only readable asynchronously and this panel is not.

**A base characteristic appears only where it carries a value.** A template
therefore gets `is a: "[[Class]]"` and nothing else from this list — a new note
is not a class, so the others would be blank, and blank base characteristics are
not written.

In practice they are added in exactly two situations:

1. **a new class** — usually a `type of`
2. **a new note** — usually an `is a`

A note that is **not** tagged `#class` has its blank base characteristics removed
on Update. A class keeps its full set, blank or not: that is what being a class
looks like.

**Update enforces this on classes.** Any class whose note is missing one of
these properties is brought into line — the key is added, empty. Nothing is
invented: a class with no parent still gets `type of:` with nothing after
it. The plan labels those entries *(missing)* to distinguish them from values
you changed.

**Dropping one cleans up after itself.** Take a base characteristic out of
`BASE_CHARACTERISTICS` — or open a vault whose settings file still names one the
code has dropped — and the next Update removes that now-orphaned property from
every class that still carries it, empty ones only. One holding a value is
reported as a conflict and left alone, the same rule as everywhere else. Those
entries are labelled *(retired)*.

## What nothing uses

With **Trash what nothing uses** on (the default), Update offers to clear out
three things: characteristic notes nothing refers to, and the template and base of
a class that no longer exists.

### A template whose name does not match its class

A class's template is found **by its name** — `<Class> Template.md` — and that is
the only link between the two. A template filed under any other name is invisible:
nothing finds it, a second one is generated beside it, and the two drift apart.

So a template that says `is a: "[[Art]]"` and is not called `Art Template.md` is a
discrepancy, and Update renames it. Through Obsidian's own rename, so links to it
are rewritten.

Two things it will not do:

- **A template that claims no class is left alone.** One with no `is a` is either
  yours or the root's, whose template writes none by design — and neither can be
  placed by guessing.
- **When the correct name is already taken**, nothing is renamed. Two templates
  claiming one class is reported instead, naming both: a class has exactly one
  template, so one of the two is not it, and choosing which is not the plugin's
  call.

### Renaming a characteristic

Rename `∘ domain.md` to `∘ field.md` and Obsidian rewrites the links. What it
cannot do is rename the **property**: every note still says `domain:` with its
value, under a name nothing declares any more.

So the rename is noticed as it happens and carried through on the next Update —
`domain:` becomes `field:` on every note and template that has it, value and all.

Nothing else can see this. Only the file system knows what `field` used to be
called, and by Update time the old note is gone, so the rename is written into
the plugin's settings the moment it happens and kept until no note carries the
old key. Renaming twice before an Update follows the chain rather than trying
each hop.

A note that has **both** keys with values is reported instead: which one is real
is yours to say.

Renaming what is written *under* a key is a separate thing, one level down —
see [Renaming a value](#renaming-a-value).

#### A rename it never saw

That only works for a rename the plugin is running to witness. One made while it
was off leaves a key on your notes that nothing declares — and the plugin cannot
know what it became.

So it asks. A key carried by **two or more** notes with nothing declaring it is
reported as **one** discrepancy — `"lifespan" — on 69 notes, declared by nothing`
— with a button that lets you say what it turned into. Answering records the same
kind of rename, and Update carries every note across.

Where the values give it away, the answer is suggested: `lifespan` holding
`current` and `legacy` against a `life stage` that allows `current, dated,
legacy` is a match, and against a `maturity` that allows four other things is
not. No overlap, no suggestion — you are the one who knows.

**One note carrying such a key is an anomaly, not a rename**, and stays reported
as itself, naming the note and the class. Two or more is a shape.

While the question is open, the **empty** copies are left alone. They would
otherwise be swept away as unaccounted-for, destroying most of the evidence
before you had answered — thirty of the sixty-nine, in the case above.

### The prefix is a characteristic's

`∘` starts the name of a characteristic and nothing else. A class is never
created carrying it — not from the panel, not by renaming — and a characteristic
named where a class belongs, `type of: "[[∘ shelf]]"`, is **reported** rather
than taken at face value.

It used to be taken at face value: a `∘ shelf` card appeared in the panel and
Update offered to generate `∘ shelf Template.md` and `∘ shelf Base.base` beside
it. The characteristic it names is also protected from trash collection while
the conflict stands — being told to fix a mistake and having the thing it refers
to deleted is the worst of both.

### Orphaned templates and bases

Renaming a class moves all three of its files, so these only appear when a class
note is **deleted by hand** — and then they sit there for ever.

**A filename is not evidence.** `Characteristic Template.md` and `Base Base.base`
match the naming exactly and are nothing to do with any class. So a file is only
taken when it also *looks generated*:

| | must also |
|---|---|
| `<Class> Template.md` | carry `is a: "[[<Class>]]"` |
| `<Class> Base.base` | filter on `file.isA("<Class>")` |

Your own files do neither, and are left alone.

### Unused characteristics

A characteristic note is cleared out once nothing refers to it any more.

"Unused" is deliberately strict. A characteristic stays if **any** of these hold:

- it is a base characteristic, or one being retired
- any class lists it — including an edit in the panel you have not applied yet
- any note still carries it as a property **with a value**; the class may have
  dropped it while the data is still there
- anything links to it from outside the characteristics folder

Only when all four are false is it offered. A characteristic that is unused but
still linked is **reported instead of removed**, naming the notes that link to
it, so you can decide.

### It is trashed, not deleted

These are the only whole files this plugin removes, so they go through
Obsidian's own `trashFile` — landing wherever your **Deleted files** setting
puts them, and recoverable. They are marked in red in the Update plan, and the
plan counts them separately above the list.

## All notes carry the base characteristics

By default a note that is not a class carries a base characteristic **only when
it has something to say with it** — an instance has `is a`, and a blank `type of`
or `characteristics` is cleared out on Update.

**Settings → All notes carry the base characteristics** inverts that: every note
gets every one of them, empty or not, and nothing is cleared. Generated templates
write them too, so a new note is born in step rather than being corrected the
moment it exists.

"Base characteristic" means the logic properties — `is a`, `characteristics`,
`type of`, `views`, `class views` and `component fields` — plus any
characteristic note flagged `is base characteristic: true`.

`is a` still leads. It and the others are one band and one heading, but within it
the alphabet would put `characteristics` first, and the line saying what the note
*is* should be the one you read first.

Turning it back off is safe and symmetric: the empty ones are cleared out again
on the next Update, and any that hold a value are left alone — the same rule as
everywhere else.

## Property order

Properties are always laid out **by property type first, then alphabetically**,
whatever order they were added in the panel. `property type` comes from each
characteristic note; anything with no type known sorts last.

> **If a property looks out of place, check its characteristic note.** A blank
> `property type` means "unknown", and unknown sorts after everything else — so
> the property lands at the bottom rather than with its own kind. Update now
> fills in `property type: list` for the base characteristics, and says so in
> the plan, but an ordinary characteristic's type is yours to set.

### Or group by the class it came from

**Settings → Properties → Property order** switches the layout to *Grouped by the
class it came from*. Each class's characteristics then sit together, the nearest
class first, and inside each group the old type-then-name rule still decides.

A `Visual Artist` template, both ways:

```yaml
# by property type              # grouped by class
birth day:                      is a:
death day:                      art domain:      ─┐
art domain:                     medium:           │ Visual Artist
children:                       visual domain:   ─┘
is a:                           birth day:       ─┐
medium:                         death day:        │
relation to me:                 children:         │ Person
visual domain:                  relation to me:   │
location:                       location:        ─┘
```

Two things fall out of grouping that are worth knowing:

- **`is a` and `type of` lead the note.** They are base characteristics — no
  class declares them — so they get a group of their own at the top. In flat
  order they are sorted like anything else, and `is a` lands wherever the
  alphabet puts it among the other lists, which on a real note is usually the
  middle.
- **A characteristic two classes both declare is credited to the nearer one**,
  which is the class you would name if asked where it came from.

Anything managed that no class in the chain declares trails at the end.

**Changing this setting rewrites the property order of every note**, since order
is part of being in step. The next Update plan shows it as an ordinary reorder,
file by file, before anything is written.

#### The headings you see are drawn, not written

With grouping on, the properties panel gains a heading over each group:

```
is a                    ← base characteristics, no heading
── PERSON ──
birth day
death day
children
── CLASSLESS ATTRIBUTES ──
garden
lifespan
```

**None of that is in the file.** Frontmatter keeps no comments and no blank
lines — Obsidian re-emits the block from a parsed object every time a property
is touched, so a heading written there would have to be a real property, and
would then be a real property for ever: in the panel, in every base, in the
count. Drawing it over the panel costs the file nothing and cannot decay.

The sections run **general to specific**, top to bottom:

```
Native attributes            fields the model stays out of
Base characteristics         what the note is
Classless attributes         nothing accounts for this
Obsidian Note characteristics   ← the root, the most general class
Person characteristics
Artist characteristics
Visual Artist characteristics   ← the class the note actually claims
```

Reading down the panel is reading down the hierarchy: what every note has, then
what every Person has, then what only a Visual Artist has. The **root comes
before every other class**, whatever its distance — it is reachable from
anywhere, so measuring by distance put it in the middle, and it is placed
instead.

Every row sits under a heading. Three of them do not name a class:

| heading | what is under it |
|---|---|
| **&lt;Class&gt; characteristics** | what that class hands down — `Person characteristics`, `Obsidian Note characteristics` |
| **Base characteristics** | `is a`, `type of`, `characteristics`, `views` — and anything a characteristic note flags with `is base characteristic: true` |
| **Native attributes** | one of Obsidian’s own, a property on your **Native attributes** list, or one of the keys the plugin writes itself |
| **Classless attributes** | everything else: no class in the chain, and no root, accounts for it |

The last two are deliberately not synonyms, **and since 2026-09-21 the
difference is a list rather than an accident**. It used to be decided by whether
a characteristic note existed: with one, a property no class handed down was
*Not from a class*; with none, it fell through to *Native attributes*. So
"native" meant two unrelated things at once — the short list you curate, and
whatever the model happened to have nothing to say about.

Native is the list and only the list now. Everything the classes do not account
for is **classless**, whether or not a characteristic note exists for it: that is
one question asked once — *which class should own this?* — rather than two
questions told apart by a file existing.

**Edit the list on the card in the class panel**, under *Base characteristics*.
It is two rows, and the split is the point:

- **Obsidian's** — `tags`, `aliases`, `cssclasses`, `cssclass`, `publish`,
  `permalink`. Native whatever your list says, so there is no × on them and
  nothing to decide. They are facts about Obsidian, not decisions of yours.
- **yours** — chips with an × each, a `+` that suggests the keys nothing
  declares, and a click on a chip to say how many notes carry it.

Before 2026-09-21 Obsidian's six were simply the first six entries of the
shipped list, which made a fact look like six decisions, each one an × away from
being undone by accident. Writing one of them into your list now has no effect:
it is taken back out, whether it arrives through the card, through the settings
box, or out of a settings file saved before today.

The same list is still in Settings → Native attributes as a comma-separated
line, which is the faster way to paste one in or read the whole of it at once.

Two things are native without being on the list, because they have their answer
already rather than a question: **a class's `symbol`**, and **the five keys a
characteristic note is made of** — `characteristic meaning`, `property type`,
`is base characteristic`, `accepts none`, `possible values` — which are native
*on a characteristic note* and classless anywhere else.

One thing is left undecorated: **a note the model says nothing about**. One
heading over the whole of a journal entry is not information, so when every row
would carry the same heading and that heading does not name a class, none is
drawn. A class group is exempt — a note headed *Person characteristics* top to
bottom is being told where it came from.

**Class notes are decorated too.** A class says what its instances carry through
`characteristics` and `type of`, and normally leaves its own `is a` empty — but
the class note is still a note with properties of its own.

**The root class counts.** When a root is set, every note is one implicitly and
writes no link saying so, so the headings ask `rootAbove()` as well as reading
`is a`. Without that a root class could never be named, and its characteristics
would be reported as belonging to nothing.

So *Not from a class* means what it says: no class, no ancestor and no root
accounts for that property. On a class note it usually means either the class
note should say what **it** is an instance of, or that the class those
properties come from should be your root.

The headings are restored whenever Obsidian rebuilds the panel, which it does
each time you edit a property.

#### Folding a group away

Click a heading — anywhere on it, not just the chevron — and its properties fold
away, with a count of what is hidden:

```
is a
▾ PERSON
  birth day
  death day
  children
▸ OBSIDIAN NOTE   6
```

All of them fold like any other group.

#### What a section does when a note opens

Four switches, one per kind of heading — **Settings → Unfurl the base
characteristics / the class sections / the native attributes / the classless
attributes when a note opens**, all on by default, and all four also on a
heading's own **right-click menu**, which is where they are judged by looking.

Folding one section by hand has always been possible, so the switch that earns
its keep is the one for the **class sections**: there is a section per class and
a new one the day you write a class, so *fold the class sections* is a sentence
no amount of clicking a twisty can say.

A section you fold by hand still outranks its kind, and stays folded everywhere
until you unfold it. **Answering for a kind clears those**, deliberately:
without that the switch would do nothing to the sections you have actually
touched, which are the only ones through which you would notice it was there.
A section brought back into line with its kind stops being remembered at all, so
it follows the kind the next time the kind moves.

**Settings → Name class sections after their characteristics** switches the class
headings between *Person characteristics* and plain *Person*. It changes the
wording only: a folded section is remembered by the class name either way, so
switching it never unfolds anything.

**Folding is by class, not by note.** A group is folded because that whole class
is boilerplate you would rather not look at — the root's housekeeping properties,
usually — and wanting that on one note means wanting it on all of them. So it
applies everywhere at once, in every open pane, and is remembered across
restarts.

It is a view and nothing else: the file is untouched, and a folded property is
still there, still written, still in every base.

```yaml
born:              # date
characteristics:   # list
children:          # list
domain:            # list
is a: "[[Artist]]" # list
rating:            # number
```

This is **checked on Update**, not only applied when something else changes: a
note whose keys are out of order is planned with the label *order*, and the plan
says what the new layout will be. Templates, class notes and instances all
follow the same rule.

Your own fields — a Templater `created:` line, `cover image`, `tags` — are never
shuffled. They keep their relative order and stay in front of the managed block.

## The panel

Classes are listed **alphabetically**, all of them together, in one run from A to
Z. Switch *Order in the panel* to **By descent** to group them by generation
instead — everything a class descends from above it, alphabetically within each
generation, so `Person` and `Zebra` come first, then `Artist`, then `Aardvark`.

The **looking glass** on the title row opens a **Find a class…** box, which
filters the list as you type, case-insensitively. The **×** at its end clears it
and leaves you typing; pressing the looking glass again closes the box and drops
the filter with it, so a bar you cannot see never goes on narrowing the list.
Escape does the same as a second press. The base-characteristics card steps out
of the way while you are searching.

The box is not there until you ask for it — the same way Bases opens its own
search — because a field that is empty most of the time still spends a row of a
narrow sidebar.

### It follows the note you are reading

The panel highlights the class the active note is about, scrolls to it, and
outlines its card. **There are five ways a file can be about a class**, and the
chip on the card says which one:

| the open file | chip | highlights |
|---|---|---|
| the class note itself | *active* | that class |
| its generated `<Class> Template.md` | *template* | that class |
| its generated `<Class> Base.base` | *base* | that class |
| a characteristic note | *declares* | every class that **declares** it |
| anything else | *active note* + *is a* | whatever its `is a` names |

Only the chip is filled: `is a` is a property name and looks like one, while
*active note* is prose and is merely coloured. That prose half is kept for the
instance alone, where the chip is about the link and something still has to say
which note is meant; the other four sit close enough to what they are talking
about that the chip is the whole sentence.

The template and the base are matched **by path** — against the path the plugin
would generate — rather than by reading the file. A template does carry
`is a: [[Class]]` and used to be picked up that way, but only by accident: matched
by path it still belongs to its class with that property emptied, and it is
reported as a template rather than as an instance, which is the one thing a
template is not. A `.base` has no frontmatter at all, so nothing but the path
could ever have found it.

A characteristic highlights the classes that **declare** it, not every class that
ends up carrying it. That is the distinction the rest of the panel draws
everywhere — `inherited` sits apart from `characteristics`, and `+N` counts only
what a class adds — and it is the readable answer: the two classes that introduce
`visual domain`, rather than the nineteen that inherit `created`.

It scrolls **only when you move to a different note**, never on an ordinary
redraw, so it will not yank the list around while you are editing chips. Turn it
off with *Follow the active note*.

### The tree

There are three drawings of it, and they differ in what the horizontal space is
spent on.

**A tree** — *classes aligned, connexions drawn out*. Every node in one column
beside the cards, so the names line up and the dots line up. A child directly
below its parent is joined by a plain vertical; anything else is a **bracket**:
out from the parent, down a lane, and back in at the child. The lanes carry only
the detours, so the width is the number of connexions that have to overtake each
other rather than the depth of the hierarchy. Brackets nest — the shortest reach
innermost, the longest furthest out.

**A compressed tree** — *one lane for all the wires out of a class*. The same
drawing, with the wires that leave one node bundled into a single trunk. See
**Compressed wires** below; it is the one to use once there are enough classes
for the wires to be wider than the cards.

**A graph** — *a lane per branch, like a commit graph*. A lane belongs to a class
and holds it for as long as it has descendants, so the node's position tells you
which branch it is on.

**The ⑂ button on the title row**, beside unfold-all and fold-all, steps round the
four. It shows the icon of the one you will get next, is accented while any of
the three drawings is on, and is greyed out while you are searching — a filtered
tree has holes in it, so the panel falls back to the list.

The same choice is **Settings → Class layout**, beside *Order in the panel*.
Choosing the tree hides that sort, since the tree is the order.

The tree draws the classes as a git graph: one class per row, rails in lanes to
the left, and a node on the lane the class sits in.

```
●  Obsidian Note
├● Art
│├● Location
││● Person
││● Artist
││● Visual Artist
│││● Project
│││● Issue
●││ Obsidian Plugin
    ● Todo
```

Four things it does:

- **Only `type of`.** Subclassing is the tree. `is a` is instantiation, and
  drawing it here would be a different picture entirely.
- **One class per row**, which is what stops two nodes ever sharing a horizontal
  position.
- **A parent is always drawn above its child** — including a class with two
  parents, which waits until both are above it and then hangs from the second.
  Its **other** parent is a wire of its own: out of that parent's node, down a
  lane, and back in at the child — dashed by default, so it is obvious which of
  the two the rows are ordered by, and solid if you would rather they looked
  alike.
- **The root class is above everything**, drawn as an edge even though no note
  contains it. That is what a root is, and without it a vault whose classes name
  no parent comes out as a row of separate trees.

### Wires that cross

A class that is a `type of` two classes has two edges, and only one of them can
be the descent the drawing is built around. The other is routed as a wire in a
lane of its own — **a band outside the class lanes**, so adding one never moves a
node: the classes keep their lanes and their distance from the cards, and the
drawing only grows at the outer edge.

**As many lanes as there are wires that have to overtake each other**, and no
more. Two wires whose spans do not overlap share a lane; two that do get one
each. Shortest first, so a short wire ends up inside the ones that contain it
rather than crossing them.

**Where two wires cross, one gives way.** The vertical is drawn straight through
and the horizontal is cut either side of it, the way a wiring diagram has always
said "these two do not touch". The horizontal is the one cut, which falls the
right way round on its own: a second-parent wire is horizontal for the whole of
its detour out and back, so it is the wire doing nearly all of the crossing and
nearly all of the giving way.

This applies to the bracket drawing too, where every edge is already a wire in a
lane — the brackets used to run straight through each other. And the bracket
drawing **shows second parents at all** now; until this it drew only the descent,
which meant a class could be a `type of` two things and the picture said one.

### Compressed wires

A lane per wire is one lane per *child*. A class with ten children spends ten
lanes on ten lines that leave the same node and run down side by side, and past
forty classes that band is wider than the cards beside it — which is the point at
which the drawing is mostly wires.

**A compressed tree draws the wires out of one node as a single trunk**, with a
branch turning in at each child. Choose it with the ⑃ button on the title row, or
at **Settings → Class layout**.

```
  a tree            a compressed tree

  ┌┬● Note          ┌● Note
  ││● Person        │● Person
  ││● Artist        │● Artist
  │└● Project       ├● Project
  │ ● Issue         │● Issue
  └─● Todo          └● Todo
```

Two of Note's children are not the row directly below it, so each is a wire; on
the left they get a lane each, on the right they share one. Every node is in the
same column either way, and every wire still leaves Note and arrives at its own
child. At two children that is one lane saved; at ten it is nine.

**No precision is lost.** The wires leave the same node, so they were already
lying on top of one another at the only place they could have been told apart.
Compressing them stops paying for a distinction the drawing never made — the
trunk still leaves the same parent, and each branch still arrives at its own
child.

Two things are **never** bundled, because overlapping those really would lose
something:

- **Wires from different nodes.** Where a wire comes from is the whole of what it
  says, and two origins drawn on one line say neither.
- **A second-parent wire and a descent out of the same node.** The two are drawn
  differently — dashed and solid — and one line cannot be both. They get a trunk
  each.

Everything else is unchanged. The nodes stay in their column and keep their
distance from the cards; brackets still nest, now by a trunk's whole reach rather
than by its first branch; a wire crossing a lane is still the one cut; and the
highlight still follows one wire at a time — **a trunk lights only as far as the
lit branch hangs off it**, so the run below that child stays grey.

**Settings - A row with more in it than fits** decides what a card does when a
row holds more than the panel is wide. It covers **both** rows of a card: the
chips, and the card's own top line — the name, the symbol, the rating, the badges
and the file icons.

**No item is ever squeezed under any of the four.** A badge reading `IS` over `A`
is the row breaking a word, and a name cut to four letters is the row deleting
one; neither is an answer. What the settings differ on is where the extra room
comes from.

**Each row scrolls on its own** (the default) turns one row sideways under the
wheel and leaves the rest of the panel where it is.

**One bar at the bottom scrolls everything** keeps every row on one line and
widens the panel instead, so a single horizontal scrollbar at the bottom moves
the lot. Everything stays lined up, which is the case for it: you read across the
cards together rather than scrolling each row into place.

**The chips wrap; the card widens for the top line** lets the chips take as many
lines as they need, so the card comes out only as wide as its top line.

**Everything wraps to fit the panel** takes no room at all. The top line wraps
too — **between its items, never inside one**, which is the distinction that
makes it work: a badge moved whole onto a second line is the row breaking where
it is allowed to. Nothing is ever wider than the panel and there is no sideways
scrolling anywhere. The only thing that can still give way is a class name longer
than the panel, which keeps its ellipsis as a last resort rather than push the
card past the edge.

Measured on three cards of six characteristics each, in a 300px sidebar:

| | card | panel scroll | top line | chips | height |
|---|---|---|---|---|---|
| each row on its own | 276px | none | 1 line | 1 line | 340px |
| one bar at the bottom | 602px | 379px | 1 line | 1 line | 376px |
| chips wrap, card widens | 420px | 197px | 1 line | 2 lines | 478px |
| everything wraps to fit | fits | **none** | 2-3 lines | 4-5 lines | 670px |

The last one is the tallest and the only one you never have to scroll — in the
tree drawing its top line comes out as `name + pencil + rating`, then
`active note + is a`, then the file icons.

**Only the classes are ever wider than the panel, and only the classes move.**
The header, the discrepancies and the base characteristics stay at the pane's
width and stay where they are while the class cards scroll under them. They are
prose and controls — there is nothing in them to read sideways, widening them
only cut their sentences off at the pane edge, and sliding the discrepancies out
of the way to read a class is worse than useless, since the discrepancies are the
reason you are looking at the classes.

Two other details are shared by the two settings that widen. The bar is the
panel's own scroll container, because that is the only element whose box is the
part you are looking at — anywhere else it would sit at the bottom of a stack of
cards several screens tall. And the cards come out **one width**, so the edge is
not ragged.

Those three blocks are held still by the view rather than by `position: sticky`,
and the reason is worth writing down. A sticky element is held within its
containing block, so the room it has to resist scrolling with is
`wrapperWidth - itsOwnWidth`, while the distance it must resist is
`scrollWidth - paneWidth`. Those agree only while nothing **outside** the wrapper
carries side padding — and what carries side padding is the pane, whose rules a
theme is entitled to outbid. The failure mode is the worst kind: the blocks hold
for most of the scroll and slip the last few pixels, which reads as a bug rather
than as a choice, and cannot be seen at all in a harness with no theme loaded.
Cancelling the scroll offset with a transform needs no arithmetic and no
assumption about anyone else's padding.

**Settings - The wire to a second parent** draws it dashed or solid. Dashed is
the default and tells the two parentages apart at a glance. Solid draws them
alike, which is arguably the truer reading: both are ordinary `type of`, and
which one the rows are ordered by is decided by the drawing rather than by
anything in the vault. Either way it is the wire that gives way where two cross —
that is about which line is easier to follow, not about which parent matters.

**Everything the class inherits from is lit** for the class you are reading — up
every wire leading to it, through both parents of a class that has two and their
parents in turn, out to the roots. The class the note belongs to is a filled
node; everything above it is a ringed one, so the highlight reads as one run
while still saying where the note actually sits.

**Settings - How far the highlight reaches** turns that down to *only the line it
descends from*: the single chain the rows are ordered by, which is one path even
where the class has more than one parent. That was the behaviour before there
were wires to follow, and it is quieter on a hierarchy where nearly everything
has two parents. Either way the wire arriving at the highlighted class is lit —
an edge landing on that node is part of what the highlight is saying.

**Hovering a class lights the same thing**, in a tint of the accent
rather than the accent — same run, same filled node and ringed ancestors, half
the weight. Point at any class and you can read where it hangs from without
opening it. The tint is the point: the line for the note you are *reading* has to
stay the one bright thing in the drawing, or a pointer wandering across the panel
would keep overwriting the one highlight that says where you actually are. Where
the two paths overlap the bright one wins.

**Settings → How a connexion turns** bends a connexion in a curve or in a right
angle. Rounded is the default. A turn is its own piece — a box with two borders
and a radius on the corner between them, which is exactly a quarter arc — so the
straights stay straight and only the bend is curved.

**Settings → Inside a node** leaves a node empty, so it reads as a ring — the
lines stop at the circle rather than running under it, or fills it with the panel colour so it sits over the line.
Empty is the default. **The root empties with the rest**: it is drawn in the
accent and ringed in it, and the ring is what says it is the root — so an accent
ring with the line running through it reads as the root perfectly well, and one
node quietly ignoring a setting called *Empty* read as a bug.

**A class with two parents empties too.** Its node used to be filled grey,
because back when a second parentage was a stub that did not reach — and in the
bracket drawing was not drawn at all — the fill was standing in for a missing
line. The line exists now, so the fill said the same thing twice, in the one
language the node already uses for something else: filled means *the class you
are reading*. On a hierarchy where several classes have two parents it read as a
scattering of highlights that were not highlights.

So only two nodes stay filled either way — the class you are reading and the
class under the pointer. For those the fill is the whole of the mark.

**Settings → Nodes that are not highlighted** draws a node in the colour of the
lines, so the graph reads as one drawing, or a shade darker so each class stands
out on its own. The lines' colour is the default: a node louder than the line
running into it competes with the highlight, which is the only thing in the panel
that should be shouting.

**Settings → Which side the tree runs down** puts the rails to the right of the
classes instead of the left. Left is how a commit graph is drawn; right suits the
sidebar the panel usually lives in — the lines sit against the window edge, and
the name is the first thing you read. The root stays the outermost lane either
way, so the graph mirrors rather than turning inside out.

The tree **is** the order, so the sort setting has nothing to say while it is on.
Searching falls back to the list, because a filtered tree has holes in it and the
rails would run to classes that are not there.

Collapsed, a class is the same one-line stub it is in the list; expanded, it is
the same card. The rails run the full height of a row whatever is in it.

### Each class is a dropdown

A class is **one row** until you open it: a twisty, its name, and everything that
acts on it. Click the row anywhere to open it; click again to close.

```
▸ Person                        ✎        📄 ▤ ▦ ⟳  ＋
▾ Artist          active note is a       📄 ▤ ▦ ⟳  ＋
    is a             ‹chips›
    characteristics  ‹chips›
    inherited        ‹chips, greyed›
    type of          ‹chips›
```

Open cards are remembered across restarts — which class you are working on
outlasts a session. **Unfold all** and **Fold all** are the two icons at the
right of the title — VS Code's pair, a square with a plus and a square with a
minus. Each greys out when it would do nothing, so neither depends on how many
cards happen to be open. Both act on every class, not just the ones the search
box is currently showing, and both are in the command palette (*Unfold all
classes*, *Fold all classes*) if they are worth a hotkey.

Opened, a class shows:

1. **one row per base characteristic** — `is a`, `characteristics`, `type of`, `views`, and
   whatever else you add. Chips link to the note behind each value
2. **inherited** — greyed under `characteristics`, not editable there because they
   belong to the parent, but still clickable

Type in the `+` box and press Enter to add. Click `×` to remove. A characteristic
that has no note yet is created on Update.

**Tab takes the first suggestion**, the way a shell or an editor does. Type
`rel`, press Tab, get `related` with the completed part selected — so typing on
replaces it rather than appending. Tab again, with nothing left to add, moves
focus like an ordinary Tab. Enter adds whatever is in the box.

The list is re-ordered as you type — things that *start* with what you typed
first, then things that merely contain it — and Tab always takes the entry at the
top of the list you are looking at, because both read the same ordering.

**Adding several in a row stays where you are.** Every edit rebuilds the panel,
which used to throw the list back to the top and drop the caret. The scroll
position and the focused box are carried across the rebuild, and the box is
cleared as the chip appears — so you can type, Enter, type, Enter without touching
the mouse. Escape empties the box and steps out of it.

### A symbol per class

A class can carry a mark, and it shows in the two places a class appears:

```
▾ ◆ Person          +6
    ◆ Artist        +2      ← inherited, drawn faintly
      ▲ Visual Artist  +2   ← its own
```

and over that class's section in the properties view:

```
── ▲ Visual Artist characteristics ──
```

It lives in the class note's own `symbol:` property, and it is **inherited,
nearest first** — the same walk as characteristics and defaults. Marking `Person`
marks everything below it; a subclass overrides by setting its own. That is what
makes one symbol worth typing, and why an inherited one is drawn faint: the mark
is true of all of them, but only one of them said it.

**Set it from the class’s menu** — right-click its row, or press the **⋮** on
it. See below.

Like every other edit here it goes through **Update**: the plan says
`symbol — empty → ◆` before anything is written. Clearing one empties the property
rather than removing it, for the same reason the root's `is a` is written empty —
an absent property and an empty one look nothing alike in the properties view.

### The class menu

**Right-click a class's row**, or press the **⋮** on it, and you get everything
that acts on that class:

```
▤ Open note
▥ Open template
▦ Open base
──────────────────────────
▣ Apply to the open note
✚ New Visual Artist
──────────────────────────
⑂ New subclass of Visual Artist…
──────────────────────────
✎ Rename…
◈ Change symbol…
──────────────────────────
🗑 Delete class…
```

**One menu, two ways in.** The button and the right-click open the same menu, not
a short one and a long one — two menus over one class are two places to add the
next item to, and the one you forget is the one you right-click.

The order is what each item does to the vault: **go somewhere**, **make
something**, **change what this class is**, **destroy it**. Delete sits alone
after a separator at the far end of that progression.

**The five file actions are the icon row's, read off the same list**, so the menu
cannot come to disagree with the buttons about when a base can be opened or what
applying does. The menu gets one thing the icons never could, though: a file that
does not exist yet says so **in words** — *Open template — none yet*, *New
Teacher — no template yet* — instead of being a faint glyph that only explains
itself once pressed. Obsidian's disabled menu items swallow their own clicks, so
saying it in the title is not a nicety here; it is the only way to say it at all.

**Right-clicking is the only way in when the actions are on the toolbar.** There
the cards carry no buttons and the toolbar acts on whatever is *selected* — so
without this there is no way to open the base of a class you can see but have not
selected.

**New subclass of X…** drafts a class whose `type of` already names the one you
right-clicked, and opens its card so you can see that it does. It is a draft like
every other edit here: nothing is written until Update. The parent is not asked
for in the box — the menu you opened it from already named it, and a field
repeating it is a field to get wrong.

Renaming and the symbol are together at the bottom because both change what the
class is *called* — by name, or by mark.

There is **no *Remove symbol*** item: removing one is a thing you do having looked
at what it is, and the picker already offers it. A menu that both opens a chooser
and quietly throws the choice away puts a destructive item one slip below an
ordinary one.

**Change symbol…** opens the picker, with three tabs:

| tab | what |
|---|---|
| **Symbols** | 169 characters — marks, cursors and kanji, grouped and searchable |
| **Icons** | every Lucide icon Obsidian ships — all of them, searchable by name |
| **Emoji** | a broad set, grouped and searchable by word |

It opens on whichever tab the current symbol came from, and choosing the one
already set removes it — the same click, undone.

**The Symbols tab is grouped and searchable**, in nine groups: Shapes, Marks,
Cursors, Arrows, Things, and four of kanji — nature, people, mind, doing. It was
a flat, unsearchable grid of sixty while sixty was a screenful, and it is a
hundred and sixty-nine now, which is the alphabetical-icons problem in miniature:
the glyph you would have picked is three screens from the one you thought of.
Every glyph the flat list held is still here, redistributed — dropping one would
strand a class already marked with it, since the tab a stored symbol opens on is
decided by asking whether it is in this list.

Each glyph carries the words you would look it up by, and those words are also
what the hover says. That matters most for the kanji: a grid of ideographs with no
gloss is a grid you cannot read. Each carries its English meaning **and** its
romaji, so 森 is reachable whether you think `forest` or `mori`.

**Kanji belong in this tab rather than the emoji one**, for the reason that tab
exists at all: an ideograph is one character drawn in the text colour at the text
weight — a *word*, not a sticker. They are also the densest marks available. 森
says forest in one square.

**Cursors** is the caret, in both senses of the word: the proofreader's mark that
means *insert here* (`‸ ⁁ ^ ⌃`), and the bar an editor blinks at you while you
type (`▏ ▎ ▌ ▮ ❘ ⌶ ⎀`). Both readings carry the same words, and both spellings —
*caret* and *carrot* — find the row.

The tab's grid is drawn one step larger than the others (`.is-glyphs`). At UI
size 語 and 話 are the same smudge; the icons grid is `is-wide` too and is
deliberately not caught by that rule, since its cells hold an SVG sized by its
own.

**The Icons tab is the Notion-looking one.** Obsidian bundles Lucide, which is the
flat outline set Notion's icons are drawn from, and `getIconIds()` hands over
every one at runtime — so nothing is shipped as artwork and nothing is embedded as
a list, and the names come with them, which is what makes a thousand icons
searchable. An icon is stored as `lucide:heart`: still a plain string in the
frontmatter, still one value, and every place that draws a symbol goes through one
painter, so a class marked with an icon behaves exactly like one marked with a
character.

**All of them, unsearched, and grouped by what they mean** — Faces & people,
Animals, Nature & weather, Food & drink, Places & travel, Study & making, Play &
sport, Body & care, Things & money, Marks & signs, then *Everything else*. The
emoji categories, filled with Lucide.

Alphabetical is the worst order for browsing an icon set: `smile` sits between
`slash` and `snail`, and the one you would have chosen is fifty screens from the
one you thought of. Nothing is hidden — an icon no group claims is still there,
under a heading that says so. Measured: 1,500 cells build and lay out in **29ms**,
so there was nothing to protect.

**Search reads meanings, not just names.** "happy" finds `smile`, "love" finds
`heart`, "idea" finds `lightbulb`, "launch" finds `rocket`, "pet" finds `cat`.
Lucide keeps those words in its own metadata and Obsidian does not expose them, so
the ones worth having ship with the plugin.

### Symbols and emoji

Nothing is converted. A symbol is drawn exactly as it is stored: a typographic
mark from the Symbols tab is flat because Unicode says that character is flat, and
an emoji from the Emoji tab is an emoji because it is stored as one.

There was a **How symbols are drawn** setting here, and it was a mistake. It
appended a variation selector to every symbol, and *Symbols* — the default —
appended the **text** one, which flattens any emoji that has a text form. Measured
at 16px:

| | drawn bare | forced to text |
|---|---|---|
| ❤ ☀ ✏ ✂ ⚙ | 13.5–16px | same, and flat |
| ❤ as an emoji | **22px** | 15.5px |
| 🚀 | **22px** | **16px** — flattened as well |

So picking a heart gave an outline, and even a rocket lost its colour. The setting
is gone. **Presentation belongs to the value**: the Emoji tab stores its picks with
U+FE0F, so they are emoji wherever they appear and for ever, with nothing having to
remember why. The Symbols tab stores bare characters, which Unicode already draws
flat.

The property holds **one grapheme** — a variation selector is part of that
grapheme, so it survives being read back. A word pasted in is still cut to its
first character.

Rename the property with **Settings → Symbol property**, or empty it to turn the
whole convention off.

### What the `+N` says

Every class is rated by **how much new metadata it adds** — a number beside its
name, and the busiest thing about it is how often it turns out to be zero:

```
▸ Obsidian Note   +8
▸ Person          +6
▸ Visual Artist   +2
▸ Style           +0
```

**New means new to the chain, not new to the note.** A class that lists
`children` when `Person` above it already declares `children` has added nothing —
an instance carries it either way — so the badge counts only what no ancestor
already declares. Counting the `characteristics:` list as written would credit a
class for work it did not do, which is the opposite of the question being asked.

A redeclaration is not an error, so it is not reported as one; the number is
underlined and the tooltip names it.

**`+0` is worth seeing.** It means the class adds no metadata of its own — it
exists to *narrow* what its parent already says, which is a real thing to want
(`Obsidian Plugin` is a kind of `Project` and nothing more) and equally the shape
a class takes when it is redundant. The badge does not decide which; it just
stops the question being invisible.

Base characteristics are left out. `is a`, `characteristics` and `type of` are how
the system talks about itself, and every class has them, so they say nothing about
any one class.

Hovering gives the whole of it:

```
Artist adds 2 characteristics that nothing above it declares: domain, medium.
An instance carries 4 in all.
```

The number follows the **panel**, not the files — add a characteristic to a class
and it moves before Update writes anything.

Turn it off with **Settings → Rate each class by what it adds**.

### And the number beside it

The badge after `+N` is **how many notes that class's base holds**, and pressing
it opens the base.

```
▸ Goal            +3  151
▸ Goal Subject    +1    0
▸ Style           +0    4
```

The two are read as a pair, and they are the pair the card is for: `+N` is what
the class **says**, and the count beside it is who is **listening**. A class that
adds three characteristics to nothing at all is a different thing from one that
adds three to a hundred and fifty notes, and nothing on the card used to say
which.

**It counts what the base actually reads, not what the generator would write.**
The stream switch, the exactness switch and the exclusions live as a clause in
the `.base` file and nowhere else — that is the design of the Class base menu —
so a base switched to *Through component fields* is counted through component
fields, an exact base counts only what names the class directly, and an excluded
branch is left out. Otherwise the card would say one number and the base it opens
would show another, which is worse than saying nothing.

The tooltip names the stream whenever that matters:

```
Holds 151 notes — is a Goal. Click to open it.
Holds 113 notes — has a Obsidian Plugin. Click to open it.
Holds nothing yet — is a Goal Subject, named directly only. Click to open it.
```

**`0` is worth seeing for the same reason `+0` is.** It is what a class looks like
when nothing has been filed under it yet — and what one looks like when its base
is reading the wrong stream, which is the mistake the stream rows on the Class
base menu exist to prevent. The number on the card is that warning arriving one
step earlier, before you have gone looking for the base at all.

Two states are drawn rather than hidden. A class whose base does not exist yet
keeps its number and loses only the press — the row's rule about a missing file,
so the column of numbers stays a column. And a base whose filter you have
rewritten into something this plugin cannot read gets a dotted underline: the
count is about the plain `is a` reading, because that is the only honest thing to
count when the clause in the file is not one of ours.

### The icons on the row

Everything a class has or does, on the one line — these used to be a row of words
underneath it.

| | what |
|---|---|
| **✎** pencil, beside the name | renames the class — see below |
| **📄** note | opens the class note |
| **▤** template | opens `<Class> Template.md` |
| **▦** base | opens `<Class> Base.base` |
| **☑** apply | makes the note you have open an instance of this class — asks yes or no |
| **＋** new note, ending the row | creates an instance from the template |

Three of them **open** a file, and they are grouped together for that reason.
Rename **changes** a file, so it stays beside the name it acts on; apply and
new-instance are the same act from either end — one makes an instance of the note
you have, the other makes a note that is an instance — so they sit together and
end the row.

There was a sixth, **⟳ reset**, which rebuilt a class's base. It lives on
[the base's own toolbar](#the-class-base-button) now.

A file that does not exist yet keeps its place, faint, and says why when clicked —
*No base for "Artist" yet — Update creates it* — rather than making the row jump
about as templates and bases come into being.

**New class** is the **+** beside the count of classes in the header, in the same
accent colour and at the same size as the number itself.

### Or in one row above all of them

*Where a class's actions live* moves the icons off the cards and into **one row at
the top of the panel**, inside the header, so it stays put while the classes
scroll under it.

That row acts on **the class the note you are reading is about** — the one the
panel is already highlighting — and it carries the four actions that are about a
class rather than about the panel:

| | what | |
|---|---|---|
| **▤** template | opens `<Class> Template.md` | |
| **▦** base | opens `<Class> Base.base` | |
| **☑** apply | makes the note you have open an instance of this class | orange |
| **＋** new note | creates an instance from the template | green |

**Two of them are coloured here and nowhere else**, and the same reason covers
both: only in this row is each one the only one of its kind on the screen, so a
colour carries meaning instead of becoming wallpaper. That is exactly why the
reset button's red came *off* the cards — a warning on twenty-one rows is a
warning worn down by being always there. Orange changes the note you have open;
green makes a new one. They are Obsidian's own colour variables, so your theme
picks the shades.

There were three. The reset was the red one, and on 2026-08-28 it left this row
as well, for [the base's own toolbar](#the-class-base-button) — the same argument
carried one step further: the button that destroys a file belongs on the file.

The two that open a file are left uncoloured — but not faint, the way they are on
a card. Five quiet glyphs on every row down the panel keep out of the way of the
names beside them; one set of five, in a row that exists to hold them, just reads
as disabled.

**It has buttons only while a class is highlighted.** These act on *a* class, and
with none highlighted there is no class for them to act on; the row stays where it
is and says so, rather than offering five buttons with no subject or shifting the
whole panel up and down as you move between notes. It therefore needs *Follow the
active note* on to do anything at all.

Two things move with the icons, because they are one question and not three:

- **The class name opens the class note.** The note icon is gone — with the file
  buttons collected at the top, one of them opening the note whose row you are
  looking at would be the odd one out — so the name is the link. Clicking the name
  opens the note; clicking anywhere else on the row still folds and unfolds it.
- **The three-dot menu goes to the far right of the card**, into the space the
  icons left. On a card that still carries the icons it sits beside the name,
  because it is about what the class is *called* while they are about its files;
  with no icons there is no other end for it to be at.

Here the menu is also how you reach a class you have **not** selected. The
toolbar acts on the selection; **right-clicking a class's row** — or pressing its
**⋮** — opens that class's own menu, with its note, its template, its base, apply
and new-instance all in it. See *The class menu*.

A note can be `is a` more than one class, and then the row names each of them:
whichever is chosen is the one the buttons act on, and clicking another hands them
over. Clicking the one already chosen opens its note, like any other class name.

### Selecting classes yourself

The toolbar has two ways of deciding which classes it acts on, and it moves
between them on its own as you work.

**Active note tracking** is what the panel has always done: it highlights the
class the note you are reading is about — the class itself, or whatever its
`is a` names.

**A custom selection** is yours. **Click the dot beside a class** to select it,
and **shift or ctrl-click** another to select both. The toolbar names every
selected class, tints itself in the accent, and its buttons act on the whole set.

The mode is shown at the head of the toolbar — `ACTIVE NOTE` or `SELECTION 3` —
and that label is also the button that switches between them by hand.

|  | what happens |
|---|---|
| click a dot | a custom selection of just that class |
| shift / ctrl-click a dot | that class joins or leaves the selection |
| open another note | back to active note tracking |
| click the mode label | to a custom selection, from whatever the set now holds |
| click a dot from tracking | a **new** selection; the stored one is scrapped |
| shift / ctrl-click a dot from tracking | the highlighted class **stays**, and this one joins it |
| the **×** at the end of the names | unselects every class at once |
| ctrl-click the last one off | it goes, like any other — the last is not special |

Those two differ because shift-click means one thing everywhere, and it is "and
this one as well". What a plain dot click scraps is the **stored** selection from
earlier, which is not on the screen; the class the panel is currently highlighting
*is* on the screen, so a modifier click extends from it. The stored set stays
reachable through the mode label.

**Unselecting every class leaves nothing selected** — on by default — decides
what an emptied selection means:

- **On:** nothing is highlighted, and it stays that way. The row says so, and the
  active note's class comes back only when you **click back into the note**.
- **Off:** the panel hands itself straight back to the active note the moment the
  set is empty, so something is always highlighted while the note you are reading
  is about a class.

**Opening a note resets the selection** — on by default — decides what happens to
the set on that second row:

- **On:** the selection follows you. Whichever note you open becomes the
  selection, so the mode label always takes you to the class you are reading and
  shift or ctrl-clicking a dot picks more out from there.
- **Off:** the set you picked is kept while the panel tracks the active note, so
  the mode label returns you to exactly what you had — the behaviour his note
  first described.

Either way, what hands the panel back is **a note becoming the thing you are
looking at** — opening a different one, or clicking back into the one you already
have open. That second one fires no `file-open` at all, so it is watched through
the leaf becoming active instead, guarded by two tests a click in the panel cannot
pass: the leaf must carry a file, and it must be in the main area rather than a
sidebar. Without that guard, clicking a dot would undo the very selection it just
made.

The selection is never written to disk — it is where you are in a piece of work,
not a preference, and opening the vault tomorrow to three classes you picked on
Tuesday would be a state you have to notice and undo.

Selecting is a **toolbar-mode** feature. The dots exist to feed one row of
buttons; with an identical row on every card there is nothing for a selection to
drive.

#### The dots

The tree and graph layouts already draw a node beside every class, and that node
*is* the button. The plain list has no rail to hang one in, so each card grows a
dot of its own — connected to nothing, exactly as his note says it would have to
be.

A selected dot is filled in the accent. A ring means something else and always
has: *this class is on the line you are looking at*.

#### What the buttons do with several classes

| | with several selected |
|---|---|
| **☑** apply | the open note becomes **all** of them — one `is a` naming each |
| **＋** new note | one note that is all of them, made from the **first** one's template |
| **▤** template | greyed out — a template belongs to one class |
| **▦** base | see below |

The first class you select is the primary one: a note is created from one file,
so its template is the only place the body can come from, and the others arrive
as `is a` entries and as their characteristics, added empty. Selecting `Person`
then `Teacher` is therefore not quite the same as the other order — the note is
`is a` both either way, but its body comes from the one you clicked first.

A greyed button is drawn rather than dropped, and pressing it says why. A row
whose buttons come and go as the selection grows is a row you have to re-read
every time.

#### Two bases cannot be opened at once

Which is his problem with the base button, and **Several classes at once** is the
answer to it:

- **Grey the base button out** — the default. Nothing is written, and with one
  class selected everything works as it always did.
- **Open one dynamic base, rewritten each time** — there is exactly one dynamic
  base, `<Bases>/Dynamic Base.base`, and pressing the button rewrites it to show
  every instance of whichever classes are selected, then opens it. Its columns
  are the union of what each class would show.

That file is **the one thing this plugin rewrites without showing you a plan
first**, and it earns the exception by holding nothing that is not derived from
the selection — there is no work of yours in it to lose. The protection it does
carry is ownership: a file of that name that this plugin did not create is never
overwritten, and it says so instead.

### Renaming a class

A **pencil** sits beside each class's name — that is rename. It lives beside the
name rather than with the file icons, because every one of those opens a file and
this one changes one.

It moves three files — the class note, its `<Class> Template.md` and its
`<Class> Base.base` — and **Obsidian rewrites every link to them across the
vault**: the `type of` on its children, the `is a` on its instances, its
template's own `is a`. None of that is done by hand.

Unlike everything else here it happens **straight away rather than on Update**,
because it is not destructive and a rename left pending would leave the panel
showing a name your vault does not have. The confirmation lists exactly which
files move.

Any unapplied edits travel with the class, so a rename never quietly discards
work.

## Generated bases

With **Create a base for each class** on (the default), Update also writes
`Obsidian/Bases/<Class> Base.base` — one per class, listing that class's
instances:

```yaml
filters:
  and:
    - file.isA("Artist")
    - '!file.inFolder("Obsidian/Templates")'
views:
  - type: table
    name: Table
    order:
      - file.name
      - domain
      - children
      - location
      - relation to me
```

- **Templates are always excluded.** A template names its class through `is a`
  too, so without that clause it would appear as one of its own instances.
- **Filtering is by inheritance**, via `file.isA()` — so an Artist base includes
  everything that is an Artist through any chain, not just notes that name it
  directly. That function is [part of this plugin](#in-base-queries), so a
  generated base works with nothing else installed.
- **Columns are the class's characteristics.** By default everything an
  instance actually carries, inherited included; switch *Columns* to
  own-only to list just what the class adds.

### Created once, then yours

Unlike templates — which are regenerated so they stay in step — **a base is
written once and never touched again.** It is a starting point you go on to
edit: adding views, sorts, group-bys, extra filters. Rewriting it would throw
that work away.

So an existing base is left alone however far it drifts from what the plugin
would generate today, and Update never lists it. There is no exception to this:
rebuilding one is done from [its own toolbar](#the-class-base-button), on the
file, with the diff in front of you.

## The Class base button

A base this plugin generated carries a **Class base** button in its own toolbar,
beside Filter, Properties and Sort. It is the base's own account of itself, and
it is where the base is reset.

It opens onto:

- **What a class base is** — which class it was generated for, that it lists one
  column per characteristic that class carries, which notes it is currently
  showing, and which columns those are.
- **is a**, **has a** and **type of** — the three streams the class can be
  reached through, each with a submenu holding its own switch and the classes it
  can be asked to drop. (For **one view**, the same controls are a group on
  Obsidian's own Configure view card.)
- **Exact matches only** — how far every stream that is on travels.
- **Open `<Class>`** — the class note behind it.
- **Reset from the class** — rebuild it, shown in red.

Only a base at the exact path the plugin would generate gets one: a base of your
own that happens to end in " Base" does not, and neither does the dynamic base,
which belongs to a selection rather than to a class. A base embedded in a note
has a toolbar too and does not get one — that toolbar's leaf is about the note,
and a button that rebuilds a file you are not looking at is the thing this
placement exists to avoid.

Turn the whole thing off with *A "Class base" button on the base's toolbar*.

### Three streams, or-ed

A generated base starts as `file.isA("Person")` — notes that *instantiate* the
class, subclasses included. There are two other ways a note can reach a class,
and each is a switch of its own:

| | | |
|---|---|---|
| **is a** | `file.isA("Person")` | notes that instantiate Person or a class below it |
| **has a** | `file.hasA("Person")` | notes naming Person in one of their component fields |
| **type of** | `file.inheritsFrom("Person")` | Person itself and every class below it |

Any of them, all of them, none of them but one. **They are `or`-ed, never
`and`-ed** — a note reached through a component field is not also an instance, so
anding two streams would empty every base that had both on. The streams are
alternative routes to one class.

```yaml
filters:
  and:
    - or:
        - file.isA("Goal")
        - file.hasA("Goal")
    - '!file.inFolder("Obsidian/Templates")'
```

**At least one stream stays on.** Turning off the last one is refused and says
why: a base with no stream is not a base about nothing, it is a filter this
plugin can no longer read, and the only way back would be the reset.

Turn **One stream at a time** on in the settings and picking one turns the others
off, so the three read as a choice of one rather than as three switches.

*Why the streams are switches at all*: a class reached only as a component target
has no instances — nothing carries `is a: [[Coding]]`, notes carry
`subject: [[Coding]]` — so its generated base was permanently empty, and
resetting it did not help, because the generator writes `isA` too.

### Excluding classes

Each stream's submenu lists **every class below** the one the base is about, and
any of them can be dropped:

```yaml
filters:
  and:
    - and:
        - file.isA("Goal")
        - '!file.isA("Effort")'
    - '!file.inFolder("Obsidian/Templates")'
```

An exclusion is written **without a distance**, always. `!file.isA("Effort")`
removes the notes under Effort as well as Effort's own — the relation already
says it, which is why only the topmost class of an excluded branch is ever
written, and a subclass you add tomorrow is excluded the day it appears rather
than the day you next open the list. In the menu the classes under an excluded
one are drawn ticked-off and disabled, naming the class that took them.

Two quick answers sit above the list: **Include every class**, which clears the
stream's exclusions, and **Exclude every subclass**, which drops each direct
child and so leaves only what the class's own notes reach.

The class itself is **not** in the list. Excluding it would empty the stream
outright, which is what turning the stream off already says.

### Exact matches only

`file.isA("Person")` follows inheritance: an Artist is a Person, so the Person
base holds every artist too. **Exact matches only** narrows every stream that is
on to notes whose own property names the class:

```yaml
# off                            # on
- file.isA("Person")             - file.isADistance("Person") == 1
- file.hasA("Coding")            - file.hasADistance("Coding") == 1
- file.inheritsFrom("Person")    - file.inheritsFromDistance("Person") == 1
```

One sentence about three relations — *the note's own `is a` / component field /
`type of` names the class* — because `climb()` seeds a direct mention at 1 and
every hop above adds one. Only `inheritsFromDistance` had to be added, and it is
that definition applied to the third relation rather than a new idea.

There is no setting behind any of this and nothing is remembered anywhere:
**the clause in the file is the switch**, so what the menu shows and what the
base does cannot drift apart.

### One clause changes, and only one

However many lines a reading takes, it is **one entry of the list it sits in** —
one line when a single stream has nothing excluded, a block when it does not.
It is found as one entry and replaced as one entry, so your own clauses beside
it, your views, your sorts and your formulas come out byte-identical. A base
with one stream and no exclusions is written exactly as every base on disk
already says it, which is why none of them needed migrating.

Nothing here is matched by pattern. The expressions are compared as **exact
text** against what this plugin generates, so a clause you wrote can never be
mistaken for one of ours. If the reading is not there — because you rewrote the
filter yourself — the menu says so and changes nothing.

**A group this cannot read takes its children with it.** If the top-level filter
holds an `or:` that is not one of ours, its branches are not offered up
individually: they are pieces of an expression you wrote, and claiming one would
mean rewriting a line out of the middle of it.

### One view at a time, on Obsidian's own view card

A base with a Table and a *Smart Goals* is two readings of one set of notes, and
there is no reason both have to travel the same distance up the hierarchy. So
every one of these controls exists for a single view as well — as a **Class base**
group on Obsidian's own **Configure view** card, under View name, Layout and the
layout's own options.

Get there by right-clicking the views button in the base's toolbar, or by
clicking the chevron beside a view in the views list.

```
View name        Table
Layout           Table
Row height       Short
─────────────────────────────
▾ Class base
    is a Goal            151 notes                       [on]
      Include every class · Exclude every subclass
      Sub Goal                                           [on]
    has a Goal           nothing reaches Goal this way   [off]
    type of Goal         1 note                          [off]
    Exact matches only                                   [off]
```

It is drawn in the card's own `.input-row` markup, so the widths, the label
rules and the theme are Obsidian's. A class dropped by something above it is
shown greyed in place, with the class that took it named beside it.

**Each row names the class and says how many notes that stream reaches.** Both
halves exist because of one mistake that is very easy to make: `has a` on its own
reads as "has a *the note I am looking at*", which is a different question
entirely, and a stream with nothing down it looks exactly like a stream that is
broken. `has a Goal — nothing reaches Goal this way` says both at once, before
the switch is thrown rather than after.

The count is what the *base* would hold through that stream — exclusions are
deliberately not applied, because the question a row answers is *is there
anything down this road*. On `Obsidian Plugin Base` it reads the other way round:
`is a — nothing`, `has a — 113 notes`, which is the whole reason the streams
exist, said in one line.

> It began behind that card's ⋮ and moved onto the card the same day. A menu is
> the right shape for a list of *actions* — set as default, duplicate, delete —
> and the wrong shape for a set of switches you read off against each other.

A view is narrowed by giving it a clause of its own, which Bases ands together
with the base's filter:

```yaml
views:
  - type: table
    name: Smart Goals
    filters:
      and:
        - file.isADistance("Goal") == 1   # ← the reading
        - dead != true                    # ← yours, untouched
```

The clause is written **first**, where the base's own reading sits in the
top-level block: what a view is *about* reads before what it then keeps out. A
view with no `filters:` of its own gets one, written under its `name:` — the
position Obsidian's own writer uses. Setting a view back to what the base says
takes the clause away and, if it was the only one, the `and:` and the `filters:`
with it, so the file comes out byte-identical to one no switch was ever thrown
on.

**A view can only narrow.** Bases ands the top-level `filters:` with the view's
own, so a stream the base has turned off can never be turned on here — those
rows are drawn disabled with the reason beside them. Widening lives on the Class
base button because that is the only place it can live.

Three more things follow:

- **With the whole base exact, a view has nothing left to narrow.** That row is
  shown on and disabled, with *the whole base is exact* beside it.
- **A filter it cannot reach is reported rather than guessed at.** A view
  filtered with `or`/`not`, or with a single written-out expression instead of a
  list of clauses, has no place a clause can be added without changing what your
  filter means, so the group says so and is left alone.
- **Changing the base's streams carries the views with it.** A view narrowed
  with `file.isADistance(…)` says nothing once the base is about `hasA` alone,
  and a clause no note can satisfy empties a view silently — which is the exact
  failure the streams exist to cure. So a view whose stream has gone is rewritten
  into one the base still holds, and the notice says how many moved.

The card is **repainted from the file** after every change rather than from what
was asked for, so a refusal leaves it showing what the view really holds. It is
rebuilt whenever Obsidian rebuilds the form under it — which is every time the
layout dropdown changes — and never drawn twice.

A per-view narrowing does **not** survive *Reset from the class*, because the
view it was written on does not; the modal says so, and names the views.

### Reset from the class

Rebuilds the base exactly as the plugin would generate it today. It is the one
control in the plugin that destroys work nothing else holds a copy of — the
views, sorts, group-bys and filters you built on it by hand.

**The diff is shown first**, the real one, line by line: what goes and what
arrives. Below it, **a typed code**. A five-character code is shown and the
confirm button stays dead until you type it. The code is random rather than the
class's own name on purpose — you have typed "Artist" a hundred times and would
type it again without reading, while five characters you have never seen cannot
be entered without reading the sentence above them. No `0`/`O` or `1`/`I`/`L`
appear in it.

Two things survive the reset, and both are said in the modal:

- **The reading stays as it was** — which streams are on, which classes each
  one drops, and whether it is exact. Which notes the base is about is the one
  thing a reset is not being asked to change. That is the *base-wide* reading; a
  narrowing set on one **view** goes with that view, and the modal names the
  views it is about to take with it.
- **Unapplied panel edits count.** If the class has drafts Update has not
  written yet, the base is built from those — so it shows what the class is
  about to become. The modal says so before you confirm.

It writes when you confirm. There is no queue and no plan behind it: you are
standing on the file, and the diff you just read *is* the plan.

> This used to be a **⟳** icon on the class card, queued into the next Update.
> It moved to the base itself on 2026-08-28. Three layers of deferral — code,
> queue, plan — were what it took to aim a destructive button at a file you
> could not see; on the file, one confirmation with the diff under it is more
> honest and less ceremony. Nothing in the Update plan overwrites a base any
> more, at all.

## The `∘` on characteristic notes

A characteristic note's **file name** begins with `∘`, the way `•` begins a name
and `‣` begins a word:

```
Obsidian/Characteristics/
  ∘ children.md
  ∘ domain.md
  ∘ relation to me.md
```

**The characteristic itself is not prefixed, and neither is the property.** The
note above is `∘ domain`; the characteristic is `domain`; the frontmatter on every
note that carries it says `domain:`. This is the whole point of keeping the prefix
in the file name only — a characteristic's name *is* the property key, so
prefixing the name would put `∘ domain:` in your notes.

Where the prefix does appear is a link: a class lists
`characteristics: "[[∘ domain]]"`, because that is the file. The panel shows
`domain`.

Update **renames any characteristic note that lacks the prefix**, through
Obsidian's own `renameFile`, so every `[[domain]]` pointing at it is rewritten by
Obsidian rather than by this plugin. The plan says how many links each one
affects, and repeats that the property is untouched.

Two notes reducing to the same characteristic — `domain.md` beside
`∘ domain.md`, a migration stopped halfway — is **reported as a conflict, never
renamed over**, because only one of them is ever used and renaming would destroy
the other.

Change the character in **Characteristic prefix**, or empty it to turn the
convention off. Changing it migrates cleanly: an existing symbol prefix is
replaced rather than stacked, so you never get `◈ ∘ domain`. Letters are safe from
that — a characteristic called `état` keeps its é.

`Characteristic Template.md` does the same thing for a note you create by hand,
with a Templater rename at the top. It renames whatever the title is at that
moment, so if you create the note as *Untitled* you will get `∘ Untitled` and
should rename it; characteristics created from the Update plan get the real name
straight away.

## How it works, in three steps

Everything below is one loop, run in this order.

**1. The picture.** Every note in `Notes` becomes an object in memory — *all* of
them, whether or not they are classes, down to a note with no frontmatter at all.
Each carries the roles it plays (class, instance) rather than one label, because a
note can be both at once.

Templates and characteristics are **not** objects: they describe the system rather
than being subjects of it. They still shape the picture — a characteristic's
`property type` and `possible values` are in it, and templates are what the plan
writes — and editing either still rebuilds it. The rebuild trigger is all three
folders; the object set is `Notes` alone.

**2. Discrepancies, and flags.** The picture is compared against what the model
says should be true. There are three answers:

- **solvable** — the plugin knows the fix and applies it on Update
- **insolvable** — it needs you; the plugin only names it
- **flag** — nothing is wrong; it is only worth knowing

The first two are listed in the panel under a ⚠ caution card, with counts.
Flags get a quiet card of their own below it.

**The line between them, in one sentence: a discrepancy is something the model
says that the vault does not do; a flag is something the vault does that the
model does not say.** Every case follows from that rather than from a list:

| | |
|---|---|
| a note carries `lifespan`, and nothing declares it | **flag** — nothing said anything about it, so nothing is broken |
| a characteristic note says `accepts none: false` and the field is empty | discrepancy — the note *said* so |
| a value `possible values` no longer allows | discrepancy — `possible values` is a declaration |
| `is a` naming a class that does not exist | discrepancy — `is a` is the plugin's own, and it says: a class |
| a renamed word still written inside a base filter | **flag** — the expression is yours, and nothing here rewrites one |
| a base querying a name nothing answers to | **flag** — same reason |

**A flag never blocks Update**, which is the whole of the difference in what
happens. Everything else about one is the same — the list, the buttons, the
diff, dismissing it — because it is the same kind of thing to read.

Every entry has a **see the change** button. For a solvable one it shows the
file's frontmatter line by line, with what will go marked `-` and what will
arrive marked `+`, before anything is written. For one that needs you, it shows
the file as it stands with the line at issue marked `!`.

The diff is produced by running the very function that will do the writing against
a copy of the frontmatter — so it cannot describe something other than what Update
does.

A changed line with nothing visible in it — `  - `, a list entry that is present
but empty — is the commonest thing a tidy removes, and colouring an empty line
red still shows you nothing. So the whole row is tinted and struck through, and
the line says **(an empty entry)** in words. A wholly blank line says
**(a blank line)**.

**3. Update.** Your edits are written, and then the discrepancy handler settles
whatever those edits disturbed — repeatedly, until nothing solvable is left. A
fix can create work of its own (a new characteristic note then wants a
`property type`; a new class then wants a template), so it runs in passes rather
than once.

**Update is disabled while any insolvable discrepancy stands.** Solvable ones
never block — those are what Update is *for*, and neither do flags, which were
never wrong. If one is insolvable and you mean it to stay that way, **dismiss**
it: it stays listed and stays true, but stops blocking. Dismissing a flag only
takes it off the list — it was not blocking anything to begin with.

It is also disabled, the same faded way **Discard** is with no pending edits, when
there is simply nothing to do — the vault already matches the panel. Hovering
either state says which it is.

The same mechanism converges an edit you made by hand in a note, with no panel
involvement at all. "Correct" has one definition and one code path, whatever
caused the drift.

### What it will not decide for you

| | |
|---|---|
| `is a` naming a note that does not exist | listed — a typo and a missing class look identical, so neither is guessed at |
| `type of` naming a note that does not exist | listed. **It used to create it**, which turned a typo into a class |
| a class that is its own ancestor | listed — nothing can be inherited safely around a cycle |
| two classes differing only by case | listed — Obsidian cannot tell them apart |
| a value outside `possible values`, or of the wrong shape | listed — a value you typed is yours |
| a value that a defaults row says must **contain** something, where the property is not a list | listed — there is nothing to add to, and replacing is a different claim |
| a defaults row giving **Value must be** and a different starting value or none replacement | listed — what the value must be is what gets written, so the other would never be used |

A class you create **in the panel** has no note yet either, and that is different:
you asked for it, so Update makes it.

## Defaults, and the *All notes* row

What a generated template should put in a property is written in the
characteristic's own [defaults table](#the-defaults-table), in the **All notes**
row — **verbatim**, so a Templater expression reaches the template intact and
renders when a note is made from it:

```markdown
<!-- ∘ created.md, under property type: datetime -->
| Location  | Starting value                        | None replacement |
| --------- | ------------------------------------- | ---------------- |
| All notes | <% tp.date.now("YYYY-MM-DD HH:mm") %> |                  |
```

Every template that carries `created` then gets that line, and every note made
from one gets a real timestamp.

- **Templates only.** An instance gains the key *empty*; the value arrives from
  Templater at creation. Writing the expression into a note would leave the text
  sitting there unrendered.
- **Notes that missed it are filled in.** A note written before the characteristic
  existed has an empty `created:` that Templater will never fill. Update fills it
  **from the file's own creation time** — never from the clock, because the point
  is to recover a fact rather than to claim every old note was made today. Only
  empty ones; a date you wrote yourself is yours. Date and datetime
  characteristics only, and only where the default is a Templater expression.
- **Checked, not just written.** A template whose value has drifted from the
  characteristic is brought back into line on Update, the same as a missing key.
- Leave the row empty and the template gets an empty key.
- **Per class, add a row.** All notes is the weakest one — any row naming the
  class, or a class it descends from, answers first.

> This is also the answer to a subtler problem. A property with **no**
> characteristic note is left alone in templates — that is what protected a
> hand-written `created: <% … %>` line. The moment `created` became a
> characteristic it turned into a *managed* key, and managed keys are cleared and
> rewritten. The All notes row is where that expression belongs once the system
> knows about the property.

### `default value:` in the frontmatter is retired

There was a `default value:` property on the characteristic note, beside
`possible values`, saying exactly what the All notes row says. Two spellings of
one claim is two things that can disagree, and the table is the one that can
*also* say it per class — so as of v2.79 the key goes and the row stays.

Update does the move, note by note, in the ordinary plan:

- the value lands in the **All notes row** — filling its empty cell, or inserting
  the row where the table has none — and only then is the key removed
- an **empty** key is simply removed
- a table with no All notes row **gets one back**, empty, under the header: it is
  where a default for every note lives, so a table without one has nowhere to say
  it. Same setting as the table itself
- a value that **disagrees** with what the row already says is reported, not
  written over — that is the state this removal exists to end

## The defaults table

The **defaults table** says what a characteristic's value should be, and where —
*every note gets `status: draft`*, *every visual artist has `domain: visual`* —
and it lives in the body of the characteristic's own note:

```markdown
| Location          | Starting value | None replacement | Value must contain | Value must be |
| ----------------- | -------------- | ---------------- | ------------------ | ------------- |
| All notes         |                |                  |                    |               |
| [[Artist]]        | art            |                  |                    |               |
| [[Visual Artist]] |                |                  |                    | visual        |
```

A row per class, plus **All notes** — every note carrying the characteristic,
whatever its class. Add as many as you like.

**Why here and not in the template.** A template is the *flattening* — `Artist
Template.md` and `Visual Artist Template.md` both carry `domain:`, so a value in
the second says nothing about whether Visual Artist declared it or inherited it,
and a plugin that cannot tell those apart either destroys your edit when the
parent changes or silently stops inheriting. The same defect `is a: dog, mammal,
animal` had in `OOF 0.1`. A row exists or it does not.

The class note still tells you: the location is a **link**, so `Visual Artist`'s
backlinks show the row that names it, value and all.

### The four value columns are four different claims

| | |
|---|---|
| **Starting value** | what a note is **created** with. The template carries it; from then on the value is the note's own, and nothing here ever touches it again |
| **None replacement** | an empty value is replaced with this, retroactively and for ever — and **only** an empty one. A value that is there is left alone |
| **Value must contain** | the value must include this. On a list the entry is added and everything else kept; on a single value it is reported, because there is nothing to add to |
| **Value must be** | the value must be this. Anything else, empty included, is replaced |

Only the first is about creation. The other three are standing claims about every
instance, and they differ in exactly what they do to a value that is **already
there** — none replacement leaves it, must-contain adds to it, must-be replaces
it.

*"If a characteristic has a default value, then NONE is never accepted, and NONE
will always be replaced with the default value"* is the **None replacement**
column, written down.

> **This replaced one *Strict default value* column, and a setting.** Strict meant
> "fill an empty one", and — behind *Strict defaults also override differing
> values* — optionally "and overwrite one that differs". Those are the two columns
> above, so the setting is gone: which one a row means is written in the row,
> which is the same answer given per characteristic and per class instead of once
> for the whole vault.
>
> A table written with the old columns still **reads** correctly — every column is
> found by name, and `Strict default value` is read as a none replacement, which
> is what it did on its own. Update offers to bring it up to date, moving each
> value across by name.

What a differing value looks like when the plugin will not resolve it:

```
Otto Vance · domain
The defaults table for domain says an instance of Visual Artist must contain
sculpture, and this holds nothing. domain is not a list, so there is nothing to
add to — write it yourself, or say Value must be instead.
```

And what it looks like when it will:

```
Replace domain on "Otto Vance" — sculpture → visual
  │ The defaults table for domain says an instance of Visual Artist must be
  │ visual, and this holds sculpture.
  │ Value must be is total: anything else is replaced. Empty the cell, or use
  │ None replacement instead, if what you meant was only to fill an empty one.
```

A row that gives **Value must be** and one of the other two, differing, is
reported rather than guessed at: what the value must be is what gets written, so
the other would never be used.

### Inheritance

The walk is the one `characteristics` already does: **the class, then its
ancestors nearest first**. A class with no row of its own uses its parent's; a
child that declares one wins over everything above it. Two parents at the same
distance are met in the order the class names them.

*All notes* is the weakest row, and there is nothing behind it: it is the answer
when no class has one, and the only vault-wide default there is.

Only the classes that **carry** the characteristic are reached. A row naming a
class that never declares `domain` does nothing.

### Both streams

A note carries a characteristic because one of its classes declares it, or
because it **filled a component field** with a class that does — and a defaults
table applies either way. `goal type: [[Project]]` hands a Goal the `done` that
`Todo` declares, so `done`'s *None replacement* fills it exactly as it would on a
note saying `is a: [[Todo]]`.

The class that answers is the one the characteristic came **from**: the first of
the note's own classes to declare it, or the component class that brought it. So
a row naming `Project` is found through `goal type: [[Project]]`, and beats the
*All notes* row the same way it would through `is a`.

Nothing is claimed about a field that has not been filled in. An empty
`goal type` brings no class, so it brings no rows.

### What is written

Into a **template**: what the value must be if the row says so, otherwise the
starting value. Into an **instance**: whichever of the three standing columns
applies, in that order — must-be first, since it is total.

Cells are text, and the value is coerced to the characteristic's `property type` on
the way out — `12` into a number property is the number, `a, b` into a list is two
entries, and a comma inside `[[Paris, France]]` does not split it. A Templater
expression is left as text, because it is machinery: it reaches the template intact
and renders at creation. A **strict** default written as one is not enforced on
existing notes — there is nothing to enforce, and `fill-datetime` is what recovers
those from the file's own creation time.

### The table is an input

It is read, never rewritten. Editing a row is editing a note, the same as
`property type` and `possible values` above it. Three deliberate exceptions, each
a change you asked for: renaming a value follows it into the cells that hold it,
a retired `default value:` moves into the All notes row, and a table written with
the old column names is brought up to date. All three are located at write time,
so every line outside the table comes out identical.

**Every characteristic note carries one.** A note created by Update is created
with it; a note that has none gets one appended, listed in the plan like anything
else. The append is narrowed until it cannot lose anything:

- **appended, never merged.** The whole write is *what is there* + *the table*.
  Nothing already written is read, moved or removed
- **once.** A note that already has a table is left alone, whatever is in it
- **switchable.** Turn **Settings → Every characteristic note carries the table**
  off and existing notes are left as they are — no table appended, no missing
  All notes row put back, no columns brought up to date; only the ones Update
  creates carry one

## `accepts none` — necessary fields

A characteristic note may say that its field has to be filled in.

```yaml
# ∘ domain.md
characteristic meaning: what an artist works in
property type: text
is base characteristic: false
accepts none: false
possible values:
```

With `accepts none: false`, any note carrying `domain` and leaving it empty is
reported — one **insolvable** discrepancy per note, naming the note and the
property. Nothing is written: what belongs in a necessary field is the one thing
the plugin cannot know, which is exactly why it asks rather than fills.

`accepts none: true`, or the key missing altogether, is the default: an empty
value is a fine value.

### It is dismissible, like every other discrepancy

Insolvable means *a person has to choose*, not *you are blocked*. A necessary
field you have not got round to sits in the list as a standing reminder, and
dismissing it puts it under the fold without making it untrue.

### It speaks only where nothing else already does

The three standing columns of the defaults table each *write* something into an
empty value, so where one of them applies the question is already answered and
nothing is reported:

| the table says | an empty value | reported? |
| --- | --- | --- |
| **None replacement** | is filled with it | no |
| **Value must be** | is replaced with it | no |
| **Value must contain** (a list) | gains the entry | no |
| **Value must contain** (not a list) | is reported by *that* column | no |
| **Starting value** only | is left alone | **yes** |
| nothing | is left alone | **yes** |

A *Starting value* is spent at creation. A note that exists and is empty was
either made before the row was written or emptied since, and either way the
field is unfilled now.

Two other things are never reported: a value that is a **Templater expression**,
which is machinery rather than an empty value; and a **generated template**,
whose fields are empty by design — a necessary field would otherwise cost one
discrepancy per class, for ever.

A field reached through a **component field** is asked exactly as one reached
through `is a`. They are one walk.

### Every characteristic note carries the key

Update writes `accepts none: true` into any characteristic note that has none,
so the switch is visible in the note where the claim is made rather than being a
spelling you have to remember. It is written **once**: presence is what is
tested, not the value, so a `false` you set is never written back over.

### Why a key and not a sixth column

`default value:` was retired from the frontmatter because the table's *All notes*
row said the identical thing and could also say it per class. This is not that
case: no column says *this must be filled in*, because every column's job is to
write something and this one deliberately writes nothing. It sits beside
`is base characteristic`, where a boolean about the characteristic already lives.

The cost is that it cannot be said per class — a characteristic declared on
`Person` and inherited by `Artist` is necessary for both or for neither. If that
turns out too blunt, the answer is a sixth column with this key retired into it,
not a second place to say the same thing.

## `possible values`

A characteristic note may say what its values are allowed to be. Three kinds,
told apart by how you write the entry:

```yaml
# a link to a class — the value must be a link to an instance of it
possible values: "[[Genre]]"

# words — the value must be one of them
possible values:
  - oil
  - ink

# an interval — the value must be a number inside it
possible values: "[0, 10]"
```

**A class means instances of it, through the whole chain.** `[[Genre]]` admits
`[[Rock]]` when Rock says `is a: "[[Genre]]"`, and equally admits `[[Blues]]`
when Blues is a `[[Subgenre]]` and Subgenre is a `type of` `[[Genre]]`. It is the
same walk [`file.isA()`](#in-base-queries) does, so a base and this check cannot
disagree about what counts as a Genre. The class itself is not one of its own
instances unless *A class is its own instance* is on.

A link to a note that is **not** a class stays an ordinary literal — the value
must be that note.

**Intervals use the bracket facing the number.** `[0, 10]` includes both ends;
`[1, 3[` is 1 up to but not including 3; `]0, 10]` excludes the 0. An empty side
or `inf` is unbounded: `[0, [`. A semicolon works as the separator too.

> **Quote a half-open interval.** `possible values: [0, 10]` is a YAML flow
> sequence — the brackets are gone before the plugin sees it, leaving the two
> numbers, which are read as a closed interval. That happens to be right for
> `[0, 10]`, and impossible for `[1, 3[`, which is not valid YAML at all. Written
> as `"[1, 3["` it survives intact.

**The kinds mix, and a value passes if any entry admits it** — which is what
"possible values" says:

```yaml
possible values:
  - "[[Location]]"
  - str
```

accepts a link to any instance of Location, or the word `str`. And on a
list-typed characteristic, one value may use both at once — `[[Brussels]]` *and*
`str` in the same property both pass, because every entry of the value is checked
against every entry of the constraint.

Nothing here is ever fixed for you. A value that fits none of them is reported as
a conflict naming the offender and what was expected:

```
Beige — not permitted by the possible values for genre (instances of Genre).
12 — not permitted by the possible values for rating ([0, 10]).
Techno (no such note) — not permitted by the possible values for genre (instances of Genre).
```

An empty `possible values` means "any value of the right shape", not "no values".
Shape is the separate `property type` check.

### What a property field offers

Click into `category` on a note and Obsidian suggests what to put there. Its
answer is every value the vault already holds under that key, sorted
alphabetically — which, once a characteristic has said what its values are, is
wrong twice over. A word nothing carries yet is not offered at all, and the order
is the alphabet's rather than yours:

```
# Obsidian's answer                # this plugin's
feature                            feature
fix problem                        improvement
improvement                        fix problem
                                   rework
```

`rework` is in the second column because `∘ category.md` lists it, not because a
note somewhere already says it. That is the point: the first note to be a rework
can be made without typing the word from memory.

It **replaces** Obsidian's list rather than joining it, and that is deliberate.
`possible values` is an allowlist — every note holding a value it does not admit
is [already reported as a conflict](#possible-values), so offering those values
in the field would be offering to make one more.

**A class is a type, not a list, so the field is left alone.** `possible values:
"[[Place]]"` names a *shape* the value has to fit, not a set to pick from, and
enumerating the instances of a class went badly: `∘ project.md` names
`[[Project]]`, and because `Improvement` is a type of `Project` the field offered
**84** notes where the vault holds **8** values under `project`. None of the 8
were lost — they were buried, which for a list you pick from is the same thing.
Neither reason for speaking survives here either: instances come out of a vault
walk alphabetically, exactly as Obsidian sorts, so there is no declared order to
restore; and nothing is missing for want of a note using it yet, because typing
`[[` in the field hands over to Obsidian's own link search, which reaches every
note in the vault rather than only the instances.

*Offer a class's instances too* turns the enumeration back on, and it is **off**.
It earns itself on a class with few instances: `∘ location.md` names `[[Place]]`,
and where Obsidian offers nothing at all — no note carries a `location` yet — the
switch offers the one Place in the vault. On the same vault it takes `project`
from 9 entries to 85, so it is one answer for all classes and you are the one who
knows which way your vault leans.

**Where the characteristic does not list its values, Obsidian keeps the field.**
No `possible values`, an interval — a shape, not a list — or, unless that switch
is on, a class, and its own suggestions come back untouched. The plugin speaks
only where it has something to say.

Two smaller rules. A word is offered exactly as the characteristic note spells
it, even when a note in the vault happens to share its spelling with a different
capital. And with the field empty the declared order is what you see; once you
start typing, Obsidian ranks by how well each value matches what you have typed,
which is what typing is for.

*Offer the possible values in a property field* turns the whole thing off, and
*Offer a class's instances too* is the second half of it.

### Sorting and grouping a base by it

A list of words is usually a list *in an order*. `status` reads seen, mapped,
started, attained, in progress, diverted, abandoned — a sequence — and sorting a
base by it alphabetically throws that meaning away.

So a base gets a third direction, **As listed**, beside A → Z and Z → A. It is
in every place a base is ordered from: the direction dropdown beside a **Sort by**
row, the one beside **Group by**, and the right-click menu on a table column,
where it reads *Sort as listed*.

Grouping matters as much as sorting here. A base grouped by `status` with its
groups running abandoned, attained, diverted is a list of stages in no
particular order; the same base grouped as listed reads as the sequence it is.

It is offered only where it means something — a `note.` property whose
characteristic gives **words**. An interval and a class have no order to be in,
and `file.` and `formula.` properties are not characteristics at all, so for
those the dropdown still has its usual two entries.

Three tiers, in this order:

1. the values the characteristic names, in the order it names them;
2. everything else, A → Z among itself — there is no declared order to put it in;
3. empty, last, which is where a missing value goes for any other sort too.

The groups of a grouped base fall into exactly the same three. A note holding
several values stands where its **first** named one does. Case is ignored, the
same way `possible values` already ignores it.

#### What the base file says

```yaml
groupBy:
  property: status
  direction: ASC
sort:
  - property: status
    direction: ASC
declaredOrder:
  - status
declaredGroupOrder: status
```

`declaredOrder` is a list, because a base may sort on several properties;
`declaredGroupOrder` is one name, because it groups by one. They are **separate
keys on purpose**: a base may perfectly well sort by `status` as listed while
grouping by it A → Z, and one list could not tell those two apart.

**The direction cannot say so itself.** Obsidian's own reader accepts `ASC` and
`DESC` in a sort row — and in `groupBy` — and silently drops anything that says
anything else, so a base claiming a third direction would lose that row the next
time it was opened. The row therefore stays a real, valid sort, and separate
lines on the view say which of them are in declared order.

Two things follow, both good. `direction: ASC` beside the marker reads as what it
is — ascending, in the order declared. And with this plugin disabled, or with the
setting below turned off, the base **still sorts and still groups** — by A → Z,
the thing the file actually says — rather than losing either altogether.

*Order by the way values are listed* turns the whole thing off. Nothing is
written by turning it off; a base already carrying either marker keeps it.

## Renaming a value

`status: implemented` should say `completed`. Twenty-one notes carry it, the
word `implemented` also appears under `category` on a few others, and it is
written in a dozen sentences.

A search and replace changes all of that. This changes the twenty-one.

**Right-click the value.** `status: implemented` in a note's properties offers
`Rename "implemented" everywhere…`, which is where you are standing when you
notice it needs renaming.

**And in `possible values` on the characteristic note** — the list you edit when
you change your mind about a value. The key there is `possible values`, not
`status`, but the note *is* the characteristic, so the same item appears.

The same thing is on a characteristic chip in the panel — right-click it for
`Rename a value of status…` — and in the command palette as **Rename a value of a
characteristic**.

Whichever way in, you say what it becomes and are told the extent before anything
happens:

```
"implemented" becomes "completed" on 21 notes, possible values
and 2 defaults cells, on the next Update.
```

Nothing is written there. The rename becomes part of the ordinary Update plan,
with a line per note and a diff behind each one.

### From the note

**The item joins Obsidian's menu, it does not replace it.** *Edit*, *Copy* and
*Remove from list* are still there, with the rename in the section below them.
Obsidian hands out one menu per right-click and everyone adds to the same one, so
there is never a second menu.

Only values of a property some characteristic declares, and never the property
**name** — that menu is Obsidian's too, and it is a good one.

**Select the text first and the right-click is Electron's**, so copy and paste
still work. That is the whole of the deference, and it is enough: an empty value
has nothing to rename and falls through on its own, which leaves the case you
asked for — right-clicking a value that is simply sitting there. Ctrl+V still
pastes, and the setting turns the whole thing off.

A list offers the entry you clicked. If the click cannot be pinned to one entry,
every value on that property is offered instead — one more line to read, and it
cannot be wrong. A value written as a link offers nothing, because Obsidian's own
menu is the right one for a note; nor does an interval like `[0, 10]`, which is a
range rather than a word.

The values come from the note's frontmatter, not from the markup around it. That
is the whole reason it is robust: Obsidian's value markup differs per property
type and changes between versions, so the DOM is asked the one question it has
answered reliably since 1.13.7 — *which property row is this* — and the note
answers the rest.

*Right-click a property value to rename it* in the settings gives the gesture
back to Obsidian.

### What moves

Three things, and they are one rename:

| | |
|---|---|
| the notes | `status: implemented` becomes `status: completed`, on every note, class note and template that holds it |
| the characteristic | the entry in its `possible values` |
| its defaults table | any of its four value cells holding it |

The characteristic note is not an afterthought. Leaving `possible values` saying
`implemented` would turn every note the rename just moved into a
[conflict](#possible-values) — the rename would have created twenty-one problems
by fixing one.

### What does not

**A value under another characteristic.** The rename is scoped to one property
key. `category: implemented` is a different value that happens to be spelled the
same, and it is not touched.

**A word in a sentence.** Only frontmatter is read.

**A link.** `status: "[[implemented]]"` names a note, and renaming a note is
Obsidian's job — it rewrites every link pointing at it, which is the one thing
this cannot do. Asked to rename a link, the modal says so and sends you there.

Case is ignored when matching and taken from what you typed when writing, so a
note saying `Implemented` moves with the rest, and renaming `idea` to `Idea` is a
real rename that works.

### What it says instead

The old word may also be written inside a base filter, or in the prose of a note.
Neither is rewritten: a base filter is an expression and a sentence is prose, and
replacing text inside either is exactly the fuzzy edit this feature exists to
avoid. They are **named** instead, as an insolvable discrepancy, and what to do
about them is yours.

**This is only ever about the text.** A note carrying the old value as a property
is renamed like any other — the same note can be renamed *and* reported, because
its `status:` moves and the word in its second paragraph does not. Opening the
report shows the lines still carrying the word, with their numbers, so the two
are never confused.

The note where you worked out the name is the clearest case: it is full of the
old word on purpose, and rewriting it would destroy the record of the decision.

### A rename you made yourself

Editing `possible values` by hand is the natural way to change what a
characteristic allows — and it strands every note still holding the old word.
Each of them would be reported as a value that fits nothing.

So they are gathered instead. A value carried by **two or more** notes that the
characteristic no longer allows is reported as **one** discrepancy —
`"implemented" — on 21 notes, no longer a possible value for status` — with the
same button on it. Answering records the same rename, and Update carries every
note across.

Where the list gives it away, the answer is suggested: a word the characteristic
now allows that **no note anywhere** uses is what a rename looks like from the
outside. One such word is evidence; two is a guess, and no suggestion is offered.

**One note carrying a disallowed value is a typo, not a rename**, and stays
reported as itself, naming the note. Two or more is a shape.

## In base queries

The same hierarchy answers questions inside any base. Nine functions are added
to the Bases formula language:

Any of them can be asked about a **file** as well as a name, so
`file.hasA(this.file)` in a base read against a note means "reaches the note I am
looking at through a component field".

```
file.isA("Person")                    an instance of Person, through its class's chain
file.hasA("Coding")                   reaches Coding through a component field
file.inheritsFrom("Person")           a subclass of Person, following `type of` only
file.ancestors()                      everything above it by either relation, nearest first
file.isADistance("Person")            how many hops along the `is a` chain, or null
file.hasADistance("Coding")           the same, through component fields
file.inheritsFromDistance("Person")   the same, through `type of`
file.views()                          the bases this note is looked at through
file.classBase()                      the generated base this note is seen through
```

Three streams, never mixed — and each carries a distance, so
`<fn>Distance(X) == 1` is "names X in its own property" in all three.

```yaml
filters:
  and:
    - file.isA("Person")
formulas:
  lineage: file.ancestors()
  depth: file.isADistance("Person")
```

`ancestors()` is a list, so it groups the way tags do; `isADistance()` is a
number, so it sorts — and `file.isADistance("Person") == 1` is "names Person in
its own `is a`", which is what [Exact matches only](#exact-matches-only) writes
into a class base.

**A note names only its direct parent.** `Sheng Lam` says `is a: "[[Artist]]"`
and nothing more; `file.isA("Person")` still finds it, because `Artist` is a
`type of` `Person` and the chain is walked at query time. This is what removes
the hand-maintained transitive closure — `is a: dog, mammal, animal` — that
`OOF 0.1` needed.

The two relations **compose in one direction only**: `x isA T` holds when
`x --is a--> C` and `C --type of--> … --> T`. So `is a` does not chain through
itself — a class-to-class link written as `is a` inherits nothing. Write it as
`type of`.

Parents may be wikilinks or bare text in the same property, aliases and headings
are handled (`[[Person|people]]`, `[[Person#Traits]]`), matching is
case-insensitive, and a parent with no note behind it still works as a name.
Cycles terminate.

*Is `Artist` itself an Artist?* By default no — a class is not one of its own
instances. **Bases → A class is its own instance** turns that on, at distance 0.

> Four of the six were a separate plugin, **Bases Is A**, until 2026-08-17.
> They read the property names configured here, so there is nothing to keep in
> step. `file.views()` joined them 2026-09-01, `file.classBase()` 2026-09-03.


### When a base stops naming anything

Rename a characteristic, or a class, and a query that still uses the old name
goes on being perfectly valid and stops being **about** anything. That is the
worst shape a failure can have, because a base with no rows in it looks exactly
like a class with no instances yet.

Every `.base` in the vault is read for the names it depends on, and a name
nothing answers to is raised as a **flag**:

```
"maturity" is queried by 19 bases, and is not a property any more
"Location" is queried by 2 bases, and is not a class any more
```

- a **class** answers if a class of that name exists
- a **property** answers if a characteristic note defines it, *or* any note in
  the vault carries it — a base naming a key nothing declares still matches, and
  that is [a different flag](#how-it-works-in-three-steps)'s business

One row per name, however many bases hold it, with every path named and the
lines themselves under **see the change**. Where the base is one this plugin
generated, the row says so, because *Reset from the class* rebuilds the filter —
at the cost of every view you have built in that base.

**Nothing here is ever rewritten.** A filter is an expression, and replacing a
word inside one is the fuzzy edit this plugin refuses everywhere else.

What is read, and what deliberately is not:

| written | read as |
|---|---|
| `file.isA("X")`, and the other five | the class `X` |
| `note["cover image"]` | the property `cover image` |
| `note.cover image` as a whole key or value (`columnSize`, `image`) | the property `cover image` |
| `order`, `groupBy.property`, `sort[].property` | that property, bare names included |
| `file.name`, `formula.x`, a bare `file` | nothing — not a note's properties ([Obsidian's own rule](https://help.obsidian.md/bases)) |
| `note.x` inside an expression with an operator in it | nothing — a dotted id may contain spaces, so there is no telling `note.cover image` from `note.cover` followed by something else |

Names are matched **case-insensitively**, which is not merely cautious:
Obsidian falls back to a case-folded match when it looks a property up, so
`note["TYPE OF"]` really does find `type of` and really is not dead.


## `views` and `class views` — what a note is looked at through

A class names the bases — and, past a `#`, the view inside one — that its notes
are seen through. There are **two lists, because there are two audiences**:

```yaml
# Project.md
views:                                      # for the instances of Project
  - "[[Improvement Base.base#dynamic project]]"
class views:                                # for the subtypes of Project
  - "[[Project Base.base#the subtypes]]"
```

`file.views()` answers with both, and **nothing is ever written into a note to
say so**. Every note carries both keys empty the way it carries an empty
`characteristics:`; what it inherits is not copied into it.

### The two streams differ by one edge

| | starts by crossing | then climbs | reaches the declaring note |
|---|---|---|---|
| `views` | `is a` | `type of` | **no** |
| `class views` | — | `type of` | **yes** |

`class views` is not a hidden `is a` being added — it is the ordinary `is a`
being **dropped**. Both exclusions then fall out of the vault's own shape, with
no rule stating either:

- a class note has an empty `is a:`, so it never receives the views it declares
  for its instances;
- an instance has an empty `type of:`, so it never receives the ones declared for
  subtypes.

The asymmetry in that last column is not a choice either. `type of` is reflexive
by nature — a class is a kind of itself — where `is a` is not, since a class is
not an instance of itself.

With both lines above on `Project`:

| note | `views` | `class views` |
|---|---|---|
| a note that **is a** Project | yes | no |
| a note that is an Obsidian Plugin, a **type of** Project | yes | no |
| `Project` itself | **no** | yes |
| `Improvement`, a class that is a **type of** Project | no | yes |
| a generated `Project Template.md` | yes | no |

The template really does carry `is a: [[Project]]`, so it is an instance by the
walk — which is right: a template should show what the notes made from it will
show.

### Pinning a dashboard to one note

Put it in **`class views`**. A plain note has no subtypes, so a `class views` on
it reaches exactly itself.

### The rest

Entries are deduplicated on the link as written and placed by the **nearest**
naming across both streams, so one view named twice is one view. They are
returned as links — a base can display them, and
[Dynamic Viewer](../dynamic-viewer/README.md) draws them as tabs.

Both spellings resolve: `[[Improvement Base.base#dynamic project]]` and
`[[Improvement Base]]`. Obsidian resolves a bare wikilink to `.md`, so the
extension is tried as a fallback — a note of that name never wins over a base.

The properties are named by **Settings → Views property** and **Settings → Class
views property**; emptying either turns that half of `file.views()` off.

## `component fields` — the other stream

`is a` is one way a note gets its metadata. A **component field** is another, and
it is named.

A class's `component fields:` lists characteristics the way `characteristics:`
does — same spelling, `[[∘ type]]` — but the properties it names hold a **class**
rather than a subject. Fill one in, and the note takes on everything that class
carries.

```yaml
# Goal.md
characteristics:
  - "[[∘ active priority]]"
component fields:
  - "[[∘ type]]"
  - "[[∘ subject]]"
  - "[[∘ is sub goal]]"
```

```yaml
# Write the parser.md
is a: "[[Goal]]"
active priority: 10
type: "[[Effort]]"          # -> now carries checkpoint, everything Effort carries
subject: "[[Obsidian Plugin]]"   # -> and language, repo, …
is sub goal:                # left empty: it is not one
```

The point is what it replaces. Without it, "an effort about coding" has to be a
class — `Coding Effort` — and every combination of two axes is a class, so the
tree grows by multiplication. With it there is one `Goal`, and the axes are
fields.

### The tag is the only difference

A characteristic note carries **`#characteristic`**, or **`#componentfield`**
where some class lists it under `component fields` — one of the two, never both,
and Update enforces it on every characteristic note in the folder.

**Which one is derived, not read.** A characteristic is a component field because
a *class* says so; the tag reports that. Reading the tag instead would make it a
second declaration, free to disagree with the class that declares it — so moving
a characteristic between a class's two lists swaps the tag on the next Update,
without touching the note.

Everything else about the two is identical, which is the point: same folder, same
`∘ ` prefix, same five frontmatter fields, same defaults table, created by the
same action. The tag is what a search, a base or a graph filter can see.

The tag leads the frontmatter, the way `tags: [class]` leads a class note.
Removing one takes only that tag off — your own tags on the note are untouched,
and only frontmatter is read, never a `#characteristic` written in prose.

### A class a field permits is usually one you should tag

The classes a component field holds are the obvious candidates for
[`#component`](#class-and-the-four-tags-that-close-a-pipeline) — you are
composing with them, which is what the tag means. **The plugin will not tag them
for you**, because being *allowed* in a field is not the same claim as never
being instantiated, and only you know which classes that is true of. The
converse is `#whole`: a class a field structurally admits but that you never
want composed, which is the one shape that tag can be violated in.

### What is inherited, and what is not

**The fields are inherited; the values are not.** A subclass of Goal carries all
three fields, exactly as it carries Goal's characteristics — same walk, same
rule. What filling one *leads to* is a fact about the note, not about its class,
so two instances of one class legitimately expect different properties. That is
the only place in this plugin where that is true, and it is the feature.

A template therefore carries the fields, **empty**, and nothing they lead to: a
template is the shape of an instance before any of its components have been
chosen.

The walk is a **fixed point, not one pass**. A component class may declare
component fields of its own, and those become fields on the note, which the note
may fill in turn.

### `possible values` means something else here

On an ordinary characteristic, a class in `possible values` asks for **an
instance of** it. On a component field it asks for **that class or any `type of`
it**, because the value *is* a class:

```yaml
# ∘ subject.md
possible values:
  - "[[Coding]]"       # accepts Coding, Bug, Obsidian Plugin, …
```

Which reading applies is decided by the classes that list the characteristic —
that is where a component field is declared — so one characteristic note needs to
say nothing about it.

Two consequences follow. The value field **offers the subclasses**, which is the
documented exception to [don't enumerate a type](#possible-values): a component
field's answer set is closed and small, and `[[` does not stand in for it. And a
component field with **no** `possible values` still demands a class — a value
naming nothing hands the note no characteristics and looks exactly like a field
that was never filled in, so it is reported.

### `file.hasA()`

The two streams are queried separately, and neither can see the other:

```
file.isA("Effort")        # its `is a`, then the `type of` chain above it
file.hasA("Effort")       # its component fields, then the `type of` chain
file.hasADistance("Coding") == 1   # a field names Coding itself
```

`hasA` is `isA` with a different set of seeds and nothing else changed, so a
distance of 1 means the same thing in both. **The root is not seeded here**:
everything is implicitly a root note, and nothing implicitly *has* one — an empty
component field means the note does not have that component.

The property is named by **Settings → Component fields property**; emptying it
turns `file.hasA()` off.

## `file.classBase()` — the base a note is seen through

`views` says which bases a class *chooses* for its instances. `file.classBase()`
answers the plainer question underneath it: **which generated base holds this
note?**

```yaml
formulas:
  its base: file.classBase()
```

It returns a **link to one `.base`**, or null:

| the note | what comes back |
|---|---|
| `Person`, a class with a base | `Person Base.base` — its own |
| `Jess`, who **is a** Person | `Person Base.base` — their class's |
| `Hokusai`, an **is a** Artist | `Artist Base.base` — the **nearest**, not Person's |
| `Sculptor`, a **type of** Artist whose own base was trashed | `Artist Base.base` — the chain above it |
| a note that is nothing | null |

Nothing is written into a note to say so, exactly as with
[`views`](#views--what-a-note-is-looked-at-through) — the answer is the
`is a` chain read at query time, and then the `type of` chain above a class,
which is what lets a class with no base of its own fall back to its parent's.

**Existence at the generated path is the whole test.** A base of your own that
happens to end in ` Base` is never claimed as a class's, the dynamic base is
never returned — it belongs to a selection rather than to a class — and
changing **Bases folder** or **Base suffix** moves what counts, the same way it
moves what [Update](#generated-bases) would write.

The link is spelled `Person Base.base`, extension included, for the reason a
`views` row is: Obsidian resolves a bare wikilink to `.md` first, so
`[[Person Base]]` would find a note of that name before the base beside it.

**One base, not a list.** A note that names two classes at the same distance
takes the first its `is a` names — *the* base of a note is one thing to open,
and a column of two links is not something a dynamic view can follow.

## Editing costs you nothing

Panel edits are **kept as you make them**, in the plugin's own `data.json`.
There is no Save button to forget and no state where an edit exists only in
memory — close Obsidian mid-thought and it is all still there.

**None of it touches a note.** The only thing that writes to your vault is
**Update**.

- a header badge reads *pending* whenever there are edits the vault has not been
  told about
- **each class carrying one wears the same badge**, and hovering it lists the
  rows and what each would become — `type of: Goal → empty`
- **Discard** throws those edits away — again, no note is touched
- an edit that ends up matching your notes again stops being an edit, so the
  badge clears on its own

*Pending* is deliberately not *unsaved*: your edits are always saved. What they
are not yet is **applied**.

### A draft holds only the rows you touched

Edit `views` on a class and the draft records `views` — nothing else. Every
other row keeps reading from the note, so a change made to that note somewhere
else is still there when Update runs.

This matters because **an emptied row and a row that was never filled in look
identical**. A draft that claimed all five rows would quietly put its own idea
of the other four back, and the one shape that idea can take is *empty*.

Clearing a row on purpose still works and is a different thing: removing the
last chip records that row as explicitly empty, and Update writes it.

## Update is a preview, not a button that fires

Editing the panel changes nothing on disk. **Update** builds a plan, shows every
action and every conflict, and writes only once you confirm. Applying a plan
clears the drafts it came from.

**Every file in the plan explains itself.** Each entry gives the file, and under
it a line per thing that will change:

```
Update "Artist" — characteristics
Obsidian/Notes/Artist.md
  │ characteristics — domain, medium  →  domain

Update instance "Sheng Lam" (+2)
Obsidian/Notes/Sheng Lam.md
  │ Add, empty: medium, children — carried by Artist.

Create base for "Artist"
Obsidian/Bases/Artist Base.base
  │ Table of everything that is a Artist, templates excluded.
  │ Columns: file.name, domain, medium, children
  │ Created once — from then on it is yours. Update leaves it alone;
  │ Class base › Reset from the class is what rebuilds it.
```

An object property shows **before → after**, and a property the note was missing
says so. A base only ever appears here as one being **created**: the plan has no
way to overwrite an existing base at all.

Writes go through Obsidian's `processFrontMatter`, so **a note's body is not
touched** — with four named exceptions, each of them a line located at write time
so everything around it comes out byte-identical: the defaults table appended to
a characteristic note that has none, the Templater block that names a new note,
a [renamed value](#renaming-a-value) inside a defaults table cell, a retired
`default value:` moving into the *All notes* row, and a table's columns being
brought up to date.

### Data is never destroyed

When a characteristic is dropped from a class, existing instances still carry
that property. The rule:

- the property is **empty** → it is removed
- the property **holds a value** → it is left exactly as it is, and listed as a
  **conflict** for you to resolve

Properties with no characteristic note behind them — `cover image`, `tags`,
anything of your own — are never touched on an ordinary note.

**Templates are the exception, and deliberately so.** A template is not a note
about something; it is the *shape* of one, and its shape is its class's to decide.
So a key in a template that no characteristic claims does not belong there:

| in a template | what happens |
|---|---|
| a Templater expression — any value containing `<%` | left alone, never reported. It is machinery, not data |
| a key nothing claims, **empty** | removed on Update, and the plan names it |
| a key nothing claims, **holding a value** | reported as a conflict, left untouched |
| a value that breaks its characteristic's `property type` or `possible values` | reported — a default in a template reaches every instance made from it |

That is why `created: <% tp.date.now() %>` survives while `poopoo:` does not.

### And the same on ordinary notes

A note is what its class says it is, so a field its class does not declare is
reported there too — same split: empty is removed, populated is reported and left
alone.

**Native attributes** are the properties the class system has no opinion about.
Nothing in one is ever flagged, and they are grouped under that heading in the
properties view. There are two halves, and only one of them is yours.

Obsidian's own — `tags`, `aliases`, `cssclasses`, `cssclass`, `publish`,
`permalink` — are native because Obsidian owns them, and there is nothing to
say about that. They are built in, they are drawn on the card without an ×, and
they are taken out of your list if they turn up in it.

Yours is the rest, on the card in the class panel and in
**Settings → Native attributes**:

```
cover image
```

`cover image` is his (2026-08-24) — the first entry that was a decision rather
than a fact, and exactly the decision this setting exists for: under this model
a property every Artist carries *is* a characteristic of Artist, and he has said
this one is not.

**Everything else is reported, `created` included.** A timestamp your template
wrote is still a property your class does not declare, and the model says what to
do about it: declare it. Adding `created` to the root class settles every note
that inherits from it at once. Silencing it would be hiding an incomplete model
rather than a nuisance.

The same goes for fields of your own — under this model, a property every Artist
carries **is** a characteristic of Artist. If you disagree in a particular case,
add it to **Native attributes**, which is what `cover image` is doing there.
Until you do, the property heads under *Classless attributes*, which is the
heading saying the same thing the flag says: nothing claims this.

> A class note is not an instance of anything unless it says so, so it inherits
> nothing — which means a `created:` on a *class* note is reported even after the
> class declares `created` for its instances. Give the class an
> `is a: "[[Note]]"` if you want it to carry what its own notes carry.

## The "Add property" button

**Settings → Hide the "Add property" button** takes it out of the properties
panel. What replaces it is a command — **OOF Class Manager: Add a property to the open
note** — which you bind to whatever key you like in Settings → Hotkeys.

The command **presses Obsidian's own button** rather than reimplementing what it
does. Adding a property is Obsidian's business, and a second implementation would
be one more thing to keep in step with its properties UI. So the button is hidden
rather than removed, and briefly made real again for the press itself, in case
anything positions itself against it.

No default hotkey is claimed. Every combination worth having is already yours,
and silently taking one would be worse than asking. Because of that, hiding the
button without binding the key would leave you with **neither** — so the settings
tab says which key it is bound to, and warns in orange when it is bound to
nothing.

## The class diagram

**Open the class diagram** — command palette, or the ribbon's *Class diagram* —
opens a second tab beside your notes: every class in the vault, drawn as a UML
class diagram. It is a *view*, not a note. Nothing is written by opening it, and
there is no file behind it.

It reads the same `picture()` the panel does, so the two can never disagree. What
the diagram adds is a **reading** — which of the vault's relations is which UML
shape:

| the vault | the diagram |
|---|---|
| a class note | a box |
| `type of` | **generalization** — a hollow triangle at the parent |
| `component fields` | **composition** — a filled diamond at the class that has the field |
| `characteristics` | the attributes compartment |
| what an ancestor declared | the second, greyed compartment |
| `is a` | a **count** under the box, not an edge |
| the class symbol | drawn before the name — a Lucide symbol as an icon, a character as a character |

**`is a` is deliberately not an edge.** In UML it is instantiation, not
generalization, and 151 objects hanging off `Goal` is not a class diagram — it is
`Goal`'s backlinks with boxes round them. So the number of instances is written
under the class, next to the number of subtypes, and the diagram stays about
classes. `type of` is the only relation this vault has *between two classes*, and
it is the one drawn as descent.

**A component field points at the class its characteristic permits.** A field is
a characteristic like any other; what says which class may fill it is that
characteristic note's own `possible values`. So `∘ effort` with
`possible values: [[Effort]]` draws an edge from every class carrying the field
to `Effort`, labelled `effort`. A field with no `possible values` is still a row
in the box, marked with the same diamond — but it draws no edge, because nothing
in the vault says where it would point.

### What the boxes say

A class with a note behind it is drawn plainly. The other two states are drawn as
what they are:

- **dashed** — no note yet, but the panel is holding a draft. Update will write
  it.
- **dashed and orange** — no note and no draft: a class named by someone's
  `type of` and by nothing else. That is the plan's dangling parent, and the
  class pointing at it is outlined too, so both ends of the fault are visible.

Neither is hidden. `scanClasses` records a named parent as a class whether a note
exists or not, and a diagram that quietly dropped the box would be the one place
in the system that tidies a fault away in the act of reading it.

### The five toggles

| | |
|---|---|
| **inherited** | the greyed compartment. Off, a box says only what its own note declares |
| **components** | the composition edges. Off, the fields stay as rows |
| **counts** | instances and subtypes, under each box |
| **root** | the implicit edge every class has to the root class |
| **follow** | draw only what the note you are reading is about |

**root** is off by default because it is true of every class at once: drawn, it
turns the diagram into a star about `Obsidian Note` and says nothing a single
sentence does not say better. Turned on it is a real edge — dashed, so it is not
mistaken for one you wrote — and it moves every class one layer down, which is
the honest picture of a vault that has a root.

**follow** is the diagram's version of the panel's *Follow the active note*, and
it uses the same five readings: open a class and you get that class, its
ancestors, its descendants, and whatever its component fields point at, one hop.
Everything else is left out. Clearing the chip beside the count turns following
off, since keeping it on would put the chip straight back.

### Getting around

Drag to pan, scroll to zoom towards the pointer, **fit** to see everything again.
**Find a class…** dims everything that does not match — a class matches on its
own name or on any characteristic it **declares**, so typing `location` lights
the classes that introduce it rather than the nineteen that inherit it. That is
the panel's rule for a characteristic note, kept here for the same reason: the
inherited half is a consequence, and a search that returned every consequence
would return most of the vault. It dims rather than redraws, so what you were
looking at does not move while you type.

Hovering a class lights it and everything it is joined to. **Clicking its name**
opens the note; ctrl-click opens it in a new tab. The box itself is not a link —
you land on one at the end of every drag, and opening from it would make panning
a way to lose your place.

### The layout

Classes are laid out in layers by descent: a class sits one layer below its
**furthest** parent, so an edge always points upwards and multiple inheritance
cannot leave a child level with one of its parents. Within a layer they are
ordered to sit near what they are joined to.

A `type of` cycle is survived rather than fixed — it is the discrepancy panel's
business to report it, so both classes are still drawn and both edges are still
there.

## Settings

Folders (`Obsidian/Notes`, `Obsidian/Characteristics`, `Obsidian/Templates`),
the template suffix (` Template`), the **characteristic prefix** (`∘ `), the five
property names (**Inheritance**, **Instance**, **Characteristics**, **Views**,
**Component fields**),
the bases options above, and **A class is its own instance** for the base
functions. The base characteristics themselves are
[not a setting](#class).

**Symbol property** for the mark before a class name; **Rate each class by what it adds** for the `+N` after it.

**Where a class's actions live** moves the icons off the cards into [one row above them](#or-in-one-row-above-all-of-them).

**A "Class base" button on the base's toolbar** draws [the Class base menu](#the-class-base-button) on a generated base.

**Offer the possible values in a property field** decides [what a value field suggests](#what-a-property-field-offers), and **Offer a class's instances too** — off — decides whether a
characteristic naming a class enumerates that class as well.

**Opening a note resets the selection** and **Several classes at once** both belong to [selecting classes](#selecting-classes-yourself).

One for the [defaults table](#the-defaults-table): **Every characteristic note
carries the table** — the one setting that has Update write into a note's body,
and the only reason to turn it off. *Strict defaults also override differing
values* was beside it until v2.79, when the **Value must be** column took over
what it said.

## Not yet

- **`property type` and `possible values` are checked, never enforced** — a value
  that contradicts either is reported as a conflict and left alone, because a
  value you typed is yours. The defaults table's three standing columns are the
  one thing that does get written, and you say in the row how far each one goes.
  Generated properties are created empty; Obsidian's own `types.json` governs how
  they are displayed.
- **One argument per call.** `file.isA("Artist")`, not
  `file.isA("Artist", "Writer")`; `file.isA("a") or file.isA("b")` says the same
  thing.

Built by Claude.
