// Block Party's background music (sounds.ts, playMusic): one track for a phase, a shuffled queue for a
// "shuffle" cue, nothing again for the music already playing, and a stop that lets it start over.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { world } from "../../../packages/minigame-core/test/fake-mc-server.ts";
import { playMusic, stopMusic } from "../behavior_pack/scripts/sounds.ts";

const music = world as unknown as { playMusic: unknown; queueMusic: unknown; stopMusic: unknown };

describe("Block Party's music", () => {
  const play = vi.fn();
  const queue = vi.fn();
  const stop = vi.fn();
  beforeEach(() => {
    play.mockClear();
    queue.mockClear();
    stop.mockClear();
    Object.assign(music, { playMusic: play, queueMusic: queue, stopMusic: stop });
    stopMusic();
  });

  it("plays one track, looping, for a cue that doesn't shuffle", () => {
    playMusic("music.minigame");
    expect(play).toHaveBeenCalledTimes(1);
    expect(play.mock.calls[0][1]).toMatchObject({ loop: true });
    expect(queue).not.toHaveBeenCalled();
  });

  it("queues every track of a shuffle cue, in rounds", () => {
    playMusic("music.board");
    expect(play).toHaveBeenCalledTimes(1);
    expect(play.mock.calls[0][1]).toMatchObject({ loop: false });
    expect(queue.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(queue.mock.calls.length + 1).toBe(18);
  });

  it("keeps the music that's playing, and starts it over after a stop", () => {
    playMusic("music.minigame");
    playMusic("music.minigame");
    expect(play).toHaveBeenCalledTimes(1);
    stopMusic();
    playMusic("music.minigame");
    expect(play).toHaveBeenCalledTimes(2);
    expect(stop).toHaveBeenCalled();
  });

  it("does nothing for music with no cue", () => {
    playMusic("music.nothing");
    expect(play).not.toHaveBeenCalled();
  });
});
