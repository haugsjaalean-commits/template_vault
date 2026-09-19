---
is a:
characteristics:
class views:
component fields:
type of:
views:
created: 2026-09-07 07:10
ext links:
related:
note rating:
rating:
evolution: Charmander
garden:
life stage: current
---




I think that the difference between classes and components should be made explicite. This is because I don't think that it ever actually makes sense to instantiate something that is also being used as a component. This would be a very strange behavior indeed. 

## How to implement

I suggest that a new tag be added, `#component`, and that this tag be used for all components. Components will work the same as classes except that they won't have templates, which effectively means that they cannot be instantiated. If someone tries to instantiate a component, it will be a discrepancy. Furthermore, it is impossible for a class to be a type of a component and vice versa.

