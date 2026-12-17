// Block Party's minigame arenas (docs/plans/block-party.md, "Minigame arena maps"; every minigame
// written out in docs/plans/block-party-minigames.md), as the game's config lists them
// (GameConfig.arenas, core's arena-map.ts): each minigame's arena map is its own entry in the map
// editor's list ("Hot Floor (Block Party)", blockparty-hotfloor) with its own checklist and Game
// settings. Every arena map has the Arena box, at most the arena slot's 40 x 60 across (either way
// around: the game turns it to fit the slot) and 48 tall (Leg Breaker's 96); Publish cuts it out as a
// structure, which the game places in the slot, fresh each time. Every minigame of the plan has its
// entry, built or not (minigames/index.ts lists the built ones), so the user can make its maps ahead
// of its code. Plain data, read by game.config.ts (the editors, the build), by the minigames (the
// markup names below) and by the test arenas (test-arenas.ts).
import { ARENA_SLOT_FOOTPRINT, STRUCTURE_REGION, type ArenaConfig, type MapEntryRequirement, type MapRequirementsConfig, type MapSettingConfig } from "@minecade/minigame-core/config";

/** Snowball Sniper's lane types (regions targets.<type>): which mobs slide across each. */
export const SNOWBALL_LANES = { bigCube: "bigcube", blaze: "blaze", smallCube: "smallcube", any: "any" } as const;

/** Quiz Floor's pads, in answer order: each its type (regions answers.<id>), its name, and how a question shows it. */
export const QUIZ_PADS = [
  { id: "red", name: "Red X", text: "§cRed X" },
  { id: "blue", name: "Blue +", text: "§9Blue +" },
  { id: "yellow", name: "Yellow circle", text: "§eYellow O" },
  { id: "green", name: "Green square", text: "§aGreen []" },
] as const;

/** The markup the minigames read, by name. */
export const MARKUP = {
  /** Hot Floor: where its tiles go (the box's lowest layer). Co-op Painters, Slither: the floor that gets painted. Anvil Rain, TNT Run, Spleef Duo: the floor. */
  floor: "floor",
  /** Hunter: where the runners are home. */
  goal: "goal",
  /** Hunter, Labyrinth: the hunter's spawn, and the runners'. */
  hunter: "hunter",
  runners: "runners",
  /** Every minigame: the minigame podium, where the players stand for its results, 1st to 4th (minigame-podium.ts), and the camera on it. */
  podium: "podium",
  podiumCamera: "podiumCamera",
  /** Mob Freeze: the Warden's spot. */
  mob: "mob",
  /** Mob Freeze, Minecart Dodge, Montecarlo, Paired Parkour, Carry Race, Trap Master: the finish. */
  finish: "finish",
  /** Enderman Roulette. */
  enderman: "enderman",
  /** Button Mash. */
  buttons: "buttons",
  /** Lift Off: where each player goes to lift off. */
  liftoffs: "liftoffs",
  /** Egg Drop: where the eggs fall. */
  drop: "drop",
  /** Hole in the Wall: the platform, and the wall where it starts. */
  platform: "platform",
  wallStart: "wallStart",
  /** Minecart Dodge's lanes. */
  tracks: "tracks",
  waterLanes: "waterLanes",
  /** Minecart Dodge: where each cart lane's carts appear and where they disappear (the nth start to the nth end, which is its way), and the same for log lanes. */
  cartStarts: "cartStarts",
  cartEnds: "cartEnds",
  logStarts: "logStarts",
  logEnds: "logEnds",
  /** Rising Lava: the box the liquid fills. */
  rise: "rise",
  /** Leg Breaker: the finish at the bottom, and where the random layers go. */
  bottom: "bottom",
  layers: "layers",
  /** Montecarlo. */
  hallways: "hallways",
  hallwayStarts: "hallwayStarts",
  doors: "doors",
  passages: "passages",
  /** Climb the Ladder. */
  top: "top",
  /** Snowball Sniper's target lanes. */
  targets: "targets",
  /** Chicken Chase, Count the Mobs. */
  pen: "pen",
  /** Mining Race. */
  mines: "mines",
  /** Hook the Mob: the pits, the pool, and the towers players stand on (each keeps to the one they start on). */
  pits: "pits",
  pool: "pool",
  towers: "towers",
  /** Country-Side Cooking: the customer, the animals by kind and the mouse holes (its blocks, crops and water are found in the map, not marked). */
  villager: "villager",
  cows: "cows",
  pigs: "pigs",
  chickens: "chickens",
  rabbits: "rabbits",
  sheep: "sheep",
  mice: "mice",
  /** Quiz Floor's answer pads. */
  answers: "answers",
  /** Count the Mobs. */
  penCamera: "penCamera",
  gates: "gates",
  /** King of the Hill. */
  hill: "hill",
  /** Mini Survival Games (typed Middle and Outer). */
  chests: "chests",
  /** Tug of War. */
  rope: "rope",
  tugCamera: "tugCamera",
  /** Capture the Wool (per team). */
  wool: "wool",
  base: "base",
  /** Paired Parkour. */
  checkpoints: "checkpoints",
  /** Cannon Duel (per team). */
  cannon: "cannon",
  ammo: "ammo",
  target: "target",
  /**
   * Trap Master: the master's spot; each kind of trap's marks (the TNT's drop spots, the tightrope's
   * dripstone pit); and each kind's buttons, 2 x 2 floor blocks each (the nth button of a kind works
   * the nth trap of that kind).
   */
  master: "master",
  waterLogTraps: "waterLogTraps",
  lavaTraps: "lavaTraps",
  slimeTraps: "slimeTraps",
  tntDrops: "tntDrops",
  cobwebTraps: "cobwebTraps",
  tightropeTraps: "tightropeTraps",
  dripstone: "dripstone",
  parkourTraps: "parkourTraps",
  waterLogButtons: "waterLogButtons",
  lavaButtons: "lavaButtons",
  slimeButtons: "slimeButtons",
  tntButtons: "tntButtons",
  cobwebButtons: "cobwebButtons",
  tightropeButtons: "tightropeButtons",
  parkourButtons: "parkourButtons",
  /** Defend the Core. */
  core: "core",
  raider: "raider",
  defenders: "defenders",
  /** Barnyard Bluff. */
  farmer: "farmer",
  hiders: "hiders",
  herd: "herd",
  /** Labyrinth: the area its maze is built in. */
  maze: "maze",
  /** Boss Fight. */
  boss: "boss",
  trio: "trio",
  /** Bomb Disposal. */
  bomber: "bomber",
  squad: "squad",
  bombSites: "bombSites",
  /** Every minigame: what the controls screen shows, first to last (one: it fades in on it; more: the camera pans through them). */
  controlsCameras: "controlsCameras",
} as const;

