// Runs one game session at a time: idle -> starting -> running -> stopping -> idle. It starts the
// game container, waits until the game is ready, tells the lobby, relays the game's events, and
// removes the container when the game ends, fails or crashes. Beside it, one game can be booted
// ahead while a player looks at its screen in the lobby (prepare_game): a start for that game and
// map adopts it, so its players skip some or all of the boot.
import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  PROTOCOL_VERSION,
  type InboundMessage,
  type MatchStats,
  type OutboundEvent,
  type PromptRequest,
  type PromptSubmit,
  type PromptUsed,
  type StartGame,
  type StatusSnapshot,
} from "@minecade/minigame-core/protocol";
import type { Config } from "./config.ts";
import { LABELS, MANAGED_BY, type DockerAdapter, type GameSpec, type ServerHandle } from "./docker.ts";
import type { ServerLink } from "./links/server-link.ts";
import { describeError, log } from "./log.ts";
import { resolveGameMap, type Registry, type RegistryGame, type RegistryMap, type Resolved } from "./registry.ts";
import { Timeline } from "./timeline.ts";
import type { WarmPool } from "./warm-pool.ts";

const SERVER_STARTED = /^\[[^\]]*\] Server started\./;
const SCRIPT_LINE = /^\[[^\]]*\] \[Scripting\] /;
/** BDS logs each player's Xbox account id as they connect, which keeps stats across gamertag changes. */
const PLAYER_CONNECTED = /\] Player connected: (.+), xuid: (\d+)/;
const START_ATTEMPTS = 4;
/** A game's last console lines, kept in case its server stops on its own (keepCrashLog). */
const CRASH_TAIL_LINES = 200;
/** How many of them go to the orchestrator's log; all of them go to the crash file. */
const CRASH_LOG_LINES = 30;
const EMPTY_CHECK_MS = 10_000;
/** How long a game gets to send its players home after return_all. */
const RETURN_ALL_WAIT_MS = 10_000;
/** Leftover games may still be backing off from the orchestrator being down (up to 10 s). */
const LEFTOVER_WAIT_MS = 15_000;
/** A game booted ahead that nobody starts goes after this long (the terminal's own idle limit is 2 minutes). */
export const PREPARED_MS = 3 * 60_000;

export interface SessionDeps {
  config: Config;
  registry: Registry;
  docker: DockerAdapter;
  warmPool: WarmPool;
  /** Opens the transport link to a game server, keyed by its session id. */
  openLink(serverId: string, handle: ServerHandle): ServerLink;
  /** Sends a message to the lobby. Dropped if no lobby is connected. */
  toLobby(message: InboundMessage): void;
  /** The public address players are sent to, resolved from PUBLIC_HOST. */
  publicIp(): Promise<string>;
  /**
   * The published maps' index (target to map id to version), read at each start, or undefined when
   * the maps aren't there. Without this, every registry map counts as published (tests).
   */
  publishedMaps?(): Record<string, Record<string, number>> | undefined;
  /** The host folder holding the published maps' worlds, mounted at config.mapsDir in every game. */
  mapsSource?: string;
  /** A stats part from the running game. `xuids` maps lowercase gamertags to Xbox account ids. */
  onMatchStats?(part: MatchStats, context: { game: RegistryGame; xuids: ReadonlyMap<string, string> }): void;
  /** A prompt bank message from the running game (Build Swap's prompts): returns the replies to send it. */
  onPrompts?(event: PromptSubmit | PromptRequest | PromptUsed, context: { game: RegistryGame }): InboundMessage[];
  newSessionId?: () => string;
  random?: () => number;
}

export type StartRequest = Omit<StartGame, "t">;
export type StartResult = { ok: true; sessionId: string } | { ok: false; reason: string };

