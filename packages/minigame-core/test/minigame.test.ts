// The framework end to end against the fake world: three different games run back to back on
// one server root, and after each one nothing may be left behind (listeners, runs, scopes,
// objectives, game rules, locked or spectating players, open forms).
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { GameConfig } from "../src/config.ts";
import { runtimeMapConfig } from "../src/map-config.ts";
import { Minigame } from "../src/game/minigame.ts";
import { MODE_MARK, previewLine } from "../src/hud.ts";
import { removeLeftoverObjectives } from "../src/game/sidebar.ts";
import type { Result } from "../src/game/results.ts";
import { ItemStack, world, type FakePlayer } from "./fake-mc-server.ts";
import { closedFor, openLiveForm, queueFormResponses } from "./fake-mc-server-ui.ts";
import { ARENA, createHarness, everyoneLeaves, expectBaseline as expectBaselineOf, playToEnd as playToEndOn, snapshot as snapshotOf, statsRows, ticks, type Baseline, type Harness } from "./game-harness.ts";

class TestGame extends Minigame {
  onEndHook: ((result: Result) => void) | undefined;

  protected override onEnd(result: Result): void {
    this.onEndHook?.(result);
  }
}

let harness: Harness;
const context = (expected: string[]) => harness.context(expected);
const snapshot = () => snapshotOf(harness.root);
const playToEnd = (game: Minigame, baseline: Baseline, act: () => Promise<void>) => playToEndOn(game, harness.root, baseline, act);
const expectBaseline = (baseline: Baseline) => expectBaselineOf(harness.root, baseline);
const statsOf = (from: number) => statsRows(harness.sent, from);
/** Holds the star, which brings up the kit form before the match. */
const star = (player: FakePlayer) => player.inventory.items().some((item) => item.typeId === "minecraft:nether_star");

beforeAll(() => {
  harness = createHarness();
});

afterEach(() => {
  vi.mocked(console.warn).mockClear();
});

