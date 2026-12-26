// Draws Block Party's path arrow (blockparty:path_arrow, on the ground between two spaces): a see-through
// black arrow, 16 x 16 (the user, 2026-12-25). It points down the picture: a model's top face has the picture's
// bottom edge at its front.
//
//   npx tsx tools/assets/path-arrow.ts
import { writeFileSync } from "node:fs";
import { blankImage, encodePng } from "../skins/png.ts";

const ROWS = [
  "................",
  ".....######.....",
  ".....######.....",
  ".....######.....",
  ".....######.....",
  ".....######.....",
  ".....######.....",
  ".##############.",
  ".##############.",
  "..############..",
  "...##########...",
  "....########....",
  ".....######.....",
  "......####......",
  ".......##.......",
  "................",
];

const image = blankImage(16, 16);
ROWS.forEach((row, y) =>
  [...row].forEach((dot, x) => {
    if (dot === ".") return;
    image.data.set([0, 0, 0, 128], (y * 16 + x) * 4);
  }),
);
writeFileSync(new URL("../../games/blockparty/resource_pack/textures/blockparty/path_arrow.png", import.meta.url), encodePng(image));
