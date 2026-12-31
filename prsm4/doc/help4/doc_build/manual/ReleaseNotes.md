> For AI agents: the complete documentation index is available at /doc/help4/doc_build/llms.txt, the full documentation bundle is available at /doc/help4/doc_build/llms-full.txt.

# Release Notes

## Version 4.0 January 2026

It is now five years since PRSM was first released and during that time, many new features have been added.
However, some of the coding was showing its age, and newer ideas and software have become available.  We have therefore taken the opportunity to rewrite substantial portions of the code, making PRSM more stable, faster and easier to use.  Despite these internal changes, PRSM looks much the same as before and older maps, even back to version 1, are still readable by the new version.

In addition, a few new formatting features have been added:

- As well as straight and curved links, links can be shown in 'city block' or 'taxi' style (made up of horizontal and vertical segments) or from rounded segments.
- Factors can have double borders
- Background rectangles can be fitted around factors and expand and contract as the enclosed factors are moved

## Version 3.3, September 2026

PRSM now has a built-in 'chatbot' , the AI Help Assistant, that can help you with questions and
tasks related to using the software. The Assistant knows about how to use PRSM and a little about
Participatory System Mapping and how to do it. You can ask it questions in natural language, and
it will respond with helpful information. The Assistant is available by clicking on a button at
the bottom left of the map:![AI Help Assistant button](/doc/help4/doc_build/images/aiAssistantBtn.png).

The retention policy announced in the previous version has now been implemented.

## Version 3.2, May 2026

Maps created in PRSM are stored in encrypted form on our servers and can be accessed from any web
browser using the room ID. As the number of stored maps has grown (now over 18,000), storage costs
have increased. To manage this, we are introducing a new retention policy:

- Inactive maps: Any map that has not been accessed for 6 months will be deleted.

  To keep a map, simply look at it before the end of July 2026. Viewing it is sufficient; no
  edits are required.

- Exceptions:

  Maps marked “Read Only” will never be deleted, so they remain available for archival use.

  Maps with only one factor or no factors (typically trial maps) will be deleted after 1 month
  of inactivity.