describe("three games in a row on one server", () => {
  it("1: a free-for-all with kits, a projectile kill and a leaver", async () => {
    const config: GameConfig = {
      id: "ffa",
      name: "FFA",
      minPlayers: 2,
      maxPlayers: 4,
      countdownSeconds: 3,
      endDelaySeconds: 1,
      kits: { select: "match", list: [{ id: "sword", name: "Sword", items: [{ item: "minecraft:iron_sword" }] }, { id: "bow", name: "Bow", items: [{ item: "minecraft:bow" }] }] },
      stats: { mode: "solo", pvp: true },
    };
    const players = ["A", "B", "C", "D"].map((name) => world.join(name));
    const [a, b, c, d] = players;
    const baseline = snapshot();
    const from = harness.sent.length;
    const game = new TestGame(context(["A", "B", "C", "D"]), config);

    const result = await playToEnd(game, baseline, async () => {
      await ticks(2);
      expect(game.phase).toBe("picking");
      expect(a.unlocked).toBe(false); // frozen while picking
      // A picks the bow, and only A's form shows it; B closes the kit form, and it comes back; C
      // closes it and brings it back at once with the star; C and D never pick.
      expect(star(a)).toBe(true);
      openLiveForm("A")!.click("Bow");
      expect(openLiveForm("A")!.disabledButtons()).toEqual(["Bow"]);
      openLiveForm("B")!.dismiss();
      openLiveForm("C")!.dismiss();
      await ticks(1);
      expect(openLiveForm("B")).toBeUndefined();
      world.afterEvents.itemUse.emit({ source: c, itemStack: new ItemStack("minecraft:nether_star") });
      expect(openLiveForm("C")!.texts()).toContain("Bow");
      await ticks(20);
      // Its items as text (this game has no pictures) over a button with its name.
      expect(openLiveForm("B")!.texts()).toEqual([expect.stringContaining("Waiting for"), "Iron Sword", "Sword", "Bow", "Bow"]);
      // After 30 seconds the rest get the first kit, and the countdown runs.
      await ticks(29 * 20);
      expect(game.phase).toBe("countdown");
      expect(["A", "B", "C", "D"].map(openLiveForm)).toEqual([undefined, undefined, undefined, undefined]);
      // The star brings up the kit form until the match starts (no status line): A changes to the sword.
      world.afterEvents.itemUse.emit({ source: a, itemStack: new ItemStack("minecraft:nether_star") });
      expect(openLiveForm("A")!.texts()).toEqual(["Iron Sword", "Sword", "Bow", "Bow"]);
      expect(openLiveForm("A")!.disabledButtons()).toEqual(["Bow"]);
      openLiveForm("A")!.click("Sword");
      expect(openLiveForm("A")!.disabledButtons()).toEqual(["Sword"]);
      await ticks(3 * 20 + 5);
      expect(game.phase).toBe("playing");
      expect(openLiveForm("A")).toBeUndefined();
      expect(a.unlocked).toBe(true);
      expect(a.inventory.items().map((item) => item.typeId)).toEqual(["minecraft:iron_sword"]);
      expect(c.inventory.items().map((item) => item.typeId)).toEqual(["minecraft:iron_sword"]);

      world.hurt(c, 25, "entityAttack", { attacker: a }); // lethal: intercepted, no vanilla death
      expect(c.health.currentValue).toBe(20);
      await ticks(1);
      expect(c.gameMode).toBe("Spectator");
      // Spectators can't hurt anyone, or be hurt.
      world.hurt(d, 5, "entityAttack", { attacker: c });
      world.hurt(c, 5, "entityAttack", { attacker: d });
      expect([d.health.currentValue, c.health.currentValue]).toEqual([20, 20]);

      world.hurt(d, 20, "projectile", { attacker: b, projectile: "minecraft:arrow" });
      world.leave("B"); // the shooter leaves before the down is handled: credit still holds
      await ticks(2);
    });

    expect(result).toMatchObject({ kind: "win", players: ["A"] });
    const rows = statsOf(from);
    expect(rows.map(({ n, r, k, d, dd, dt }) => ({ n, r, k, d, dd, dt }))).toEqual([
      { n: "A", r: "w", k: 1, d: 0, dd: 20, dt: 0 },
      { n: "B", r: "l", k: 1, d: 1, dd: 20, dt: 0 },
      { n: "C", r: "l", k: 0, d: 1, dd: 0, dt: 20 },
      { n: "D", r: "l", k: 0, d: 1, dd: 0, dt: 20 },
    ]);
    expect(rows.find((row) => row.n === "B")?.q).toBe(1);
    expectBaseline(baseline);
    everyoneLeaves();
  });

  it("2: a countdown that loses a player goes back to waiting, then gives up", async () => {
    const config: GameConfig = { id: "duel", name: "Duel", minPlayers: 2, maxPlayers: 2, countdownSeconds: 3, waitForPlayersSeconds: 2 };
    const [a] = [world.join("A"), world.join("B")];
    const baseline = snapshot();
    const from = harness.sent.length;
    const game = new TestGame(context(["A", "B"]), config);

    const result = await playToEnd(game, baseline, async () => {
      await ticks(2);
      expect(game.phase).toBe("countdown");
      expect(a.unlocked).toBe(false);
      world.leave("B");
      await ticks(25);
      expect(a.unlocked).toBe(true); // released when the countdown stopped
    });

    expect(result).toEqual({ kind: "aborted", reason: "not_enough_players" });
    expect(statsOf(from)).toEqual([]);
    expectBaseline(baseline);
    everyoneLeaves();
  });

  it("3: teams with respawns: a win while a respawn is pending, a rejoin, no friendly fire", async () => {
    const config: GameConfig = {
      id: "teams",
      name: "Teams",
      minPlayers: 2,
      maxPlayers: 4,
      countdownSeconds: 3,
      endDelaySeconds: 1,
      teams: { count: 2, pick: false },
      respawn: { mode: "unlimited", delaySeconds: 2 },
      scoring: { per: "team", perKill: 1, target: 2 },
      stats: { mode: "team", pvp: true },
    };
    const players = new Map(["A", "B", "C", "D"].map((name) => [name, world.join(name)]));
    const baseline = snapshot();
    const from = harness.sent.length;
    const game = new TestGame(context(["A", "B", "C", "D"]), config);
    let winner = "";

    const result = await playToEnd(game, baseline, async () => {
      await ticks(3 * 20 + 5);
      expect(game.phase).toBe("playing");
      const teamOf = (name: string) => game.roster.get(name)!.team!;
      const names = [...players.keys()];
      const killer = names[0];
      const mate = names.find((name) => name !== killer && teamOf(name) === teamOf(killer))!;
      const [first, second] = names.filter((name) => teamOf(name) !== teamOf(killer));
      winner = teamOf(killer);
      const player = (name: string) => players.get(name) as FakePlayer;
      expect(world.scoreboard.sidebar).toBeDefined();

      world.hurt(player(mate), 5, "entityAttack", { attacker: player(killer) }); // teammates can't hurt each other
      expect(player(mate).health.currentValue).toBe(20);

      players.set(mate, world.rejoin(mate)); // back mid-game: spectating
      await ticks(3);
      expect(player(mate).gameMode).toBe("Spectator");

      world.hurt(player(first), 30, "entityAttack", { attacker: player(killer) });
      await ticks(1);
      expect(player(first).gameMode).toBe("Spectator"); // respawning in 2 s
      expect(player(first).titles.at(-1)).toBe("§e2 | §7Respawning in§r");
      world.hurt(player(second), 30, "entityAttack", { attacker: player(killer) });
      await ticks(1);
      const teleportsAtWin = player(first).teleports.length;
      await ticks(3 * 20);
      expect(player(first).teleports.length).toBe(teleportsAtWin); // the pending respawn never ran
    });

    expect(result).toMatchObject({ kind: "win", team: winner });
    const rows = statsOf(from);
    expect(rows.reduce((sum, row) => sum + row.k, 0)).toBe(2); // nothing carried over from game 1
    expect(rows.filter((row) => row.r === "w").every((row) => row.tm === winner)).toBe(true);
    expectBaseline(baseline);
    everyoneLeaves();
  });
});

