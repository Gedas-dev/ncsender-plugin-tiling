## What's Changed

### New Features
- **Keep parts whole**: a part that does not fit in a tile now moves to the next tile, with the holes and pockets inside it. Only a part longer than a tile is split. Switch it off to split at the tile edges as before.
- **Check the tiles**: the finished tiles are read again and compared with the program. This also happens every time you create tiles, and nothing is saved when a fault is found.
- **Check with Claude**: Claude looks at the plan and can propose better settings. It needs your own Claude API key, and nothing changes until you accept it.

### Improvements
- **Moving the board**: the window tells the distance for each tile, in whole millimetres or sixteenths of an inch when parts are kept whole.
- **Picture**: each part is drawn in the colour of the tile that cuts it.

![The Tiling window in version 0.5.0](https://raw.githubusercontent.com/Gedas-dev/ncsender-plugin-tiling/v0.5.0/docs/window.gif)
