---
is a:
  - "[[Sub Goal]]"
  - "[[Code]]"
characteristics:
class views:
component fields:
type of:
views:
created: 2026-09-07 13:03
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
tested:
dead: false
category:
subject:
active priority:
difficulty:
payoff:
activity:
goal type:
  - "[[Project]]"
working towards:
  - "[[Connection Detector]]"
---



```python
# `this_note` refers to the current active file
# `note` refers to the note in question 


detect_connection()


has_connection(connection:str) -> bool:
	for i in range(len(this_note.backlinks))
		if detect_connection(this_note.backlinks[i]).contains(connection):
			return True
	return False
```



