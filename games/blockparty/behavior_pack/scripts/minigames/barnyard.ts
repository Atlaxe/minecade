// Barnyard Bluff (1v3; docs/plans/block-party-minigames.md): a farm full of vanilla farm animals, and
// the hiders are players in disguise, each looking like a cow, a pig, a sheep or a chicken, acting
// like one. The farmer waits shut in the barn while they blend in, then has a few guesses: each hit
// with the farmer's stone sword on an animal uses one (a punch only warns), and a hider hit is found
// and out, for 2 more guesses. The farmer wins by finding them all; the
// hiders win if any is still hidden at time, or when the guesses run out. Until the players pack can
// swap a player's model (piece 22), a hider is invisible inside an animal of their kind that follows
// them. The time left shows top left (the time to blend in, then the time to find them), and the
// farmer sees their guesses left top right. The farmer is blind till the barn opens, and the herd
// shies away from the disguised players, so they stand out a little. Every hider's disguise calls out
// as its animal every couple of seconds, at its own pitch, well off a real animal's, and in the second
// half of the hunt twice as often and louder (the user, 2026-12-17). A hider can hit the farmer: no
// harm, just a spook (a shove and the animal's call), a taunt; bot hiders do it now and then too.
// Bots: hiders wander and stop like the animals. A bot farmer holds the sword and hunts as a player would:
// out of the barn and through the herd by the walkable way (common.ts, walkPath), up to an animal
// (now and then, a hider's disguise: a hunch), a look over it, then a swing at it or on to another;
// the less time is left, the readier it is to spend a guess. It used to walk straight at the herd's
// middle from inside the barn, so it stuck in the barn's corner beside the door and guessed from in
// there, out of sight (the user, 2026-11-27: "couldn't see it").
import { EntityComponentTypes, world, type Entity, type Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import { MARKUP } from "./arenas.ts";
import { BOT_WALK, blockId, botArm, botLook, item, botOdds, botStep, botStop, botWait, botWalkTo, everyTick, flat, inside, isPlayer, onPlan, pick, removeEntity, setBlock, spawnIn, spotIn, wholeFloor } from "./common.ts";
import { type MinigameDef, type Outcome, type Play } from "./kit.ts";
import { sfx } from "../sounds.ts";

const ANIMALS = [
  { type: "minecraft:cow", name: "a cow", sound: "mob.cow.say" },
  { type: "minecraft:pig", name: "a pig", sound: "mob.pig.say" },
  { type: "minecraft:sheep", name: "a sheep", sound: "mob.sheep.say" },
  { type: "minecraft:chicken", name: "a chicken", sound: "mob.chicken.say" },
] as const;
/** A bot farmer's hunch (the odds the animal it goes to look at is a hider), how long it looks one over, and the odds it hits a hider it's looking at (a Medium bot's: botOdds and botWait). */
const BOT_FINDS = 0.4;
/** Ticks between a disguise's calls, give or take half (half that in the second half of the hunt). */
const CALL_EVERY = 50;
/** A disguise's call pitches, one per hider at random: noticeably off a real animal's (about 1). */
const HIDER_PITCHES = [0.65, 0.75, 1.4, 1.55];
/** A hider's spook of the farmer: its shove, the ticks before that hider can spook again, and a bot hider's odds a tick when close. */
const SPOOK_PUSH = 0.8;
const SPOOK_EVERY = 30;
const BOT_SPOOK = 0.03;
const BOT_LOOK = 30;
const BOT_SURE = 0.75;
/** Animals within this many blocks of a disguised player are nudged away from them, this hard, every half second. */
const SHY_RANGE = 3;
const SHY_PUSH = 0.25;
/** The farmer's sword: only its hits are guesses. */
const SWORD = "minecraft:stone_sword";
/** Guesses a find gives back. */
const FIND_BONUS = 2;

export const BARNYARD: MinigameDef = {
  id: "barnyard",
  name: "Barnyard Bluff",
  kind: "1v3",
  rules: "Hiders: act like a farm animal. Farmer: hit the animals you think are players, with only a few guesses.",
  tutorial: [
    {
      objective: "Some of the animals are players in disguise. Hit the ones you think they are: each hit uses a guess. Find them all to win.",
      controls: [
        { input: "attack", what: "Hit the animal you think is a player with your sword" },
      ],
    },
    {
      objective: "You're disguised as a farm animal. Wander, stop, wander: act like one so the farmer can't tell. Still hidden at time, you win.",
    },
  ],
  ...onPlan("barnyard"),
  problem(field) {
    if (!field.regions(MARKUP.herd)[0]) return "its arena map has no Herd";
    return field.points(MARKUP.farmer)[0] ? undefined : "its arena map has no Farmer spawn";
  },
  spawns(field, sides) {
    return [field.points(MARKUP.farmer).slice(0, sides[0] ?? 1), field.points(MARKUP.hiders).slice(0, sides[1] ?? 0)];
  },
  async play(play: Play): Promise<Outcome> {
    const found = new Set<string>();
    const run = async (): Promise<Outcome> => {
    const { field, scope, sides } = play;
    const [farmers, hiders] = sides;
    const farmer = farmers[0];
    const herd = field.regions(MARKUP.herd)[0];
    const hideTime = play.setting("hideTime") * 20;
    const total = play.setting("playTime") * 20;
    let guesses = play.setting("guesses");
    // The herd.
    const animals: Entity[] = [];
    for (let i = 0; i < play.setting("animals"); i++) {
      const animal = spawnIn(play, pick(ANIMALS, play.random).type, spotIn(herd, play.random, 1));
      if (animal) animals.push(animal);
    }
    /** The farmer's sword never hurts an animal (a chicken would die of one hit). */
    const unhurt = (animal: Entity | undefined) => {
      try {
        animal?.addEffect("resistance", total + hideTime + 200, { amplifier: 255, showParticles: false });
      } catch {
        // gone
      }
    };
    for (const animal of animals) unhurt(animal);
    // Each hider's disguise: an animal of its kind that follows them, the hider unseen inside it.
    const disguise = new Map<string, Entity>();
    /** Each hider's animal call, and when it calls next. */
    const sounds = new Map<string, string>();
    const pitches = new Map(hiders.map((who) => [who.key, pick(HIDER_PITCHES, play.random)]));
    const nextCall = new Map<string, number>();
    /** Each hider's calls; `late` (the hunt's second half): twice as often, and louder (layered: a sound's volume tops out at 1). */
    const call = (tick: number, late = false) => {
      for (const who of hiders) {
        const animal = disguise.get(who.key);
        const sound = sounds.get(who.key);
        if (!animal || !sound || found.has(who.key) || tick < (nextCall.get(who.key) ?? CALL_EVERY * play.random())) continue;
        nextCall.set(who.key, tick + CALL_EVERY * (late ? 0.5 : 1) * (0.5 + play.random()));
        try {
          for (let layer = 0; layer < (late ? 2 : 1); layer++) play.dimension.playSound(sfx(sound), animal.location, { volume: late ? 2 : 1, pitch: (pitches.get(who.key) ?? 1) + (play.random() - 0.5) * 0.06 });
        } catch {
          // gone
        }
      }
    };
    for (const who of hiders) {
      const kind = pick(ANIMALS, play.random);
      const body = play.bodyOf(who);
      const animal = body ? spawnIn(play, kind.type, body.location) : undefined;
      if (animal) disguise.set(who.key, animal);
      unhurt(animal);
      try {
        body?.addEffect("invisibility", total + hideTime + 200, { showParticles: false });
      } catch {
        // gone
      }
      sounds.set(who.key, kind.sound);
      // Titles, a few words each (the user, 2026-12-17: no dialogue box).
      play.title("Hider", `Hide as ${kind.name}`, 80, who);
    }
    const reveal = (who: Who) => {
      if (found.has(who.key)) return;
      found.add(who.key);
      removeEntity(disguise.get(who.key));
      disguise.delete(who.key);
      try {
        play.bodyOf(who)?.removeEffect("invisibility");
      } catch {
        // gone
      }
      play.out(who);
      const at = play.bodyOf(who)?.location;
      if (at) play.dimension.playSound(sfx("random.orb"), at, { volume: 1 });
      play.say(`${farmer.name} found ${who.name}.`);
      // Two more guesses for every find, with a pling and a title (the user, 2026-12-17).
      guesses += FIND_BONUS;
      play.title("§aFound one!", `+${FIND_BONUS} guesses`, 40, farmer);
      try {
        farmer.player?.playSound(sfx("note.pling"), { pitch: 1.5 });
      } catch {
        // gone
      }
    };
    let open = false;
    const guess = (target: Entity) => {
      if (!open || guesses <= 0) return;
      const hider = hiders.find((who) => !found.has(who.key) && (disguise.get(who.key)?.id === target.id || play.bodyOf(who)?.id === target.id));
      const animal = animals.find((one) => one.isValid && one.id === target.id);
      if (!hider && !animal) return;
      // A find costs no guess and gives FIND_BONUS more; a plain animal costs one.
      if (hider) reveal(hider);
      else {
        guesses--;
        play.title("", "Just an animal", 40, farmer);
        play.dimension.playSound(sfx("note.bass"), target.location, { volume: 1 });
      }
      play.score(farmer, `Guesses ${guesses}`);
    };
    /** A hider spooks the farmer: a shove away from them and their animal's call, nothing more (the user, 2026-12-17: a taunt). */
    const spooked = new Map<string, number>();
    const spook = (who: Who, tick: number) => {
      const from = play.bodyOf(who)?.location;
      const farmerAt = play.bodyOf(farmer)?.location;
      if (!open || !from || !farmerAt || found.has(who.key) || tick < (spooked.get(who.key) ?? -999)) return;
      spooked.set(who.key, tick + SPOOK_EVERY);
      play.push(farmer, from, SPOOK_PUSH);
      try {
        play.dimension.playSound(sfx(sounds.get(who.key) ?? "mob.cow.say"), farmerAt, { volume: 1.5, pitch: pitches.get(who.key) ?? 1 });
      } catch {
        // gone
      }
    };
    let now = 0;
    scope.subscribe(world.afterEvents.entityHitEntity, ({ damagingEntity, hitEntity }) => {
      const hider = hiders.find((who) => play.bodyOf(who)?.id === damagingEntity.id);
      if (hider && hitEntity.id === play.bodyOf(farmer)?.id) {
        spook(hider, now);
        return;
      }
      if (!isPlayer(damagingEntity) || play.bodyOf(farmer)?.id !== damagingEntity.id) return;
      // Only the sword counts (the user, 2026-12-17): a punch is a warning, no guess spent.
      const held = damagingEntity.getComponent(EntityComponentTypes.Inventory)?.container?.getItem(damagingEntity.selectedSlotIndex)?.typeId;
      if (held !== SWORD) {
        if (open) {
          play.title("", "§eHit with your sword!", 40, farmer);
          damagingEntity.playSound(sfx("note.bass"), { pitch: 0.7 });
        }
        return;
      }
      guess(hitEntity);
    });
    const wander = new Map<string, { to: Vector3; until: number; still: boolean }>();
    const follow = (tick: number) => {
      for (const who of hiders) {
        const body = play.bodyOf(who);
        const animal = disguise.get(who.key);
        if (!body || !animal?.isValid) continue;
        try {
          const facing = body.getRotation().y;
          animal.teleport(body.location, { rotation: { x: 0, y: facing } });
        } catch {
          // gone
        }
        if (isPlayer(body)) continue;
        // A bot hider: wander, stop, wander, like the animals.
        let plan = wander.get(who.key);
        if (!plan || tick >= plan.until) {
          plan = { to: spotIn(herd, play.random, 1), until: tick + 40 + Math.floor(play.random() * 80), still: play.random() < 0.45 };
          wander.set(who.key, plan);
        }
        if (plan.still) botStop(play, who);
        else if (botStep(play, who, plan.to, BOT_WALK * 0.4, 0.4)) plan.still = true;
        // Now and then a bot hider spooks a farmer right beside it.
        const farmerAt = play.bodyOf(farmer)?.location;
        if (open && farmerAt && flat(farmerAt, body.location) < 2.5 && play.random() < botOdds(play, BOT_SPOOK)) {
          botLook(play, who, farmerAt);
          botArm(play, who);
          spook(who, tick);
        }
      }
      // Animals out of the herd step back in at its nearest edge (a random spot in it was a teleport across the map).
      if (tick % 20 === 0) {
        for (const animal of animals) {
          if (!animal.isValid || inside(herd, animal.location, 1)) continue;
          const { x, y, z } = animal.location;
          const clamp = (value: number, lo: number, hi: number) => Math.min(hi + 0.5, Math.max(lo + 0.5, value));
          animal.teleport({ x: clamp(x, herd.min.x, herd.max.x), y, z: clamp(z, herd.min.z, herd.max.z) });
        }
      }
      // The herd shies away from a disguised player close by (the user: it helps the farmer).
      if (tick % 10 === 0) {
        const hidden = hiders.flatMap((who) => (found.has(who.key) ? [] : [play.bodyOf(who)?.location].filter((at): at is Vector3 => at !== undefined)));
        for (const animal of animals) {
          if (!animal.isValid) continue;
          for (const at of hidden) {
            const gap = flat(at, animal.location);
            if (gap >= SHY_RANGE || gap < 0.01) continue;
            try {
              animal.applyImpulse({ x: ((animal.location.x - at.x) / gap) * SHY_PUSH, y: 0, z: ((animal.location.z - at.z) / gap) * SHY_PUSH });
            } catch {
              // gone
            }
          }
        }
      }
    };
    // 1. Blend in: the farmer held in the barn, blind till it opens.
    play.freeze(farmer, hideTime);
    try {
      farmer.player?.addEffect("blindness", hideTime + 20, { showParticles: false });
    } catch {
      // gone
    }
    play.title("Farmer", "Wait to find hiders", 80, farmer);
    await everyTick(play, hideTime, (tick) => {
      follow(tick);
      if (tick % 5 === 0) play.clock(hideTime - tick);
    });
    // 2. Find them: the barn opens (a doorway two blocks ahead of the farmer's spawn, the way it faces).
    const barn = field.points(MARKUP.farmer)[0];
    if (barn) {
      const yaw = ((barn.yaw ?? 0) * Math.PI) / 180;
      const door = { x: Math.floor(barn.x - Math.sin(yaw) * 2), z: Math.floor(barn.z + Math.cos(yaw) * 2) };
      for (const dy of [0, 1]) {
        const at = { x: door.x, y: Math.floor(barn.y) + dy, z: door.z };
        if (blockId(play.dimension, at) !== "minecraft:air") setBlock(play.dimension, at, "minecraft:air");
      }
    }
    open = true;
    try {
      farmer.player?.removeEffect("blindness");
    } catch {
      // gone
    }
    play.dimension.playSound(sfx("random.door_open"), { x: barn?.x ?? herd.min.x, y: barn?.y ?? herd.min.y, z: barn?.z ?? herd.min.z }, { volume: 1.2 });
    play.title("Find them!", `${guesses} guesses`, 50, farmer);
    play.score(farmer, `Guesses ${guesses}`);
    // A stone sword for the farmer, player or bot (the user, 2026-12-17: the bot had a hoe, the player nothing).
    play.give(farmer, item(SWORD), 0);
    // A bot farmer's hunt: the animal it's after, and since when it's been looking it over.
    const walkBox = wholeFloor(field);
    const standY = Math.floor(barn?.y ?? herd.min.y);
    const paths = new Map<string, { path: Vector3[]; at: number }>();
    const passed = new Set<string>();
    let suspect: { animal: Entity; since?: number } | undefined;
    const lookFor = botWait(play, BOT_LOOK);
    const hunt = (body: Entity, tick: number) => {
      if (!suspect?.animal.isValid) {
        // A hunch now and then (a hider's disguise), else one of the animals nearest that it hasn't looked over.
        const left = hiders.filter((who) => !found.has(who.key));
        let pool = animals.filter((one) => one.isValid && !passed.has(one.id));
        if (pool.length === 0) {
          passed.clear();
          pool = animals.filter((one) => one.isValid);
        }
        pool.sort((a, b) => flat(a.location, body.location) - flat(b.location, body.location));
        const hunch = left.length > 0 && play.random() < botOdds(play, BOT_FINDS) ? disguise.get(pick(left, play.random).key) : undefined;
        const animal = hunch ?? pick(pool.slice(0, 4), play.random);
        suspect = animal ? { animal } : undefined;
        paths.delete(farmer.key);
        if (!suspect) return;
      }
      const at = suspect.animal.location;
      const gap = flat(body.location, at);
      if (suspect.since === undefined) {
        if (gap > 2.2) {
          botWalkTo(play, farmer, walkBox, standY, at, paths, BOT_WALK);
          return;
        }
        suspect.since = tick;
      }
      // Looking it over (a step after it if it wanders off), then a swing, or on to another.
      botLook(play, farmer, { x: at.x, y: at.y + 0.6, z: at.z });
      if (gap > 2.8) botStep(play, farmer, at, BOT_WALK * 0.6, 2);
      else botStop(play, farmer);
      if (tick - suspect.since < lookFor) return;
      const animal = suspect.animal;
      const hider = hiders.some((who) => !found.has(who.key) && disguise.get(who.key)?.id === animal.id);
      // A plain animal gets a swing only on a wrong hunch, likelier as time runs short (less so on the last guess).
      const sure = hider ? botOdds(play, BOT_SURE) : (0.1 + 0.5 * (tick / total)) * (guesses > 1 ? 1 : 0.5);
      if (play.random() < sure) {
        botArm(play, farmer);
        guess(animal);
      } else passed.add(animal.id);
      suspect = undefined;
    };
    await everyTick(play, total, (tick) => {
      now = tick + hideTime;
      follow(now);
      call(now, tick >= total / 2);
      const farmerBody = play.bodyOf(farmer);
      if (farmerBody && !isPlayer(farmerBody) && guesses > 0) hunt(farmerBody, tick);
      if (tick % 5 === 0) play.clock(total - tick);
      return found.size >= hiders.length || guesses <= 0;
    });
    for (const who of hiders) {
      try {
        play.bodyOf(who)?.removeEffect("invisibility");
      } catch {
        // gone
      }
    }
    return { winner: found.size >= hiders.length ? 0 : 1 };
    };
    try {
      return await run();
    } catch (error) {
      // Never a draw by a fault: any hider still hidden wins (the user, 2026-12-15).
      return { winner: found.size >= play.sides[1].length ? 0 : 1 };
    }
  },
};
