// Count the Mobs (FFA; docs/plans/block-party-minigames.md): everyone looks through one fixed camera
// (the Pen camera) at a pen. Sheep in grays wait outside its gates
// and keep coming in and going out again, a few at a time, walked by script through a gate. One
// round (the user, 2026-11-27: one round, and far more sheep coming and going): it names a color or
// all sheep (white, light gray or gray). Count with jump (each press adds one) and sneak (takes one off); each player sees only
// their own count, top right. When time's up the sheep stop: the right count is the named sheep in
// the pen then, and the closest count places first. Bots' counts land within about 15% of the right
// one, at least 3 (a Medium bot's: botAim).
// The sheep are a fixed flock (no new ones as it plays): a sheep that leaves waits outside its gate,
// invisible, until it comes in again (only sheep in the pen are seen). Vanilla sheep, slowed to a stop so they never wander on their own. No new
// comings or goings start in the last seconds, so every sheep is in or out when it ends.
// No spawns (the user, 2026-12-16): the players' bodies wait, held, at the spectator spawn (the Pen
// camera without one), and the camera takes the Pen camera marker's own facing.
import { ButtonState, EntityComponentTypes, InputButton, world, type Entity, type Vector3 } from "@minecraft/server";
import { MARKUP } from "./arenas.ts";
import { botAim, botCrouch, botJump, botLook, botWait, everyTick, hide, onPlan, pick, placesBy, spawnIn, spotIn, yawToward } from "./common.ts";
import { inOrder, markerView, over, type Field, type MinigameDef, type Outcome, type Play, type Spot } from "./kit.ts";
import { setFree, sfx } from "../sounds.ts";

/** Vanilla's sheep colors by its color index: white 0, light gray 8, gray 7 (no black: the user, 2026-12-17). */
const GRAYS = [
  { name: "white", color: 0 },
  { name: "light gray", color: 8 },
  { name: "gray", color: 7 },
] as const;
/** A sheep out of the pen is invisible (the user, 2026-12-17: none seen till it's in): this long, put back on as it leaves. */
const UNSEEN = 20 * 60 * 10;
/** A walked sheep's step, blocks a tick (a trot). */
const SHEEP_STEP = 0.16;
/** The flock: the pen's most, and this many more waiting outside; never more than FLOCK_MAX. */
const FLOCK_SPARE = 8;
const FLOCK_MAX = 50;
/** Ticks between comings or goings, at random between these (the user, 2026-12-17: more sheep, more often). */
const GAP_MIN = 6;
const GAP_MAX = 18;
/** The odds a coming or going is a coming, while the pen has room: the pen fills up over the game (the named count ends above 10). */
const IN_ODDS = 0.7;
/** How far off a Medium bot's count can be: this share of the right count, and at least this many. */
const BOT_MISS = 0.15;
const BOT_MISS_LEAST = 3;
/** Ticks before the end when no new coming or going starts, so every walk is over by then. */
const SETTLE = 90;
/** Ticks between the sheep of a group setting off, so they file through the gate. */
const FILE_GAP = 6;
/** How far a waiting sheep stands from its gate, at most. */
const WAIT_SPREAD = 1.2;
/** The odds a sheep in the pen ambles to another spot in it, a tick. */
const AMBLE = 0.004;
/** Ticks the count shows after time's up. */
const SHOW = 70;

type SheepState = "out" | "entering" | "in" | "leaving";

interface Sheep {
  entity: Entity;
  gray: number;
  state: SheepState;
  /** Where it walks, in order. */
  path: Vector3[];
  /** The tick it sets off (a group files through one at a time). */
  from: number;
  /** Whether it's over the pen now (its crossings are what the counts follow). */
  penned: boolean;
}

/** The Pen camera as a view: its marker's own facing, else looking at the pen's middle. */
function penView(field: Field): Required<Spot> | undefined {
  const camera = field.points(MARKUP.penCamera)[0];
  const pen = field.regions(MARKUP.pen)[0];
  if (!camera || !pen) return undefined;
  return markerView(camera, { x: (pen.min.x + pen.max.x + 1) / 2, y: pen.min.y + 1, z: (pen.min.z + pen.max.z + 1) / 2 });
}