describe("Minigame details", () => {
  it("several lethal hits in one tick make one death and one kill", async () => {
    const config: GameConfig = { id: "ffa2", name: "FFA", minPlayers: 2, maxPlayers: 3, countdownSeconds: 1, endDelaySeconds: 1, stats: { mode: "solo" } };
    const [a, b, c] = ["A", "B", "C"].map((name) => world.join(name));
    const baseline = snapshot();
    const from = harness.sent.length;
    const game = new TestGame(context(["A", "B", "C"]), config);
    await playToEnd(game, baseline, async () => {
      await ticks(25);
      world.hurt(c, 30, "entityAttack", { attacker: a });
      world.hurt(c, 30, "entityAttack", { attacker: b });
      world.hurt(c, 30, "entityAttack", { attacker: a });
      await ticks(1);
      world.hurt(b, 30, "entityAttack", { attacker: a });
      await ticks(1);
    });
    const rows = statsOf(from);
    // Only the first lethal hit on C counts: the later ones, B's included, are canceled.
    expect(rows.find((row) => row.n === "C")).toMatchObject({ d: 1, dt: 20 });
    expect(rows.find((row) => row.n === "A")).toMatchObject({ k: 2, dd: 40, r: "w" });
    expect(rows.find((row) => row.n === "B")).toMatchObject({ k: 0, dd: 0 });
    expectBaseline(baseline);
    everyoneLeaves();
  });

  it("handles a death it couldn't intercept (absorption) once, through the backstop", async () => {
    const config: GameConfig = { id: "ffa3", name: "FFA", minPlayers: 2, maxPlayers: 3, countdownSeconds: 1, endDelaySeconds: 1, stats: { mode: "solo" } };
    const [a, b, c] = ["A", "B", "C"].map((name) => world.join(name));
    const baseline = snapshot();
    const from = harness.sent.length;
    const game = new TestGame(context(["A", "B", "C"]), config);
    await playToEnd(game, baseline, async () => {
      await ticks(25);
      c.addEffect("absorption", 100);
      world.hurt(c, 30, "entityAttack", { attacker: a }); // let through: absorption might save them
      await ticks(10);
      expect(c.gameMode).toBe("Spectator");
      world.kill(b); // /kill fires the before-event too: intercepted like any lethal hit
      await ticks(2);
    });
    const rows = statsOf(from);
    expect(rows.find((row) => row.n === "C")).toMatchObject({ d: 1 });
    expect(rows.find((row) => row.n === "B")).toMatchObject({ d: 1 });
    expect(rows.find((row) => row.n === "A")).toMatchObject({ k: 1, r: "w" });
    expectBaseline(baseline);
    everyoneLeaves();
  });

  it("restores game rules even when onEnd throws, and ends cleanly when finished from a before-event", async () => {
    class Finisher extends TestGame {
      protected override onDamage(): "cancel" {
        this.finish({ kind: "draw", reason: "ended from a damage hook" });
        return "cancel";
      }
    }
    const config: GameConfig = { id: "fin", name: "Fin", minPlayers: 2, maxPlayers: 2, countdownSeconds: 1, endDelaySeconds: 1 };
    const [a, b] = ["A", "B"].map((name) => world.join(name));
    const baseline = snapshot();
    const game = new Finisher(context(["A", "B"]), config);
    game.onEndHook = () => {
      throw new Error("onEnd blew up");
    };
    const result = await playToEnd(game, baseline, async () => {
      await ticks(25);
      world.hurt(b, 2, "entityAttack", { attacker: a });
      await ticks(2);
    });
    expect(result).toEqual({ kind: "draw", reason: "ended from a damage hook" });
    expectBaseline(baseline);
    everyoneLeaves();
  });

  it("uses the lobby's team picks, and ignores late ones", async () => {
    const config: GameConfig = { id: "pick", name: "Pick", minPlayers: 2, maxPlayers: 4, countdownSeconds: 3, endDelaySeconds: 1, teams: { count: 2 } };
    ["A", "B"].map((name) => world.join(name));
    const baseline = snapshot();
    const game = new TestGame(harness.context(["A", "B"], undefined, { teams: "pick" }), config);
    game.setTeamPicks({ A: "blue", b: "blue" });
    await playToEnd(game, baseline, async () => {
      await ticks(3 * 20 + 8);
      expect(game.phase).toBe("playing");
      // Both picked blue, but a team holds ceil(2 / 2) = 1: A (first) keeps it.
      expect(game.roster.get("A")?.team).toBe("blue");
      expect(game.roster.get("B")?.team).toBe("red");
      game.setTeamPicks({ B: "blue" });
      expect(game.roster.get("B")?.team).toBe("red");
      game.finish({ kind: "draw", reason: "test over" });
      await ticks(2);
    });
    expectBaseline(baseline);
    everyoneLeaves();
  });

  it("waits for the players the lobby sent, whose list replaces the one from the start", async () => {
    const config: GameConfig = { id: "wait", name: "Wait", minPlayers: 1, maxPlayers: 4, countdownSeconds: 3, endDelaySeconds: 1 };
    world.join("A");
    const baseline = snapshot();
    const game = new TestGame(context(["A", "B"]), config);
    await playToEnd(game, baseline, async () => {
      await ticks(3 * 20);
      expect(game.phase).toBe("waiting"); // B was in the lobby at the start, but wasn't sent
      game.setExpectedPlayers(["A"]);
      await ticks(25);
      expect(game.phase).toBe("countdown");
      await ticks(3 * 20 + 8);
      expect(game.phase).toBe("playing");
      game.setExpectedPlayers(["A", "C"]); // too late: ignored
      game.finish({ kind: "draw", reason: "test over" });
      await ticks(2);
    });
    expectBaseline(baseline);
    everyoneLeaves();
  });

  it("waits past its own limit for a sent player still loading (from outside the LAN)", async () => {
    const config: GameConfig = { id: "slow", name: "Slow", minPlayers: 1, maxPlayers: 2, countdownSeconds: 1, endDelaySeconds: 1, waitForPlayersSeconds: 2 };
    const baseline = snapshot();
    const game = new TestGame(context(["E"]), config);
    await playToEnd(game, baseline, async () => {
      await ticks(10 * 20);
      expect(game.phase).toBe("waiting"); // past its own 2 s, but E is still on the way
      world.join("E");
      await ticks(25);
      expect(game.phase).toBe("countdown");
      await ticks(20 + 8);
      expect(game.phase).toBe("playing");
      game.finish({ kind: "draw", reason: "test over" });
      await ticks(2);
    });
    expectBaseline(baseline);
    everyoneLeaves();
  });

  it("gives up on a sent player who never arrives after 90 seconds", async () => {
    const config: GameConfig = { id: "noshow", name: "No show", minPlayers: 1, maxPlayers: 2, countdownSeconds: 1, waitForPlayersSeconds: 2 };
    const baseline = snapshot();
    const game = new TestGame(context(["F"]), config);
    const result = await playToEnd(game, baseline, async () => {
      await ticks(85 * 20);
      expect(game.phase).toBe("waiting");
    });
    expect(result).toEqual({ kind: "aborted", reason: "empty" });
    expectBaseline(baseline);
  });

  it("deals teams at random for starts outside the lobby, as for Random teams, with no picker of its own", async () => {
    const config: GameConfig = { id: "pick", name: "Pick", minPlayers: 2, maxPlayers: 4, countdownSeconds: 3, endDelaySeconds: 1, teams: { count: 2 } };
    for (const settings of [{}, { teams: "random" }] as Record<string, string>[]) {
      const [a, b] = ["A", "B"].map((name) => world.join(name));
      const baseline = snapshot();
      const game = new TestGame(harness.context(["A", "B"], undefined, settings), config);
      await playToEnd(game, baseline, async () => {
        await ticks(3);
        expect(star(a)).toBe(false);
        await ticks(3 * 20 + 5);
        expect(game.phase).toBe("playing");
        expect(new Set([game.roster.get("A")?.team, game.roster.get("B")?.team]).size).toBe(2);
        game.finish({ kind: "draw", reason: "test over" });
        await ticks(2);
      });
      expect(star(b)).toBe(false);
      expectBaseline(baseline);
      everyoneLeaves();
    }
  });

  it("removes a sidebar objective left behind by a crashed game", () => {
    world.scoreboard.addObjective("mc_crashed", "Old");
    world.scoreboard.addObjective("other", "Not ours");
    removeLeftoverObjectives();
    expect(world.scoreboard.getObjectives().map((objective) => objective.id)).toEqual(["other"]);
    world.scoreboard.removeObjective("other");
  });
});

