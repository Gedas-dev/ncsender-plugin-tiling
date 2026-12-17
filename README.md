<img src="plugin/icon.png" width="96" align="right" alt="Plugin icon: a long board in three coloured tiles with one white cut running across all of them, and red registration marks on the tile edges">

### Tiling for ncSender

**Version 0.2.0** · [Download the latest release](https://github.com/Gedas-dev/ncsender-plugin-tiling/releases/latest)

An [ncSender](https://github.com/siganberg/ncSender) plugin for cutting a program that is **longer than the machine bed**. It splits the loaded program into tiles along X or Y. You cut the first tile, move the material by the tile step, cut the next one, and so on.

![The Tiling window, one feature after the other: the tile length is set to 800 mm with a 20 mm overlap, the heights read from the program are shown, and registration marks are switched on. The picture shows the job from above with three tiles and marks A and B on each tile edge. Create 3 tiles saves them and loads tile 1. Then tile 2 is loaded, the steps say to move the material 780 mm, and X/Y zero is set from mark A. Last, another tile is loaded, the tiles are changed, and the job is split along X.](docs/window.gif)

- **Splits on the tile edge:** every cut that crosses an edge stops exactly on it in one tile and starts exactly there in the next. Arcs stay arcs with the same centre.
- **Lifts and comes back safely:** at an edge the tool lifts to the safe height. On the way back it travels at the safe height, comes down fast to the "Rapid down to" height, and feeds down from there at the plunge feed.
- **Heights read from the program:** the safe height is the highest height the program itself travels at, and "Rapid down to" is never below a height the program starts to feed down from. The window shows the heights it will use, and you can change them.
- **Tools a tile does not use are left out:** with several tools, a tile has no tool change, tool length, spindle start, coolant or dwell for a tool that cuts nothing in it. Coolant that the program switched on earlier is switched on again before the first cut that needs it.
- **Starts only where it cuts:** a laser, torch or spindle that the program starts close to the work starts only in the tile that has the cut, at the place where the cut begins.
- **Two ways to line up the next tile:** move the material by exactly the step (pins, a stop or a fence), or let each tile cut two small registration marks and set X/Y zero from mark A with one button.
- **Tile files are saved:** the tiles are stored under Files in a folder `Tiles/<program name>`, so they are still there after a restart.
- **Checks the travel:** the window says when a tile does not fit the machine with the work zero as it is now.
- Works for programs in mm or inches, with absolute or incremental moves, in any work offset from G54 to G59.3, and for laser programs.

#### Install

1. Download the zip from the [latest release](https://github.com/Gedas-dev/ncsender-plugin-tiling/releases/latest). In ncSender open **Settings → Plugins → Install Plugin** and choose it. Do not unzip it.
2. Load the long program as usual.
3. Open **Tiling** from the plugin toolbar.

#### Cutting a long job

1. Put the **start end** of the material on the machine and set work zero as you would for the whole program, in the work offset the program uses. The first tile uses the program's own coordinates, so the start of the job must be within reach.
2. In the Tiling window choose the axis the job is too long along, and the **tile length**: how far your machine can cut along that axis in one go. The picture shows the job from above with the tiles, X to the right and Y up, the same way round as ncSender's own view.
3. Press **Create tiles**. The tiles are saved and tile 1 is loaded. Close the window and start the job.
4. When tile 1 has finished, move the material by the step shown in the window, **towards the minus end of the axis**, keep it square, and clamp it.
5. Open Tiling again and press **Load tile 2**. Line up as described below, close the window and start the job. Repeat for each tile.

![The tile list with tile 2 loaded: move the material 780 mm, jog to mark A, set zero from it, check mark B](docs/tiles.png)

#### Lining up the next tile

**Moving by exactly the step.** If the material moves by exactly the step (dowel pins in holes one step apart, a stop block, a fence with a measured mark), work zero stays where it is and nothing else is needed.

**Registration marks.** Each tile but the last makes two small plunges, mark A and mark B, on the line where the next tile starts. After moving the material:

1. jog until the bit (or the crosshair of a spindle camera) is exactly over mark A;
2. press **Set X/Y zero from mark A**. This sends one `G10 L20` line for X and Y, in mm, for the work offset the program uses (G54 when it names G54, G55 when it names G55; the active one when it names none). Nothing moves and Z zero is not changed. It is refused unless the machine is idle and no job is running, and the window tells you when the controller did not take it;
3. jog to the position the window gives for mark B. If the bit is not over mark B there, the material is not square.

Put the marks in waste material. The bottom of the marks is a Z height in the program's own coordinates: `-0.5` is half a millimetre deep only when Z zero is the top of the material. A mark can never be deeper than the deepest cut of the program. The marks are made with the first tool a tile uses. A tile that has nothing to cut still makes the marks for the next one. The mark positions, their depth and the heights you enter are kept for that program only; for another program you enter them again.

#### Before you start

> [!WARNING]
> **Check every tile in the visualizer before you cut it.**
>
> **Make the tiles again after updating from 0.1.** Tile files that were made by an earlier version are not changed by the update. Open Tiling, press **Change the tiles** and create them again.
>
> **"Rapid down to" must be above the material.** The tool comes down to that height at rapid speed at every tile edge. The value read from the program is the lowest height the program itself travels at, or comes down to fast, that is above all its cuts and not below any height it starts to feed down from.
>
> **Clamps move with the material.** After moving the material, make sure no clamp is in the path of the next tile.

#### What cannot be tiled

The window says so, with the line number, when a program uses something it cannot split safely: drilling cycles (G81 to G89, G73), probing, G92 and G10 offsets, a change of work coordinate system, rotary axes, inverse time feed, expressions, parameters or subprograms. Post drilling cycles written out as moves.

A program that never lifts the tool above its cuts has no safe height to read; enter one under **Heights and plunge feed**.

A router job is refused while the controller is in laser mode ($32 = 1), because the spindle then stops at every rapid move. Set $32 to 0 first.

#### How it works

- A tile is the part of the program between two lines across the material, one tile length apart. Tile 2 and later are written moved back by the step, so every tile is cut in the same place on the machine.
- Lines of the program that are not moves (spindle, coolant, comments, machine moves with G53, the end of the program) are kept in every tile, in order.
- A rapid is kept when it is wholly inside the tile and the tool is already there; otherwise the tool goes straight to the next cut at the safe height.
- With an **overlap**, each tile cuts that far into the next one, so the strip between two tiles is cut twice.
- In laser mode ($32 = 1) no dwells or registration marks are added. Lifts are added only when the program itself lifts between its cuts, and they are rapids, never a feed with the beam on.

#### Tests

`node tests/tiling.test.cjs` runs the tiling code on hand-built and random programs and checks every tile with a separate G-code runner: each cut of the program is in its tile, in order, with the same feed and spindle state; no tile cuts deeper than the program or moves outside its tile; every rapid is at a safe height; coolant, tool length and work offset are the program's at every cut.

`npm install`, then `node tests/e2e/run_e2e.cjs` opens the real window in a browser against a simulated ncSender.

#### License

GPL-3.0. See [LICENSE](LICENSE).
