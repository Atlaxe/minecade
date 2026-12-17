// Lift Off (once Button Mash; the id stays buttonmash so its map keeps its place; FFA; docs/plans/
// block-party-minigames.md): each player has a target block of their own (the Target blocks marks, built in the
// map). On Go, punch as many times as you can; your count shows top right (yours alone: nobody sees
// who's ahead), the time left top left. When time's up a TNT blast sounds and a cutscene goes through the
// players from last place to first: each is moved to their Lift-off spot (the map's mark, else where they
// stand) and blasts up into the sky on a firework trail, higher for more hits, the winner
// last and highest, the camera rising with them (the user, 2026-11-27). Most hits wins; equal counts
// tie. A hit is any left click (a swing, read the way Adventure mode can't hide it; at most one a
// tick), so every punch counts wherever the player looks. Players are held in place
// throughout. Bots hit every 3 to 5 ticks (a Medium bot's: botWait).
import { EasingType, EntitySwingSource, MolangVariableMap, system, world, type Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import { MARKUP } from "./arenas.ts";
import { botArm, botFace, botWait, everyTick, isPlayer, moveTo, onPlan, placesBy } from "./common.ts";
import { inOrder, type MinigameDef, type Outcome, type Play } from "./kit.ts";
import { setFree, sfx } from "../sounds.ts";

/** Each launch's ticks, and how hard the highest launch goes up (applyKnockback's vertical). */
const LAUNCH = 44;
const MOST_UP = 3.2;
/** Left clicks: a swing at a mob, at a block, at the air. */
const CLICKS = new Set<string>([EntitySwingSource.Attack, EntitySwingSource.Mine, EntitySwingSource.None]);
/** The launch camera: how far out in front of the player, how often it moves on, and its ease each move. */
const CAMERA_AWAY = 6;
const CAMERA_EVERY = 2;
/** Ticks between time's up and the first launch. */
const PAUSE = 40;

export const BUTTON_MASH: MinigameDef = {
  id: "buttonmash",
  name: "Lift Off",
  kind: "ffa",
  // Lift off says it has begun.
  quietStart: true,
  rules: "Punch your target block as many times as you can before time's up. Most hits wins.",
  tutorial: [
    {
      objective: "Punch your own target block as fast as you can until time's up. Most hits wins, and lifts off highest.",
      controls: [{ input: "attack", what: "Punch your target" }],
    },
  ],
  ...onPlan("buttonmash"),
  problem(field) {
    return field.points(MARKUP.buttons).length >= 2 ? undefined : "its arena map needs a target block for each spawn";
  },
  spawns(field, sides) {
    return inOrder(field.spawns, sides);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, scope, dimension } = play;
    const everyone = play.sides.flat();
    const buttons = field.points(MARKUP.buttons);
    const total = play.setting("playTime") * 20;
    const hits = new Map(everyone.map((who) => [who.key, 0]));
    const liftoffs = field.points(MARKUP.liftoffs);
    everyone.forEach((who) => {
      play.freeze(who, total + LAUNCH * everyone.length + 100);
      play.score(who, "Hits 0");
    });
    let mashing = true;
    /** The tick of each player's last counted hit: a click that both swings and hits the button counts once. */
    const lastHit = new Map<string, number>();
    const hit = (who: Who) => {
      if (!mashing || lastHit.get(who.key) === system.currentTick) return;
      lastHit.set(who.key, system.currentTick);
      const count = (hits.get(who.key) ?? 0) + 1;
      hits.set(who.key, count);
      play.score(who, `Hits ${count}`);
      try {
        who.player?.playSound(sfx("random.click"), { volume: 0.4, pitch: 1.4 + Math.min(0.6, count / 100) });
      } catch {
        // gone
      }
    };
    const whoOf = (id: string) => everyone.find((one) => one.player?.id === id);
    scope.subscribe(world.afterEvents.playerSwingStart, ({ player, swingSource }) => {
      const who = whoOf(player.id);
      if (who && CLICKS.has(swingSource)) hit(who);
    });
    const nextBotHit = new Map(everyone.filter((who) => !who.player).map((who) => [who.key, 3]));
    const soonest = botWait(play, 3);
    const latest = botWait(play, 5);
    await everyTick(play, total, (tick) => {
      if (tick % 5 === 0) play.clock(total - tick);
      for (const who of everyone) {
        if (who.player) continue;
        const body = play.bodyOf(who);
        const target = buttons[everyone.indexOf(who)];
        if (!body || !target) continue;
        if (tick === 0) botFace(body, target);
        if (tick >= (nextBotHit.get(who.key) ?? 0)) {
          botArm(play, who);
          hit(who);
          nextBotHit.set(who.key, tick + soonest + Math.floor(play.random() * (latest - soonest + 1)));
        }
      }
    });
    mashing = false;
    play.clock(undefined);
    // A couple of seconds after time's up before the launches (the user).
    await scope.wait(PAUSE);
    dimension.playSound(sfx("random.explode"), { x: field.min.x + field.size[0] / 2, y: field.min.y + 2, z: field.min.z + field.size[2] / 2 }, { volume: 3 });
    const places = placesBy(everyone.map((who) => who.key), (key) => hits.get(key) ?? 0);
    // The launches, last place first: each blasts up, higher for more hits, the camera rising with them.
    const best = Math.max(1, ...hits.values());
    // The trail's sparks, gold: the sparkler reads its color from variable.color.
    const sparks = new MolangVariableMap();
    sparks.setColorRGBA("variable.color", { red: 1, green: 0.8, blue: 0.3, alpha: 1 });
    const order = [...places].reverse().flat();
    const watch = (location: Vector3, facing: Vector3, ease: number, easeType: EasingType) => {
      for (const viewer of everyone) {
        try {
          setFree(viewer.player, { location, facingLocation: facing, easeOptions: { easeTime: ease, easeType } });
        } catch {
          // gone
        }
      }
    };
    for (const key of order) {
      if (scope.disposed) break;
      const who = everyone.find((one) => one.key === key);
      const body = who && play.bodyOf(who);
      if (!who || !body) continue;
      const back = { ...body.location };
      // To their lift-off spot, if the map marks one.
      const pad = liftoffs[everyone.indexOf(who)];
      if (pad) moveTo(who, body, pad);
      const start = pad ? { x: pad.x, y: pad.y, z: pad.z } : back;
      // The camera stands out in front (the way they face), and keeps level with them as they rise.
      const yaw = ((pad?.yaw ?? body.getRotation().y) * Math.PI) / 180;
      const toward = { x: start.x - Math.sin(yaw), y: start.y, z: start.z + Math.cos(yaw) };
      const dx = toward.x - start.x;
      const dz = toward.z - start.z;
      const length = Math.hypot(dx, dz) || 1;
      const out = { x: (dx / length) * CAMERA_AWAY, z: (dz / length) * CAMERA_AWAY };
      const shot = (at: Vector3) => ({ x: at.x + out.x, y: at.y + 1.2, z: at.z + out.z });
      const aim = (at: Vector3) => ({ x: at.x, y: at.y + 1, z: at.z });
      watch(shot(start), aim(start), 0.6, EasingType.InOutSine);
      const up = 0.8 + (MOST_UP - 0.8) * ((hits.get(key) ?? 0) / best);
      // Titles, not the dialogue box (the user, 2026-12-17).
      play.title(who.name, `${hits.get(key)} hits`, LAUNCH + 12);
      // A beat for the camera to get there, then the blast off.
      await scope.wait(12);
      try {
        if (isPlayer(body)) body.applyKnockback({ x: 0, z: 0 }, up);
        else body.applyImpulse({ x: 0, y: up * 0.55, z: 0 });
        dimension.playSound(sfx("firework.launch"), start, { volume: 1.5 });
      } catch {
        // gone
      }
      await everyTick(play, LAUNCH, (tick) => {
        try {
          if (!body.isValid) return true;
          const at = body.location;
          dimension.spawnParticle("minecraft:basic_flame_particle", { x: at.x, y: at.y - 0.3, z: at.z });
          if (tick % 4 === 0) dimension.spawnParticle("minecraft:sparkler_emitter", at, sparks);
          if (tick % CAMERA_EVERY === 0) watch(shot(at), aim(at), (CAMERA_EVERY + 1) / 20, EasingType.Linear);
        } catch {
          // gone
        }
      });
      // Out of sight, then onto the podium spot for their place (else back where they stood) before they land, so the next launch doesn't show them moving.
      try {
        body.addEffect("invisibility", 20 * 60, { showParticles: false });
      } catch {
        // gone
      }
      const podium = field.points(MARKUP.podium)[places.findIndex((group) => group.includes(key))];
      moveTo(who, body, podium ?? { ...back, yaw: undefined });
    }
    return { places };
  },
};