interface Session {
  id: string;
  requestId: string;
  game: RegistryGame;
  map: RegistryMap;
  /** "prepared": booted ahead, waiting for a start (never in status). */
  state: "prepared" | "starting" | "running" | "stopping";
  publicIp: string;
  players: string[];
  /** Lowercase gamertag to xuid, from the game's console. */
  xuids: Map<string, string>;
  handle?: ServerHandle;
  link?: ServerLink;
  packReady: boolean;
  logReady: boolean;
  lastPlayersAt: number;
  timers: NodeJS.Timeout[];
  cleanup: (() => void)[];
  /** The start's timings, logged once everyone expected is in (or when the session ends). */
  timeline: Timeline;
  /** The players the lobby is sending, lowercase. */
  expected: string[];
  /** Everyone who has been on the game server, lowercase. */
  arrived: Set<string>;
  timingsLogged: boolean;
  /** Booted ahead: its game waits for configure, with the start's settings and players. */
  awaitStart: boolean;
  settings: Record<string, string>;
  startPlayers: string[];
  configureSent: boolean;
  configured: boolean;
  /** A game booted ahead: resolves once its container has started (undefined if it couldn't). */
  launched?: Promise<ServerHandle | undefined>;
  /** The game's last CRASH_TAIL_LINES console lines, oldest first. */
  consoleTail: string[];
}

export class SessionManager {
  private readonly deps: SessionDeps;
  private session: Session | undefined;
  /** A game booted ahead, until a start adopts it or it goes. */
  private prepared: Session | undefined;
  private idleWaiters: (() => void)[] = [];
  /** True while leftover games from an earlier run are being removed: they still hold the game port. */
  private cleaningUp = false;

  constructor(deps: SessionDeps) {
    this.deps = deps;
  }

  status(): StatusSnapshot {
    const session = this.session;
    // A game booted ahead is never the session, so it never shows here.
    if (!session || session.state === "prepared") return { state: "idle", players: [] };
    return { state: session.state, sessionId: session.id, game: session.game.id, map: session.map.id, players: [...session.players] };
  }

  pushStatus(): void {
    this.deps.toLobby({ t: "status", ...this.status() });
  }

  onLobbyEvent(event: OutboundEvent): void {
    if (event.t === "start_game") void this.start(event);
    else if (event.t === "prepare_game") void this.prepare(String(event.game), String(event.map));
    else if (event.t === "cancel_prepare") void (this.prepared && this.dropPrepared(this.prepared, "the player left the game screen"));
    else if (event.t === "status_request" || event.t === "server_ready") this.pushStatus();
    else if (event.t === "team_picks") this.forwardTeamPicks(event.sessionId, event.picks);
    else if (event.t === "players_sent") this.forwardPlayers(event.sessionId, event.players);
    else log.warn(`lobby sent an unexpected "${event.t}"`);
  }

  /**
   * Passes the players the lobby is sending on to their game, which waits for them instead of the
   * list from the start (players may have joined or left the lobby since).
   */
  private forwardPlayers(sessionId: string, players: unknown): void {
    const session = this.session;
    if (!session || session.id !== sessionId || !session.link) {
      log.warn(`players for session ${sessionId} dropped: that game server isn't up`);
      return;
    }
    const clean = cleanPlayers(players);
    session.link.send({ t: "expected_players", players: clean });
    session.timeline.mark("players sent");
    session.expected = clean.map((name) => name.toLowerCase());
    log.info(`session ${session.id}: the lobby sent [${clean.join(", ")}]`);
    this.noteArrivals(session, session.players);
  }

  /** Passes the lobby's team picks on to the game server they're for, once it's up. */
  private forwardTeamPicks(sessionId: string, picks: unknown): void {
    const session = this.session;
    if (!session || session.id !== sessionId || !session.link) {
      log.warn(`team picks for session ${sessionId} dropped: that game server isn't up`);
      return;
    }
    const clean = cleanPicks(picks);
    session.link.send({ t: "team_picks", picks: clean });
    log.info(`session ${session.id}: team picks ${JSON.stringify(clean)}`);
  }

  /** The game and map asked for, among the maps that are in the published maps. */
  private resolve(gameId: string, mapId: string): Resolved {
    const index = this.deps.publishedMaps ? this.deps.publishedMaps() : undefined;
    if (this.deps.publishedMaps && !index) return { ok: false, reason: `the published maps aren't at ${this.deps.config.mapsDir}; restart the network` };
    // A borrowed map (Siege's, in Gunfight) is published under its own game.
    const published = index ? (map: RegistryMap) => index[map.owner ?? gameId]?.[map.id] !== undefined : undefined;
    return resolveGameMap(this.deps.registry, gameId, mapId, this.deps.random, published);
  }

