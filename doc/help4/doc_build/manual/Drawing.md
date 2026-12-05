> For AI agents: the complete documentation index is available at /doc/help4/doc_build/llms.txt, the full documentation bundle is available at /doc/help4/doc_build/llms-full.txt.

# Drawing Mode

In the Settings panel, on the Network tab, switching 'Switch drawing layer' ON reveals a group of buttons on the left that enables you to draw shapes, write text, and import images onto the network background.

![Drawing layer](/images/drawingLayer.png)

In drawing mode, the background has a faint square grid to help you line up your drawing.

The zoom slider at the bottom of the window can be used to zoom in and out.

Drag over the background grid to move the drawing within the window.

Open **Options** below the drawing buttons to adjust the tools and the selected object. For instance, the Line tool has options for line width, colour and dashing.

![Drawing layer samples](/images/drawingLayerSamples.png)

The handle above the buttons moves the toolbox. Drag it, use the arrow keys while it has focus, or click it and then click the desired location.

## Moving and modifying objects

Once you have drawn an object, select it by clicking on it. Drag it to move it. To aid alignment, nearby edges and centres snap together and red dotted guides appear. For finer control, use the arrow keys to nudge the selection.

![Aligning Objevts](/doc/help4/doc_build/images/aligningObjects.png)
Once an object has been selected, you can change its size, colour and other characteristics. To change the fill or border colours, open **Options** and use the colour wells. Pure white fill is transparent; choose a slightly different shade for an opaque near-white fill. Coloured shapes are shown as slightly translucent in drawing mode. When you exit drawing mode, the shapes regain their full colours and the network appears in front of them.

Drag a resize handle to change the selection's height or width. Text changes size proportionally. Alternatively, focus a handle and use the arrow keys, or click a handle and then click its new position. Handles are spaced out around very small objects. Rotation is not currently supported.

Click on the background to deselect the object.

## The drawing tools

The drawing tools are, in order from top to bottom:

- **Line** draws straight lines.  There are options for the line width, the colour of the line, whether it is solid or dashed, and whether the line can be at any angle or must be either exactly horizontal or vertical.  To use the tool, first adjust the options, for example, set the colour of the line, then click on the background at the desired start position and drag across to where you want the line to end.  When the line has been drawn, you can select it by clicking on it.  This redisplays the options so that you can modify the line, for example to make it thicker.
- **Rectangle** The options are the width of the border around the rectangle and the border's colour, the colour of the inside of the rectangle (the 'fill' colour) and whether it should have rounded or sharp corners.  To draw a rectangle, click where one corner should be, then drag to where the opposite corner should be.
- **Text**  Use this tool to add text to the background. The options are the colour and size of the text.  Click on the background to position a text box into which you can type.  Then type your text (to replace the sample _Text_). Click anywhere outside the box to finish.  The text can continue over several lines.
- **Ellipse** draws an ellipse by dragging between opposite corners.
- **Image** Clicking on this tool gives you a file chooser to select an image file (picture) from your computer - JPG, PNG and GIF formats are accepted. When the image has been placed on the background, you can drag it to where you want it, and resize it using the control points (small blue dots at the corners).  Click anywhere outside the image when you have got it into the right location.
- **Group** This groups objects so that they move together (see [below](#grouping-objects) for details).
- **Delete** Deletes (erases) the selected object(s). The <kbd>Delete</kbd> key on the keyboard can also be used.
- **Undo** This tool will undo the effect of the last action (e.g. if you have just placed an image on the background, it will remove the image,  if you have drawn a line with the pencil, it will undo that line, or if you have moved a rectangle, it will undo the move).  Each click of the Undo button removes one previous drawing action. <kbd>⌘</kbd><kbd>Z</kbd> or <kbd>⌃</kbd><kbd>Z</kbd> can also be used.
- **Redo** Reverses the action of the previous Undo, e.g. restore the removed image. <kbd>⌘</kbd><kbd>Y</kbd> or <kbd>⌃</kbd><kbd>Y</kbd> can also be used.

## Grouping objects

A single object can be selected by clicking on it.  To select more than one object hold down the Shift key and click on each object to be included in the selection.

You can then move, expand or shrink the selected objects together.

The grouping only lasts until you click on the background to cancel the selection. To make the group permanent, select the objects and then click on the Group button ![Grouping Button](/doc/help4/doc_build/images/groupButton.png). To ungroup a group, select the group and click on the Group button again.
:::tip
Grouping is often useful to combine a textual label with a shape, for example:

![Labelled Shape](/doc/help4/doc_build/images/labelledShape.png)
:::

## Moving shapes to the front or back

If two shapes overlap, you can move one to be in the front of the other. Right clicking on an object brings up a popup menu: 'Send to back ' and 'Bring to front'.  Choose one to alter which shape is in front.

![Send to Back/Front menu](/doc/help4/doc_build/images/send-to-back.png)