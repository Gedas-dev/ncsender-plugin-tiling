<img src="plugin/icon.png" width="96" align="right" alt="Plugin icon: a long board in three coloured tiles with one white cut running across all of them, and red registration marks on the tile edges">

### Tiling for ncSender

**Version 0.7.0** · [Download the latest release](https://github.com/Gedas-dev/ncsender-plugin-tiling/releases/latest)

An [ncSender](https://github.com/siganberg/ncSender) plugin for cutting a program that is **longer than the machine bed**. It splits the loaded program into tiles along X or Y. You cut the first tile, move the material by the tile step, cut the next one, and so on.

![The Tiling window, one feature after the other: the tile length is set to 800 mm with a 20 mm overlap, the picture is zoomed, parts are kept whole, the tiles are checked, tiles of the same length, dowel pins and two marks are shown, and the heights read from the program. Create 3 tiles saves them and loads tile 1. X0 Y0 is put on another corner. Then tile 2 is loaded, the steps say to move the board 780 mm, the positions of marks A and B are taken, and Line up tile 2 moves and turns the tile to match the board. Last, another tile is loaded, the tiles are changed, and the job is split along X.](docs/window.gif)

- **Keeps parts whole:** a part that does not fit in a tile moves to the next tile, with the holes and pockets inside it. Only a part that is longer than a tile is split.
- **Checks its own work:** the finished tiles are read again and compared with the program before they are saved.
- **Check with an AI:** if you want, Claude, ChatGPT or Gemini looks at the plan and proposes better settings, free with your normal account.
- **Splits on the tile edge:** when a part has to be split, every cut that crosses an edge stops exactly on it in one tile and starts exactly there in the next. Arcs stay arcs with the same centre.
- **Lifts and comes back safely:** at an edge the tool lifts to the safe height. On the way back it travels at the safe height, comes down fast to the "Rapid down to" height, and feeds down from there at the plunge feed.
- **Heights read from the program:** the safe height is the highest height the program itself travels at, and "Rapid down to" is never below a height the program starts to feed down from. The window shows the heights it will use, and you can change them.
- **Tools a tile does not use are left out:** with several tools, a tile has no tool change, tool length, spindle start, coolant or dwell for a tool that cuts nothing in it. Coolant that the program switched on earlier is switched on again before the first cut that needs it.
- **Starts only where it cuts:** a laser, torch or spindle that the program starts close to the work starts only in the tile that has the cut, at the place where the cut begins.
- **Three ways to line up the next tile:** move the board by exactly the step, let each tile make two marks, or let the holes sit on dowel pins.
- **The tile follows the board:** with two marks the next tile is moved **and turned** to match how the board really lies, so it does not have to be perfectly square.
- **Work zero where you want it:** put X0 Y0 on any corner, on the middle of any side or in the centre of the area each tile cuts, whatever zero the program was made with.
- **Drilling cycles:** G81, G82, G83, G73, G85 and G89 are written out as moves. A hole in the overlap is drilled by one tile only.
- **Tiles of the same length,** if you want them, instead of a short last one (with **Keep parts whole** off).
- **A picture you can zoom:** the job from above with the tiles, the marks or holes and the travel of your machine. Scroll or pinch to zoom, drag to move.
- **mm or inches,** whichever you use in ncSender.
- **Tile files are saved:** the tiles are stored under Files in a folder `Tiles/<program name>`, so they are still there after a restart.
- **Checks the travel:** the window says when a tile does not fit the machine with the work zero as it is now.
- Works for programs in mm or inches, with absolute or incremental moves, in any work offset from G54 to G59.3, and for laser programs.

#### Install

1. Download the zip from the [latest release](https://github.com/Gedas-dev/ncsender-plugin-tiling/releases/latest). In ncSender open **Settings → Plugins → Install Plugin** and choose it. Do not unzip it.
2. Load the long program as usual.
3. Open **Tiling** from the plugin toolbar.

#### Cutting a long job

1. Put the **start end** of the material on the machine and set work zero, in the work offset the program uses. Unless you choose another place under **Work zero**, the first tile uses the program's own coordinates, so the start of the job must be within reach.
2. In the Tiling window choose the axis to split along and the **tile length**: how far your machine can cut along that axis in one go. For a new program the window picks the axis that is longer than your travel. The picture shows the job from above, X to the right and Y up, the same way round as ncSender's own view.
3. Under **Work zero** choose where X0 Y0 is, if the program's own zero does not suit you. This is needed when the program has its zero at the back or in the middle: its first tile would otherwise start a long way off the machine. See below.
4. Press **Create tiles**. The tiles are saved and tile 1 is loaded. Close the window and start the job.
5. When tile 1 has finished, move the material by the distance shown in the window, **towards the minus end of the axis**, keep it square, and clamp it.
6. Open Tiling again and press **Load tile 2**. Line up as described below, close the window and start the job. Repeat for each tile.

![Tile 2 is loaded: the steps say to move the material 780 mm, marks A and B are taken, the board is turned 0.8 degrees, and Line up tile 2 is ready](docs/tiles.png)

#### Parts that do not fit

**Keep parts whole** is on unless you switch it off. Tiling finds the parts of the program and gives each one to a tile that can hold all of it.

- Cuts that touch, bit included, are one part. Enter the **bit diameter** when it is not in ncSender's tool library. Holes and pockets inside an outline go with the outline.
- The next tile starts where the first part that did not fit starts. The board therefore moves by a different distance for each tile. The window and the steps say how far, in whole millimetres (or sixteenths of an inch).
- A part that is longer than a tile, together with everything that touches it, is split at the tile edge as before.
- In every place the cuts stay in the order of the program.
- The picture shows each part in the colour of its tile. Split parts are in the colour of the text.
- A very dense program, such as a 3D relief, can have too many cuts close together to find its parts. The window says so and splits it at the tile edges.

#### Checking the tiles

**Check the tiles** makes the tiles, reads them again and compares them with the program: no cut is missing, nothing is deeper, nothing goes outside the tile, no travel is lower, the spindle ends as in the program, and the tiles fit your travel. The comparison is also made every time you create tiles, and nothing is saved when it finds a fault. It works without the internet.

Choose **Claude**, **ChatGPT** or **Gemini** and press **Check with ...** to make the same check and then ask that AI to look at the plan. It tells what it finds and can propose other settings.

**Free, with your normal account:** press **Copy and open ...**, paste the question into the chat and send it. Copy the answer and paste it back into the window. No API key is needed; only the normal limits of your account count. When ncSender runs on a touch screen without a browser, open ncSender in the browser of your computer for this.

**Automatic, with an API key (optional):**

- Create a key at [platform.claude.com/settings/keys](https://platform.claude.com/settings/keys) for Claude, [platform.openai.com/api-keys](https://platform.openai.com/api-keys) for ChatGPT or [aistudio.google.com/apikey](https://aistudio.google.com/apikey) for Gemini, copy it, paste it under **Automatic, with an API key** in the window and press **Save**. A ChatGPT, Claude or Gemini subscription is not an API key. Each check is charged to the account of the key, except within Google's free tier for Gemini. The plugin uses the cheapest model of each company.
- Each AI has its own key and model. Leave **Model** empty to use the one the plugin suggests, or enter another when that one is not offered any more.
- The key is kept in the browser you use, not in ncSender, and is sent only to the company it belongs to. Anyone who uses the same browser can use it; **Forget key** removes it.
- Sent are the sizes, your settings, the tile list, the results of the check and a few lines of G-code without comments. The whole program and its name are not sent.
- Nothing changes until you press **Use these settings**, and **Undo** goes back. The AI can only propose settings of this window: never G-code, never a machine command, never a safe height lower or a plunge faster than the program's own.
- An AI can be wrong. Look at every tile in the visualizer before you cut it.

#### Where X0 Y0 is

Press one of the nine places under **Work zero (X0 Y0)**: four corners, the middle of four sides, or the centre. The picture shows it as a pink cross, and the window tells how far a tile reaches from there. **Use the program's own zero** goes back.

- The place is on the **area a tile cuts**, so it is on the same spot of the machine for every tile and work zero stays put between tiles.
- The area is measured where the middle of the bit goes, not at the edge of the board. If the cuts start 10 mm in from the edge of the board, X0 Y0 is 10 mm in too.
- Z is not changed. The places of marks and pin holes across the board are still entered in the program's own coordinates.
- The choice is kept for that program only. Another program starts with its own zero.

#### Lining up the next tile

**Exact move.** If the board moves by exactly the step (a stop block, a fence with a measured mark), work zero stays where it is and nothing else is needed.

**Two marks.** Each tile but the last makes two marks, A and B, on the line where the next tile starts. After moving the board:

1. jog until the bit is exactly over mark A and press **Use this position**. In ncSender versions that have them, the jog buttons are in the window;
2. do the same over mark B. The window tells how far the board is turned, and whether the marks are as far apart as they should be;
3. press **Line up tile 2**. The tile is written again, turned about mark A to match the board, and one `G10 L20` line sets X and Y zero. Nothing moves and Z zero is not changed.

This is refused when the machine is not idle, when a job is running, when the two positions are more than 1.5 mm nearer or further apart than the marks, or when the board is turned more than 3 degrees. If you only want to use mark A, press **Set X/Y zero from mark A**; the tile is not turned then.

A mark is one plunge with the bit. Give a **hole size** and it is bored as a hole instead, so that a 3D probe can find its middle: close the window, run ncSender's own Center probe inside the hole, open Tiling again and press **Use this position**. The positions you took are kept for two hours, or until you load another tile.

**Dowel pins.** Tile 1 drills two holes through the board into the spoilboard, and every tile but the last drills two more at its end. After moving the board, put dowel pins in the holes in the spoilboard and lower the board so that its holes sit on them. Work zero stays where it is. Every tile must drill its holes through, so give a bottom that is below the board but well inside the spoilboard; the window says how much deeper that is than the deepest cut of the program.

Put marks and holes in waste material. Their bottom is a Z height in the program's own coordinates: `-0.5` is half a millimetre deep only when Z zero is the top of the material. Marks can never be deeper than the deepest cut of the program; pin holes can. Holes of a given size are all bored by the tool that cuts first in the program, so check that this is a bit that can plunge. Its diameter comes from ncSender's tool library when it is there. The positions, the depth and the heights you enter are kept for that program only.

The zero is set in the work offset the program uses (G54 when it names G54, G55 when it names G55; the active one when it names none), always in mm, and the window tells you when the controller did not take it.

#### Before you start

> [!WARNING]
> **Check every tile in the visualizer before you cut it.**
>
> **Make the tiles again after updating from 0.1.** Tile files that were made by an earlier version are not changed by the update. Open Tiling, press **Change the tiles** and create them again.
>
> **"Rapid down to" must be above the material.** The tool comes down to that height at rapid speed at every tile edge. The value read from the program is the lowest height the program itself travels at, or comes down to fast, that is above all its cuts and not below any height it starts to feed down from.
>
> **Pin holes go into the spoilboard.** Check their depth against the thickness of the board and the spoilboard before you run tile 1.
>
> **Clamps move with the material.** After moving the material, make sure no clamp is in the path of the next tile.

#### What cannot be tiled

The window says so, with the line number, when a program uses something it cannot split safely: tapping (G84, G74) and the boring cycles G76 and G86 to G88, probing, G92 and G10 offsets, a change of work coordinate system, rotary axes, inverse time feed, expressions, parameters or subprograms. Post such cycles written out as moves.

A program that never lifts the tool above its cuts has no safe height to read; enter one under **Heights and plunge feed**.

A router job is refused while the controller is in laser mode ($32 = 1), because the spindle then stops at every rapid move. Set $32 to 0 first.

#### How it works

- A tile is the part of the program between two lines across the material, one tile length apart, or the parts that lie wholly between them. Tile 2 and later are written moved back by the distance the board has moved, so every tile is cut in the same place on the machine.
- Lines of the program that are not moves (spindle, coolant, comments, machine moves with G53, the end of the program) are kept in every tile, in order.
- A rapid is kept when it is wholly inside the tile and the tool is already there; otherwise the tool goes straight to the next cut at the safe height.
- With an **overlap**, each tile cuts that far into the next one, so the strip between two tiles is cut twice. Whole parts are cut once. Holes of drilling cycles are drilled once.
- In laser mode ($32 = 1) no dwells, marks or holes are added. Lifts are added only when the program itself lifts between its cuts, and they are rapids, never a feed with the beam on.

#### Tests

`node tests/tiling.test.cjs` runs the tiling code on hand-built and random programs and checks every tile with a separate G-code runner: each cut of the program is in its tile, in order, with the same feed and spindle state; no tile cuts deeper than the program or moves outside its tile; every rapid is at a safe height; a turned tile is turned back and must then match the program; every drilled hole is drilled once; coolant, tool length and work offset are the program's at every cut.

`npm install`, then `node tests/e2e/run_e2e.cjs` opens the real window in a browser against a simulated ncSender.

#### License

GPL-3.0. See [LICENSE](LICENSE).
