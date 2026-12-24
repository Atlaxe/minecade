// Mob Freeze (FFA; docs/plans/block-party-minigames.md): Red Light, Green Light. Everyone starts on a
// line facing a Warden at the far end. While it looks away, players creep toward it. Before it looks
// it warns (the user, 2026-11-27: players couldn't tell when it would turn): its charging sound and
// heartbeat, "Turning" top right, and the Warden turning round slowly over the warning time. Once it
// faces them there is a short reaction time, then anyone moving while it watches (the movement keys
// or stick, or a jump) goes back to the start line, once a look. The phase shows top right for
// everyone (Go, Turning, Freeze) and the time left top left. First over the Finish wins; when time
// runs out the rest place by how close they got. Bots walk while it looks away and stop at the
// warning, now and then a moment late.
import { world, type Player } from "@minecraft/server";
import { SHOWN } from "../animations.ts";
import { MARKUP } from "./arenas.ts";
import { BOT_WALK, botSlip, botStep, botStop, everyTick, flat, moveTo, onPlan, onlyBotsLeft, placesBy, spawnIn } from "./common.ts";
import { inOrder, middleOf, over, type MinigameDef, type Outcome, type Play } from "./kit.ts";
import { sfx } from "../sounds.ts";

/** How often a bot stops late (and goes back; a Medium bot's: botSlip). */
const BOT_LATE = 0.15;
/** Each phase's word top right. */
const PHASE_WORDS = { away: "§aGo", warning: "§eTurning", watching: "§cFreeze" } as const;

function moving(player: Player): boolean {
  try {
    const move = player.inputInfo.getMovementVector();
    return Math.hypot(move.x, move.y) > 0.1 || player.isJumping;
  } catch {
    return false;
  }
}

