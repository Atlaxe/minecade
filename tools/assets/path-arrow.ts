// Draws Block Party's path arrow (blockparty:path_arrow, on the ground between two spaces): a white
// arrow with a dark edge, 16 x 16. It points down the picture: a model's top face has the picture's
// bottom edge at its front.
//
//   npx tsx tools/assets/path-arrow.ts
import { writeFileSync } from "node:fs";
import { blankImage, encodePng } from "../skins/png.ts";

// "#" white, "o" the dark edge.
const ROWS = [
  "................",
  ".....oooooo.....",
  ".....o####o.....",
  ".....o####o.....",
  ".....o####o.....",
  ".....o####o.....",
  ".....o####o.....",
  ".ooooo####ooooo.",
  ".o############o.",
  "..o##########o..",
  "...o########o...",
  "....o######o....",
  ".....o####o.....",
  "......o##o......",
  ".......oo.......",
  "................",
];

const image = blankImage(16, 16);
ROWS.forEach((row, y) =>
  [...row].forEach((dot, x) => {
    if (dot === ".") return;
    const shade = dot === "#" ? 255 : 40;
    image.data.set([shade, shade, shade, 255], (y * 16 + x) * 4);
  }),
);
writeFileSync(new URL("../../games/blockparty/resource_pack/textures/blockparty/path_arrow.png", import.meta.url), encodePng(image));