/** Every minigame's Game setting: whether the camera flies down into the arena for the controls screen (off for an enclosed map: it fades in on its camera). */
export const FLY_IN = "flyIn";

/**
 * A minigame map's own podium, the older way (the user, 2026-11-18), and a checkmark each map can
 * clear (Requirements in the Panel's map viewer): 4 spots, 1st place to 4th, built inside the map's
 * Arena box, their shot in front of them. With the row cleared the map marks none and its results
 * play on the shared Podium structure (PODIUM_ARENA, below), whose camera is that map's.
 */
const OWN_PODIUM = { [MARKUP.podium]: { label: "Podium on this map (clear: the Podium structure)", count: 4, marker: "player" } } as const;
const OWN_PODIUM_ADJUSTABLE = { [`points.${MARKUP.podium}`]: { off: true } };
/** The controls screen's cameras (the user, 2026-12-17): at least one on every minigame map, each a post with its facing. */
// Optional (count 0) so every map made before them still plays: with none the Start view shows the controls.
const CONTROLS_CAMERAS = { [MARKUP.controlsCameras]: { label: "Controls screen cameras (first to last)", count: 0 } };

/** The podium map's arena id (blockparty-podium), and the boxes that mark each place's podium, 1st to 4th. */
export const PODIUM_ID = "podium";
export const PODIUM_PLACES = ["place1", "place2", "place3", "place4"] as const;

/**
 * The minigame podium (the user, 2026-12-15): one structure for every minigame, a map of its own
 * under the minigames (blockparty-podium), placed away from the arena and the board where the results play. It marks 4 spots, 1st
 * place to 4th as built, each placed standing where a player stands with their facing taken; one
 * box round each place's podium (the same size across, each holding its own spot); and the Podium
 * camera (Take my facing), always required there. After a minigame the podium under each player is the one for their place
 * (minigame-podium.ts, podiumArrangement): two tied for 1st both stand on a 1st place podium.
 */
export const PODIUM_ARENA: ArenaConfig = {
  id: PODIUM_ID,
  name: "Podium",
  maxPlayers: 4,
  box: { footprint: ARENA_SLOT_FOOTPRINT },
  map: {
    spawns: false,
    // Nobody watches from it: the checklist asks for no spectator or queue spawn.
    spectatorSpawn: false,
    points: {
      [MARKUP.podium]: { label: "Podium spots", count: 4, marker: "player" },
      [MARKUP.podiumCamera]: { label: "Podium camera" },
    },
    regions: Object.fromEntries(PODIUM_PLACES.map((name, place) => [name, { label: `${["1st", "2nd", "3rd", "4th"][place]} place podium`, inside: STRUCTURE_REGION }])),
  },
};

/** The 2v2 sides, as team spawns and per-team marks are keyed (Co-op Painters' first). */
export const PAINTER_TEAMS = [
  { id: "red", name: "Red", color: "§c" },
  { id: "blue", name: "Blue", color: "§9" },
];
const TWO_TEAMS = { count: 2, pick: false, defs: PAINTER_TEAMS };

const inside = { inside: STRUCTURE_REGION };
/** 4 plain spawns inside the Arena box (a duel uses the first 2). */
const FOUR = { min: 4, ...inside };

const SECONDS = "seconds";
const TENTHS = "tenths of a second";
const BLOCKS = "blocks";
const PERCENT = "%";
const SPEED = "blocks a second";
const OF_VANILLA = "tenths of vanilla's";

