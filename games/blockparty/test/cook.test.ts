// Cook's Request's recipes as players see them (behavior_pack/scripts/minigames/cook.ts): a pot's
// mix makes its dish in any order, the top right line stays word-first, and the Recipes book's
// pages fit a written book.
import { describe, expect, it } from "vitest";
import { DISHES, dishFor, recipeLine, recipePages } from "../behavior_pack/scripts/minigames/cook.ts";

describe("Cook's Request", () => {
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

  it("fits the Recipes book: 50 pages at most, 256 characters each, every dish named", () => {
    const pages = recipePages();
    expect(pages.length).toBeLessThanOrEqual(50);
    for (const page of pages) expect(page.length).toBeLessThanOrEqual(256);
    for (const dish of DISHES) expect(pages.some((page) => page.includes(dish.name)), dish.name).toBe(true);
  });
});
