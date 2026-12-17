// Climb the Ladder (FFA; docs/plans/block-party-minigames.md): a tall wall of ladders. Everyone
// climbs; hit the others to knock them off (a push out from the wall). A fall lands you at the bottom
// to climb again (no fall damage). It ends when everyone is on the Top or at time; everyone places by
// how high they are then, highest first (the user, 2026-12-16). The time left shows top left; nobody sees who's highest. Bots climb the column in front of
// their spawn (moved up by script while they're in a ladder) and hit anyone in reach.
import type { Vector3 } from "@minecraft/server";
import { MARKUP } from "./arenas.ts";
import { BOT_WALK, blockId, botBrawl, botPace, botStep, everyTick, isPlayer, moveBot, onPlan, placesBy } from "./common.ts";
import { inOrder, middleOf, over, type MinigameDef, type Outcome, type Play } from "./kit.ts";
import { sfx } from "../sounds.ts";

/** A bot's climb, blocks a tick (a player's is about 0.12; a Medium bot's: botPace). */
const BOT_CLIMB = 0.11;
/** How far round its spawn a bot looks for its ladder column (blocks). */
const COLUMN_LOOK = 6;

export const LADDER: MinigameDef = {
  id: "ladder",
  name: "Climb the Ladder",
  kind: "ffa",
  rules: "Climb to the top first. Knock the others off the ladders.",
  tutorial: [
    {
      objective: "Climb the ladders to the top. Hit the others to knock them off. First to the top wins.",
      controls: [
        { input: "move", what: "Climb" },
        { input: "jump", what: "Climb on" },
        { input: "attack", what: "Knock them off" },
      ],
    },
  ],
  ...onPlan("ladder"),
  problem(field) {
    return field.regions(MARKUP.top)[0] ? undefined : "its arena map has no Top";
  },
  spawns(field, sides) {
    return inOrder(field.spawns, sides);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, dimension } = play;
    const top = field.regions(MARKUP.top)[0];
    const goal = middleOf(top);
    const everyone = play.sides.flat();
    const strength = play.setting("knockback") / 10;
    const total = play.setting("playTime") * 20;
    const best = new Map(everyone.map((who) => [who.key, 0]));
    const lastHit = new Map<string, number>();
    const finished: string[] = [];
    const bottom = field.spawns[0]?.y ?? field.min.y + 1;
    // Each bot's column: the ladder nearest its spawn, toward the wall.
    const columns = new Map<string, Vector3>();
    // Any ladder block counts, the map's own (minecade:dark_oak_ladder) too: the nearest within a few blocks, up to 3 over the floor.
    everyone.forEach((who, i) => {
      const spawn = field.spawns[i];
      if (!spawn || who.player) return;
      let nearest: { at: Vector3; gap: number } | undefined;
      for (let dy = 0; dy <= 3; dy++) {
        for (let dz = -COLUMN_LOOK; dz <= COLUMN_LOOK; dz++) {
          for (let dx = -COLUMN_LOOK; dx <= COLUMN_LOOK; dx++) {
            const at = { x: Math.floor(spawn.x) + dx, y: Math.floor(spawn.y) + dy, z: Math.floor(spawn.z) + dz };
            const gap = Math.hypot(dx, dz) + dy;
            if ((!nearest || gap < nearest.gap) && blockId(dimension, at).includes("ladder")) nearest = { at: { x: at.x + 0.5, y: spawn.y, z: at.z + 0.5 }, gap };
          }
        }
      }
      if (nearest) columns.set(who.key, nearest.at);
    });
    /** Whether a body is in a ladder: one round its feet or its head (a ladder's thin box stops a bot at its edge, a block over). */
    const onLadder = (at: Vector3) => [0.1, 1.1].some((up) => [[0, 0], [0.35, 0], [-0.35, 0], [0, 0.35], [0, -0.35]].some(([ox, oz]) => blockId(dimension, { x: at.x + ox, y: at.y + up, z: at.z + oz }).includes("ladder")));
    play.hits("push", strength);
    await everyTick(play, total, (tick) => {
      for (const who of play.inPlay()) {
        if (finished.includes(who.key)) continue;
        const body = play.bodyOf(who);
        if (!body) continue;
        const height = body.location.y - bottom;
        best.set(who.key, height); // current height: at time, the highest now places first
        if (over(top, body.location, 0, 2) && body.location.y >= top.min.y + 0.9) {
          finished.push(who.key);
          play.tell(who, "You reached the top!", 40);
          dimension.playSound(sfx("random.levelup"), body.location, { volume: 0.8 });
          continue;
        }
        if (isPlayer(body)) continue;
        if (play.pushed(who)) continue;
        // A bot: hit anyone close, else climb its column (or walk to it), and onto the top at the end.
        const hit = botBrawl(play, who, play.inPlay(), strength, lastHit, undefined, 0);
        if (hit) continue;
        const column = columns.get(who.key);
        if (body.location.y >= top.min.y) botStep(play, who, { x: goal.x, y: goal.y, z: goal.z }, BOT_WALK);
        else if (onLadder(body.location)) {
          // Up, leaning into its column so it stays on it.
          const lean = column ? { x: Math.max(-0.05, Math.min(0.05, column.x - body.location.x)), z: Math.max(-0.05, Math.min(0.05, column.z - body.location.z)) } : { x: 0, z: 0 };
          moveBot(body, lean.x, botPace(play, BOT_CLIMB), lean.z);
        }
        else if (column) botStep(play, who, column, BOT_WALK, 0.2);
      }
      if (tick % 5 === 0) play.clock(total - tick);
      return finished.length >= play.inPlay().length;
    });
    // Everyone by how high they are at the end (the user), highest first; someone who left by their last height.
    const heightOf = (key: string) => {
      const who = everyone.find((one) => one.key === key);
      const body = who && play.bodyOf(who);
      return Math.round(((body ? body.location.y - bottom : undefined) ?? best.get(key) ?? 0) * 10);
    };
    return { places: placesBy(everyone.map((who) => who.key), heightOf) };
  },
};