  private newSession(game: RegistryGame, map: RegistryMap, requestId: string, state: "prepared" | "starting"): Session {
    return {
      id: this.deps.newSessionId?.() ?? randomBytes(6).toString("hex"),
      requestId,
      game,
      map,
      state,
      publicIp: "",
      players: [],
      xuids: new Map(),
      packReady: false,
      logReady: false,
      lastPlayersAt: Date.now(),
      timers: [],
      cleanup: [],
      timeline: new Timeline(),
      expected: [],
      arrived: new Set(),
      timingsLogged: false,
      awaitStart: state === "prepared",
      settings: {},
      startPlayers: [],
      configureSent: false,
      configured: false,
      consoleTail: [],
    };
  }

  async start(request: StartRequest): Promise<StartResult> {
    if (this.cleaningUp) return this.reject(request.requestId, "the network is still starting up; try again in a few seconds");
    if (this.session) return this.reject(request.requestId, `busy: ${this.session.game.name} is ${this.session.state}`);
    const resolved = this.resolve(request.game, request.map);
    if (!resolved.ok) return this.reject(request.requestId, resolved.reason);
    const prepared = this.prepared;
    if (prepared && prepared.game.id === resolved.game.id && prepared.map.id === resolved.map.id) return this.adopt(prepared, request);
    if (prepared) {
      // Booted ahead for another map: it goes first, so the game port is free.
      await this.dropPrepared(prepared, "the start was for another game or map");
      // Another start may have come meanwhile.
      const other = this.session as Session | undefined;
      if (other) return this.reject(request.requestId, `busy: ${other.game.name} is ${other.state}`);
    }

    const session = this.newSession(resolved.game, resolved.map, request.requestId, "starting");
    const timeline = session.timeline;
    session.expected = request.players.map((name) => name.toLowerCase());
    session.settings = cleanSettings(request.settings);
    session.startPlayers = request.players;
    this.session = session;
    log.info(`session ${session.id}: starting ${session.game.id} on ${session.map.id} for [${request.players.join(", ")}]`);
    this.deps.toLobby({ t: "game_starting", requestId: session.requestId, sessionId: session.id, game: session.game.id, map: session.map.id });
    this.pushStatus();
    session.timers.push(
      setTimeout(() => void this.finish(session, "the game server did not become ready in time"), this.deps.config.readyTimeoutMs),
    );

    try {
      session.publicIp = await this.deps.publicIp();
      timeline.mark("public ip");
      const handle = await this.launch(this.gameSpec(session), timeline);
      timeline.mark("started");
      if (this.session !== session || session.state === "stopping") {
        // The session ended (aborted or timed out) while the container was starting.
        await handle.remove();
        return { ok: false, reason: "the session ended while starting" };
      }
      session.handle = handle;
      this.watch(session, handle);
      return { ok: true, sessionId: session.id };
    } catch (error) {
      const reason = `could not start the game server: ${describeError(error)}`;
      await this.finish(session, reason);
      return { ok: false, reason };
    }
  }

  /**
   * Boots a game ahead on a map while a player looks at its screen in the lobby: its container
   * starts with AWAIT_START, so its game waits for configure. A start for the same game and map
   * adopts it (adopt); another map replaces it, and a cancel, or PREPARED_MS unused, removes it.
   * Nothing is booted ahead while a game is on.
   */
  async prepare(gameId: string, mapId: string): Promise<void> {
    if (this.cleaningUp || this.session) return;
    const resolved = this.resolve(gameId, mapId);
    if (!resolved.ok) {
      log.warn(`prepare_game ignored: ${resolved.reason}`);
      return;
    }
    const current = this.prepared;
    if (current && current.game.id === resolved.game.id && current.map.id === resolved.map.id) return;
    if (current) await this.dropPrepared(current, "another map was picked");
    if (this.session || this.prepared) return;
    const session = this.newSession(resolved.game, resolved.map, "", "prepared");
    this.prepared = session;
    session.timeline.mark("booted ahead");
    session.timers.push(setTimeout(() => void this.dropPrepared(session, "nobody started it"), PREPARED_MS));
    log.info(`session ${session.id}: booting ${session.game.id} on ${session.map.id} ahead`);
    session.launched = this.launchAhead(session);
    await session.launched;
  }

