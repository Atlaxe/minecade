// Country-Side Cooking's recipes as players see them (behavior_pack/scripts/minigames/cook.ts): a
// pot's mix makes its dish in any order, the top right line stays word-first, every dish's step
// papers say how to get each ingredient, and what a skillet or board shows matches its textures.
import { describe, expect, it } from "vitest";
import { DISHES, DISPLAY, dishFor, howTo, recipeLine, stepsOf } from "../behavior_pack/scripts/minigames/cook.ts";
import cook from "../minigames/cook.json";
import station from "../resource_pack/entity/kitchen_station.entity.json";
import controllers from "../resource_pack/render_controllers/blockparty.render_controllers.json";
import stationBehavior from "../behavior_pack/entities/kitchen_station.json";

describe("Country-Side Cooking", () => {
  it("knows a pot dish from its mix in any order, and nothing from a mix one short", () => {
    for (const dish of DISHES.filter((one) => one.in === "pot")) {
      const counts = new Map<string, number>();
      for (const one of [...dish.from].reverse()) {
        const key = `${one.id}${one.chopped ? "*" : ""}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      expect(dishFor(counts)?.id, dish.name).toBe(dish.id);
      const [first] = counts.keys();
      counts.set(first, (counts.get(first) ?? 1) - 1);
      if (counts.get(first) === 0) counts.delete(first);
      expect(dishFor(counts)?.id, `${dish.name} one short`).not.toBe(dish.id);
    }
    expect(dishFor(new Map())).toBeUndefined();
  });

  it("puts each dish's recipe on one word-first line", () => {
    expect(recipeLine(DISHES.find((dish) => dish.name === "Apple Pie")!)).toBe("Apple Pie: 2 chopped apples, sugar, wheat, milk");
    for (const dish of DISHES) expect(recipeLine(dish)).toMatch(/^[A-Z]/);
  });

  it("gives every dish step papers that fit the inventory, each ingredient's saying where it comes from", () => {
    for (const dish of DISHES) {
      const steps = stepsOf(dish);
      expect(steps.length, dish.name).toBeLessThanOrEqual(27);
      expect(steps.at(-1)?.title, dish.name).toContain("villager");
      for (const step of steps) expect(step.how.length, `${dish.name}: ${step.title}`).toBeGreaterThan(0);
    }
    expect(howTo("minecraft:carrot*")).toEqual(["Harvest it in the fields", "Cut it on a cutting board with your wooden sword"]);
    expect(howTo("minecraft:milk_bucket")).toEqual(["Take a bucket from a cabinet or counter", "Use it on a cow"]);
  });

  it("shows on a skillet or board what its textures draw, in the same order", () => {
    const keys = controllers.render_controllers["controller.render.blockparty.station"].arrays.textures["Array.shows"];
    expect(keys).toHaveLength(DISPLAY.length);
    expect(Object.keys(station["minecraft:client_entity"].description.textures)).toHaveLength(DISPLAY.length);
    DISPLAY.forEach((id, i) => {
      if (i > 0) expect(keys[i], id).toBe(`Texture.${id.replace("minecraft:", "")}`);
    });
    for (const id of [...cook.chop, ...Object.keys(cook.skillet), ...Object.values(cook.skillet)]) expect(DISPLAY, id).toContain(id);
    expect(stationBehavior["minecraft:entity"].description.properties["blockparty:shows"].range).toEqual([0, DISPLAY.length - 1]);
  });
});
