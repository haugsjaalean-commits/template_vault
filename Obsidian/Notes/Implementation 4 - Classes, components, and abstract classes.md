---
is a:
characteristics:
class views:
component fields:
type of:
views:
created: 2026-09-07 07:12
ext links:
related:
note rating:
rating:
evolution: Charmander
garden:
life stage: current
---

There is a question I was thinking about: how can I determine whether I should be instantiating or sub-classing? I think that the answer to this question is quite simple. I believe that all I have to do is ask myself whether or not the new note I want to create *can* be a subclass. If the answer is yes, then it *should* be a subclass. ==Even if it would technically make sense to create an instance with the same name, the sub-classibility wins out.== 

Interestingly, ==if the idea for the name of the instance is the same as the idea for the name of the sub-class, it means that the class is **abstract**==. We can create different types of it, but we cannot instantiate it. 

How do these ideas fit into my thoughts on *classes* vs *components*? I think that, earlier, I was confusing the concept of *abstract class* with the concept of *component*. The fact of the matter is that it doesn't make sense to instantiate certain things. This doesn't really have to do with whether or not it is a component or a class. It also does not have to do with grouping something into an arbitrary *group*. If I say that something is abstract, I am simply saying that instantiating it doesn't make sense. The whole point of my system is to accurately document and enforce my own *sense*. *Abstract*, is just another way for me to tell a story. There is no right or wrong way to tell a story as long as it doesn't affect another thing's own story. The story is self-contained if you will. 

The problem with the story I was trying to tell with components is that it *does* affect the stories of other things. When I say that something is a component, I am limiting the connections that it can have with other classes. This means that I am impinging the stories of other things. If I say that something is a component, I am limiting the connections between classes. If I say that something abstract, I am not limiting the classes that can connect to it; I am only limiting the types of instances that can be created. The whole point of the class system is to describe what we can and can't do with instances. In other words, I think that I should try to leave as many options open for creating classes, and the definitions I give of the classes are the stories that I use for creating instances. The story of the classes should be as open as possible. 

## Takeaway 


Instead of implementing components (which would only limite things), it is a better idea to implement the idea of abstract classes. Ideally, it would be enforced in the logic and marked by the `#abstract` tag, but I can do it loosely with naming without having to write a single line of code. Components will completely cease to exist. Anything can be input into a component field, and the "components" can be instantiated whenever they want (as long as they are not marked as `#abstract`). 

To me, this makes perfect sense. I had said before that it didn't make sense to me at all to instantiate components, but I wasn't thinking about things in the right way. If we simply think about components as parts in a vehicle, it makes a lot of sense. It's obvious that the part can exist without the vehicle (`is a`), but it can also exist as a part of the vehicle (through a component field). I see no reason to limite the ways in which things can exist. If this means that I have to open up my base queries to `isA()` and `hasA()` that just means that I am seeing more objects and with more context. This is great! 

I think that the reason that I was confused about this is because, as I already said, I was getting confused by the separate idea of *abstract classes*. I saw clearly that there should be some classes that should never have instances. When I thought about this, I thought that it had something to do with the idea of components; in reality, they are separate ideas. I had thought that abstract things where components or vice versa. In reality, *abstract* and *component* are two independent axes. I was confounding these two things. I see now that they are distinct. 

One of the things that I was confused by was the naming of my own classes. Things like `Film` and `Anime` inherit from `Domain`. Because of their names, I thought that they were maybe things that could be instantiated. But, if I had named them more truthfully, I would have said something like `Film Domain` and `Anime Domain`. Seeing these names, it is more clear that they cannot be instantiated. I am not saying that they should be named like this, because it is indeed quite ugly. What I'm saying is that I think it's important to always keep in mind what a thing really *is*. If I do this I will become less confused. I had thought that I should put a instantiation cap on them with `#component` because it wouldn't make sense for a `Film` to exist outside of `Art`. But, in reality, there was never even the option to create a `Film`. There was only ever the option to create a `Film Domain`, but this wouldn't have made sense because it's abstract. 

### More thoughts 

I would suggest that it actually might be a good idea to have components, just in a different way from before. There will be two new tags: `#component` and `#abstract`. Neither of these replace `#class`. `#class` stays for all classes, but the other two can be added on as well. If something is abstract, it means that it cannot be instantiated, nor can it be used as a component. This tag would be saying that its characteristics can only be accessed through a non-abstract sub-class. `#component`, on the other hand, tells a different story: this tag means that the class cannot be instantiated, but it *can* be used as a component. 

Both of these tags say nothing about what sorts of connections another note class can have with this class. They only dictate the shape of instances. This aligns perfectly with what I said before about leaving the door open to do anything with classes and use that to shape instances. If I'm going to add `#component` and `#abstract`, I might as well also add `#whole`. This new tag would say that the class can be instantiated but cannot be used as a component. A class containing none of these three tags can be instantiated or used as a component. 

I think that this implementation makes a lot of sense all things considered. It follows the same shape that I already have with `isA()`, `hasA()`, and `inheritsFrom()`. There are three modes of transmitting information, so it only makes sense to have individual ways of controlling the flow through these different informational rivers. I control the flow starting at the level of classes. This design feels elegant to me. 

## Prompt 

I had previously told you to implement a strict distinction between classes and components. Since that time, I have conceived a new implementation of this feature. Previously we replaced `#class` with `#component`. Instead of this, I want all classes to maintain the `#class` tag, and I want there to be four optional tags that classes can also have on top of `#class`:
1. `#abstract`: The class can be neither instantiated nor used as a component (blocks the `isA()` and `hasA()` pipelines). This simply exists to prevent me form needing to use `#component` and `#whole` at the same time.
2. `#component`: The class can only be used as a component and cannot be instantiated (blocks the `isA()` pipeline).
3. `#whole`: The class cannot be used as a component (blocks the `hasA()` pipeline).
4. `#Final`: The class cannot be sub-classed (blocks the `inheritsFrom()` pipeline). 

These tags can be used in unison to block different pipelines of information. If none of them are present (the note only has `#class`), then all of the pipelines are open. 