  private async launchAhead(session: Session): Promise<ServerHandle | undefined> {
    try {
      session.publicIp = await this.deps.publicIp();
      session.timeline.mark("public ip");
      const handle = await this.launch(this.gameSpec(session), session.timeline);
      session.timeline.mark("started");
      if (!this.isLive(session)) {
        await handle.discard();
        return undefined;
      }
      session.handle = handle;
      this.watch(session, handle);
      return handle;
    } catch (error) {
      const reason = `could not start the game server: ${describeError(error)}`;
      if (this.prepared === session) {
        log.warn(`session ${session.id}: ${reason}`);
        this.prepared = undefined;
        for (const timer of session.timers) clearTimeout(timer);
      } else if (this.session === session) await this.finish(session, reason);
      return undefined;
    }
  }

  /**
   * The start for the game booted ahead: it becomes the session, as if it had just been started,
   * and gets its configure as soon as its pack is up (it may still be booting).
   */
  private adopt(session: Session, request: StartRequest): StartResult {
    this.prepared = undefined;
    for (const timer of session.timers) clearTimeout(timer);
    session.timers = [];
    session.state = "starting";
    session.requestId = request.requestId;
    session.settings = cleanSettings(request.settings);
    session.startPlayers = request.players;
    session.expected = request.players.map((name) => name.toLowerCase());
    session.timeline.startAt(Date.now());
    this.session = session;
    log.info(`session ${session.id}: starting ${session.game.id} on ${session.map.id} for [${request.players.join(", ")}], booted ahead`);
    this.deps.toLobby({ t: "game_starting", requestId: session.requestId, sessionId: session.id, game: session.game.id, map: session.map.id });
    this.pushStatus();
    session.timers.push(
      setTimeout(() => void this.finish(session, "the game server did not become ready in time"), this.deps.config.readyTimeoutMs),
    );
    this.sendConfigure(session);
    return { ok: true, sessionId: session.id };
  }

  /** Removes the game booted ahead, at once (nobody is on it). */
  private async dropPrepared(session: Session, reason: string): Promise<void> {
    if (this.prepared !== session) return;
    this.prepared = undefined;
    session.state = "stopping";
    for (const timer of session.timers) clearTimeout(timer);
    for (const off of session.cleanup) off();
    log.info(`session ${session.id}: removing the game booted ahead (${reason})`);
    session.link?.close();
    const handle = session.handle ?? (await session.launched);
    try {
      await handle?.discard();
    } catch (error) {
      log.error(`session ${session.id}: could not remove the container: ${describeError(error)}`);
    }
    handle?.console.close();
  }

  /** A game booted ahead gets the start's settings and players, once it's started and its pack is up. */
  private sendConfigure(session: Session): void {
    if (session.state !== "starting" || !session.awaitStart || session.configureSent || !session.packReady || !session.link) return;
    session.configureSent = true;
    session.link.send({ t: "configure", settings: session.settings, players: session.startPlayers });
    session.timeline.mark("configure sent");
  }

  /** The session, or the game booted ahead, and not on its way out. */
  private isLive(session: Session): boolean {
    return (this.session === session || this.prepared === session) && session.state !== "stopping";
  }

  /** Ends the current session. Returns false if there is none. */
  end(reason: string): boolean {
    if (!this.session) return false;
    void this.finish(this.session, reason);
    return true;
  }

  /** Startup: sends leftover games from an earlier run home, then removes them. */
  async cleanupLeftovers(): Promise<void> {
    this.cleaningUp = true;
    try {
      await this.removeLeftovers();
    } finally {
      this.cleaningUp = false;
    }
  }

  private async removeLeftovers(): Promise<void> {
    const leftovers = await this.deps.docker.listGames();
    if (leftovers.length === 0) return;
    log.info(`found ${leftovers.length} leftover game container(s); sending players back to the lobby`);
    const links: ServerLink[] = [];
    for (const container of leftovers.filter((candidate) => candidate.running)) {
      try {
        const handle = await this.deps.docker.attach(container.id);
        const link = this.deps.openLink(container.labels[LABELS.session] ?? container.name, handle);
        link.send({ t: "return_all", reason: "The network restarted." });
        links.push(link);
      } catch (error) {
        log.warn(`could not reach leftover ${container.name}: ${describeError(error)}`);
      }
    }
    if (links.length > 0) await delay(LEFTOVER_WAIT_MS);
    for (const link of links) link.close();
    for (const container of leftovers) {
      await this.deps.docker.removeContainer(container.id).catch((error: unknown) => {
        log.error(`could not remove leftover ${container.name}: ${describeError(error)}`);
      });
    }
  }

