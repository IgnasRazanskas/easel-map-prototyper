# Map Prototyper

A package for the Easel editor that blocks out maps in the Scene view: drag blocks
and cylinders on the ground, cut doors, windows and round holes into them, join them with stairs and
slopes, and combine what is done into one mesh.

![A wall with a door and a window](images/wall.png)

To install it, open **Packages** in the Project panel of Easel, choose **Add from Folder…** and this
folder, then **Import** and **Allow**.

| Do                | How                                                                                                                                    |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Add a block       | **Block** (`B`), then drag on the ground or on any side of something. The wheel changes **Height** meanwhile                           |
| Add a cylinder    | **Cylinder** (`C`), then drag from its middle to its edge, on the ground or on any side of something. The wheel changes **Height** too |
| Add stairs        | **Stairs** (`T`), then drag from one surface to a higher or lower one                                                                  |
| Add a slope       | **Slope** (`Shift+T`), then drag from one surface to a higher or lower one                                                             |
| Cut a hole        | **Cut Out** (`Shift+B`), then drag on the side of a block, cylinder or stairs. The wheel changes **Depth** meanwhile                   |
| Cut a round hole  | **Round Cut Out** (`Shift+C`), then drag from its middle to its edge. The wheel changes **Depth** too                                  |
| Select            | **Select** (`Q`), then click something that you made, or drag a rectangle over several. `Ctrl` adds or removes                         |
| Change sizes      | Select one or more, then set **Height**, **Radius** and such in the Inspector                                                          |
| Close the holes   | Select blocks or cylinders, then **Fill Cutouts**                                                                                      |
| Make one mesh     | Select one or more blocks, cylinders, stairs and slopes, or their parent, then **Combine into One Mesh**                               |
| Set size and such | The tab **Map Prototyper** at the right edge of the Scene view (`N`)                                                                   |

**Fill Cutouts** and **Combine into One Mesh** are in the tab, in the Inspector of a block, in the
right-click menu of objects and in **Packages ▸ Map Prototyper**.

## Height of blocks

Blocks stick out of the face that you drag them on: up from the ground, sideways from a wall, down from a ceiling, and
tilted from a slope. **Height** in the tab is then how far they stick out. On walls and ceilings they still stand upright
afterwards, so **Height** in the Inspector goes up. Turn off **Follow Faces** in the tab to only put blocks and cylinders on
the ground and on level faces.

Turn the mouse wheel while you drag a block or cylinder: each notch makes it one cell of the
**Grid** higher or lower, from one cell to 10 m. This is **Height** in the tab, so it stays for the next blocks too, also
if you cancel the drag. It does not change blocks that are already there; the Inspector does.

## The prototype material

What you make has the material **Prototype**, so that you can see how large things are and where they point:

- **Grid Lines**: lines around squares, and thinner ones for each quarter of a square. They never stretch, whatever the
  size of a block. On its sides they start at its bottom, wherever that is, and on its top they go on from one block to the next.
- **Square Size**: how wide and high a square is, from 0.05 to 100 m. It is 1 m at first. It only changes the look: blocks
  snap to the **Grid** of **Blocks**, so set both to the same if you want that.
- **Height Numbers**: on walls, how many metres the bottom of each square is above the ground, such as 0, 0.5 and 1 with squares of 0.5 m. They count from a
  height of 0 in the world, so what stands on a roof of 2.5 m has 2.5 in its lowest squares, then 3.5 with squares of 1 m.
- **Side Colors**: a light tint in the color of the axis that a side points along, as in the gizmos: X red, Y green
  and Z blue. Sides that point the other way are a little darker. Slopes and round sides have a mix.

All of this is in **Prototype Material** in the tab, for the whole project at once. A running game shows changes
of them after the next Play.

To give it to blocks from before, use **Packages ▸ Map Prototyper ▸ Select All Blocks**, then choose **Prototype** as
the **Material** in the Inspector. Any other material replaces it in the same way, and **Default** is plain.

All pieces of a block start at the same height, so squares go on around a door. Several blocks that are combined into one mesh start at the
lowest of them.

Lines and numbers stay where they are in the world, so they slide over something that moves while the game runs, such as an
elevator. Thumbnails show the material without them.

## Changing what is there

**Select** picks whole blocks, cylinders, stairs and slopes, where a click without it picks one of
their pieces. The section **Map Object** in the Inspector then has their sizes, material and collision.
Drag a slider, or type a number, which can also be more than the slider goes to.