You can also save a copy of any map to your computer as a
`.prsm`
file, which can be reopened in PRSM at any time (see [Opening and Saving Maps](/doc/help4/doc_build/manual/Files.md#returning-to-previous-maps)). Contact us at
[[prsm@prsm.uk](mailto:prsm@prsm.uk)](mailto:prsm@prsm.uk)
with any concerns.

New: Project map collections. If you have a number of related maps, you can now group them
together into a project collection. This allows you to manage and share the maps as a single unit.
You can create a project collection from the top bar. See [the Projects menu](/doc/help4/doc_build/manual/Files.md#returning-to-previous-maps)
for further details.

## Version 3.1, March 2026

New: You've always been able to drag Factors to rearrange your map. However, links between Factors
used to run directly from one to another.

This meant that if two Factors were in opposite corners, the link between them would cut straight
through the middle of the map. That could make the map look cluttered and the links difficult to
follow.

In this new version, you can drag links to make them bend. For example, you can pull the middle of
a link so it curves around the edge of the map instead of crossing the centre.

This helps keep the map clearer and easier to read, and can also improve how it looks.

If you are running PRSM [locally on an intranet](/doc/help4/doc_build/manual/Advanced/RunningLocally.md) locally on an intranet,
there is an updated container with the latest version of PRSM that you should use.

## Version 3.0, February 2026

New: You can now ask an AI to generate a first-draft description of the map, which is displayed in
the Map Description panel. To open the panel, click on the small grey button on the left edge of
the map area and click on the 'Sparkle' ![Sparkle Icon](/doc/help4/doc_build/images/sparkleIconWhite.png) icon. The AI will analyze the factors and links in the map and generate a summary of its contents.
This can be useful for getting an overview of a complex map or for sharing a summary with others
who may not have time to explore the map in detail.

Similarly, you can ask the AI to generate first-draft descriptions of individual factors and
links. To do this, click on a factor or link to open its pop-up dialog and click on the 'Sparkle' ![Sparkle Icon](/doc/help4/doc_build/images/sparkleIcon.png) icon there. The AI will analyze the factor and its links and generate a description of it.

The AI-generated descriptions are just a starting point. You can edit and refine them as needed.
The quality of the descriptions will depend on the complexity of the map and the information it
contains and are designed to support reflection and refinement — not replace expert judgement. See
the [AI Assistance](/doc/help4/doc_build/manual/AIAssistance.md)
section of the manual for further details and tips on how to get the best out of this feature.

As always, feedback on this or on any other feature of PRSM is always welcome, so please get in
touch if you have any comments or suggestions:
[[prsm@prsm.uk](mailto:prsm@prsm.uk)](mailto:prsm@prsm.uk).

## Version 2.7, January 2026

New: PRSM now has an Application Programming Interface (API) that allows developers to interact
with maps programmatically. See the [API Documentation](/doc/help4/doc_build/manual/Advanced/API.md)
.This interface enables integration with other software systems. For example, there could be a
program that automatically updates maps based on data from external sources.

And many minor user interface improvements and performance enhancements.

## Version 2.6, September 2025

New: Louvain clustering of factors. This is a method of detecting communities or clusters of
related factors within a map. See [Louvain Clustering](/doc/help4/doc_build/manual/Analysing.md#clustering-factors-to-reduce-complexity)
for further details.

Command/Control key combinations can be used instead of the Save (^S), Open (^O) and Undo (^Z)
buttons.

And formatting changes and bug fixes.

## Version 2.5, April 2025

New: importing and exporting GEXF and GraphML files. These are standard formats for representing
graphs and networks. You can now import and export PRSM maps in these formats, making it easier to
share your maps with other applications and tools. See [Opening and Saving maps](/doc/help4/doc_build/manual/Files.md).

The Force Atlas 2 layout engine has been tuned to give a more useful layout of complex maps.

The Settings Factor Styles panel has the number of available styles doubled from 6 to 12.

## Version 2.4, December 2024

This version introduces a new type of factor: 'Portals'. A portal factor is a special type of
factor that links to another map. When you click on a portal factor, the map it links to will open
in a new browser tab. This useful when, for example, you have several related maps and want to
move easily between them. It is also useful if you have a high level or abstract map. Portal
factors on this map can link to more detailed maps that expand on the factors in the high level
one.

When opening a map from a file, you can now choose whether the map should replace the existing
map, or be merged with it. See [Merging Maps](/doc/help4/doc_build/manual/Sharing.md#merging-maps).

The colour picker, used to choose the colour of factors, links, background shapes and the map
background, has been enhanced to control the transparency of the colour. One use of this is that
if you make the map background transparent and then obtain a high definition image of the map,
that image will also have a transparent background, which can be helpful when incorporating the
image into a web page.

When creating a 'read-only' copy of a map, you can choose whether to include a 'Copy map' button
in the top bar. If you do, viewers cannot change the read only map, but they can create a fully
editable copy of the map in a new room, displayed in a new browser tab.

The User Manual has ben reformatted and extended and you can now search it.

And bug fixes and security updates.

## Version 2.3

- The chat feature (the dialog icon in the bottom right corner) has been removed - it was very rarely used.
- A "minimap" has replaced it. The minimap is a small version of the entire map, displayed in the bottom right corner of the screen. It only appears if some parts of the map are not visible within the main window. A rectangular outline on the minimap indicates the portion of the map that is currently visible in the main window. This helps you to see how the visible section fits within the larger map, especially if the map is extensive. You can drag the rectangle on the minimap to quickly move the visible area to a different part of the map.
- To change your name and your initials shown on the avatar at the top right corner of the map and elsewhere, click on the avatar.  A dialog will open for you to enter your new name.
- To open a PRSM map file (or any of the other types of file that PRSM can read), you can either use the Open button or you can now drag a file from your desktop and drop it on the PRSM browser window.

## Version 2.2

- The shapes for individual factors, or for all the factors of the same style, can be resized to be relatively larger than other factors.  This is done with new sliders included on the pop-up dialogs for editing factors and editing factor styles.
- You can save a high resolution (8192 x 8192 pixels) image of the map as a Portable Network Graphics (.png) file using the Save drop down menu.  The image, which is suitable for publication, will show the whole map.  If, however, you want the image to include just a portion of the map, select a factor or factors that you want the image to be centred on before Saving the image.  The image will include just those factors and the neighbouring ones.

## Version 2.1

- There is now a panel into which you can write a description or notes about the map as a whole.  To view the panel, click on the small grey button on the left edge of the map area.  While entering or editing text, you can use the formatting buttons at the top of the panel: bold, italic, underline, as well as change font size, insert images etc.  The contents of the panel are shared with other participants as you write. Click on the grey button again to put the panel away.
- Instead of some factors and links being hidden when using the Analysis features, they are faded out, to provide more context around those that are shown.

## Version 2.0

Comparing version 2.0.x with version 1.9.0:

### New features

- Factors can be voted on (see Setting, Network, Show Reactions).
- Data from Excel spreadsheets can be imported and the data in maps can be exported to Excel.
- Notes attached to factors and links can now be edited in a separate window, which can be much larger than the existing Notes panel and offers a wider range of editing commands.
- Right clicking on a user's avatar (the initials in a circle at the top left of the map) selects all the factors and links that that user has created or modified.
- Networks in [DOT or GV](https://en.wikipedia.org/wiki/DOT_\(graph_description_language\)) formatted files can be imported.
- The log of a map's history can be copied to the clipboard and pasted into a word processor or spreadsheet.
- It is possible to run PRSM within an intranet, with no access needed to the wider internet, for use cases requiring the highest level of security.

### Improvements

- The User Manual has been completely re-implemented and is now much easier to use.
- The drawing layer behind the map now uses  'objects' which can be moved, resized, modified and deleted.  The logic for the drawing layer was completely re-implemented.
- PRSM supports many more simultaneous users working together at the same time (at least 25), because of an improved way of handling updates to users' cursors.
- `.prsm` files,the native format for saving PRSM maps, are now compressed and much smaller than previously.  Older files can still be read.
- Cloning maps is much faster.
- Users can use trackpads on laptops instead of a mouse.
- The Styles palette now offers more shapes for factors (ellipse, diamond,star, triangle, hexagon).
- Keyboard shortcuts have been added for Delete, Undo, and Redo.

### Resolved issues

- Numerous optimisations and bug fixes.
- Some minor changes to the appearance of the  interface to make PRSM easier and more intuitive to use.
