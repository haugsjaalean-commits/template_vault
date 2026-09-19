---
is a:
characteristics:
class views:
component fields:
type of:
views:
created: 2026-09-12 18:44
ext links:
related:
note rating:
rating:
evolution: Charmander
garden:
life stage: current
---
```python
# ─── PYTHON SLICING ──────────────────────────────────────────────────────────
#     s[start:stop:step]     start INCLUSIVE, stop EXCLUSIVE, step defaults to 1
#     works on list, tuple, str, bytes, range

s = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]

# 1. BASICS — stop is never included
s[2:5]          # [2, 3, 4]                            len == stop - start
s[-1]           # 9                  <- indexing, not slicing: gives the ITEM

# 2. OMIT A PART = "as far as possible that way"
s[2:]           # [2, 3, 4, 5, 6, 7, 8, 9]             from 2 to the end
s[:2]           # [0, 1]                               start to 2, excluding 2
s[:]            # [0, ... 9]                           whole thing (shallow copy)

# 3. NEGATIVE INDICES COUNT BACK FROM THE END        (-1 is the last item)
s[-3:]          # [7, 8, 9]                            last three
s[:-3]          # [0, 1, 2, 3, 4, 5, 6]                all BUT the last three
s[1:-1]         # [1, 2, 3, 4, 5, 6, 7, 8]             drop first and last

# 4. OUT OF RANGE IS CLAMPED, NEVER AN ERROR      <- the big difference from s[i]
s[5:2]          # []          start after stop -> empty, no exception
s[10:20]        # []
[1, 2][:-3]     # []          shorter than the slice -> empty, no exception
[1, 2][5]       # IndexError  <- indexing DOES raise

# 5. STEP SKIPS; A NEGATIVE STEP WALKS BACKWARDS
s[::2]          # [0, 2, 4, 6, 8]
s[1::2]         # [1, 3, 5, 7, 9]
s[::-1]         # [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]       reversed
s[::-3]         # [9, 6, 3, 0]
s[5:2:-1]       # [5, 4, 3]    note s[5:2] was [] — the defaults FLIP with step<0
s[8:2:-2]       # [8, 6, 4]
s[::0]          # ValueError: slice step cannot be zero

# 6. A SLICE OF A LIST IS A NEW LIST (items are shared — shallow copy)

# 7. SLICES ARE ASSIGNABLE AND DELETABLE (mutable sequences)
xs = list(s)
xs[1:3] = ['a', 'b', 'c']   # [0, 'a', 'b', 'c', 3, 4, 5, 6, 7, 8, 9]  length CHANGES
del xs[-3:]                 # [0, 'a', 'b', 'c', 3, 4, 5, 6]           remove in place
xs[:] = s                   # replace contents, SAME list object
# with an explicit step, the right-hand side must match the length exactly
```
