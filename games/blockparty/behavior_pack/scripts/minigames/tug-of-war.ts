// Tug of War (2v2; docs/plans/block-party-minigames.md): both teams hold one rope stretched over a
// pool, Red at one end and Blue at the other, everyone watching through one camera from the side.
// Press jump as fast as you can: every press is a tug toward your end. Teammates pressing within a
// moment of each other both pull harder. The flag in the rope's middle slides toward the team pulling
// harder, and each team's players with it. Nobody goes over the ledge (where the ground under the rope
// ends) before the whole team is there: the front player waits at the edge while the rest are dragged
// up behind, and once all of a team stand at the edge they fall in and the other team wins (the user,
// 2026-12-17). A rope with ground all the way (no ledge) wins at Pull to win instead. At time, the team
// the flag is nearer wins; dead center is a draw. Only the time left shows (top left): the flag is the
// score. The players are held on the rope and moved with it (their jump is off); the rope is
// particles and the flag an emerald block (blockparty:rope_flag). Bots start a moment after Go and press at about
// the players' own rate (5 a second with no player pressing), in time with their teammate about half
// the time (a Medium bot; the lobby's level moves both).
import { ButtonState, InputButton, world, type Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import { MARKUP, PAINTER_TEAMS } from "./arenas.ts";
import { blockId, botJump, botOdds, botWait, everyTick, now, onPlan, sideMap, spawnIn } from "./common.ts";
import { markerView, type Field, type MinigameDef, type Outcome, type Play, type Spot } from "./kit.ts";
import { setFree, sfx } from "../sounds.ts";

/** How much of the gap to its target the flag closes each tick (it slides). */
const SLIDE = 0.25;
/** The gap between teammates on the rope, and from the flag to the first of each team. */
const SPACING = 1.6;
const FIRST = 3;
/** How close teammates bunch up at the ledge. */
const BUNCHED = 0.7;
/** The steps a ledge is looked for in, along the rope, and how far out from the middle. */
const LEDGE_STEP = 0.25;
const LEDGE_LOOK = 30;
/** How far back from its ledge each team's first player starts, so every tug moves them (the user, 2026-12-17: they stood at the ledges). */
const START_BACK = 2;
/** Ticks of the players' presses the bots' pace is read from. */
const PACE_WINDOW = 40;

/** The tug camera as a view: its marker's own facing (else looking at the rope's middle), or one from the side of the rope. */
function tugView(field: Field): Required<Spot> | undefined {
  const rope = field.regions(MARKUP.rope)[0];
  if (!rope) return undefined;
  const middle = { x: (rope.min.x + rope.max.x + 1) / 2, y: rope.min.y, z: (rope.min.z + rope.max.z + 1) / 2 };
  const camera = field.points(MARKUP.tugCamera)[0];
  if (camera) return markerView(camera, middle);
  const alongX = rope.max.x - rope.min.x >= rope.max.z - rope.min.z;
  return alongX ? { x: middle.x, y: middle.y + 6, z: middle.z - 14, yaw: 0, pitch: 15 } : { x: middle.x - 14, y: middle.y + 6, z: middle.z, yaw: -90, pitch: 15 };
}

export const TUG_OF_WAR: MinigameDef = {
  id: "tugofwar",
  name: "Tug of War",
  kind: "2v2",
  rules: "Press jump as fast as you can to pull the rope your way. Tug together for a stronger pull.",
  tutorial: [
    {
      objective: "Press jump as fast as you can: each press tugs the rope your way. Press together with your teammate to pull harder. Drag the other team into the water.",
      controls: [{ input: "jump", what: "Tug: as fast as you can, with your teammate" }],
    },
  ],
  ...onPlan("tugofwar"),
  problem(field) {
    return field.regions(MARKUP.rope)[0] ? undefined : "its arena map has no Rope";
  },
  // The rules and countdown are watched through the tug camera too, as Count the Mobs does.
  startView: tugView,
  spawns(field, sides) {
    return sides.map((count, side) => field.teamSpawns(PAINTER_TEAMS[side]?.id ?? "").slice(0, count));
  },
  async play(play: Play): Promise<Outcome> {
    const { field, scope, sides, dimension } = play;
    const rope = field.regions(MARKUP.rope)[0];
    const sideOf = sideMap(sides);
    const total = play.setting("playTime") * 20;
    const pullToWin = play.setting("pullToWin");
    const tugPull = play.setting("tugPull") / 100;
    const together = play.setting("together") * 2;
    const boost = play.setting("togetherBoost") / 100;
    // The rope's long way, and which end is Red's (the one nearer Red's spawns).
    const alongX = rope.max.x - rope.min.x >= rope.max.z - rope.min.z;
    const middle = { x: (rope.min.x + rope.max.x + 1) / 2, y: rope.min.y, z: (rope.min.z + rope.max.z + 1) / 2 };
    const redSpawn = field.teamSpawns(PAINTER_TEAMS[0].id)[0];
    const redSign = redSpawn ? Math.sign((alongX ? redSpawn.x - middle.x : redSpawn.z - middle.z) || -1) : -1;
    /** Where on the rope (blocks along it from the middle, Red's way negative times redSign). */
    const pointAt = (offset: number): Vector3 => (alongX ? { x: middle.x + offset, y: middle.y, z: middle.z } : { x: middle.x, y: middle.y, z: middle.z + offset });
    /** The flag's place: how far toward Red's end it is (negative: toward Blue). */
    let flag = 0;
    let target = 0;
    const lastTug = new Map<string, number>();
    // Each team's ledge: how far from the middle its ground under the rope starts, looking out from the
    // middle (undefined: ground all the way). A ledge any distance out counts (the user's are 7 blocks).
    const ledge = sides.map((_, s) => {
      const sign = s === 0 ? redSign : -redSign;
      const feet = field.teamSpawns(PAINTER_TEAMS[s]?.id ?? "")[0]?.y ?? middle.y;
      const ground = (u: number) => {
        const at = pointAt(sign * u);
        const below = blockId(dimension, { x: at.x, y: feet - 1, z: at.z });
        return below !== "" && below !== "minecraft:air" && !below.includes("water");
      };
      if (ground(0)) return undefined;
      for (let u = LEDGE_STEP; u <= LEDGE_LOOK; u += LEDGE_STEP) if (ground(u)) return u;
      return undefined;
    });
    /** Where each team's first player stands with the flag in the middle: a little back from its ledge. */
    const base = ledge.map((edge) => (edge === undefined ? FIRST : edge + START_BACK));
    /** Whether all of a team stand at their ledge, pulled past it. */
    const over = [false, false];
    // An emerald block marks the rope's middle (the user, 2026-12-17: not the board's coin).
    /** The emerald block's spot on the rope: as high as the rope's particles (a block over the rope's row). */
    const flagAt = (offset: number) => {
      const at = pointAt(offset);
      return { x: at.x, y: at.y + 1, z: at.z };
    };
    const marker = spawnIn(play, "blockparty:rope_flag", flagAt(0), undefined, "");
    // Everyone on the rope, held there; the camera from the side.
    const view = tugView(field);
    for (const who of sides.flat()) {
      play.freeze(who, total + 200);
      try {
        // The marker's own facing (the user: it didn't face the way the marker looks), else at the rope.
        if (view) setFree(who.player, { location: { x: view.x, y: view.y, z: view.z }, rotation: { x: view.pitch, y: view.yaw } });
      } catch {
        // gone
      }
    }
    const place = () => {
      sides.forEach((side, s) =>
        side.forEach((who, i) => {
          const body = play.bodyOf(who);
          if (!body) return;
          // Red stands toward its end (redSign), Blue the other way, the flag between them.
          const sign = s === 0 ? redSign : -redSign;
          // How far from the middle, toward the team's end: never past the ledge before the team is all there.
          const wanted = flag * redSign * sign + base[s] + i * SPACING;
          const edge = ledge[s];
          const u = edge === undefined ? wanted : Math.max(wanted, edge + i * BUNCHED);
          // Only once the rope has been pulled their way at least a block: a ledge near where they start never drops them at Go (the user, 2026-12-17: bots won at once).
          if (edge !== undefined && i === side.length - 1) over[s] = flag * redSign * sign <= -1 && wanted <= edge + i * BUNCHED;
          const spot = pointAt(sign * u);
          if (Math.hypot(body.location.x - spot.x, body.location.z - spot.z) > 0.08) {
            try {
              body.teleport({ x: spot.x, y: body.location.y, z: spot.z }, { rotation: { x: 0, y: alongX ? (sign > 0 ? 90 : -90) : sign > 0 ? 180 : 0 } });
              if (!who.player) body.clearVelocity();
            } catch {
              // gone
            }
          }
        }),
      );
      try {
        if (marker?.isValid) marker.teleport(flagAt(flag * redSign));
      } catch {
        // gone
      }
    };
    const tug = (who: Who) => {
      const side = sideOf.get(who.key);
      if (side === undefined) return;
      const mate = sides[side].find((one) => one.key !== who.key);
      const inTime = mate !== undefined && now() - (lastTug.get(mate.key) ?? -999) <= together;
      if (who.player && now() - (lastTug.get(who.key) ?? -999) >= 4) who.player.playSound(sfx("random.click"), { volume: 0.5, pitch: inTime ? 1.6 : 1.2 });
      lastTug.set(who.key, now());
      const pull = tugPull * (inTime ? boost : 1);
      target += side === 0 ? pull : -pull;
    };
    /** Every player's press in the last PACE_WINDOW ticks: the bots press at about the players' own rate. */
    const presses: number[] = [];
    scope.subscribe(world.afterEvents.playerButtonInput, ({ player, button, newButtonState }) => {
      if (button !== InputButton.Jump || newButtonState !== ButtonState.Pressed) return;
      const who = sides.flat().find((one) => one.player?.id === player.id);
      if (!who) return;
      tug(who);
      presses.push(now());
    });
    const pressers = sides.flat().filter((who) => who.player).length;
    /** Ticks between a bot's presses: a player's own gap, about (the user, 2026-12-17), a Medium bot's when no player is pressing. */
    const botGap = () => {
      while (presses.length > 0 && now() - presses[0] > PACE_WINDOW) presses.shift();
      const playerGap = pressers > 0 && presses.length >= 3 ? (PACE_WINDOW * pressers) / presses.length : undefined;
      const gap = playerGap ?? botWait(play, 4 + Math.floor(play.random() * 2));
      return Math.max(3, Math.min(12, Math.round(gap * (0.85 + play.random() * 0.3))));
    };
    // A moment before the bots start: a reaction to Go, as a player's (the user, 2026-12-17).
    const nextBot = new Map(sides.flat().filter((who) => !who.player).map((who) => [who.key, botWait(play, 12) + Math.floor(play.random() * 10)]));
    let winner: number | undefined;
    // What to do stays above the hotbar the whole game (the user, 2026-12-17).
    for (const who of sides.flat()) play.hint(who, "Jump to Tug", total + 20);
    await everyTick(play, total, (tick) => {
      for (const who of sides.flat()) {
        if (who.player || tick < (nextBot.get(who.key) ?? 0)) continue;
        tug(who);
        // A tug is a jump, as a player's: a hop whenever it's on the ground.
        const body = play.bodyOf(who);
        if (body) botJump(body);
        // In time with a teammate about half the time (a Medium bot's: botWait and botOdds).
        const side = sideOf.get(who.key) ?? 0;
        const mate = sides[side].find((one) => one.key !== who.key && !one.player);
        nextBot.set(who.key, tick + botGap());
        if (mate && play.random() < botOdds(play, 0.5)) nextBot.set(mate.key, tick + 1);
      }
      flag += (target - flag) * SLIDE;
      place();
      if (tick % 3 === 0) {
        const reach = Math.max(...base) + SPACING + pullToWin + 2;
        for (let d = -reach; d <= reach; d += 0.7) {
          try {
            const at = pointAt(d);
            dimension.spawnParticle("minecraft:villager_happy", { x: at.x, y: at.y + 1, z: at.z });
          } catch {
            // unloaded
          }
        }
      }
      const fell = over.findIndex(Boolean);
      if (fell >= 0) {
        winner = 1 - fell;
        return true;
      }
      if (ledge.some((edge) => edge === undefined) && Math.abs(flag) >= pullToWin) {
        winner = flag > 0 ? 0 : 1;
        return true;
      }
      if (tick % 5 === 0) play.clock(total - tick);
    });
    if (winner !== undefined) {
      // The losers are dragged in.
      const losers = sides[1 - winner];
      play.say(`${winner === 0 ? "Red" : "Blue"} pulled ${losers.map((who) => who.name).join(" and ")} into the water.`);
      dimension.playSound(sfx("random.splash"), middle, { volume: 1.5 });
      const sign = winner === 1 ? redSign : -redSign;
      const edge = ledge[1 - winner];
      for (const who of losers) {
        try {
          const body = play.bodyOf(who);
          // Off the ledge, into the water below it (else to the middle, as with no ledge).
          const at = edge === undefined ? middle : pointAt(sign * (edge - 1));
          body?.teleport({ x: at.x, y: (body?.location.y ?? middle.y) + 0.2, z: at.z });
        } catch {
          // gone
        }
      }
      await scope.wait(30);
      return { winner };
    }
    const near = Math.round(flag * 10);
    return { winner: near === 0 ? undefined : near > 0 ? 0 : 1 };
  },
};
