# Map Prototyper

A package for the Easel editor that blocks out maps in the Scene view: drag blocks
and cylinders on the ground, cut doors, windows and round holes into them, join them with stairs and
slopes, and combine what is done into one mesh.

![A wall with a door and a window](images/wall.png)

To install it, open **Packages** in the Project panel of Easel, choose **Add from Folder…** and this
folder, then **Import** and **Allow**.

| Do                | How                                                                                                                                    |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Add a block       | **Block** (`B`), then drag on the ground or on top of something. The wheel changes **Height** meanwhile                                |
| Add a cylinder    | **Cylinder** (`C`), then drag from its middle to its edge, on the ground or on any side of something. The wheel changes **Height** too |
| Add stairs        | **Stairs** (`T`), then drag from one surface to a higher or lower one                                                                  |
| Add a slope       | **Slope** (`Shift+T`), then drag from one surface to a higher or lower one                                                             |
| Cut a hole        | **Cut Out** (`Shift+B`), then drag on the side of a block, cylinder or stairs. The wheel changes **Depth** meanwhile                   |
| Cut a round hole  | **Round Cut Out** (`Shift+C`), then drag from its middle to its edge. The wheel changes **Depth** too                                  |
| Close the holes   | Select blocks or cylinders, then **Fill Cutouts**                                                                                      |
| Make one mesh     | Select one or more blocks, cylinders, stairs and slopes, or their parent, then **Combine into One Mesh**                               |
| Set size and such | The tab **Map Prototyper** at the right edge of the Scene view (`N`)                                                                   |

**Fill Cutouts** and **Combine into One Mesh** are in the tab, in the Inspector of a block, in the
right-click menu of objects and in **Packages ▸ Map Prototyper**.

## Height of blocks

Turn the mouse wheel while you drag a block or cylinder: each notch makes it one cell of the
**Grid** higher or lower, from one cell to 10 m. This is **Height** in the tab, so it stays for the next blocks too, also
if you cancel the drag. Blocks that are already there keep their height.

## Cutouts

A cutout starts on the side that you point at, such as the top or the front of one step, and goes
**Depth** into the block, or through all of it if that is 0. What is in front of that side stays, so to
cut several steps from above, start on the highest one.

Turn the mouse wheel while you hold the button: up makes the cutout 0.1 m deeper and down less deep,
from 0.1 m to all the way through. This is **Depth** in the tab, so it stays for the next cutouts too.

## Cylinders, round holes and pipes

![A pipe with a hole in its side, and a wall with a round window](images/pipes.png)

Cylinders and round holes are dragged from the middle to the edge. The middle snaps to the lines of the
grid and halfway between them, and holes also snap to the middle of what they are in. The width changes
by one cell at a time.

To make a pipe, drag a cylinder, then use **Round Cut Out** from the middle of its top. For a thinner
wall, make the **Grid** smaller first.

Cylinders point away from the face that you drag them on: up from the ground, sideways from a wall, and
tilted from a slope. **Height** is then how far they stick out. Next to the axes of a round side they go
straight along the axis, so that pipes meet at right angles. Turn off **Cylinders Follow Faces** in the
tab to always get upright ones, which then only stand on the ground and on level faces. Turned cylinders
can be cut like others.

Both kinds of cutout also go into the round side of a cylinder, along the nearest of its axes, for a
door in a tower or a place where pipes meet. Nothing is left in front of a hole there. On the inside of
a pipe, only the wall that you point at is cut.

## Stairs and slopes

They go from the lower surface to the edge of the higher one, whichever of the two you start on. The
direction is that of the edge which the lower place is in front of: always along X or Z.

Drag diagonally to set the width: they go from the place where you press to the one where you let go,
measured along the edge, in whole cells of the grid. If you drag straight, so by less than a cell to
the side, they are as wide as **Width**, around the place on the higher surface.

- **Stairs** end at the edge, and are as long as their steps need. **Step Depth** is exact. **Step
  Height** is the most that a step rises: all steps get the same height, so that the last one is level
  with the higher surface. Without **Solid Stairs**, the space below the steps is open.
- A **slope** starts where you press, on the nearest line of the grid, so a longer drag makes it less
  steep. It cannot be cut.

Both surfaces have to be level. The side of something is not a place to start or end.

## One mesh

**Combine into One Mesh** writes a mesh to `public/map-prototyper/`, named after the object, and leaves
one object with a Mesh Renderer. Of several selected blocks that is the last one; if you select an
empty object with blocks in it, it is that one. Sides that are inside are left out, each material gets
a slot, and images repeat once a metre. If a piece had a collider, the mesh gets one with the shape
**Triangle Mesh**, which is for things that do not move.

Around cylinders and round holes, images repeat as often as fits without a seam. Where a round piece
goes into another one, the sides inside stay. They are only left out where pieces lie against each other.

It cannot be cut or filled any more, but it can be combined again with others. Undo brings the blocks
back, and leaves the file.

## How it is made

A block is an object with the tag `map-block`. Its children are cubes with colliders, or meshes where something is round, so scenes and
games need nothing of this package. Cutting replaces a cube by the smaller ones around the hole. Stairs
have a cube for each step, and also the tag `map-stairs`. All slopes share one mesh,
`map-prototyper/Slope Piece.mesh.glb`.

All cylinders share a mesh too, `map-prototyper/Cylinder Piece.mesh.glb`. A round hole in a block leaves
cubes and one piece with a mesh around it, and a cylinder stays one piece with a mesh for all its cuts.
These meshes are in `map-prototyper/pieces/`. Pieces of the same form share one in all sizes. Tags of the
piece, such as `map-cut y …`, remember its cuts, so that it can be cut again or filled. Cut pieces have a
collider with the shape **Triangle Mesh**.

- [`editor/index.ts`](editor/index.ts) has the tools, sections and commands.
- [`editor/boxes.ts`](editor/boxes.ts) has the geometry of blocks.
- [`editor/solids.ts`](editor/solids.ts) makes the surface of cylinders, and of what has round holes.
- [`editor/frames.ts`](editor/frames.ts) turns what is made for the ground so that it stands on a wall.
- [`editor/cuts.ts`](editor/cuts.ts) finds out what a cutout takes away.
- [`editor/climbs.ts`](editor/climbs.ts) finds out where stairs and slopes go.
- [`editor/surfaces.ts`](editor/surfaces.ts) reads the triangles in the scene and makes the combined mesh.
- `editor/easel.d.ts` has the types of the API. **Update Types** in the Package Manager writes it.
- [`package.json`](package.json) has the text and screenshots for the Package Manager and websites.

## Working on it

Easel builds the code in `editor/` by itself, and starts the package again when you return to its window
after a change. The tools below are only for the tests and types.

```
npm install
npm test
npm run typecheck
```

The guide to the API is the page **Extending the editor** in the documentation of Easel.