describe("the queue spawn", () => {
  const config: GameConfig = { id: "queue", name: "Queue", minPlayers: 2, maxPlayers: 2, countdownSeconds: 2, endDelaySeconds: 1 };
  const at = (player: FakePlayer) => [player.location.x, player.location.y, player.location.z];

  it("locks players in at the queue spawn, counts down, then puts them at their spawns for the usual countdown", async () => {
    const [a, b] = ["A", "B"].map((name) => world.join(name));
    const baseline = snapshot();
    const map = { ...ARENA, queueSpawn: [10.25, 70, -3.5, 180, 0], queue: { mode: "lock", countdown: 3 } } as typeof ARENA;
    const game = new TestGame(harness.context(["A"], map), config);
    await playToEnd(game, baseline, async () => {
      await ticks(2);
      // Both are in the queue: on the spot, locked in, invisible, without a name tag, and held up by
      // a barrier under it (it's in the air).
      expect([at(a), at(b)]).toEqual([[10.25, 70, -3.5], [10.25, 70, -3.5]]);
      expect(world.overworld.blocks.get("10,69,-4")).toBe("minecraft:barrier");
      expect(a.unlocked).toBe(false);
      expect(a.effects.has("invisibility")).toBe(true);
      expect(a.nameTag).toBe("");
      // Pushed off the spot: put back.
      a.location = { x: 14, y: 70, z: -3.5 };
      await ticks(10);
      expect(at(a)).toEqual([10.25, 70, -3.5]);
      // Everyone expected is in, so the queue countdown (3 s) runs, still in the queue.
      expect(game.phase).toBe("waiting");
      expect(a.titles.some((title) => title.includes("Spawning in"))).toBe(true);
      await ticks(55);
      // Out of the queue: at their spawns, visible, named, frozen for the usual countdown.
      expect(game.phase).toBe("countdown");
      expect([at(a), at(b)]).toEqual([[0.5, 65, 0.5], [4.5, 65, 0.5]]);
      expect(a.effects.has("invisibility")).toBe(false);
      expect(a.nameTag).toBe("A");
      expect(a.unlocked).toBe(false);
      expect(world.overworld.blocks.has("10,69,-4")).toBe(false);
      await ticks(2 * 20 + 5);
      expect(game.phase).toBe("playing");
      expect(a.unlocked).toBe(true);
      game.finish({ kind: "draw", reason: "test over" });
      await ticks(2);
    });
    expectBaseline(baseline);
    everyoneLeaves();
  });

  it("lets players roam in free mode, and brings back anyone who falls", async () => {
    const [a, b] = ["A", "B"].map((name) => world.join(name));
    const baseline = snapshot();
    const map = { ...ARENA, queueSpawn: [0, 70, 10], queue: { mode: "free" } } as typeof ARENA;
    const game = new TestGame(harness.context(["A", "B"], map), config);
    await playToEnd(game, baseline, async () => {
      await ticks(2);
      expect(at(a)).toEqual([0.5, 70, 10.5]);
      expect(a.unlocked).toBe(true);
      expect(a.effects.has("invisibility")).toBe(false);
      a.location = { x: 5, y: 70, z: 5 };
      await ticks(10);
      expect(at(a)).toEqual([5, 70, 5]); // roaming is fine
      a.location = { x: 5, y: 45, z: 5 }; // below kill Y
      await ticks(10);
      expect(at(a)).toEqual([0.5, 70, 10.5]);
      // Everyone expected is in: the default 5 s queue countdown, then the spawns.
      await ticks(5 * 20 + 10);
      expect(game.phase).toBe("countdown");
      expect(at(b)).toEqual([4.5, 65, 0.5]);
      game.finish({ kind: "draw", reason: "test over" });
      await ticks(2);
    });
    expectBaseline(baseline);
    everyoneLeaves();
  });

  it("is where players watch from without a spectator spawn: on foot, seen, nameless, and kept in bounds", async () => {
    const players = ["A", "B", "C"].map((name) => world.join(name));
    const [a, b] = players;
    const baseline = snapshot();
    const { spectatorSpawn: _none, ...arena } = ARENA;
    const map = { ...arena, queueSpawn: [0, 70, 10], queue: { mode: "free", countdown: 1 } } as typeof ARENA;
    const game = new TestGame(harness.context(["A", "B", "C"], map), { ...config, maxPlayers: 3, minPlayers: 3, timeLimitSeconds: 0 });
    await playToEnd(game, baseline, async () => {
      await ticks(2);
      // Waiting in a free queue, name tags show.
      expect(a.nameTag).toBe("A");
      await ticks(20 + 10 + 2 * 20 + 10);
      expect(game.phase).toBe("playing");
      // During the match they're hidden (the game doesn't ask for them).
      expect(players.map((player) => player.nameTag)).toEqual(["", "", ""]);
      world.hurt(a, 30, "entityAttack", { attacker: b });
      await ticks(2);
      expect(game.roster.get("A")?.state).toBe("out");
      expect(a.gameMode).toBe("Adventure");
      expect(at(a)).toEqual([0.5, 70, 10.5]);
      expect(a.nameTag).toBe("");
      expect(a.effects.has("invisibility")).toBe(false);
      // A fall puts them back at the queue spawn.
      a.location = { x: 0, y: 45, z: 10 };
      await ticks(10);
      expect(at(a)).toEqual([0.5, 70, 10.5]);
      game.finish({ kind: "draw", reason: "test over" });
      await ticks(2);
    });
    expectBaseline(baseline);
    everyoneLeaves();
  });

  it("keeps everyone at a queue spawn outside the bounds in the spectator bounds instead", async () => {
    const players = ["A", "B", "C"].map((name) => world.join(name));
    const [a, b] = players;
    const baseline = snapshot();
    const { spectatorSpawn: _none, killY: _killY, ...arena } = ARENA;
    const map = { ...arena, queueSpawn: [40, 70, 0], spectatorBounds: { min: [35, 69, -5], max: [45, 80, 5] }, queue: { mode: "free", countdown: 3 } } as typeof ARENA;
    const game = new TestGame(harness.context(["A", "B", "C"], map), { ...config, maxPlayers: 3, minPlayers: 3, timeLimitSeconds: 0 });
    await playToEnd(game, baseline, async () => {
      await ticks(2);
      expect(at(a)).toEqual([40.5, 70, 0.5]);
      // Waiting, they roam the spectator bounds (outside the players' bounds), and come back from past them.
      a.location = { x: 43, y: 70, z: 3 };
      await ticks(10);
      expect(at(a)).toEqual([43, 70, 3]);
      a.location = { x: 50, y: 70, z: 0 };
      await ticks(10);
      expect(at(a)).toEqual([40.5, 70, 0.5]);
      await ticks(3 * 20 + 2 * 20);
      expect(game.phase).toBe("playing");
      world.hurt(a, 30, "entityAttack", { attacker: b });
      await ticks(2);
      expect(game.roster.get("A")?.state).toBe("out");
      expect(at(a)).toEqual([40.5, 70, 0.5]);
      // Out, the same: free in the spectator bounds, back from a fall out of them.
      a.location = { x: 36, y: 72, z: -4 };
      await ticks(10);
      expect(at(a)).toEqual([36, 72, -4]);
      a.location = { x: 40, y: 60, z: 0 };
      await ticks(10);
      expect(at(a)).toEqual([40.5, 70, 0.5]);
      game.finish({ kind: "draw", reason: "test over" });
      await ticks(2);
    });
    expectBaseline(baseline);
    everyoneLeaves();
  });

  it("holds players at a locked queue spawn above the bounds without putting them back again and again, and puts back what its floor replaced", async () => {
    const [a] = ["A", "B"].map((name) => world.join(name));
    world.overworld.blocks.set("0,109,0", "minecraft:water");
    const baseline = snapshot();
    const map = { ...ARENA, queueSpawn: [0, 110, 0], queue: { mode: "lock", countdown: 1 } } as typeof ARENA;
    const game = new TestGame(harness.context(["A", "B", "C"], map), { ...config, maxPlayers: 3 });
    await playToEnd(game, baseline, async () => {
      await ticks(4);
      // Over the bounds' top (100): held there all the same, on a barrier in place of the water.
      expect(at(a)).toEqual([0.5, 110, 0.5]);
      expect(world.overworld.blocks.get("0,109,0")).toBe("minecraft:barrier");
      const teleports = a.teleports.length;
      await ticks(40);
      expect(a.teleports.length).toBe(teleports);
      // A fall off it is caught at once.
      a.location = { x: 0.5, y: 107, z: 0.5 };
      await ticks(2);
      expect(at(a)).toEqual([0.5, 110, 0.5]);
      world.join("C");
      await ticks(25 + 20 + 5);
      expect(game.phase).toBe("countdown");
      expect(world.overworld.blocks.get("0,109,0")).toBe("minecraft:water");
      game.finish({ kind: "draw", reason: "test over" });
      await ticks(2);
    });
    world.overworld.blocks.delete("0,109,0");
    expectBaseline(baseline);
    everyoneLeaves();
  });

  it("shows name tags during the match for a game that asks for them", async () => {
    const players = ["A", "B"].map((name) => world.join(name));
    const baseline = snapshot();
    const game = new TestGame(harness.context(["A", "B"]), { ...config, nameTags: true });
    await playToEnd(game, baseline, async () => {
      await ticks(150);
      expect(game.phase).toBe("playing");
      expect(players.map((player) => player.nameTag)).toEqual(["A", "B"]);
      game.finish({ kind: "draw", reason: "test over" });
      await ticks(2);
    });
    expectBaseline(baseline);
    everyoneLeaves();
  });
});

