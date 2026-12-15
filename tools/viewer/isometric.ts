// An isometric picture of a map, for the Panel's map cards that have no thumbnail (the user's ask,
// 2026-12-15). Panel only: the lobby and the servers never see it, and it isn't a thumbnail, so it
// is not saved in the map. Drawn from the map's view file and the viewer's color table, with the
// painter's method (blocks drawn from far to near, only their top and two sides), and kept in
// work\viewer\iso\<target>\<map>.png next to the view's stamp, so a changed world draws again.
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { encodePng } from "../skins/png.ts";
import type { ColorTable, Rgba } from "./looks.ts";
import { decodeView, lookAt, type View } from "./view-format.ts";

/** Blocks nobody sees: looked through, never drawn. */
const INVISIBLE = /^minecraft:(air|structure_void|barrier|invisible_bedrock|light_block(_\d+)?|light)$/;
/** How bright each drawn side is: top, the side toward the lower right, the side toward the lower left. */
const SHADE = [1, 0.8, 0.62];
const FALLBACK: Rgba = [128, 128, 128, 255];
/** About how wide the picture is, in pixels. */
const WIDTH = 1000;

/** The picture of a view as a PNG; undefined when there's nothing to draw. */
export function isometricPng(view: View, table: ColorTable): Buffer | undefined {
  if (view.list.length === 0) return undefined;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const { x, y, z } of view.list) {
    for (const [axis, at] of [x, y, z].entries()) {
      min[axis] = Math.min(min[axis], at * 16);
      max[axis] = Math.max(max[axis], at * 16 + 16);
    }
  }
  const [w, h, d] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  // The block at (x, y, z) of the box, with the sections' look ids; 0 is air.
  const grid = new Uint16Array(w * h * d);
  const index = (x: number, y: number, z: number) => (x * d + z) * h + y;
  for (const section of view.list) {
    const [ox, oy, oz] = [section.x * 16 - min[0], section.y * 16 - min[1], section.z * 16 - min[2]];
    for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) for (let y = 0; y < 16; y++) grid[index(ox + x, oy + y, oz + z)] = lookAt(section.blocks, x, y, z);
  }
  // Per look: its three face colors (none when invisible), and whether it hides what is behind it.
  const faces = view.looks.map((look, id) => {
    if (id === 0 || INVISIBLE.test(look.name)) return undefined;
    return table.blocks[look.name] ?? [FALLBACK, FALLBACK, FALLBACK];
  });
  const solid = faces.map((colors) => colors !== undefined && colors.every((color) => color[3] >= 200));
  const open = (x: number, y: number, z: number) => x >= w || y >= h || z >= d || !solid[grid[index(x, y, z)]];

  const s = Math.max(2, Math.min(4, Math.floor(WIDTH / (w + d))));
  const width = (w + d) * s;
  const height = Math.ceil((w + d) * s / 2 + h * s) + s;
  const data = new Uint8Array(width * height * 4);
  const put = (px: number, py: number, color: Rgba, shade: number) => {
    if (px < 0 || px >= width || py < 0 || py >= height) return;
    const at = (py * width + px) * 4;
    data[at] = color[0] * shade;
    data[at + 1] = color[1] * shade;
    data[at + 2] = color[2] * shade;
    data[at + 3] = 255;
  };
  // Far to near: x, z and y rising, the viewer being over the high x, high z corner.
  for (let x = 0; x < w; x++) {
    for (let z = 0; z < d; z++) {
      const cx = (x - z + d) * s;
      for (let y = 0; y < h; y++) {
        const colors = faces[grid[index(x, y, z)]];
        if (!colors) continue;
        const up = open(x, y + 1, z);
        const right = open(x + 1, y, z);
        const left = open(x, y, z + 1);
        if (!up && !right && !left) continue;
        const cy = Math.round(((x + z) * s) / 2 + (h - y) * s);
        if (up) {
          for (let dx = -s; dx < s; dx++) {
            const half = ((1 - Math.abs(dx + 0.5) / s) * s) / 2;
            for (let py = Math.round(cy - half); py < Math.round(cy + half); py++) put(cx + dx, py, colors[0], SHADE[0]);
          }
        }
        if (right) {
          for (let dx = 0; dx < s; dx++) for (let py = Math.round(cy + (s - dx) / 2); py < Math.round(cy + (s - dx) / 2) + s + 1; py++) put(cx + dx, py, colors[2], SHADE[1]);
        }
        if (left) {
          for (let dx = -s; dx < 0; dx++) for (let py = Math.round(cy + (dx + s) / 2); py < Math.round(cy + (dx + s) / 2) + s + 1; py++) put(cx + dx, py, colors[2], SHADE[2]);
        }
      }
    }
  }
  const picture = crop({ width, height, data }, 6);
  return picture && encodePng(picture);
}

/** The picture cut down to what is drawn, with a margin. */
function crop({ width, height, data }: { width: number; height: number; data: Uint8Array }, margin: number): { width: number; height: number; data: Uint8Array } | undefined {
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      if (data[(py * width + px) * 4 + 3] === 0) continue;
      [left, top, right, bottom] = [Math.min(left, px), Math.min(top, py), Math.max(right, px), Math.max(bottom, py)];
    }
  }
  if (right < 0) return undefined;
  const [cw, ch] = [right - left + 1 + margin * 2, bottom - top + 1 + margin * 2];
  const out = new Uint8Array(cw * ch * 4);
  for (let py = top; py <= bottom; py++) out.set(data.subarray((py * width + left) * 4, (py * width + right + 1) * 4), ((py - top + margin) * cw + margin) * 4);
  return { width: cw, height: ch, data: out };
}

/**
 * The map's picture file in `dir`, drawn from its gzipped view when it has none for this stamp
 * (an older one goes); undefined when the view has nothing to draw.
 */
export function cachedIsometric(dir: string, gzipped: Buffer, stamp: string, table: () => ColorTable): string | undefined {
  const file = join(dir, `${stamp}.png`);
  if (!existsSync(file)) {
    const png = isometricPng(decodeView(new Uint8Array(gunzipSync(gzipped))), table());
    if (!png) return undefined;
    mkdirSync(dir, { recursive: true });
    for (const old of readdirSync(dir)) rmSync(join(dir, old), { force: true });
    writeFileSync(file, png);
  }
  return file;
}
