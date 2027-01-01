> For AI agents: the complete documentation index is available at /doc/help4/doc_build/llms.txt, the full documentation bundle is available at /doc/help4/doc_build/llms-full.txt.

# Drawing Mode

In the Settings panel, on the Network tab, setting the 'Switch drawing layer' to ON reveals a group of buttons on the left that enables you to draw shapes, write text, and import images onto the network background.

![Drawing layer](/images/drawingLayer.webp)

In drawing mode, the background has a faint square grid to help you line up your drawing.

The zoom slider at the bottom of the window can be used to zoom in and out.

Drag over the background grid to move the drawing within the window.

Click a drawing tool to show its options beside the button. Adjust them before drawing, or select a single object to show its options and change it immediately. Clicking the background deselects the object and closes its options.

![Drawing layer samples](/images/drawingLayerSamples.webp)

The handle above the buttons moves the toolbox. Drag it or click it and then click the desired location.

## The drawing tools

The drawing tools are, in order from top to bottom:

- **Line** draws straight lines.  There are options for the line width, the colour of the line, whether it is solid or dashed, and whether the line can be at any angle or must be either exactly horizontal or vertical.  To use the tool, first adjust the options, for example, set the colour of the line, then click on the background at the desired start position and drag across to where you want the line to end.  When the line has been drawn, you can select it by clicking on it.  This redisplays the options so that you can modify the line, for example to make it thicker. Checking **Vert/Horiz?** on an existing line aligns it to the nearest axis without moving its centre.
- **Rectangle** The options are the colour of the inside of the rectangle (the 'fill' colour), the width and colour of the border and whether it is dashed, and whether it should have rounded or sharp corners. To draw a rectangle, click where one corner should be, then drag to where the opposite corner should be.
- **Collection** Drag a rectangle around factors to enclose them in a region. A factor is included if the rectangular bounds of its shape intersect the dragged rectangle; its label is not included in the test. The Collection fits its factors and follows them when they move. Its colours, border and corners can be changed like a rectangle, but it cannot be moved, resized, grouped or copied. Deleting it leaves its factors and links intact. A factor can belong to only one Collection. Deleting the last factor removes its Collection. Collections and [clustering](/doc/help4/doc_build/manual/Analysing.md#clustering-factors-to-reduce-complexity) cannot be used at the same time.

  If collaborators create overlapping Collections at the same time, both are kept and a warning appears. Shared factors are assigned to one Collection consistently until the conflict is resolved.
- **Ellipse** draws an ellipse by dragging between opposite corners. Check **Border dashed?** for a dashed border, and **Circle?** to draw a circle or make a selected ellipse circular.
- **Text**  Use this tool to add text to the background. The options are the size of the text and its colour. Drag a rectangle to set the width of the text box, or click to use a default width. Type your text (to replace the selected sample _Text_) and click the background to finish. Text wraps to the box width and its height adjusts to fit; resize the width using the handles without changing the font size. Press Enter to start a new line. Double-click existing text to edit it again.
- **Image** Clicking on this tool gives you a file chooser to select an image file (picture) from your computer - JPG, PNG and GIF formats are accepted. You can also drag an image file from your computer and drop it on the background while in drawing mode. When the image has been placed on the background, you can drag it to where you want it, and resize it using the control points (small blue dots at the corners).  Click anywhere outside the image when you have got it into the right location.
- **Group** This groups objects so that they move together (see [below](#grouping-objects) for details).
- **Delete** Deletes (erases) the selected object(s). The Delete key on the keyboard can also be used.
- **Undo** This tool will undo the effect of the last action (e.g. if you have just placed an image on the background, it will remove the image;  if you have drawn a line, it will undo that line, or if you have moved a rectangle, it will undo the move).  Each click of the Undo button removes one previous drawing action. ⌘Z or ⌃Z can also be used.
- **Redo** Reverses the action of the previous Undo, e.g. restores the removed image. ⌘Y or ⌃Y can also be used.

## Moving and modifying objects

Once you have drawn an object, select it by clicking on it. Drag it to move it. Collections are an exception: their position and size follow their factors instead. To aid alignment, nearby edges and centres snap together and red and green guides appear: green for matching centres and red for in-line edges. For finer control, use the arrow keys to nudge the selection.

![Aligning Objects](/doc/help4/doc_build/images/aligningObjects.png)

Once an object has been selected, you can change its size, colour and other characteristics using its options panel. Pure white fill is transparent; choose a slightly different shade for an opaque near-white fill. Coloured shapes are shown as slightly translucent in drawing mode. When you exit drawing mode, the shapes regain their full colours and the network appears in front of them.

Double-click a rectangle, ellipse or Collection to add or edit a textual description as a label above the shape. Clear the text and Save to remove the label.

Drag a resize handle to change the selection's height or width. Text changes size proportionally. Alternatively, click a handle and then click its new position. Handles are spaced out around very small objects.

Click on the background to deselect the object.

## Grouping objects

A single object can be selected by clicking on it.  To select more than one object hold down the Shift key and click on each object to be included in the selection, or drag over the objects holding down the Shift key.

You can then move, expand or shrink the selected objects together.

The grouping only lasts until you click on the background to cancel the selection. To make the group permanent, select the objects and then click on the Group button ![Grouping Button](/doc/help4/doc_build/images/groupButton.png). To ungroup a group, select the group and click on the Group button again.

:::tip
Grouping is useful to place a label inside a shape, for example:

![Labelled Shape](/doc/help4/doc_build/images/labelledShape.webp)

:::

## Moving shapes to the front or back

If two shapes overlap, you can move one to be in the front of the other. Right clicking (or tapping with two fingers on a tablet) on an object brings up a popup menu: 'Send to back ' and 'Bring to front'.  Choose one to alter which shape is in front.

![Send to Back/Front menu](/doc/help4/doc_build/images/sendToBack.png)