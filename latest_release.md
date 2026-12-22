## What's Changed

### New Features
- **Line up on two marks**: show the window where marks A and B are, and the next tile is moved and turned to match how the board really lies.
- **Dowel pins**: tile 1 drills two pin holes into the spoilboard, and every tile drills two holes that sit on the pins after the move.
- **Holes for a 3D probe**: marks can be bored as holes of any size, so ncSender's own Center probe can find their middle.
- **Drilling cycles**: programs with G81, G82, G83, G73, G85 and G89 can now be tiled, and a hole in the overlap is drilled only once.
- **Same length**: all tiles can be made equally long instead of a short last one.
- **Inches**: the window uses the unit you have chosen in ncSender.

### Improvements
- **New window**: a large picture you can zoom and drag, with the travel of your machine, the numbers of the job, and clear steps for each tile.
- **Jogging**: ncSender's jog buttons and the live position are in the window while you line up.
- **Axis**: for a new program the axis that is longer than your travel is picked for you.
- **Warnings**: the window says when a tile is longer than your travel, or when the job is also too wide.

### Bug Fixes
- **Buttons**: ncSender painted every button in this window in the same colour, so the chosen axis and the main action did not stand out.
- **Title bar**: the window had two title bars above each other.
- **Closing**: an answer that came in just after the window was closed could cause an error.

![The Tiling window in version 0.3.0](https://raw.githubusercontent.com/Gedas-dev/ncsender-plugin-tiling/v0.3.0/docs/window.gif)