  /** SIGTERM: sends the players of a running game home, then removes the container. */
  async shutdown(): Promise<void> {
    if (this.prepared) await this.dropPrepared(this.prepared, "the orchestrator is shutting down");
    const session = this.session;
    if (!session) return;
    if (session.link && session.state !== "stopping") {
      session.link.send({ t: "return_all", reason: "The network is shutting down." });
      await Promise.race([delay(RETURN_ALL_WAIT_MS), this.whenIdle()]);
    }
    if (this.session === session) await this.finish(session, "the orchestrator is shutting down");
    await this.whenIdle();
  }

  private whenIdle(): Promise<void> {
    if (!this.session) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  private reject(requestId: string, reason: string): StartResult {
    log.info(`start rejected: ${reason}`);
    this.deps.toLobby({ t: "start_rejected", requestId, reason, status: this.status() });
    return { ok: false, reason };
  }

  private gameSpec(session: Session): GameSpec {
    const config = this.deps.config;
    return {
      name: `minecade-game-${session.id}`,
      image: config.serverImage,
      network: config.network,
      port: config.gamePort,
      env: {
        GAME: session.game.id,
        MAP: session.map.id,
        // The game whose published worlds hold the map: its own, or the owner of a borrowed one.
        MAP_GAME: session.map.owner ?? session.game.id,
        SERVER_ID: session.id,
        // Every game runs on the game port under one saved identity, so players trust it once.
        IDENTITY: "game",
        SESSION_ID: session.id,
        SERVER_PORT: String(config.gamePort),
        LOBBY_PORT: String(config.lobbyPort),
        TRANSPORT: config.transport,
        ORCH_URL: config.orchestratorUrl,
        LAN_HOST: config.lanHost,
        PUBLIC_HOST: session.publicIp || config.publicHost,
        PUBLIC_NAME: config.publicName,
        LAN_PLAYERS: config.lanPlayers,
        ALLOW_LIST: config.allowList,
        DEV_MIN_PLAYERS: config.devMinPlayers,
        EXPECTED_PLAYERS: session.startPlayers.join(","),
        GAME_SETTINGS: JSON.stringify(session.settings),
        // Booted ahead: the settings and players come in configure.
        AWAIT_START: session.awaitStart ? "1" : "",
        MAX_PLAYERS: String(session.game.maxPlayers + 2),
        SERVER_NAME: `Minecade ${session.game.name}`,
      },
      labels: {
        [LABELS.role]: "game",
        [LABELS.session]: session.id,
        [LABELS.game]: session.game.id,
        [LABELS.managedBy]: MANAGED_BY,
      },
      volumes: config.keysVolume ? { [config.keysVolume]: "/keys" } : {},
      binds: this.deps.mapsSource ? { [this.deps.mapsSource]: config.mapsDir } : {},
    };
  }

  private async launch(spec: GameSpec, timeline: Timeline): Promise<ServerHandle> {
    const warm = await this.deps.warmPool.take(spec.env.GAME, spec.env.MAP);
    if (warm) return warm;
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.deps.docker.startGame(spec, () => timeline.mark("created"));
      } catch (error) {
        // Docker Desktop can hold a port for a moment after the previous container is removed.
        if (attempt >= START_ATTEMPTS || !isPortBusy(error)) throw error;
        log.warn(`port ${spec.port} still busy (attempt ${attempt}); retrying`);
        await delay(attempt * 1000);
      }
    }
  }

  private watch(session: Session, handle: ServerHandle): void {
    const link = this.deps.openLink(session.id, handle);
    session.link = link;
    session.cleanup.push(link.onEvent((event) => this.onGameEvent(session, event)));
    session.cleanup.push(
      handle.console.onLine((line) => {
        session.consoleTail.push(line);
        if (session.consoleTail.length > CRASH_TAIL_LINES) session.consoleTail.shift();
        // Game containers are deleted when the session ends, so keep their script output here.
        if (SCRIPT_LINE.test(line) && !line.includes("[NET]")) log.info(`game ${session.id}: ${line}`);
        if (session.timeline.markStep(line)) return;
        const connected = PLAYER_CONNECTED.exec(line);
        if (connected) session.xuids.set(connected[1].toLowerCase(), connected[2]);
        if (session.logReady || !SERVER_STARTED.test(line)) return;
        session.timeline.mark("server started");
        session.logReady = true;
        this.checkReady(session);
      }),
    );
    void handle.exited.then((code) => {
      if (!this.isLive(session)) return;
      void this.keepCrashLog(session, code);
      if (this.prepared === session) {
        void this.dropPrepared(session, `its server stopped (exit code ${code})`);
        return;
      }
      const reason = session.state === "running" ? "crashed" : `the game server crashed while starting (exit code ${code})`;
      void this.finish(session, reason);
    });
  }

  /**
   * A game server that stopped on its own: its last console lines go to the log, and with a data
   * folder all of them go to a file in its crashes folder. The container (and Docker's log of it)
   * is removed right after, and restarting the network starts the orchestrator's own log afresh.
   */
  private async keepCrashLog(session: Session, code: number): Promise<void> {
    const lines = session.consoleTail.slice();
    const what = `the ${session.game.id} server (map ${session.map.id}, players ${session.players.join(", ") || "none"}) stopped with exit code ${code}`;
    log.warn(`session ${session.id}: ${what}; its last ${Math.min(lines.length, CRASH_LOG_LINES)} console lines:`);
    for (const line of lines.slice(-CRASH_LOG_LINES)) log.warn(`game ${session.id}: ${line}`);
    const { dataDir } = this.deps.config;
    if (!dataDir) return;
    const folder = join(dataDir, "crashes");
    const file = join(folder, `${new Date().toISOString().replace(/[:.]/g, "-")}-${`${session.game.id}-${session.map.id}`.replace(/[^\w-]/g, "_")}.log`);
    try {
      await mkdir(folder, { recursive: true });
      await writeFile(file, [`session ${session.id}: ${what}`, ...lines, ""].join("\n"));
      log.warn(`session ${session.id}: its last ${lines.length} console lines are in ${file}`);
    } catch (error) {
      log.error(`session ${session.id}: could not keep its console lines: ${describeError(error)}`);
    }
  }

  private onGameEvent(session: Session, event: OutboundEvent): void {
    if (!this.isLive(session)) return;
    switch (event.t) {
      case "server_ready": {
        const problem =
          event.protocol !== PROTOCOL_VERSION
            ? `the game speaks protocol ${event.protocol}, the orchestrator ${PROTOCOL_VERSION}`
            : event.transport !== this.deps.config.transport
              ? `the game uses the ${event.transport} transport, the orchestrator ${this.deps.config.transport}`
              : undefined;
        if (problem) {
          if (this.prepared === session) void this.dropPrepared(session, problem);
          else void this.finish(session, problem);
          return;
        }
        session.timeline.mark("server_ready");
        session.packReady = true;
        this.sendConfigure(session);
        this.checkReady(session);
        return;
      }
      case "configured": {
        if (event.sessionId !== session.id || !session.configureSent) return;
        session.timeline.mark("configured");
        session.configured = true;
        this.checkReady(session);
        return;
      }
      case "player_count": {
        const players = Array.isArray(event.players) ? event.players.map(String) : [];
        // Someone was online until now, so the empty clock starts here.
        if (session.players.length > 0 || players.length > 0) session.lastPlayersAt = Date.now();
        session.players = players;
        this.noteArrivals(session, players);
        this.pushStatus();
        return;
      }
      case "match_stats":
        // One raw line per part, whether or not it's stored.
        console.log(`[STATS] ${JSON.stringify(event)}`);
        if (event.sessionId !== session.id) {
          log.warn(`session ${session.id} sent stats for session ${String(event.sessionId)}; ignored`);
          return;
        }
        try {
          this.deps.onMatchStats?.(event, { game: session.game, xuids: session.xuids });
        } catch (error) {
          log.error(`session ${session.id}: could not store stats: ${describeError(error)}`);
        }
        return;
      case "prompt_submit":
      case "prompt_request":
      case "prompt_used":
        try {
          for (const reply of this.deps.onPrompts?.(event, { game: session.game }) ?? []) session.link?.send(reply);
        } catch (error) {
          log.error(`session ${session.id}: could not answer "${event.t}": ${describeError(error)}`);
        }
        return;
      case "end_game":
        void this.finish(session, String(event.reason));
        return;
      default:
        log.warn(`session ${session.id} sent an unexpected "${event.t}"`);
    }
  }

  /** Ready means both the pack's server_ready and the BDS "Server started." line, and for a game booted ahead its configured. */
  private checkReady(session: Session): void {
    if (session.state !== "starting" || !session.packReady || !session.logReady || (session.awaitStart && !session.configured)) return;
    session.state = "running";
    session.lastPlayersAt = Date.now();
    for (const timer of session.timers) clearTimeout(timer);
    session.timers = [setInterval(() => this.checkEmpty(session), EMPTY_CHECK_MS)];
    session.timeline.mark("ready");
    log.info(`session ${session.id}: ready`);
    this.deps.toLobby({
      t: "game_ready",
      requestId: session.requestId,
      sessionId: session.id,
      game: session.game.id,
      map: session.map.id,
      port: this.deps.config.gamePort,
      hosts: { public: session.publicIp, lan: this.deps.config.lanHost },
    });
    this.pushStatus();
  }

  /** Marks each player's first arrival, and logs the timings once everyone expected is in. */
  private noteArrivals(session: Session, players: string[]): void {
    for (const name of players) {
      if (session.arrived.has(name.toLowerCase())) continue;
      session.arrived.add(name.toLowerCase());
      session.timeline.mark(`${name} in`);
    }
    if (session.expected.length === 0 || !session.expected.every((name) => session.arrived.has(name))) return;
    session.timeline.mark("all in");
    this.logTimings(session);
  }

  private logTimings(session: Session): void {
    if (session.timingsLogged) return;
    session.timingsLogged = true;
    log.info(`session ${session.id}: timings: ${session.timeline.summary()}`);
  }

  /** Backstop only: games end themselves when empty. This catches a game that doesn't. */
  private checkEmpty(session: Session): void {
    if (session.state !== "running") return;
    if (session.players.length > 0) {
      session.lastPlayersAt = Date.now();
      return;
    }
    if (Date.now() - session.lastPlayersAt >= this.deps.config.emptyBackstopMs) {
      void this.finish(session, "empty for too long");
    }
  }

  /** Ends a session once: removes the container and tells the lobby. */
  private async finish(session: Session, reason: string): Promise<void> {
    if (this.session !== session || session.state === "stopping") return;
    const wasRunning = session.state === "running";
    session.state = "stopping";
    for (const timer of session.timers) clearTimeout(timer);
    for (const off of session.cleanup) off();
    log.info(`session ${session.id}: ending (${reason})`);
    this.logTimings(session);
    this.pushStatus();
    session.link?.close();
    try {
      await session.handle?.remove();
    } catch (error) {
      log.error(`session ${session.id}: could not remove the container: ${describeError(error)}`);
    }
    session.handle?.console.close();
    this.session = undefined;
    this.deps.toLobby(
      wasRunning
        ? { t: "game_ended", sessionId: session.id, reason }
        : { t: "game_failed", requestId: session.requestId, sessionId: session.id, reason },
    );
    this.pushStatus();
    for (const resolve of this.idleWaiters.splice(0)) resolve();
  }
}