/** A Game setting (the map editor's Game settings tool and the Panel's Map settings). */
function setting(label: string, value: number, min: number, max: number, unit?: string): MapSettingConfig {
  return { label, default: value, min, max, ...(unit ? { unit } : {}) };
}
const playTime = (value: number, min: number, max: number, label = "Time limit") => setting(label, value, min, max, SECONDS);
const knockback = (value = 20, min = 10, max = 40, label = "Knockback") => setting(label, value, min, max, OF_VANILLA);

/** A point a player stands at, facing where they look. */
const player = (label: string, count?: number): MapEntryRequirement => ({ label, marker: "player", ...(count !== undefined ? { count } : {}) });
const post = (label: string, count?: number): MapEntryRequirement => ({ label, ...(count !== undefined ? { count } : {}) });
const region = (label: string, count?: number): MapEntryRequirement => ({ label, ...inside, ...(count !== undefined ? { count } : {}) });

/** The checklist every arena has around a minigame's own: the spectator spawn, and the podium on the map (a checkmark). */
function entry(id: string, name: string, map: MapRequirementsConfig, options: { teams?: boolean } = {}): ArenaConfig {
  const points = (map.points ?? {}) as Record<string, MapEntryRequirement>;
  return {
    id,
    name,
    maxPlayers: 4,
    ...(options.teams ? { teams: TWO_TEAMS } : {}),
    box: { footprint: ARENA_SLOT_FOOTPRINT },
    map: {
      ...map,
      spectatorSpawn: true,
      points: { ...points, ...OWN_PODIUM, ...CONTROLS_CAMERAS },
      settings: { ...map.settings, [FLY_IN]: setting("Camera flies in (0: fades in, for enclosed maps)", 1, 0, 1) },
      adjustable: { ...map.adjustable, ...OWN_PODIUM_ADJUSTABLE },
      retired: [`points.${MARKUP.podiumCamera}`, ...(map.retired ?? [])],
    },
  };
}

