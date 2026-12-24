> For AI agents: the complete documentation index is available at /doc/help4/doc_build/llms.txt, the full documentation bundle is available at /doc/help4/doc_build/llms-full.txt.

# Getting started

When the app is started for the first time in your browser, there is an option to type in your name and then to follow a brief tour that shows you the main items on the web page.  If you don't enter your name, one is created for you (a sea creature), so that you can remain anonymous.

![Nav Bar icons](/images/start-screen.png)

:::tip

This introductory tour is only shown the very first time you use PRSM.  If you want to view the tour again, open this manual from the map's Help button, click click this button: reset the tour and then return to the map and reload it.

:::

## Buttons

At the top of the window are a row of buttons.

![Buttons](/doc/help4/doc_build/images/Buttons.png)

This what they do, from left to right:

- **Add factor**.  Click on the cross and then click somewhere on the blank area below (the 'network pane') to create a factor for the network.  A small dialog box will open for you to type in a label for the factor.
- **Add link**. To draw a link between two factors, click on the arrow button and then drag from one factor to another to link them. If you wish, you can have two links between a pair of factors: one for each direction.

![Creating factors and links demo](/images/create-link-nodes-ezgif.com-optimize.gif)

- **Undo** Reverses the last action (e.g. if you have just created a new factor, it will be removed).  See also using rollback from the History window, described in the section about the [Network Tab](/doc/help4/doc_build/manual/Styling.md#network-tab).
- **Redo** Redo the last action (e.g. if you have just undone the creation of a factor, this will return the factor to the network).
- **Delete** First, select a factor or a link by clicking on it.  Note that the selected factor or link gains a light blue border and is listed in the status bar at the bottom of the window. Then click on the Bin button (or press the backspace or delete keys) - the factor or link is deleted.  The Undo button will restore it if you deleted it by mistake.
- **Share** Shows a dialog box with a web link that you can copy and send to someone else.  If they then access that link, they will see your network and can edit and add to it. See [Sharing](#sharing) below.
- **Open** Read in a file containing a network from your computer drive.  See [Reading and Saving](/doc/help4/doc_build/manual/Files.md#opening-and-importing-maps) for supported file formats.  If you hover over the small triangle next to the button, you can choose whether the content of the file replaces the network in the browser or is [merged](/doc/help4/doc_build/manual/Sharing.md#merging-maps) with it (if you click on the button itself, the file replaces the network).
- **Save**  Save the network in a file on your computer. The file is saved in the app's own format, or if you hover over the small triangle next to the button, you can choose to save an image of the map as a high resolution image (a .PNG file), as a Microsoft Excel file, or the map data in GML (Graph Markup Language) or several other formats. See [Reading and Saving](/doc/help4/doc_build/manual/Files.md#saving-and-exporting-maps) for further details.
- **Search** Search for factors by name.
- **Help** Display this user manual in a separate browser tab.
- **Settings** Opens a panel that allows much more customisation and exploration of the network (see [Styling the map](/doc/help4/doc_build/manual/Styling.md#styling-the-map) and [Analysing the map](/doc/help4/doc_build/manual/Analysing.md#analysing-the-map)).

If you are using a desktop or laptop computer with a mouse or trackpad, to **select** a factor or a link, click on it. If you are using a tablet or phone, tapping on factors will **select** them. To select more than one, click or tap on each of them in turn.  Or if you are using a keyboard, you can hold down the shift key and drag over the map to select all the factors in the selection rectangle that the drag forms.

At the bottom of the window is the status bar that will show which factors and links have been selected. Clicking anywhere on the background will deselect all the factors and links.

Each factor can be moved across the network pane by dragging it.  The whole network can be moved by dragging the background.

Also at the bottom of the window on the right is a slider that will adjust the **magnification**: slide to the right to make the factors and links larger and to the left to make them smaller (or click on the + and - signs).    On a tablet, trackpad or phone, you can zoom by using the 'pinch' gesture.

:::tip

To fit the network neatly in the window without changing the selection, double click an empty part of the dark bar at the top. Double clicking the network background also fits the network, but deselects any selected factors or links.

:::

At the top left, you can enter a **title** for the  map.  Click on 'Untitled map' and type in your title. If you have created or used several maps (and they have titles), a small downward triangle will appear to the right of the title.  Clicking on this shows a list of those previous maps, and clicking on one of those takes you away from the current map and loads the previous one (after you have confirmed that this is what you want to do). See also [Returning to previous maps](/doc/help4/doc_build/manual/Files.md#returning-to-previous-maps).

Holding down the Control (CTRL) key and then moving the mouse pointer will show a **magnifying glass** with an enlarged view of the part of the map under the pointer.  You need to be using a keyboard for this.

## Minimap

If you map is larger than the browser window, so that some factors are not visible, a miniature version of the whole map appears at the bottom right corner.  A rectangular outline shows the portion of the map that you can see.  The 'minimap' only shows when you can't see the whole of the map.

![Minimap](/images/minimap.png)

You can drag the outline rectangle around the minimap and the visible part of the map follows suit.

## AI Help Assistant

If you are not sure how to do something with PRSM, you can ask the AI Assistant, which will endeavour to help you with instructions and guidance.  The AI Assistant knows everything in this User Guide and also some things about Participatory System Mapping and how to go about mapping.

The Assistant with appear if you click on the button at the lower left corner: ![AI HelpAssistant button](/doc/help4/doc_build/images/AIAssistantBtn.png).  The button can be dragged elsewhere on the map if it gets in the way.

For other uses of AI within PRSM, see the section on [AI Assistance](/doc/help4/doc_build/manual/AIAssistance.md).

## Notes

If you select just one factor or one link, a small panel appears.  This shows the factor or link label (if it has one), the time and date  when the factor or link was created, when it was last modified if it has been changed since it was created, and an area where you can type a note to show further information about the factor or link.

If a factor or link has a note, a small 'card' icon is shown next to it.

![Factor with Note](/doc/help4/doc_build/images/FactorWithNote.png)

A basic editor is provided for writing the Notes.  You can format the text with **bold**, _italic_ or underline, create bulleted or numbered lists, and add web links (URLs) to the text.

Clicking the button ![Notes Window button](/doc/help4/doc_build/images/newwindow.png) at the top right of the panel will open a new window that also shows the notes for the factor or link.  Using this window is easier if you have more than a few words to write.  It also provides a more extensive range of editing buttons:  you can style the text, insert images into the text, change the font and so on.  The small panel version of the notes keeps in sync with the larger window, and the text is saved as you write. When you are finished, click on the map background to deselect the factor or link; this also closes the Note Window.

Clicking the 'Sparkle' button  ![Sparkle Button](/doc/help4/doc_build/images/SparkleIcon.png) will get AI to generate a draft descriptive note.  For further details see the [AI Assistance](/doc/help4/doc_build/manual/AIAssistance.md) section.

For factors, there is also a pushpin symbol ![Pushpin](/doc/help4/doc_build/images/PinIcon.png). If this is shown solid white, the factor will be locked into place on the network pane and cannot be dragged elsewhere.  The factor will have a small pushpin symbol at the top left.

:::tip

Locking a factor is useful when you are doing analysis of the map (see the [Analysis](/doc/help4/doc_build/manual/Analysing.md#analysing-the-map) section) and don't want to lose the selection while investigating other factors.

:::

### Overview

On the left edge of the map, half way down, is a small tab with three black dots.  Clicking on this opens an **overview panel** where you can describe the map as a whole and enter notes about it.

![Overview Panel](/doc/help4/doc_build/images/OverviewPanel.png)

At the end of the row of editing buttons is another 'Sparkle' button.  Clicking on this will create an AI generated draft of a description of the map.  For further details, see [AI Assistance](/doc/help4/doc_build/manual/AIAssistance.md).

Click on the tab again to close the panel.

## Sharing

When you click on the Share button ![Share Button](/doc/help4/doc_build/images/shareButton.png), a dialog box is shown:

![Sharing box](/images/prsm-share.png)

Click the 'Copy to clipboard' button to copy the web link to the clipboard, and then paste the link into an email or a text message, send them a copy of the QR code or take a photo of it, or just tell other participants the name of the room (which is a randomly generated set of 4 groups of three letters separated by hyphens).  When they access the link, they will see whatever is in your browser window.

There are also three buttons on the right.  If you click  the **Clone map** button, a browser tab will open with the same map but in a new room - any changes made to this new map will _not_ appear in the original room.  You can then send the web address to others, confident that they will not disturb the original map.  If you click the **Read only** button, a copy of the map will be made in a new browser tab, but without any of the buttons that would allow one to modify the map. You can use the web link of this map to distribute the map to people whom you want to look at the map, but not change it. If you check the box, 'Allow users to make an editable copy', the map will include a button that will allow them to make a an additional copy which _is_ editable.  For more detail about these and about linking and merging maps, see the section on [Sharing, Linking and Merging Maps](/doc/help4/doc_build/manual/Sharing.md).

If you click the **Table view** button, a new browser tab will open with a spreadsheet-like view of the factors and links in the map (see the section on the [Table view](/doc/help4/doc_build/manual/TableView.md#table-view)).

## Avatars and pointers

When there are others in the room, the initial letters of their names appear in circles at the top left - their _avatars_.  If you hover the mouse pointer over the circle, their full name is shown (their real name or the name they have been given by the app).  If they don't do anything for 15 minutes, the avatar fades and if they close their browser window, it disappears.

The other users' mouse pointers are shown on the map.  As you move your mouse pointer (or finger on a touchscreen), a small disc containing your initials moves on every other users' map correspondingly.  If you are talking with other users by audio or video link, you can use your mouse to point to things of interest, and the other users can see what you are pointing at.

![Avatars](/doc/help4/doc_build/images/avatars.png)

You can 'follow' the mouse movements of another user by clicking on their avatar.  When you do that, if that user moves to another part of the map, your map moves too, following that user's mouse pointer.  This can be very helpful if the other user is showing you something on the map.  To stop following, just click anywhere on the map.

:::tip

If you didn't provide your real name when you first started using PRSM, your nickname is randomly generated.  If you want to change your name, for instance to use your real name, click on your avatar (the left most one), type in your replacement name and press OK.

:::

## Copy and paste

You can copy selected factors to the clipboard and then paste them into either the same map (to duplicate them) or into another map in another browser window or tab.

:::caution

Copy and paste is not available on touchscreens.

:::

To copy, first select the factors that you want copied.  Then hold down the Command ⌘ or
CTRL ⌃ key and type C.  If you copy more than one factor, all the links that go between the selected factors get copied too.

If you want to copy these factors and links into another map, open the map in a tab in your browser, click on the map and type ⌘V or ⌃V.  Or to duplicate the factors in the same map, just type ⌘V or ⌃V.

## Formatting factors and links

Double clicking on a factor or a link will bring up a small dialog that enables you to change the design of the factor or link - its colour, shape, size or label.

![Editing node](/doc/help4/doc_build/images/Editingnode.png)

See [Styling the map](/doc/help4/doc_build/manual/Styling.md#styling-the-map) for more on changing the look of factors and links.

If the dialog appears in an inconvenient place, you can move it by dragging the top header element.  The same applies to all the dialogs in PRSM: they can be moved by dragging their headers.  If you want to cancel all your changes, click on the small '**x**' in the header, or press ESC.  This also works in other PRSM dialogs.

:::info Privacy and security

The only way to join the room and see the network is by using the randomly generated room name, and the chances of finding that name by trial and error is very, very small.  The network data are stored on a central server in encoded form.  The server is located in Europe.

:::