/** At most 8 settings of short ids and values; anything else is dropped. */
export function cleanSettings(settings: unknown): Record<string, string> {
  if (typeof settings !== "object" || settings === null || Array.isArray(settings)) return {};
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(settings).slice(0, 8)) {
    if (/^[a-z][a-zA-Z0-9_]{0,31}$/.test(key) && typeof value === "string" && value.length <= 32) clean[key] = value;
  }
  return clean;
}

/** At most 32 player names of 1 to 32 characters; anything else is dropped. */
export function cleanPlayers(players: unknown): string[] {
  if (!Array.isArray(players)) return [];
  return players.filter((name): name is string => typeof name === "string" && name.length >= 1 && name.length <= 32).slice(0, 32);
}

/** At most 32 picks of player names (1 to 32 characters) to team ids; anything else is dropped. */
export function cleanPicks(picks: unknown): Record<string, string> {
  if (typeof picks !== "object" || picks === null || Array.isArray(picks)) return {};
  const clean: Record<string, string> = {};
  for (const [name, team] of Object.entries(picks).slice(0, 32)) {
    if (name.length >= 1 && name.length <= 32 && typeof team === "string" && /^[a-z][a-zA-Z0-9_]{0,31}$/.test(team)) clean[name] = team;
  }
  return clean;
}

function isPortBusy(error: unknown): boolean {
  return /port is already allocated|ports are not available|address already in use/i.test(describeError(error));
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