With several selected, it has the sizes that all of them have, and a change goes to every one: select
all walls of a house and set **Height** once. **—** means that they differ. All changes until you let go
of the slider or leave the field are one step to undo.

| Of             | Sizes                                                                    | What stays in place       |
| -------------- | ------------------------------------------------------------------------ | ------------------------- |
| Block          | **Width** along its X, **Height**, **Depth** along its Z                 | The bottom and the middle |
| Cylinder, pipe | **Radius**, **Height**                                                   | The bottom and the middle |
| Stairs         | **Width**, **Height**, **Step Height**, **Step Depth**, **Solid Stairs** | The bottom and upper edge |
| Slope          | **Width**, **Height**, **Length**                                        | The bottom and upper edge |

Holes keep their size and place, so a door stays as it is when its wall gets higher. Parts that
a smaller size leaves out are gone once you let go. A cylinder or wall with a round hole can need
another mesh, and is only an outline until then.

Another **Step Height** changes how many steps there are, and not how high the stairs go. Stairs with
cutouts and what was combined into one mesh have no sizes any more.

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
straight along the axis, so that pipes meet at right angles. Turn off **Follow Faces** in the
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
**Triangle Mesh**, which is for things that do not move. It is **Static** if all of the pieces were.

Around cylinders and round holes, images repeat as often as fits without a seam. Where a round piece
goes into another one, the sides inside stay. They are only left out where pieces lie against each other.

It cannot be cut or filled any more, but it can be combined again with others. Undo brings the blocks
back, and leaves the file.

## How it is made

A block is an object with the tag `map-block`. Its children are cubes with colliders, or meshes where something is round, so scenes and
games need nothing of this package but the look of the prototype material.

That is one material for everything, `public/map-prototyper/Prototype.material.json`, and
`public/map-prototyper/Prototype.json` has what is chosen in the tab: `lines` and `numbers` are true or false, `size` is that of a square in metres, and
`colors` is from 0 to 1. The package draws the lines, numbers and tints in the shader from the place in the world,
without images. So all pieces share the material in every size, and **Static** ones are still drawn together if their blocks start at the same height.
In a project without this package, the material is plain light grey. Its **Color** can be changed, but images in it are not shown.

New blocks are **Static**: the game knows that they never move, and draws all their pieces together, so
holes do not make a map slow. Untick **Static** in the Inspector on a block that a script moves, such as an
elevator. Easel has this since API 5; in an older one, blocks are made without it.

Cutting replaces a cube by the smaller ones around the hole. Stairs
have a cube for each step, and also the tag `map-stairs`. Another one, such as `map-steps +x 0.2`,
remembers where they go up and the **Step Height** that was asked for. All sizes are read from the pieces. All slopes share one mesh,
`map-prototyper/Slope Piece.mesh.glb`.

All cylinders share a mesh too, `map-prototyper/Cylinder Piece.mesh.glb`. A round hole in a block leaves
cubes and one piece with a mesh around it, and a cylinder stays one piece with a mesh for all its cuts.
These meshes are in `map-prototyper/pieces/`. Pieces of the same form share one in all sizes. Tags of the
piece, such as `map-cut y …`, remember its cuts, so that it can be cut again or filled. Cut pieces have a
collider with the shape **Triangle Mesh**.

- [`editor/index.ts`](editor/index.ts) has the tools, sections and commands.
- [`editor/select-tool.ts`](editor/select-tool.ts) has the tool **Select**, and
  [`editor/marquee.ts`](editor/marquee.ts) finds out what its rectangle touches.
- [`editor/properties.ts`](editor/properties.ts) has the fields in the Inspector, and
  [`editor/edits.ts`](editor/edits.ts) changes the pieces for them.
- [`editor/forms.ts`](editor/forms.ts) has the sizes of each kind of object, and what they change.
- [`editor/pieces.ts`](editor/pieces.ts) has the tags, and what tells pieces apart.
- [`editor/boxes.ts`](editor/boxes.ts) has the geometry of blocks.
- [`editor/solids.ts`](editor/solids.ts) makes the surface of cylinders, and of what has round holes.
- [`editor/frames.ts`](editor/frames.ts) turns what is made for the ground so that it stands on a wall.
- [`editor/cuts.ts`](editor/cuts.ts) finds out what a cutout takes away.
- [`editor/prototype.ts`](editor/prototype.ts) writes the prototype material, and shows it in the Scene view.
  [`game/index.ts`](game/index.ts) shows it in games, and [`game/shader.ts`](game/shader.ts) is what both draw.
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

## License

[MIT](LICENSE)
