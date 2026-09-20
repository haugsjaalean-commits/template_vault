---
is a:
  - "[[Digital Typewriter]]"
  - "[[App]]"
characteristics:
class views:
component fields:
type of:
views:
created: 2026-09-15 15:02
ext links:
related:
  - "[[Lifestreams]]"
note rating:
rating:
evolution: Charmander
garden:
life stage: current
tested:
originator:
---





This would function similarly to other digital typewriters, except it wouldn't have a screen. It wouldn't have folders either. All it would be is a place where the user can write characters. One character at a time. There is nothing more simple than this I think. The user can, of course, go back. If their fingers sense an error, they can erase it. But they have to trust their own ability to remember what their fingers did. 

I can imagine different implementations. In the very simplest version I can imagine, the whole text is contained to only one line. The user is constrained within this one line. There are no other files. There are no line breaks. There are no folders. There is only characters. One long list of characters. Each word that is typed is put into a database. Each word that is typed is put into a database. Each word is associated with a date and time. The program does not use one really long text file. Instead, it stores every single unique string of characters separated by spaces in a database. Each unique string will be associated with a list of instances. Each instance is simply a date and time. For the purpose of functioning as a normal text editor, when live editing, the last n number of words are kept in a live file. But everything is stored in the database. 

The way I see it, there is no way to go back in the text and change something already written. The only option is to delete. I consider the delete key simply as a special character. Maybe a line jump could also be a special character as well. I wonder if there could be any other special characters besides these ones. 

## The visual side of things 



It would have many different modes and possibilities. I can see it now. It is so beautiful. I could cry. 



## A branching tree of time 




I wonder if it would be cool to have a branching string of text instead of a purely linear one. I imagine that the user would be allowed to select a point in time in the past and start a new branch. 

If I decide that I think it would be a good idea to name branches, then the user can start a new branch without needing to go into the past, although it would still of course be the main point of the feature. Going into the past. interesting thing to do. 

### Thoughts on trees

I have previously mentioned my hate for trees. I hate trees for organizing information. If I implement this feature, will it be used to organize things? If I encourage the organization of information via the use of an immutable tree, then I will have committed a great evil indeed. 


## Ideas for the name

Streams 
Lifestreams 2
Consciousnessstreams
life plasma 
Ruisseleur 
Ruisseaux 
Ruisseau 


## New ideas



I don't think that words really have a place in the database. I think that it would be better to track every individual character that is typed. Each character has two main attributes: created time, and placement. Both of these things are set automatically on the creation of the character. By default, the placement is based on the created time of the character. However, the placement can also be set to a specific value based on any number of things. It can be determined by the specific word in the database that it wants come before or after. It can also be set to come before or after a specific time. Multiple characters can share the same placement. 

In addition to characters, there is also another table in the database: branches. While characters only have one placement, branches have two: a starting placement and an ending placement. A character on its own means the thing not matter which "direction" it's going in. However, the second that multiple characters are strung together, the meaning will change when the roder is reversed. Put simply, it is not possible to reverse an order if there is not order in the first place. That is why branches need a start and an end. 

A given placement can be attached to any number of other placements (this applies to placements for characters and for branches (start, and end)). This means that each placement is actually a list of other placements. This seems complex at first, because the placements are supposed to be the *order* of the text. However, it does not actually cause any problems. 

Example of how this would look in practice:
- ![[Excalidraw/Drawing 2026-09-17 09.36.16.excalidraw.md]]
	- Legend:
		- Capital: branch
		- Lowercase: character


N.B. I'm not sure that there is actually any utility in allowing individual characters to connect to multiple placements, seeing as I could just as well retype that character. There might be something useful here. To be seen I guess. 


