// Block Party's background music (sounds.ts, playMusic): record sounds played to everyone at their
// camera, one track looping for a plain cue, a shuffled queue for a "shuffle" cue, nothing again for the
// music already playing, and a stop that lets it start over.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { system, world } from "../../../packages/minigame-core/test/fake-mc-server.ts";
import { playMusic, stopMusic } from "../behavior_pack/scripts/sounds.ts";

describe("Block Party's music", () => {
  const sound = vi.fn();
  beforeEach(() => {
    sound.mockClear();
    vi.spyOn(world, "getAllPlayers").mockReturnValue([{ id: "a", playSound: sound }] as never);
    vi.spyOn(system, "runTimeout").mockImplementation((() => 0) as never);
    stopMusic();
  });

  it("plays one record sound for a cue that doesn't shuffle", () => {
    playMusic("music.minigame");
    expect(sound).toHaveBeenCalledTimes(1);
    expect(String(sound.mock.calls[0][0])).toMatch(/^blockparty\.record\./);
  });

  it("keeps the music that's playing, and starts it over after a stop", () => {
    playMusic("music.minigame");
    playMusic("music.minigame");
    expect(sound).toHaveBeenCalledTimes(1);
    stopMusic();
    playMusic("music.minigame");
    expect(sound).toHaveBeenCalledTimes(2);
  });

  it("does nothing for music with no cue", () => {
    playMusic("music.nothing");
    expect(sound).not.toHaveBeenCalled();
  });
});
