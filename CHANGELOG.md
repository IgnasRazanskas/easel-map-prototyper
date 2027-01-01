# Changelog

## 1.3.0

- **Block** works on every side of something: walls, ceilings and slopes, and not only on level faces. Turn off
  **Follow Faces** in the tab, which was **Cylinders Follow Faces**, to keep blocks and cylinders upright on level faces.
- The squares of the **Prototype** material start at the bottom of each block, and not in the middle of a square if it stands at
  another height. The numbers still are heights above the ground.

## 1.2.0

- What you make has a new material, **Prototype**: a grid with squares of any size, heights on the walls, and a light tint for
  the direction of each side. Turn off what you do not need in **Prototype Material** in the tab.
- To give it to blocks from before, select them and choose **Prototype** as their **Material**.
- The package now also has code for games, which draws this material. Easel can ask to update the files of an old game.
