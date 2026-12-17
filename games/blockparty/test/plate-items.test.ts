// Country-Side Cooking's solid plate items (tools/blockparty/plate-items.ts): a texture's alpha read
// from its PNG, and each row's run of visible pixels one cube.
import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { alphaOf, plateGeometry } from "../../../tools/blockparty/plate-items.ts";

/** A PNG of RGBA rows (filter 0 on each). */
function png(width: number, rows: number[][]): Buffer {
  const chunk = (kind: string, body: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length, 0);
    head.write(kind, 4, "ascii");
    return Buffer.concat([head, body, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(rows.length, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.concat(rows.map((row) => Buffer.from([0, ...row])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

describe("plate items", () => {
  it("reads alpha and makes a cube per run of visible pixels", () => {
    const seen = [1, 1, 1, 255];
    const clear = [0, 0, 0, 0];
    const { width, height, alpha } = alphaOf(png(3, [[...seen, ...seen, ...clear], [...clear, ...seen, ...seen]]));
    expect([width, height, [...alpha]]).toEqual([3, 2, [255, 255, 0, 0, 255, 255]]);
    const cubes = (plateGeometry("test", width, height, alpha) as { bones: { cubes: { uv: { up: { uv: number[]; uv_size: number[] } } }[] }[] }).bones[0].cubes;
    expect(cubes.map((cube) => [cube.uv.up.uv, cube.uv.up.uv_size])).toEqual([
      [[0, 0], [2, 1]],
      [[1, 1], [2, 1]],
    ]);
  });
});
