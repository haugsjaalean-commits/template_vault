---
is a:
characteristics:
class views:
component fields:
type of:
views:
created: 2026-09-07 07:11
ext links:
related:
note rating:
rating:
evolution: Charmander
garden:
life stage: current
---

I think that components should be able to inherit form classes (they already do seeing as they inherit from Obsidian Note), but classes should not be albe to inherit from components. This is because, if a class inherits form a component, then we would be able to instantiate something that was never meant to be instantiated. On the other hand, there are no problems caused when a component inherits characteristics from a class. It would allow for more complexe and free implementations of components. For instance, `Time Sensitive Todo` could inherit form `Calendar Event` even though `Calendar Event` is a class and not a component. I don't see this causing any problems. The only problem I see is that a base searching for calendar events would have to be looking for both `is a` and `has a` relationships. This could get messy. 

My final answer (at least for now) is that I think that there should be no crossover at all between components and classes. That means no inheritance. This means that, in order to maintain consistency, components should not inherit from the root note. They can still be instances of the root note, but they will not inherit. This doesn't really change anything. 
