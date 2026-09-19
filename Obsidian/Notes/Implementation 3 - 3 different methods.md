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


It is a very bad idea for a component to be something that can be instantiated. This would lead to problems. For instance, currently, `Film` is a potential component of `Art`. A film is necessarily a piece of art. But, if I were to instantiate it, it wouldn't show up in the list of art. This wouldn't make sense. 

In response to this, I could say that not all films are art, and it is up to the user whether or not they classify them as such. Seeing things this way, we would not need the distinction between components and classes. 

---

The way I see things, I have three distinct options when it comes to utilizing components. 

## 1 - Free-for-all

In this method, classes and components are note differentiated whatsoever. Anything goes. 

## 2 - Strict and loose components

There is a clear distinction between classes and components. The distinction is made with `#class` vs `#component`. A component cannot inherit form a class, and a class cannot inherit from a component. However, a class can still be used as an input in a component field. Basically, this is the same as the *free-for-all* method, but there is the option of having a component which can never be instantciated. 

## 3 - Clear separation between components and classes (current implementation)

This is the same as *Strict and loose components*, but classes cannot be input into component fields. This means that the user has no choice but to use components if they want component-like behaviors. 


## Which one is the best?


Deciding between these different methods is no easy task. They all have their advantages and disadvantages. I think it's best to proceed with the process of elimination. Which one is the worst? I think it's #3. It is the one that locks the user into the clearer structure. Getting out of this structure one you're in it is very hard. Weaving it into other structures is also hard. A user has to decide if they think a class or component will ever have any other relationship with any other class or component. They are both in separate lanes and they must not touch each other. This is heavily restrictive. 

The second worst option would have to be #2. While it technically provides more options than #1, I believe that anyone choosing the option of making a component would be wrong. If someone makes a component, they are saying "this thing cannot exist if it is not with this other thing". I don't believe that it is ever possible to say that with certainty about anything. A concept is an infinite thing. There is no way to limite it to just one existence. I cannot say with any certainty that another class won't come along and want to connect to one of my components but be stopped because they don't have the same type (one is a class and the other is a component). In this case, the class would have to decide if it wants to leave its birth type and become a component just to be with the other component. But, if it does this, it will surely have to give up the connections it already has with its fellow classes. ==This tragic story of heartbreaking decisions is why I don't want to limite connection. Connection is the point of life. #1 wins: the free-for-all. No connections are forbidden.== 

Basically, my reasoning for #2 being bad revolves around the idea that I have no way of determining connections. If I believe that it is possible for one thing to exist without another thing but also exist with that thing, then it must necessarily be possible for all other things to exist with all other things. 

I actually disagree with what I have just been saying. I think the use of components is a decision that has more to do with the concept of abstract classes. It is not possible to instantiate something that is abstract. But is there a connection between things that are abstract and things that are components? I think the connection is as follows: when something is a component, it is abstract. When something is abstract, its children are sub types and not instances. 

