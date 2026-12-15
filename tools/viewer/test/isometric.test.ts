// The isometric picture of a map (isometric.ts): a small view comes out as a PNG cut to what's drawn.
import { describe, expect, it } from "vitest";
import { decodePng } from "../../skins/png.ts";
import { isometricPng } from "../isometric.ts";
import { VIEW_FORMAT, type View } from "../view-format.ts";

const table = { stamp: "t", blocks: { "minecraft:stone": [[200, 200, 200, 255], [100, 100, 100, 255], [150, 150, 150, 255]] } } as never;
const view = (blocks: number | Uint16Array): View => ({
  format: VIEW_FORMAT, stamp: "s", box: { min: [0, 0, 0], max: [15, 15, 15] }, sections: 1,
  looks: [{ name: "minecraft:air" }, { name: "minecraft:stone" }], list: [{ x: 0, y: 0, z: 0, blocks }],
});

describe("isometricPng", () => {
  it("draws a block's top lighter than its sides", () => {
    const blocks = new Uint16Array(4096);
    blocks[0] = 1;
    const image = decodePng(isometricPng(view(blocks), table)!);
    const colors = new Set<number>();
    for (let at = 0; at < image.data.length; at += 4) if (image.data[at + 3]) colors.add(image.data[at]);
    expect([...colors].sort((a, b) => a - b)).toEqual([93, 120, 200]);
  });
  it("draws a solid section as a cube", () => {
    const image = decodePng(isometricPng(view(1), table)!);
    expect(Math.abs(image.width - image.height)).toBeLessThanOrEqual(2);
  });
  it("draws nothing for air", () => {
    expect(isometricPng(view(0), table)).toBeUndefined();
  });
});