export const MOB_FREEZE: MinigameDef = {
  id: "mobfreeze",
  name: "Mob Freeze",
  kind: "ffa",
  // Its own "Go" subtitle starts it.
  quietStart: true,
  rules: "Creep toward the Warden while it looks away. When it turns round, freeze: move while it watches and you go back to the start.",
  tutorial: [
    {
      objective: "Creep toward the Warden while it looks away. When it starts turning round (you hear it charge), stop: anyone it sees moving goes back to the start. First over the Finish wins.",
    },
  ],
  ...onPlan("mobfreeze"),
  problem(field) {
    if (!field.points(MARKUP.mob)[0]) return "its arena map has no Warden";
    return field.regions(MARKUP.finish)[0] ? undefined : "its arena map has no Finish";
  },
  spawns(field, sides) {
    return inOrder(field.spawns, sides);
  },
  async play(play: Play): Promise<Outcome> {
    const { field, dimension } = play;
    const spot = field.points(MARKUP.mob)[0];
    const finish = field.regions(MARKUP.finish)[0];
    const goal = middleOf(finish);
    const everyone = play.sides.flat();
    const starts = new Map(everyone.map((who, i) => [who.key, field.spawns[i] ?? field.spawns[0]]));
    const facing = spot.yaw ?? 180;
    const warden = spawnIn(play, "blockparty:warden", spot, facing + 180, "");
    try {
      warden?.setProperty(SHOWN, true);
    } catch {
      // gone
    }
    const tenths = (key: string) => Math.round(play.setting(key) * 2);
    const total = play.setting("playTime") * 20;
    const warning = tenths("warning");
    const grace = tenths("grace");
    const awayTicks = () => tenths("awayMin") + Math.floor(play.random() * Math.max(1, tenths("awayMax") - tenths("awayMin")));
    const finished: string[] = [];
    let phase: "away" | "warning" | "watching" = "away";
    let phaseLeft = awayTicks();
    let watched = 0;
    /** Bots that stop late this turn, and who it has sent back this look, by key. */
    let late = new Set<string>();
    const caught = new Set<string>();
    const turn = (yaw: number) => {
      try {
        warden?.setRotation({ x: 0, y: yaw });
      } catch {
        // gone
      }
    };
    const sound = (id: string, volume = 2) => {
      try {
        dimension.playSound(sfx(id), spot, { volume });
      } catch {
        // unloaded
      }
    };
    /** Go, Turning or Freeze as a subtitle for everyone still on their way (the user, 2026-12-17), up for the phase. */
    const showPhase = () => {
      for (const who of everyone) if (!finished.includes(who.key)) play.title("", PHASE_WORDS[phase], phaseLeft + 10, who);
    };
    const enter = (next: typeof phase) => {
      phase = next;
      if (next === "away") {
        phaseLeft = awayTicks();
        turn(facing + 180);
        sound("note.pling", 1);
      } else if (next === "warning") {
        phaseLeft = warning;
        sound("mob.warden.sonic_charge");
        sound("mob.warden.heartbeat");
        late = new Set(everyone.filter((who) => !who.player && play.random() < botSlip(play, BOT_LATE)).map((who) => who.key));
      } else {
        phaseLeft = tenths("watch");
        watched = 0;
        caught.clear();
        turn(facing);
        sound("mob.warden.roar");
      }
      showPhase();
    };
    showPhase();
    await everyTick(play, total, (tick) => {
      phaseLeft--;
      if (phaseLeft <= 0) {
        if (phase === "away") enter("warning");
        else if (phase === "warning") enter("watching");
        else enter("away");
        // No warning time: straight round.
        if (phase === "warning" && phaseLeft <= 0) enter("watching");
      }
      // Turning round over the warning: from its back to them to its face.
      if (phase === "warning" && warning > 0) turn(facing + 180 * (phaseLeft / warning));
      if (phase === "watching") watched++;
      for (const who of play.inPlay()) {
        const body = play.bodyOf(who);
        if (!body) continue;
        // Who made it stays in the Finish (the user, 2026-12-17): stepping out puts them back at its edge.
        if (finished.includes(who.key)) {
          if (!over(finish, body.location)) {
            const at = body.location;
            const keep = (v: number, low: number, high: number) => Math.max(low + 0.3, Math.min(high + 0.7, v));
            try {
              body.teleport({ x: keep(at.x, finish.min.x, finish.max.x), y: Math.max(at.y, finish.min.y), z: keep(at.z, finish.min.z, finish.max.z) }, { rotation: body.getRotation() });
            } catch {
              // gone
            }
          }
          continue;
        }
        if (over(finish, body.location)) {
          finished.push(who.key);
          // A title, not the corner (the user, 2026-12-17).
          play.title("§aYou made it!", "", 50, who);
          try {
            who.player?.playSound(sfx("note.pling"), { pitch: 1.4 });
          } catch {
            // gone
          }
          botStop(play, who);
          continue;
        }
        // A bot walks while it looks away (and a late one on into the first moments of its look).
        if (!who.player) {
          const go = phase === "away" || (late.has(who.key) && (phase === "warning" || watched < grace + 6));
          if (go) botStep(play, who, { x: goal.x, y: body.location.y, z: goal.z }, BOT_WALK * 0.8);
          else botStop(play, who);
        }
        if (phase !== "watching" || watched <= grace || caught.has(who.key)) continue;
        const seen = who.player ? moving(who.player) : late.has(who.key);
        if (!seen) continue;
        late.delete(who.key);
        caught.add(who.key);
        // Its sonic boom: a line of booms from the Warden's chest to theirs.
        const from = { x: spot.x, y: spot.y + 1.8, z: spot.z };
        const to = { x: body.location.x, y: body.location.y + 1, z: body.location.z };
        const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z)));
        for (let i = 0; i <= steps; i++) {
          try {
            dimension.spawnParticle("minecraft:sonic_explosion", { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps, z: from.z + ((to.z - from.z) * i) / steps });
          } catch {
            // unloaded
          }
        }
        // Heard across the whole map (the user, 2026-12-17): played at each player, twice over for loudness (volume tops out at 1).
        for (const player of world.getAllPlayers()) {
          try {
            for (let layer = 0; layer < 2; layer++) player.playSound(sfx("mob.warden.sonic_boom"));
          } catch {
            // gone
          }
        }
        const start = starts.get(who.key);
        if (start) moveTo(who, body, start);
        play.tell(who, "§cIt saw you move!", 40);
      }
      if (tick % 5 === 0) play.clock(total - tick);
      return finished.length >= everyone.filter((who) => play.bodyOf(who)).length || onlyBotsLeft(play, everyone, finished);
    });
    // Those who made it in order, then the rest by how close they got.
    const gapOf = (key: string) => {
      const who = everyone.find((one) => one.key === key);
      const body = who && play.bodyOf(who);
      return body ? Math.round(flat(body.location, goal) * 10) : 9999;
    };
    const rest = everyone.map((who) => who.key).filter((key) => !finished.includes(key));
    return { places: [...finished.map((key) => [key]), ...placesBy(rest, gapOf, true)] };
  },
};
