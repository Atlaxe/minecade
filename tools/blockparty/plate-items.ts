// Country-Side Cooking's skillet and cutting board show what's on them as a solid item, the way the
// game draws a dropped item: every visible pixel of its texture a block one pixel thick (the user,
// 2026-12-17: the old layered quads looked flat). For each texture the station entity lists
// (games/blockparty/resource_pack/entity/kitchen_station.entity.json, but its "default"), this reads
// the picture from the Minecraft client on this PC (BDS ships none; newer versioned packs override
// older ones) and writes geometry.blockparty.plate.<name> into models/entity/plate_items.geo.json,
// each row's run of visible pixels one cube. It also writes the entity's geometry list and the
// station render controller's Array.shapes in the same order, so the model follows the texture.
// Run it by hand after adding a texture there, or after a Minecraft update:
//   node tools/blockparty/plate-items.ts
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

const PACKS = "C:/XboxGames/Minecraft for Windows/Content/data/resource_packs";
const RP = new URL("../../games/blockparty/resource_pack/", import.meta.url);
const ENTITY = new URL("entity/kitchen_station.entity.json", RP);
const CONTROLLERS = new URL("render_controllers/blockparty.render_controllers.json", RP);
const OUT = new URL("models/entity/plate_items.geo.json", RP);
/** Where the item lies: a 10 x 10 square over the plate's middle, this high, one texture pixel thick. */
const SIZE = 10;
const HEIGHT = 3;

/** The files in a .brarchive (8-byte magic, count, version, 256-byte entries, then the data). */
function brarchive(path: string): Map<string, Buffer> {
  const b = readFileSync(path);
  const count = b.readUInt32LE(8);
  const out = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    const e = 16 + i * 256;
    const name = b.toString("utf8", e + 1, e + 1 + b[e]);
    const off = 16 + count * 256 + b.readUInt32LE(e + 248);
    out.set(name, b.subarray(off, off + b.readUInt32LE(e + 252)));
  }
  return out;
}

const version = (name: string) => (name.match(/\d+/g) ?? []).map(Number);
const newer = (a: number[], b: number[]) => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
  return 0;
};
// The newest pack first: the first that has a picture is the one the game shows.
const packs = ["vanilla", ...readdirSync(PACKS).filter((d) => d.startsWith("vanilla_")).sort((a, b) => newer(version(a), version(b)))].reverse();

/** A texture's PNG (`textures/items/carrot`), from the newest pack that has it. */
function picture(path: string): Buffer {
  const parts = path.split("/");
  const file = `${parts.pop()}.png`;
  for (const pack of packs) {
    const archive = join(PACKS, pack, "__brarchive", `${parts.join("/")}.brarchive`);
    if (!existsSync(archive)) continue;
    const found = brarchive(archive).get(file);
    if (found) return found;
  }
  throw new Error(`no ${path}.png in the client's packs`);
}

/** A PNG's size and each pixel's alpha (8-bit gray, gray+alpha, RGB, RGBA or palette; not interlaced). */
export function alphaOf(png: Buffer): { width: number; height: number; alpha: Uint8Array } {
  let at = 8;
  let width = 0;
  let height = 0;
  let depth = 0;
  let type = 0;
  let paletteAlpha: Buffer | undefined;
  const data: Buffer[] = [];
  while (at < png.length) {
    const length = png.readUInt32BE(at);
    const kind = png.toString("ascii", at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + length);
    if (kind === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      depth = body[8];
      type = body[9];
      if (body[12] !== 0) throw new Error("interlaced PNGs aren't read");
    } else if (kind === "tRNS") paletteAlpha = body;
    else if (kind === "IDAT") data.push(body);
    at += 12 + length;
  }
  if (depth !== 8) throw new Error(`a ${depth}-bit PNG isn't read`);
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (!channels) throw new Error(`PNG color type ${type} isn't read`);
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const pixels = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const value = raw[y * (stride + 1) + 1 + x];
      const a = x >= channels ? pixels[y * stride + x - channels] : 0;
      const b = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const c = x >= channels && y > 0 ? pixels[(y - 1) * stride + x - channels] : 0;
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      const predicted = [0, a, b, (a + b) >> 1, paeth][filter] ?? 0;
      pixels[y * stride + x] = (value + predicted) & 0xff;
    }
  }
  const alpha = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    if (type === 6) alpha[i] = pixels[i * 4 + 3];
    else if (type === 4) alpha[i] = pixels[i * 2 + 1];
    else if (type === 3) alpha[i] = paletteAlpha?.[pixels[i]] ?? 255;
    else alpha[i] = 255;
  }
  return { width, height, alpha };
}

/** A face's piece of the texture. */
const face = (u: number, v: number, w: number, h: number) => ({ uv: [u, v], uv_size: [w, h] });

/** A texture as a flat solid: each row's runs of visible pixels a cube, its faces that run's pixels. */
export function plateGeometry(name: string, width: number, height: number, alpha: Uint8Array): object {
  const sx = SIZE / width;
  const sz = SIZE / height;
  const thick = Math.min(sx, sz);
  const cubes: object[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; ) {
      if (alpha[y * width + x] < 128) {
        x++;
        continue;
      }
      let end = x;
      while (end < width && alpha[y * width + end] >= 128) end++;
      const run = end - x;
      cubes.push({
        origin: [-SIZE / 2 + x * sx, HEIGHT, -SIZE / 2 + y * sz],
        size: [run * sx, thick, sz],
        uv: {
          up: face(x, y, run, 1),
          down: face(x, y, run, 1),
          north: face(x, y, run, 1),
          south: face(x, y, run, 1),
          west: face(x, y, 1, 1),
          east: face(end - 1, y, 1, 1),
        },
      });
      x = end;
    }
  }
  return {
    description: { identifier: `geometry.blockparty.plate.${name}`, texture_width: width, texture_height: height, visible_bounds_width: 2, visible_bounds_height: 2, visible_bounds_offset: [0, 0.5, 0] },
    bones: [{ name: "root", pivot: [0, 0, 0], cubes }],
  };
}

if (process.argv[1]?.endsWith("plate-items.ts")) {
  const entity = JSON.parse(readFileSync(ENTITY, "utf8"));
  const description = entity["minecraft:client_entity"].description;
  const shows = Object.keys(description.textures).filter((name) => name !== "default");
  const geometries = shows.map((name) => {
    const { width, height, alpha } = alphaOf(picture(description.textures[name]));
    return plateGeometry(name, width, height, alpha);
  });
  writeFileSync(OUT, JSON.stringify({ format_version: "1.12.0", "minecraft:geometry": geometries }, null, 1) + "\n");
  description.geometry = { default: "geometry.blockparty.empty", ...Object.fromEntries(shows.map((name) => [name, `geometry.blockparty.plate.${name}`])) };
  writeFileSync(ENTITY, JSON.stringify(entity, null, 2) + "\n");
  // The controller's shapes in the textures' order: none for nothing on it, then each item's own.
  const controllers = JSON.parse(readFileSync(CONTROLLERS, "utf8"));
  const station = controllers.render_controllers["controller.render.blockparty.station"];
  station.arrays.geometries = { "Array.shapes": ["Geometry.default", ...shows.map((name) => `Geometry.${name}`)] };
  station.geometry = "Array.shapes[q.property('blockparty:shows')]";
  writeFileSync(CONTROLLERS, JSON.stringify(controllers, null, 2) + "\n");
  console.log(`${shows.length} plate items, ${geometries.reduce((sum, g) => sum + (g as { bones: { cubes: unknown[] }[] }).bones[0].cubes.length, 0)} cubes`);
}