export const ARENAS: ArenaConfig[] = [
  // ---- Built -------------------------------------------------------------------------------
  // 4 spawns on the floor (a duel uses the first 2), where the players who fall watch from, and the floor's tiles.
  entry("hotfloor", "Hot Floor", {
    spawns: FOUR,
    regions: { [MARKUP.floor]: region("Floor (tiles)") },
    settings: {
      firstCount: setting("First countdown", 40, 15, 100, TENTHS),
      lastCount: setting("Shortest countdown", 15, 5, 50, TENTHS),
      countStep: setting("Shorter each round by", 3, 0, 20, TENTHS),
      rounds: setting("Most rounds", 12, 3, 30),
      colorCount: setting("Colors", 6, 2, 6),
    },
  }),
  entry(
    "painters",
    "Co-op Painters",
    { spawns: false, teamSpawns: { perTeam: 2 }, regions: { [MARKUP.floor]: region("Floor") }, settings: { playTime: playTime(30, 15, 120, "Time") } },
    { teams: true },
  ),
  // The hunter's spawn, 3 runners' (1v2 uses the first 2), and the runners' goal.
  entry("hunter", "Hunter", {
    spawns: false,
    points: { [MARKUP.hunter]: player("Hunter spawn"), [MARKUP.runners]: player("Runner spawns", 3) },
    regions: { [MARKUP.goal]: region("Goal") },
    settings: { playTime: playTime(45, 20, 120, "Time"), headStart: setting("Hunter waits", 2, 0, 10, SECONDS) },
  }),

  // ---- Quick reflexes ----------------------------------------------------------------------
  entry("mobfreeze", "Mob Freeze", {
    spawns: FOUR,
    points: { [MARKUP.mob]: post("Warden") },
    regions: { [MARKUP.finish]: region("Finish") },
    settings: {
      playTime: playTime(30, 15, 90),
      awayMin: setting("Looks away for at least", 10, 5, 100, TENTHS),
      awayMax: setting("Looks away for at most", 40, 5, 100, TENTHS),
      watch: setting("Watches for", 25, 10, 60, TENTHS),
      warning: setting("Warning before it turns", 15, 0, 30, TENTHS),
      grace: setting("Reaction time", 5, 0, 10, TENTHS),
    },
  }),
  entry("simon", "Simon Says", {
    spawns: FOUR,
    settings: {
      hearts: setting("Lives", 3, 1, 5),
      firstWindow: setting("First answer time", 30, 10, 60, TENTHS),
      lastWindow: setting("Shortest answer time", 12, 5, 30, TENTHS),
      commands: setting("Most commands", 20, 5, 40),
      dontShare: setting("Commands without Simon says", 35, 0, 70, PERCENT),
    },
  }),
  entry("enderman", "Enderman Roulette", {
    spawns: FOUR,
    points: { [MARKUP.enderman]: post("Enderman") },
    settings: {
      rounds: setting("Rounds", 5, 1, 5),
      snapMin: setting("Snaps after at least", 30, 10, 300, TENTHS),
      snapMax: setting("Snaps after at most", 120, 10, 300, TENTHS),
      cone: setting("Looking at it within", 15, 5, 45, "degrees"),
    },
  }),
  entry("buttonmash", "Lift Off", {
    spawns: FOUR,
    points: { [MARKUP.buttons]: post("Target blocks (one for each spawn)", 4), [MARKUP.liftoffs]: player("Lift-off spots (one for each spawn)", 4) },
    settings: { playTime: playTime(10, 5, 30, "Time") },
  }),
  entry("anvilrain", "Anvil Rain", {
    spawns: FOUR,
    regions: { [MARKUP.floor]: region("Floor") },
    settings: {
      startRate: setting("Anvils a second at first", 2, 1, 10),
      endRate: setting("Anvils a second at the end", 8, 1, 20),
      ringEvery: setting("A ring closes every", 4, 1, 20, SECONDS),
      warning: setting("Shadow before it lands", 10, 3, 30, TENTHS),
      playTime: playTime(60, 20, 120),
    },
  }),
  // The TNT floors are found by block (every TNT block in the arena), never marked (the user, 2026-12-16).
  entry("tntrun", "TNT Run", {
    spawns: FOUR,
    killY: true,
    settings: { delay: setting("Vanishes after", 4, 1, 20, TENTHS), playTime: playTime(90, 30, 180) },
  }),
  entry("eggdrop", "Egg Drop", {
    spawns: FOUR,
    regions: { [MARKUP.drop]: region("Drop") },
    settings: {
      playTime: playTime(30, 15, 90, "Time"),
      eggRate: setting("Eggs a second", 2, 1, 8),
      eggSpeed: setting("Fall speed", 3, 1, 10, SPEED),
      rareShare: setting("Brown and blue eggs", 15, 0, 50, PERCENT),
    },
  }),
  entry("hottnt", "Hot TNT", {
    spawns: FOUR,
    settings: {
      fuseMin: setting("Shortest fuse", 15, 5, 90, SECONDS),
      fuseMax: setting("Longest fuse", 30, 5, 90, SECONDS),
      noPassBack: setting("No passing back for", 0, 0, 50, TENTHS),
      holderSpeed: setting("Holder's speed", 1, 0, 3),
      killRadius: setting("Out within", 2, 0, 4, BLOCKS),
      blastRadius: setting("Hurt within", 5, 2, 10, BLOCKS),
      blastHearts: setting("Most hearts lost", 6, 1, 10, "hearts"),
    },
  }),
  entry("holeinwall", "Hole in the Wall", {
    spawns: FOUR,
    killY: true,
    regions: { [MARKUP.platform]: region("Platform"), [MARKUP.wallStart]: region("Wall start") },
    settings: {
      walls: setting("Walls", 10, 3, 30),
      firstSpeed: setting("First wall speed", 4, 1, 8, SPEED),
      lastSpeed: setting("Last wall speed", 12, 1, 20, SPEED),
      holes: setting("Holes", 3, 1, 6),
    },
  }),

  // ---- Races and courses -------------------------------------------------------------------
  entry("minecarts", "Minecart Dodge", {
    spawns: FOUR,
    regions: { [MARKUP.finish]: region("Finish"), [MARKUP.tracks]: region("Track lanes", 5), [MARKUP.waterLanes]: region("Water lanes", 3) },
    points: {
      [MARKUP.cartStarts]: post("Cart starts", 5),
      [MARKUP.cartEnds]: post("Cart ends", 5),
      [MARKUP.logStarts]: post("Log starts (in the water's top block)", 3),
      [MARKUP.logEnds]: post("Log ends (in the water's top block)", 3),
    },
    settings: {
      playTime: playTime(60, 30, 120),
      cartDelay: setting("First cart after", 0, 0, 100, TENTHS),
      cartStagger: setting("Each cart lane later by", 4, 0, 50, TENTHS),
      logDelay: setting("First log after", 0, 0, 100, TENTHS),
      logStagger: setting("Each log lane later by", 10, 0, 50, TENTHS),
      cartSpeed: setting("Cart speed", 5, 2, 15, SPEED),
      cartGap: setting("A cart every", 30, 10, 100, TENTHS),
      tntShare: setting("TNT carts", 5, 0, 30, PERCENT),
      tntRadius: setting("TNT blast", 3, 1, 6, BLOCKS),
      logSpeed: setting("Log speed", 2, 1, 8, SPEED),
      logMin: setting("Shortest log", 2, 1, 10, BLOCKS),
      logMax: setting("Longest log", 5, 1, 10, BLOCKS),
      respawn: setting("Back after", 10, 0, 40, TENTHS),
    },
    adjustable: {
      [`regions.${MARKUP.tracks}`]: { off: true, min: 3, max: 10 },
      [`regions.${MARKUP.waterLanes}`]: { off: true, min: 1, max: 8 },
      [`points.${MARKUP.cartStarts}`]: { off: true, min: 3, max: 10 },
      [`points.${MARKUP.cartEnds}`]: { off: true, min: 3, max: 10 },
      [`points.${MARKUP.logStarts}`]: { off: true, min: 1, max: 8 },
      [`points.${MARKUP.logEnds}`]: { off: true, min: 1, max: 8 },
    },
  }),
  entry("risinglava", "Rising Lava", {
    spawns: FOUR,
    regions: { [MARKUP.rise]: region("Rise") },
    settings: {
      water: setting("Water instead of lava", 0, 0, 1),
      startDelay: setting("First rise after", 5, 0, 30, SECONDS),
      riseEvery: setting("A layer every, at first", 20, 5, 100, TENTHS),
      riseEnd: setting("A layer every, at the end", 8, 3, 100, TENTHS),
    },
  }),
  entry(
    "legbreaker",
    "Leg Breaker",
    {
      spawns: FOUR,
      regions: { [MARKUP.bottom]: region("Bottom"), [MARKUP.layers]: region("Layers") },
      settings: {
        playTime: playTime(60, 30, 120),
        layerCount: setting("Layers", 8, 3, 15),
        holes: setting("Holes", 25, 10, 60, PERCENT),
        slime: setting("Slime", 15, 0, 100),
        cobweb: setting("Cobweb", 10, 0, 100),
        hay: setting("Hay", 20, 0, 100),
        concrete: setting("Concrete", 40, 0, 100),
        magma: setting("Magma", 15, 0, 100),
        respawn: setting("Back to the top after", 2, 0, 10, SECONDS),
      },
      adjustable: { [`regions.${MARKUP.layers}`]: { off: true } },
    },
  ),
  // One corridor for each player side by side, each its own Hallways box (the user, 2026-12-17: no longer tiled).
  entry("montecarlo", "Montecarlo", {
    spawns: { min: 1, ...inside },
    points: { [MARKUP.hallwayStarts]: player("Hallway starts", 4) },
    regions: { [MARKUP.hallways]: region("Hallways", 4), [MARKUP.doors]: region("Doors", 12), [MARKUP.passages]: region("Door passages (wall to clear behind a right door)", 4), [MARKUP.finish]: region("Finish") },
    settings: {
      playTime: playTime(60, 30, 120),
      backAfter: setting("Back after a wrong door", 10, 0, 40, TENTHS),
    },
    adjustable: {
      [`regions.${MARKUP.hallways}`]: { min: 3, max: 8 },
      [`points.${MARKUP.hallwayStarts}`]: { min: 3, max: 8 },
      [`regions.${MARKUP.doors}`]: { min: 6, max: 48 },
      [`regions.${MARKUP.passages}`]: { min: 3, max: 8 },
    },
  }),
  entry("ladder", "Climb the Ladder", {
    spawns: FOUR,
    regions: { [MARKUP.top]: region("Top") },
    settings: { playTime: playTime(45, 20, 120), knockback: knockback() },
  }),

  // ---- Points and collecting ---------------------------------------------------------------
  entry("scramble", "Item Scramble", {
    spawns: FOUR,
    settings: {
      rounds: setting("Rounds", 3, 1, 6),
      roundTime: setting("Round time", 30, 10, 60, SECONDS),
      ring: setting("Chests this far out", 1, 1, 4, BLOCKS),
    },
  }),
  // Each lane's type says which mobs slide across it (the user, 2026-12-16); untyped lanes (older maps) go big near, small far.
  entry("snowball", "Snowball Sniper", {
    spawns: FOUR,
    regions: {
      [MARKUP.targets]: {
        label: "Target lanes",
        ...inside,
        types: [
          { id: SNOWBALL_LANES.bigCube, name: "Big magma cubes", count: 0 },
          { id: SNOWBALL_LANES.blaze, name: "Blazes", count: 0 },
          { id: SNOWBALL_LANES.smallCube, name: "Small magma cubes", count: 0 },
          { id: SNOWBALL_LANES.any, name: "Any mob", count: 0 },
        ],
      },
    },
    settings: { playTime: playTime(40, 20, 90, "Time"), targetSpeed: setting("Target speed", 4, 1, 15, SPEED) },
    // Maps made when the lane count could be set still have it; the lanes' types say it now.
    retired: [`regions.${MARKUP.targets}`],
  }),
  entry("chickens", "Chicken Chase", {
    spawns: FOUR,
    regions: { [MARKUP.pen]: region("Pen") },
    settings: { playTime: playTime(30, 15, 90, "Time"), chickens: setting("Chickens at once", 8, 2, 20) },
  }),
  entry("mining", "Mining Race", {
    spawns: FOUR,
    regions: { [MARKUP.mines]: region("Mines", 4) },
    settings: { playTime: playTime(30, 15, 90, "Time"), oreShare: setting("Ores", 15, 5, 50, PERCENT) },
    adjustable: { [`regions.${MARKUP.mines}`]: { min: 1, max: 4 } },
  }),
  entry("slither", "Slither", {
    spawns: FOUR,
    regions: { [MARKUP.floor]: region("Floor") },
    settings: { playTime: playTime(45, 20, 120, "Time"), startPatch: setting("Starting patch", 2, 1, 4, BLOCKS) },
  }),
  entry("hookmob", "Hook the Mob", {
    spawns: FOUR,
    // Towers are optional (count 0) so the map made before them still plays: one box per player's tower.
    regions: { [MARKUP.pits]: region("Pits", 4), [MARKUP.pool]: region("Pool"), [MARKUP.towers]: region("Towers (players can't leave theirs)", 0) },
    settings: {
      playTime: playTime(45, 20, 120, "Time"),
      mobs: setting("Mobs at once", 10, 4, 30),
      creeperShare: setting("Creepers", 15, 0, 50, PERCENT),
      reach: setting("Reels in from up to", 12, 6, 30, BLOCKS),
    },
  }),
  // One big shared farm and kitchen (the user, 2026-12-15). Its blocks (hives, crates, cabinets, the
  // barrel, crafting tables, the kitchen's) are found by block id at the start, never marked (the user,
  // 2026-12-16), and so are its crops and its ponds' water (the user, 2026-12-16).
  entry("cook", "Country-Side Cooking", {
    spawns: FOUR,
    points: {
      [MARKUP.villager]: post("Villager"),
      [MARKUP.cows]: post("Cow spawns", 1),
      [MARKUP.pigs]: post("Pig spawns", 1),
      [MARKUP.chickens]: post("Chicken spawns", 1),
      [MARKUP.rabbits]: post("Rabbit spawns", 1),
      [MARKUP.sheep]: post("Sheep spawns", 1),
      [MARKUP.mice]: post("Mouse holes (silverfish spawns)", 2),
    },
    settings: {
      requestTime: setting("Time", 180, 30, 600, SECONDS),
      cookTime: setting("The pot cooks for", 5, 1, 20, SECONDS),
      regrow: setting("Crops grow back in", 6, 1, 30, SECONDS),
      burnTime: setting("Skillet food burns after", 8, 2, 30, SECONDS),
      mice: setting("Mice at most (only for dropped food)", 3, 0, 10),
    },
    adjustable: {
      ...Object.fromEntries(
        [MARKUP.cows, MARKUP.pigs, MARKUP.chickens, MARKUP.rabbits, MARKUP.sheep].map((key) => [`points.${key}`, { off: true, min: 1, max: 8 }]),
      ),
      [`points.${MARKUP.mice}`]: { off: true, min: 1, max: 8 },
    },
  }),

  // ---- Brains ------------------------------------------------------------------------------
  // Each pad's color is its type (the user, 2026-12-16), so the game's colors match the map's.
  entry("quiz", "Quiz Floor", {
    spawns: FOUR,
    regions: { [MARKUP.answers]: { label: "Answer pad", ...inside, types: QUIZ_PADS.map(({ id, name }) => ({ id, name })) } },
    settings: { answerTime: setting("First answer time", 8, 4, 30, SECONDS), questions: setting("Questions", 5, 3, 5) },
  }),
  // Everyone watches through the Pen camera (its facing taken from the marker) the whole game: no spawns.
  entry("countmobs", "Count the Mobs", {
    spawns: false,
    points: { [MARKUP.penCamera]: post("Pen camera"), [MARKUP.gates]: post("Gates", 2) },
    regions: { [MARKUP.pen]: region("Pen") },
    settings: {
      roundTime: setting("Time", 30, 10, 90, SECONDS),
      mostSheep: setting("Most sheep in the pen", 30, 4, 45),
      fov: setting("Camera field of view", 70, 30, 110, "degrees"),
    },
  }),

  // ---- Fights and knock-offs ---------------------------------------------------------------
  entry("kitbrawl", "Kit Brawl", {
    spawns: FOUR,
    killY: true,
    settings: { playTime: playTime(30, 10, 90, "Time") },
    adjustable: { killY: { off: true } },
  }),
  entry("hill", "King of the Hill", {
    spawns: FOUR,
    killY: true,
    regions: { [MARKUP.hill]: region("Hill") },
    settings: { playTime: playTime(40, 20, 120, "Time"), knockback: knockback(), respawn: setting("Back after a fall", 2, 0, 10, SECONDS) },
    adjustable: { killY: { off: true } },
  }),
  entry("sumoduel", "Sumo Duel", {
    spawns: FOUR,
    killY: true,
    settings: { playTime: playTime(45, 20, 120), knockback: knockback() },
  }),
  entry("cactus", "Cactus Slap", {
    spawns: FOUR,
    killY: true,
    settings: { playTime: playTime(60, 20, 120), knockback: knockback(30, 10, 80) },
    adjustable: { killY: { off: true } },
  }),
  entry("towers", "Towers of Fortune", {
    spawns: FOUR,
    killY: true,
    settings: { playTime: playTime(120, 60, 300), itemEvery: setting("An item every", 5, 2, 20, SECONDS) },
  }),
  entry("survival", "Mini Survival Games", {
    spawns: FOUR,
    settings: {
      playTime: playTime(120, 60, 300),
      grace: setting("No fighting for", 10, 0, 30, SECONDS),
      borderStart: setting("Border closes after", 60, 0, 240, SECONDS),
      borderEnd: setting("Border ends at", 8, 4, 30, BLOCKS),
    },
  }),

  // ---- 2v2 ---------------------------------------------------------------------------------
  entry(
    "tugofwar",
    "Tug of War",
    {
      spawns: false,
      teamSpawns: { perTeam: 2 },
      points: { [MARKUP.tugCamera]: post("Tug camera") },
      regions: { [MARKUP.rope]: region("Rope") },
      settings: {
        playTime: playTime(30, 15, 90, "Time"),
        pullToWin: setting("Pull to win", 5, 2, 15, BLOCKS),
        tugPull: setting("A tug pulls", 10, 2, 50, "hundredths of a block"),
        together: setting("Together within", 2, 1, 5, TENTHS),
        togetherBoost: setting("Together pulls", 150, 100, 300, PERCENT),
      },
      adjustable: { [`points.${MARKUP.tugCamera}`]: { off: true } },
    },
    { teams: true },
  ),
  entry(
    "wool",
    "Capture the Wool",
    {
      spawns: false,
      teamSpawns: { perTeam: 2 },
      points: { [MARKUP.wool]: { label: "Wool", perTeam: true } },
      regions: { [MARKUP.base]: { label: "Base", perTeam: true, ...inside } },
      // Back after a tag in 3, 5, then 7 seconds (the user, 2026-12-16): no setting.
      settings: {
        playTime: playTime(60, 30, 120, "Time"),
        captures: setting("Captures to win", 1, 1, 3),
      },
    },
    { teams: true },
  ),
  // The snow floors are found by block (every snow block in the arena), never marked.
  entry("spleef", "Spleef Duo", {
    spawns: FOUR,
    killY: true,
    settings: { playTime: playTime(60, 30, 120, "Time"), knockback: knockback(15, 5, 40, "Snowball knockback") },
  }),
  // Both teams' courses side by side in one map (the user, 2026-12-17: not tiled), each with its
  // spawn (team 1's, then team 2's) and its Finish. Players may land only on the course's blocks (ice,
  // blue ice, ladders, slime, pale moss, white wool); landing on anything else is a fall back to the start. No checkpoints.
  entry("parkour", "Paired Parkour", {
    spawns: { min: 2, ...inside },
    killY: true,
    regions: { [MARKUP.finish]: region("Finish (the igloo), one per course", 2) },
    settings: { playTime: playTime(90, 30, 180, "Time") },
    // Maps made when checkpoints could be turned off still say so.
    retired: [`regions.${MARKUP.checkpoints}`],
  }),
  // One maze for both teams: team 1's walker spawn, then its rider's, then team 2's walker and rider.
  entry("carryrace", "Carry Race", {
    spawns: FOUR,
    regions: { [MARKUP.finish]: region("Finish") },
    settings: { playTime: playTime(60, 30, 120, "Time") },
  }),
  entry(
    "cannons",
    "Cannon Duel",
    {
      spawns: false,
      teamSpawns: { perTeam: 2 },
      points: { [MARKUP.cannon]: { label: "Cannon", perTeam: true }, [MARKUP.ammo]: { label: "Ammo", perTeam: true } },
      regions: { [MARKUP.target]: { label: "Target", perTeam: true, ...inside } },
      // A team wins when the other's two have fallen in the water (the user, 2026-12-16): no hits to win.
      settings: {
        playTime: playTime(60, 30, 120, "Time"),
        // Between shots of one cannon (the user, 2026-12-17: 2.5 s); a new key so an old saved "reload" in seconds isn't read as tenths.
        cooldown: setting("Cooldown", 25, 0, 100, TENTHS),
      },
    },
    { teams: true },
  ),

  // ---- 1v3 ---------------------------------------------------------------------------------
  // The gauntlet's 9 traps of 7 kinds, each kind's buttons in the master's booth, and the Kill Y
  // under the course (a runner below it loses a life).
  entry("trapmaster", "Trap Master", {
    spawns: false,
    killY: true,
    points: {
      [MARKUP.master]: player("Master spawn"),
      [MARKUP.runners]: player("Runner spawns", 3),
      [MARKUP.tntDrops]: post("TNT drop spots", 6),
    },
    regions: {
      [MARKUP.waterLogTraps]: region("Water log traps (the logs)", 2),
      [MARKUP.lavaTraps]: region("Lava traps (the obsidian)", 2),
      [MARKUP.slimeTraps]: region("Slime trap (the way through the barrier)"),
      [MARKUP.cobwebTraps]: region("Cobweb trap"),
      [MARKUP.tightropeTraps]: region("Tightrope trap (fences and gates)"),
      [MARKUP.dripstone]: region("Tightrope dripstone"),
      [MARKUP.parkourTraps]: region("Parkour trap (the jump blocks)"),
      [MARKUP.waterLogButtons]: region("Water log buttons", 2),
      [MARKUP.lavaButtons]: region("Lava buttons", 2),
      [MARKUP.slimeButtons]: region("Slime button"),
      [MARKUP.tntButtons]: region("TNT button"),
      [MARKUP.cobwebButtons]: region("Cobweb button"),
      [MARKUP.tightropeButtons]: region("Tightrope button"),
      [MARKUP.parkourButtons]: region("Parkour button"),
      [MARKUP.finish]: region("Finish"),
    },
    settings: {
      playTime: playTime(90, 30, 180, "Time"),
      lives: setting("Runner lives", 3, 1, 5),
      open: setting("Trap lasts", 30, 5, 100, TENTHS),
      cooldown: setting("Button cooldown", 6, 1, 20, SECONDS),
      tntRadius: setting("TNT blast", 3, 1, 6, BLOCKS),
      tntCount: setting("TNT dropped", 3, 1, 6),
      cobwebTime: setting("Cobwebs last", 5, 1, 15, SECONDS),
    },
    adjustable: {
      ...Object.fromEntries(
        [MARKUP.waterLogTraps, MARKUP.lavaTraps, MARKUP.slimeTraps, MARKUP.cobwebTraps, MARKUP.tightropeTraps, MARKUP.dripstone, MARKUP.parkourTraps, MARKUP.waterLogButtons, MARKUP.lavaButtons, MARKUP.slimeButtons, MARKUP.tntButtons, MARKUP.cobwebButtons, MARKUP.tightropeButtons, MARKUP.parkourButtons].map((key) => [`regions.${key}`, { off: true, min: 1, max: 3 }]),
      ),
      [`points.${MARKUP.tntDrops}`]: { off: true, min: 1, max: 12 },
    },
  }),
  entry("core", "Defend the Core", {
    spawns: false,
    points: { [MARKUP.core]: post("Core"), [MARKUP.raider]: player("Raider spawn"), [MARKUP.defenders]: player("Defender spawns", 3) },
    settings: {
      playTime: playTime(60, 30, 120, "Time"),
      coreHits: setting("Hits to break the core", 20, 5, 60),
      raiderHearts: setting("Raider's hearts", 20, 10, 60, "hearts"),
      respawn: setting("Defenders back after", 3, 0, 10, SECONDS),
      raiderScale: setting("Raider's size", 150, 100, 200, PERCENT),
      defenderScale: setting("Defenders' size", 75, 50, 100, PERCENT),
    },
  }),
  entry("barnyard", "Barnyard Bluff", {
    spawns: false,
    points: { [MARKUP.farmer]: player("Farmer spawn"), [MARKUP.hiders]: player("Hider spawns", 3) },
    regions: { [MARKUP.herd]: region("Herd") },
    settings: {
      hideTime: setting("Time to blend in", 10, 5, 30, SECONDS),
      playTime: playTime(60, 30, 120, "Time to find them"),
      animals: setting("Animals", 20, 8, 40),
      guesses: setting("Guesses", 4, 3, 10),
    },
  }),
  // The game builds the maze (56 x 36 blocks, either way around) inside the Maze area; its start, exit,
  // hunter spot and portal rooms are worked out from the maze, so nothing else is marked.
  entry("labyrinth", "Labyrinth", {
    spawns: false,
    regions: { [MARKUP.maze]: region("Maze area (at least 56 x 36, standing level at its bottom)") },
    settings: {
      playTime: playTime(60, 30, 120, "Time"),
      // The hunter moves from Go (the user, 2026-12-17: held still a couple of seconds); a map can still give the runners a start.
      headStart: setting("Hunter waits", 0, 0, 10, SECONDS),
      cameraHeight: setting("Hunter's camera height", 18, 4, 40, BLOCKS),
      wallHeight: setting("Wall height", 3, 2, 6, BLOCKS),
      shortcuts: setting("Shortcuts (walls knocked out)", 12, 0, 40, PERCENT),
    },
  }),
  entry("bossfight", "Boss Fight", {
    spawns: false,
    killY: true,
    points: { [MARKUP.boss]: player("Boss spawn"), [MARKUP.trio]: player("Trio spawns", 3) },
    settings: {
      playTime: playTime(90, 45, 180, "Time"),
      bossHealth: setting("Wither's health", 100, 20, 500),
      trioLives: setting("Trio's lives", 2, 1, 5),
      loseBlue: setting("No blue skulls below", 75, 0, 100, PERCENT),
      loseBlack: setting("No black skulls below", 25, 0, 100, PERCENT),
      // Grounded below half (the user, 2026-12-17).
      loseFlight: setting("Grounded below", 50, 0, 100, PERCENT),
    },
    adjustable: { killY: { off: true } },
  }),
  entry("bomb", "Bomb Disposal", {
    spawns: false,
    points: { [MARKUP.bomber]: player("Bomber spawn"), [MARKUP.squad]: player("Squad spawns", 3), [MARKUP.bombSites]: post("Bomb sites", 4) },
    settings: {
      plantTime: setting("Time to plant", 15, 5, 30, SECONDS),
      fuse: setting("Time", 90, 30, 180, SECONDS),
      bombs: setting("Most bombs down at once", 3, 2, 4),
      makeEvery: setting("Bomb cooldown", 12, 3, 30, SECONDS),
      defuseGoal: setting("Bombs to defuse", 6, 3, 12),
      defuseTime: setting("Defusing takes", 4, 1, 10, SECONDS),
      respawn: setting("Back after going down", 3, 0, 10, SECONDS),
      bomberHearts: setting("Bomber's hearts", 20, 10, 60, "hearts"),
    },
  }),
];

/** The arenas played as a copy for each player ("player") or each side ("side"), side by side (docs/plans/block-party-minigames.md, piece 9). */
export const TILED: Readonly<Record<string, "player" | "side">> = {};
