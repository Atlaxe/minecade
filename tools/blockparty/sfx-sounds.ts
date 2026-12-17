// Block Party's sound effects play through the Environment slider (category "ambient") at full base
// volume, so a cue's volume in the dialogue editor is what players hear: vanilla puts random.click
// in "ui" at 0.2 and every note.* in "record" (the Jukebox slider, which the music uses). This copies
// every vanilla sound but the music (music.*, record.*) as blockparty.sfx.<id> into the resource
// pack's sound_definitions.json; sounds.ts sfx() plays them. Vanilla's definitions come from the
// Minecraft client on this PC (BDS ships none), so run it by hand after a Minecraft update:
//   node tools/blockparty/sfx-sounds.ts
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PACKS = "C:/XboxGames/Minecraft for Windows/Content/data/resource_packs";
const OUT = new URL("../../games/blockparty/resource_pack/sounds/sound_definitions.json", import.meta.url);
const PREFIX = "blockparty.sfx.";
const MUSIC = "blockparty.record.";
/** Music discs' copies are heard at full volume this far from where they started. */
const MUSIC_DISTANCE = 1000;
/**
 * A minigame's music starts at its rules camera as the camera flies in from about 23 blocks off
 * (minigame-runner.ts EASE_IN_BACK and EASE_IN_RISE), so it fades in (the user, 2026-12-17): these
 * copies are full within NEAR_FULL blocks and silent past NEAR_SILENT.
 */
const NEAR = "blockparty.record_near.";
const NEAR_FULL = 3;
const NEAR_SILENT = 26;

interface Def { category?: string; sounds?: unknown[]; [key: string]: unknown }

/** The files in a .brarchive (8-byte magic, count, version, 256-byte entries, then the data). */
function brarchive(path: string): Map<string, Buffer> {
  const b = readFileSync(path);
  const count = b.readUInt32LE(8);
  const out = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    const e = 16 + i * 256;
    const name = b.toString("utf8", e + 1, e + 1 + b[e]);
    const off = 16 + count * 256 + b.readUInt32LE(e + 248);
    out.set(name, b.subarray(off, off + b.readUInt32LE(e + 252)));
  }
  return out;
}

const version = (name: string) => (name.match(/\d+/g) ?? []).map(Number);
const newer = (a: number[], b: number[]) => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
  return 0;
};

// The base pack first, then the versioned ones oldest to newest, each overriding the last.
const packs = readdirSync(PACKS).filter((d) => d.startsWith("vanilla") && d !== "vanilla")
  .sort((a, b) => newer(version(a), version(b)));
const vanilla: Record<string, Def> = {};
for (const pack of ["vanilla", ...packs]) {
  const path = join(PACKS, pack, "__brarchive", "sounds.brarchive");
  if (!existsSync(path)) continue;
  for (const [name, data] of brarchive(path)) {
    if (!name.endsWith("sound_definitions.json")) continue;
    const json = JSON.parse(data.toString("utf8").replace(/^\uFEFF/, "").replace(/^\s*\/\/.*$/gm, ""));
    Object.assign(vanilla, json.sound_definitions ?? json);
  }
}

const file = JSON.parse(readFileSync(OUT, "utf8"));
const defs: Record<string, Def> = Object.fromEntries(Object.entries(file.sound_definitions as Record<string, Def>).filter(([id]) => !id.startsWith(PREFIX) && !id.startsWith(MUSIC) && !id.startsWith(NEAR)));
let count = 0;
for (const [id, def] of Object.entries(vanilla)) {
  // Music discs: vanilla's stop 64 blocks from where they started, so the board camera lost the music
  // (2026-12-17). sounds.ts playMusic plays these copies instead.
  // Full base volume too: vanilla's 0.5 made the minigame music very quiet (the user, 2026-12-17).
  if (def.category === "record" && id.startsWith("record.")) {
    const sounds = (def.sounds ?? []).map((s) => (typeof s === "string" ? s : { ...(s as object), volume: 1 }));
    defs[MUSIC + id.slice("record.".length)] = { ...def, sounds, min_distance: MUSIC_DISTANCE, max_distance: MUSIC_DISTANCE * 2 };
    defs[NEAR + id.slice("record.".length)] = { ...def, sounds, min_distance: NEAR_FULL, max_distance: NEAR_SILENT };
    continue;
  }
  if (def.category === "music") continue;
  // Full base volume: the cue's own volume is the one players hear.
  const sounds = (def.sounds ?? []).map((s) => (typeof s === "string" ? s : { ...(s as object), volume: 1 }));
  defs[PREFIX + id] = { ...def, category: "ambient", sounds };
  count++;
}
file.sound_definitions = defs;
writeFileSync(OUT, JSON.stringify(file, null, 1) + "\n");
console.log(`${count} sounds as ${PREFIX}* (${packs.length + 1} vanilla packs)`);
