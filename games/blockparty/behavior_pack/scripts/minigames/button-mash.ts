// Button Mash (FFA; docs/plans/block-party-minigames.md): each player faces a big button of their
// own. On Go, hit it as many times as you can; your count shows top right (yours alone: nobody sees
// who's ahead), the time left top left. When time's up a cutscene goes through the players from last
// place to first: each blasts up into the sky on a firework trail, higher for more hits, the winner
// last and highest, the camera rising with them (the user, 2026-11-27). Most hits wins; equal counts
// tie. The button is the board's coin for now (a model of its own comes later). A hit is any left
// click (a swing, read the way Adventure mode can't hide it; at most one a tick), or a hit on the
// button itself, so every press counts wherever the player looks. Players are held in place
// throughout. Bots hit every 3 to 5 ticks (a Medium bot's: botWait).
import { EasingType, EntitySwingSource, MolangVariableMap, system, world, type Entity, type Vector3 } from "@minecraft/server";
import type { Who } from "../bots.ts";
import { MARKUP } from "./arenas.ts";
import { botArm, botFace, botWait, everyTick, isPlayer, moveTo, onPlan, placesBy, spawnIn } from "./common.ts";
import { inOrder, type MinigameDef, type Outcome, type Play } from "./kit.ts";
import { setFree } from "../sounds.ts";

/** Each launch's ticks, and how hard the highest launch goes up (applyKnockback's vertical). */
const LAUNCH = 44;
const MOST_UP = 3.2;
/** Left clicks: a swing at a mob, at a block, at the air. */
const CLICKS = new Set<string>([EntitySwingSource.Attack, EntitySwingSource.Mine, EntitySwingSource.None]);
/** The launch camera: how far out in front of the player, how often it moves on, and its ease each move. */
const CAMERA_AWAY = 6;
const CAMERA_EVERY = 2;

export const BUTTON_MASH: MinigameDef = {
  id: "buttonmash",
  name: "Button Mash",
  kind: "ffa",
  rules: "Hit your button as many times as you can before time's up. Most hits wins.",
  tutorial: [
    {
      objective: "Hit your own button as fast as you can until time's up. Most hits wins, and blasts off highest.",
      controls: [{ input: "attack", what: "Hit your button" }],
    },
  ],
  ...onPlan("buttonmash"),
  problem(field) {
    return field.points(MARKUP.buttons).length >= 2 ? undefined : "its arena map needs a button for each spawn";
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
    const buttonOf = new Map<string, Entity>();
    everyone.forEach((who, i) => {
      const spot = buttons[i];
      const button = spot && spawnIn(play, "blockparty:coin", spot, spot.yaw);
      if (button) buttonOf.set(who.key, button);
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
        who.player?.playSound("random.click", { volume: 0.4, pitch: 1.4 + Math.min(0.6, count / 100) });
      } catch {
        // gone
      }
    };
    const whoOf = (id: string) => everyone.find((one) => one.player?.id === id);
    scope.subscribe(world.afterEvents.playerSwingStart, ({ player, swingSource }) => {
      const who = whoOf(player.id);
      if (who && CLICKS.has(swingSource)) hit(who);
    });
    scope.subscribe(world.afterEvents.entityHitEntity, ({ damagingEntity, hitEntity }) => {
      const who = whoOf(damagingEntity.id);
      if (who && buttonOf.get(who.key)?.id === hitEntity.id) hit(who);
    });
    const nextBotHit = new Map(everyone.filter((who) => !who.player).map((who) => [who.key, 3]));
    const soonest = botWait(play, 3);
    const latest = botWait(play, 5);
    await everyTick(play, total, (tick) => {
      if (tick % 5 === 0) play.clock(total - tick);
      for (const who of everyone) {
        if (who.player) continue;
        const body = play.bodyOf(who);
        const button = buttonOf.get(who.key);
        if (!body || !button?.isValid) continue;
        if (tick === 0) botFace(body, button.location);
        if (tick >= (nextBotHit.get(who.key) ?? 0)) {
          botArm(play, who);
          hit(who);
          nextBotHit.set(who.key, tick + soonest + Math.floor(play.random() * (latest - soonest + 1)));
        }
      }
    });
    mashing = false;
    play.clock(undefined);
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
      const start = { ...body.location };
      // The camera stands out in front, the button's side, and keeps level with them as they rise.
      const button = buttonOf.get(key);
      const toward = button?.isValid ? button.location : { x: start.x, y: start.y, z: start.z + 1 };
      const dx = toward.x - start.x;
      const dz = toward.z - start.z;
      const length = Math.hypot(dx, dz) || 1;
      const out = { x: (dx / length) * CAMERA_AWAY, z: (dz / length) * CAMERA_AWAY };
      const shot = (at: Vector3) => ({ x: at.x + out.x, y: at.y + 1.2, z: at.z + out.z });
      const aim = (at: Vector3) => ({ x: at.x, y: at.y + 1, z: at.z });
      watch(shot(start), aim(start), 0.6, EasingType.InOutSine);
      const up = 0.8 + (MOST_UP - 0.8) * ((hits.get(key) ?? 0) / best);
      play.notice(`${who.name}: ${hits.get(key)} hits`, LAUNCH + 12);
      // A beat for the camera to get there, then the blast off.
      await scope.wait(12);
      try {
        if (isPlayer(body)) body.applyKnockback({ x: 0, z: 0 }, up);
        else body.applyImpulse({ x: 0, y: up * 0.55, z: 0 });
        dimension.playSound("firework.launch", start, { volume: 1.5 });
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
      // Put back before they land.
      moveTo(who, body, { ...start, yaw: undefined });
    }
    return { places };
  },
};