export const COUNT_MOBS: MinigameDef = {
  id: "countmobs",
  name: "Count the Mobs",
  kind: "ffa",
  rules: "Count the sheep it names as they come and go. Jump adds one, sneak takes one off.",
  tutorial: [
    {
      objective: "Sheep keep coming into the pen and leaving again. Count the ones named: when time's up, the closest count to how many are in the pen wins.",
      controls: [
        { input: "jump", what: "Count one" },
        { input: "sneak", what: "Take one off" },
      ],
    },
  ],
  ...onPlan("countmobs"),
  problem(field) {
    if (!field.regions(MARKUP.pen)[0]) return "its arena map has no Pen";
    if (field.points(MARKUP.gates).length < 1) return "its arena map has no Gates";
    return field.points(MARKUP.penCamera)[0] ? undefined : "its arena map has no Pen camera";
  },
  // The rules and countdown are watched through the pen camera too: one view from start to end.
  startView: penView,
  // Nobody's body is seen from the start (the user, 2026-12-17: players showed at the beginning).
  hideBodies: true,
  spawns(field, sides) {
    // The map's own spawns when it has them, else the spectator spawn (or the Pen camera).
    if (field.spawns.length > 0) return inOrder(field.spawns, sides);
    const at = field.watch ?? field.points(MARKUP.penCamera)[0];
    return sides.map((count) => (at ? Array.from({ length: count }, () => ({ ...at })) : []));
  },
  async play(play: Play): Promise<Outcome> {
    const { field, scope } = play;
    const pen = field.regions(MARKUP.pen)[0];
    const gates = field.points(MARKUP.gates);
    const view = penView(field);
    const everyone = play.sides.flat();
    const time = play.setting("roundTime") * 20;
    const most = Math.max(1, play.setting("mostSheep"));
    const penMiddle = { x: (pen.min.x + pen.max.x + 1) / 2, y: pen.min.y + 1, z: (pen.min.z + pen.max.z + 1) / 2 };
    // Everyone held, looking through the pen camera the way its marker faces (at the pen when it has no facing).
    // Nobody in sight while they count (the user, 2026-12-17), and the camera's field of view the map's (its Game setting).
    const fov = play.setting("fov");
    for (const who of everyone) {
      play.freeze(who, time + SHOW + 100);
      hide(play, who);
      try {
        if (view) setFree(who.player, { location: { x: view.x, y: view.y, z: view.z }, rotation: { x: view.pitch, y: view.yaw } });
        if (fov > 0) who.player?.camera.setFov({ fov });
      } catch {
        // gone
      }
    }
    play.scope.add(() => {
      for (const who of everyone) {
        try {
          if (fov > 0) who.player?.camera.clear();
        } catch {
          // gone
        }
      }
    });
    const named = play.random() < 0.3 ? -1 : Math.floor(play.random() * GRAYS.length);
    const label = named < 0 ? "all the sheep" : `the ${GRAYS[named].name} sheep`;
    const counts = new Map(everyone.map((who) => [who.key, 0]));
    for (const who of everyone) play.score(who, "Count 0");
    let counting = true;
    scope.subscribe(world.afterEvents.playerButtonInput, ({ player, button, newButtonState }) => {
      if (!counting || newButtonState !== ButtonState.Pressed) return;
      const who = everyone.find((one) => one.player?.id === player.id);
      if (!who) return;
      const add = button === InputButton.Jump ? 1 : button === InputButton.Sneak ? -1 : 0;
      if (add === 0) return;
      counts.set(who.key, Math.max(0, (counts.get(who.key) ?? 0) + add));
      play.score(who, `Count ${counts.get(who.key)}`);
      player.playSound(sfx("random.click"), { volume: 0.5, pitch: add > 0 ? 1.4 : 0.8 });
    });
    // Each gate's way into the pen: the pen's edge nearest it.
    const clamp = (value: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, value));
    const doorways = gates.map((gate) => ({ x: clamp(gate.x, pen.min.x + 0.5, pen.max.x + 0.5), y: gate.y, z: clamp(gate.z, pen.min.z + 0.5, pen.max.z + 0.5) }));
    /** A spot to wait at outside a gate: beside it, a little further from the pen. */
    const waitAt = (g: number): Vector3 => {
      const gate = gates[g];
      const dx = gate.x - penMiddle.x;
      const dz = gate.z - penMiddle.z;
      const length = Math.hypot(dx, dz) || 1;
      const away = play.random() * WAIT_SPREAD;
      const across = (play.random() * 2 - 1) * WAIT_SPREAD;
      return { x: gate.x + (dx / length) * away - (dz / length) * across, y: gate.y, z: gate.z + (dz / length) * away + (dx / length) * across };
    };
    // The flock, waiting outside the gates in turn.
    const flock: Sheep[] = [];
    const size = Math.min(FLOCK_MAX, most + FLOCK_SPARE);
    for (let i = 0; i < size; i++) {
      const g = i % gates.length;
      // Every other sheep is the named color, so it ends well above 10 in a full pen (the user, 2026-12-17).
      const gray = named >= 0 && i % 2 === 0 ? named : Math.floor(play.random() * GRAYS.length);
      const at = waitAt(g);
      const entity = spawnIn(play, "minecraft:sheep", at, yawToward(at, penMiddle));
      if (!entity) continue;
      try {
        const color = entity.getComponent(EntityComponentTypes.Color);
        if (color) color.value = GRAYS[gray].color;
        // Slowed to a stop: only the script walks it.
        entity.addEffect("slowness", time + SHOW + 200, { amplifier: 9, showParticles: false });
        entity.addEffect("invisibility", UNSEEN, { showParticles: false });
      } catch {
        // a sheep that keeps its own color, or wanders a little
      }
      flock.push({ entity, gray, state: "out", path: [], from: 0, penned: false });
    }
    // Bots count the way players do, for show (their count is worked out at the end): a jump for each
    // named sheep that comes in and a quick crouch for each that leaves, a moment after, eyes on the pen.
    const bots = everyone.filter((who) => !who.player);
    for (const who of bots) botLook(play, who, penMiddle);
    const countUp = () => {
      for (const who of bots) {
        scope.timeout(() => {
          const body = play.bodyOf(who);
          if (body) botJump(body);
        }, botWait(play, 6 + Math.floor(play.random() * 14)));
      }
    };
    const countDown = () => {
      for (const who of bots) {
        const at = botWait(play, 6 + Math.floor(play.random() * 14));
        scope.timeout(() => botCrouch(play, who, true), at);
        scope.timeout(() => botCrouch(play, who, false), at + 5);
      }
    };
    /** Sends up to `group` sheep in through one gate, or out through one, filing one after another. */
    const comeIn = (tick: number, group: number) => {
      const g = Math.floor(play.random() * gates.length);
      // The ones waiting at that gate first, then any waiting.
      const waiting = flock.filter((one) => one.state === "out").sort((a, b) => distance(a.entity, gates[g]) - distance(b.entity, gates[g]));
      waiting.slice(0, group).forEach((one, i) => {
        one.state = "entering";
        one.path = [{ ...gates[g] }, { ...doorways[g] }, spotIn(pen, play.random, 1)];
        one.from = tick + i * FILE_GAP;
      });
    };
    const goOut = (tick: number, group: number) => {
      const g = Math.floor(play.random() * gates.length);
      const inside = flock.filter((one) => one.state === "in");
      for (let i = 0; i < group && inside.length > 0; i++) {
        const one = inside.splice(Math.floor(play.random() * inside.length), 1)[0];
        one.state = "leaving";
        one.path = [{ ...doorways[g] }, { ...gates[g] }, waitAt(g)];
        one.from = tick + i * FILE_GAP;
      }
    };
    play.notice(`Count ${label}!`, 60);
    // What to count stays up top right: the one thing a player must keep in mind.
    play.status(named < 0 ? "All sheep" : `${GRAYS[named].name[0].toUpperCase()}${GRAYS[named].name.slice(1)} sheep`);
    let nextEvent = 10;
    await everyTick(play, time, (tick) => {
      // Comings and goings, often: in while the pen has room, out while it has sheep.
      if (tick >= nextEvent && tick < time - SETTLE) {
        nextEvent = tick + GAP_MIN + Math.floor(play.random() * (GAP_MAX - GAP_MIN));
        const group = 1 + Math.floor(play.random() * 3) + (play.random() < 0.1 ? 1 : 0);
        const headed = flock.filter((one) => one.state === "in" || one.state === "entering").length;
        const settled = flock.filter((one) => one.state === "in").length;
        const room = most - headed;
        const waiting = flock.some((one) => one.state === "out");
        const goIn = waiting && room > 0 && (settled === 0 || play.random() < IN_ODDS);
        if (goIn) comeIn(tick, Math.min(group, room));
        else if (settled > 0) goOut(tick, group);
      }
      for (const one of flock) {
        if (!one.entity.isValid) continue;
        const at = one.entity.location;
        // A crossing: into the pen or out of it.
        const penned = over(pen, at);
        if (penned !== one.penned) {
          one.penned = penned;
          try {
            if (penned) one.entity.removeEffect("invisibility");
            else one.entity.addEffect("invisibility", UNSEEN, { showParticles: false });
          } catch {
            // gone
          }
          play.dimension.playSound(sfx("mob.sheep.say"), at, { volume: 0.6 });
          if (named < 0 || one.gray === named) (penned ? countUp : countDown)();
        }
        if (one.state === "in" && one.path.length === 0 && play.random() < AMBLE) one.path = [spotIn(pen, play.random, 1)];
        const to = one.path[0];
        if (!to || tick < one.from) continue;
        const dx = to.x - at.x;
        const dz = to.z - at.z;
        const gap = Math.hypot(dx, dz);
        if (gap > 0.2) {
          const step = Math.min(SHEEP_STEP, gap);
          try {
            one.entity.teleport({ x: at.x + (dx / gap) * step, y: at.y, z: at.z + (dz / gap) * step }, { rotation: { x: 0, y: yawToward(at, to) } });
          } catch {
            // gone
          }
          continue;
        }
        one.path.shift();
        if (one.path.length > 0) continue;
        if (one.state === "entering") one.state = "in";
        else if (one.state === "leaving") one.state = "out";
      }
      if (tick % 5 === 0) play.clock(time - tick);
    });
    counting = false;
    play.clock(undefined);
    play.status("");
    // The right count: the named sheep in the pen now.
    const right = flock.filter((one) => one.entity.isValid && over(pen, one.entity.location) && (named < 0 || one.gray === named)).length;
    // A Medium bot's count misses by up to about BOT_MISS of the flock, at least BOT_MISS_LEAST (the user, 2026-12-17: within 2 they won every time).
    const spread = Math.round(botAim(play, Math.max(BOT_MISS_LEAST, right * BOT_MISS)));
    for (const who of everyone) if (!who.player) counts.set(who.key, Math.max(0, right + Math.floor(play.random() * (spread * 2 + 1)) - spread));
    play.notice(`There were ${right}.`, SHOW);
    play.dimension.playSound(sfx("note.bell"), penMiddle, { volume: 1.5 });
    for (const who of everyone) play.tell(who, `You counted ${counts.get(who.key) ?? 0}`, SHOW);
    await scope.wait(SHOW);
    return { places: placesBy(everyone.map((who) => who.key), (key) => Math.abs((counts.get(key) ?? 0) - right), true) };
  },
};

function distance(entity: Entity, to: Vector3): number {
  try {
    return Math.hypot(entity.location.x - to.x, entity.location.z - to.z);
  } catch {
    return Infinity;
  }
}