describe("waiting without a queue spawn", () => {
  const config: GameConfig = { id: "waiting", name: "Waiting", minPlayers: 2, maxPlayers: 3, countdownSeconds: 2, endDelaySeconds: 1 };
  const at = (player: FakePlayer) => [player.location.x, player.location.y, player.location.z];

  it("looks through a camera with Start view on: held under its lens, locked in, unseen, on a floor, through the countdown, then off to the spawns at Go!", async () => {
    const [a, b] = ["A", "B"].map((name) => world.join(name));
    const baseline = snapshot();
    // The map editor's cameras stay in the editor; servers get the lens to look through, the first
    // map preview with Start view on (Camera 2 has it off), above the bounds here.
    const map = runtimeMapConfig({
      ...ARENA,
      cameras: { "Camera 1": { at: [5.5, 110.62, -2.5, 90, 30], kind: "map" }, "Camera 2": { at: [3, 90, 3, 0, 0], kind: "map", startView: false }, "Camera 3": { at: [1, 90, 1, 0, 0], kind: "game" } },
    });
    expect(map.startView).toEqual([5.5, 110.62, -2.5, 90, 30]);
    expect(map).not.toHaveProperty("cameras");
    const game = new TestGame(harness.context(["A", "B", "C"], map), config);
    await playToEnd(game, baseline, async () => {
      await ticks(4);
      // Under the lens, standing on a whole block (feet at 109), looking through it.
      expect([at(a), at(b)]).toEqual([[5.5, 109, -2.5], [5.5, 109, -2.5]]);
      expect(a.camera.view).toEqual({ preset: "minecraft:free", location: { x: 5.5, y: 110.62, z: -2.5 }, rotation: { x: 30, y: 90 } });
      expect(a.unlocked).toBe(false);
      expect([a, b].map((player) => player.effects.has("invisibility"))).toEqual([true, true]);
      expect(a.nameTag).toBe("");
      expect(world.overworld.blocks.get("5,108,-3")).toBe("minecraft:barrier");
      const teleports = a.teleports.length;
      await ticks(40);
      expect(a.teleports.length).toBe(teleports);
      // A fall is caught at once.
      a.location = { x: 5.5, y: 104, z: -2.5 };
      await ticks(2);
      expect(at(a)).toEqual([5.5, 109, -2.5]);
      // C comes: everyone's in, and the countdown runs where they are, still looking through the camera.
      const c = world.join("C");
      await ticks(25);
      expect(game.phase).toBe("countdown");
      expect([at(a), at(b), at(c)]).toEqual([[5.5, 109, -2.5], [5.5, 109, -2.5], [5.5, 109, -2.5]]);
      expect(c.camera.view?.preset).toBe("minecraft:free");
      expect(a.titles.at(-1)).toContain("Waiting is starting");
      expect(world.overworld.blocks.get("5,108,-3")).toBe("minecraft:barrier");
      // "Go!": at their spawns, their own view back, seen and named.
      await ticks(2 * 20);
      expect(game.phase).toBe("playing");
      expect([at(a), at(b), at(c)]).toEqual([[0.5, 65, 0.5], [4.5, 65, 0.5], [-3.5, 65, 0.5]]);
      expect([a, b, c].map((player) => player.camera.view)).toEqual([undefined, undefined, undefined]);
      expect(a.effects.has("invisibility")).toBe(false);
      expect(a.unlocked).toBe(true);
      expect(world.overworld.blocks.has("5,108,-3")).toBe(false);
      game.finish({ kind: "draw", reason: "test over" });
      await ticks(2);
    });
    expectBaseline(baseline);
    everyoneLeaves();
  });

  it("keeps everyone locked in at the camera when its countdown falls through", async () => {
    const [a] = ["A", "B"].map((name) => world.join(name));
    const baseline = snapshot();
    const map = runtimeMapConfig({ ...ARENA, cameras: { "Camera 1": { at: [5.5, 80.62, -2.5, 90, 30], kind: "map" } } });
    const game = new TestGame(harness.context(["A", "B"], map), { ...config, countdownSeconds: 5 });
    await playToEnd(game, baseline, async () => {
      await ticks(25);
      expect(game.phase).toBe("countdown");
      world.leave("B");
      await ticks(25);
      expect(game.phase).toBe("waiting");
      expect(at(a)).toEqual([5.5, 79, -2.5]);
      expect(a.unlocked).toBe(false);
      expect(a.camera.view?.preset).toBe("minecraft:free");
      expect(a.effects.has("invisibility")).toBe(true);
      game.finish({ kind: "draw", reason: "test over" });
      await ticks(2);
    });
    expectBaseline(baseline);
    everyoneLeaves();
  });

  it("waits at the spawns when no camera has Start view on, unseen and nameless while two share one", async () => {
    const [a, b] = ["A", "B"].map((name) => world.join(name));
    const baseline = snapshot();
    const map = runtimeMapConfig({ ...ARENA, spawns: [[0, 65, 0]], cameras: { "Camera 1": { at: [5, 90, 5, 0, 0], kind: "map", startView: false } } });
    expect(map).not.toHaveProperty("startView");
    const game = new TestGame(harness.context(["A", "B", "C"], map), config);
    await playToEnd(game, baseline, async () => {
      await ticks(12);
      // One spawn for both.
      expect([at(a), at(b)]).toEqual([[0.5, 65, 0.5], [0.5, 65, 0.5]]);
      expect(a.camera.view).toBeUndefined();
      expect(a.unlocked).toBe(true);
      expect([a, b].map((player) => player.effects.has("invisibility"))).toEqual([true, true]);
      expect([a.nameTag, b.nameTag]).toEqual(["", ""]);
      // Apart: seen again, named.
      a.location = { x: 6, y: 65, z: 6 };
      await ticks(10);
      expect([a, b].map((player) => player.effects.has("invisibility"))).toEqual([false, false]);
      expect([a.nameTag, b.nameTag]).toEqual(["A", "B"]);
      game.finish({ kind: "draw", reason: "test over" });
      await ticks(2);
    });
    expectBaseline(baseline);
    everyoneLeaves();
  });
});

describe("a game previewed from the map editor", () => {
  it("keeps Preview in the mode box, but never over its own countdown or Go!", async () => {
    const [a] = ["A", "B"].map((name) => world.join(name));
    const baseline = snapshot();
    const context = harness.context(["A", "B"]);
    context.vars.preview = "Sumo: Arena";
    const game = new TestGame(context, { id: "preview", name: "Preview", minPlayers: 2, maxPlayers: 2, countdownSeconds: 2, endDelaySeconds: 1 });
    await playToEnd(game, baseline, async () => {
      await ticks(150);
      expect(game.phase).toBe("playing");
      const go = a.titles.findIndex((title) => title.includes("Go!"));
      const preview = a.titles.findIndex((title) => title.startsWith(MODE_MARK));
      expect(go).toBeGreaterThan(0);
      expect(preview).toBeGreaterThan(go);
      expect(a.titles[preview]).toBe(previewLine("Sumo: Arena"));
      expect(a.titles.slice(0, go).some((title) => title.startsWith(MODE_MARK))).toBe(false);
      game.finish({ kind: "draw", reason: "test over" });
      await ticks(2);
    });
    expectBaseline(baseline);
    everyoneLeaves();
  });
});
