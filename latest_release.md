## What's Changed

### New Features
- **Tiling**: splits the loaded program into tiles along X or Y, for jobs that are longer than the machine bed. This has only been tested in simulation so far.
- **Tile edges**: cuts stop and start exactly on the tile edge, arcs stay arcs, and the tool lifts at every edge and feeds back down from a safe height.
- **Tools**: a tile leaves out the tool change of a tool it does not use.
- **Lining up**: move the material by the step, or cut two registration marks and set X/Y zero from mark A with one button.
- **Tile files**: the tiles are saved under Files and loaded one after the other from the window.

![The Tiling window in version 0.1.0](https://raw.githubusercontent.com/Gedas-dev/ncsender-plugin-tiling/v0.1.0/docs/window.gif)
