## What's Changed

### New Features
- **Heights**: the window now shows the safe height, the "Rapid down to" height and the plunge feed it will use.
- **Tiles from an earlier version**: the window tells you to create them again, because their files still have the faults that are fixed here.

### Improvements
- **Laser mode**: a router job is now refused while the controller is in laser mode, with the setting to change. Before, the tiles were made without their lifts.
- **Marks**: a tile with nothing to cut still makes the registration marks for the next tile.
- **Long programs**: the window shows which tile it is making and keeps answering.
- **Close**: the button is now at the top right and always in view.

### Bug Fixes
- **Rapid down to**: this height could be read below the top of the material, so the tool could come down fast into it. It is now never below a height the program starts to feed down from.
- **Programs that never lift**: the first pass was left out and its depth was used as the travel height. The window now asks for a safe height.
- **First move with X, Y and Z together**: the lift was lost and the tool crossed the material at an unknown height.
- **Laser and torch starts**: they also fired, standing still, for paths in another tile. They now start only where a cut follows.
- **Zero from mark A**: it was wrong after a program in inches and for a program in G55 to G59.3. It is now always sent in mm and to the program's own work offset, and the window tells you when the controller refuses it.
- **Skipped tools**: their tool length and spindle start could still be sent.
- **Coolant**: it stayed off when the program switched it on before the first tool change or with a tool that a tile skips.
- **Settings while creating**: a change during Create tiles could make the window and the files disagree. The settings are now locked until the tiles are ready.
- **Marks of another job**: the mark positions, mark depth and heights of the last program are no longer used for a new one.
- **Last lift**: in a program that ends with a percent sign the lift came after the end of the program.
- **Travel with feed moves**: a program that starts with one rapid and then travels with feed moves is no longer refused.

![The Tiling window in version 0.2.0](https://raw.githubusercontent.com/Gedas-dev/ncsender-plugin-tiling/v0.2.0/docs/window.gif)
