---
is a:
characteristics:
class views:
component fields:
type of:
views:
created: 2026-09-12 17:54
ext links:
related:
note rating:
rating:
evolution: Charmander
garden:
life stage: current
---




```python
# ----------------- How it works -----------------
[returned_value if condition else alternative_value for i in number_of_times]
# or 
[returned_value for i in number_of_times if condition]
# N.B. These two syntaxes CANNOT be mixed.

# ----------------- Example----------------- 
[self.layout().itemAt(i).layout() if self.layout().itemAt(i).layout() is not None for i in range(self.layout().count())]
```



