// Bots' feelings toward the others at the table (feelings.ts).
import { describe, expect, it } from "vitest";
import { Feelings } from "../behavior_pack/scripts/feelings.ts";

/** Feelings whose bots get empathies `levels` in turn (1 to 10). */
function feelingsWith(...levels: number[]): Feelings {
  let next = 0;
  return new Feelings(() => (levels[next++] - 1) / 10);
}

describe("feelings", () => {
  it("deals each bot an empathy of 1 to 10, kept all game", () => {
    const feelings = feelingsWith(1, 10);
    expect(feelings.empathyOf("a")).toBe(1);
    expect(feelings.empathyOf("b")).toBe(10);
    expect(feelings.empathyOf("a")).toBe(1);
  });

  it("lets a wrong anger a low-empathy bot more, and a kindness warm a high-empathy one more", () => {
    const feelings = feelingsWith(2, 9);
    feelings.wronged("cold", "p", 10);
    feelings.wronged("warm", "p", 10);
    expect(feelings.feeling("cold", "p").animosity).toBeGreaterThan(feelings.feeling("warm", "p").animosity * 3);
    feelings.helped("cold", "q", 10);
    feelings.helped("warm", "q", 10);
    expect(feelings.feeling("warm", "q").generosity).toBeGreaterThan(feelings.feeling("cold", "q").generosity * 3);
    expect(feelings.regard("cold", "p")).toBeLessThan(0);
    expect(feelings.regard("warm", "q")).toBeGreaterThan(0);
  });

  it("keeps both between 0 and 100, and a kindness wears a grudge down", () => {
    const feelings = feelingsWith(1);
    for (let i = 0; i < 20; i++) feelings.wronged("a", "p", 15);
    expect(feelings.feeling("a", "p")).toEqual({ animosity: 100, generosity: 0 });
    feelings.helped("a", "p", 50);
    expect(feelings.feeling("a", "p").animosity).toBeLessThan(100);
  });

  it("picks its usual pick until a grudge against someone else outweighs it", () => {
    const feelings = feelingsWith(5);
    expect(feelings.choose("a", ["leader", "p"], 0)).toBe(0);
    feelings.wronged("a", "p", 15);
    expect(feelings.choose("a", ["leader", "p"], 0)).toBe(0);
    feelings.wronged("a", "p", 15);
    expect(feelings.choose("a", ["leader", "p"], 0)).toBe(1);
  });

  it("spares a usual pick it likes", () => {
    const feelings = feelingsWith(10);
    for (let i = 0; i < 3; i++) feelings.helped("a", "leader", 8);
    expect(feelings.choose("a", ["leader", "p"], 0)).toBe(1);
  });

  it("warms a bot with a grudge to whoever wrongs the one it holds it against", () => {
    const feelings = feelingsWith(1, 1);
    for (let i = 0; i < 3; i++) feelings.wronged("a", "victim", 15);
    feelings.sided("victim", "p", ["a", "b"]);
    expect(feelings.feeling("a", "p").generosity).toBeGreaterThan(0);
    expect(feelings.feeling("b", "p").generosity).toBe(0);
  });

  it("has a warm bot pity those behind and a cold bot envy those ahead", () => {
    const feelings = feelingsWith(10, 1);
    const trail = new Map([
      ["first", 0],
      ["last", 1],
    ]);
    feelings.standings(["warm", "cold"], trail);
    expect(feelings.regard("warm", "last")).toBeGreaterThan(0);
    expect(feelings.feeling("warm", "first").animosity).toBe(0);
    expect(feelings.regard("cold", "first")).toBeLessThan(0);
    expect(feelings.feeling("cold", "last").generosity).toBe(0);
  });
});
