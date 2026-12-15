// /lobby (minecade:lobby) on every game server: the first time asks the player to type it again,
// the second time within CONFIRM_TICKS sends them back to the lobby.
import { CommandPermissionLevel, CustomCommandStatus, system, type Player } from "@minecraft/server";
import { normalizePlayer } from "../player.ts";
import { say } from "../text.ts";
import type { ServerContext } from "../context.ts";
import { homePort } from "../vars.ts";

const CONFIRM_TICKS = 20 * 15;

export function registerLobbyCommand(server: () => ServerContext | undefined): void {
  const asked = new Map<string, number>();
  system.beforeEvents.startup.subscribe(({ customCommandRegistry }) => {
    customCommandRegistry.registerCommand(
      { name: "minecade:lobby", description: "Leave this game and go back to the lobby", permissionLevel: CommandPermissionLevel.Any, cheatsRequired: false },
      (origin) => {
        const player = origin.sourceEntity;
        if (player?.typeId !== "minecraft:player") return { status: CustomCommandStatus.Failure, message: "Only a player can do that." };
        // Commands run where the world can't be changed: act next tick.
        system.run(() => {
          const who = player as Player;
          const ctx = server();
          if (!who.isValid || !ctx) return;
          const before = asked.get(who.name);
          if (before !== undefined && system.currentTick - before <= CONFIRM_TICKS) {
            asked.delete(who.name);
            normalizePlayer(who);
            ctx.transfer.transfer(who, homePort(ctx.vars, who.name));
          } else {
            asked.set(who.name, system.currentTick);
            who.sendMessage(say.warn("Leave this game? Type /lobby again within 15 seconds to confirm."));
          }
        });
        return { status: CustomCommandStatus.Success };
      },
    );
  });
}
