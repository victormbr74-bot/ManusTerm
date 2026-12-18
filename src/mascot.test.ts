import { describe, expect, it } from 'vitest';
import { clampToWindow, clickAction, gazeToward, mascotColors, mascotMood, mascotSignal, nextMascotState, onMascotSignal, randomSpot, REACTION_TIME, reactions,
  SLEEP_AFTER, walkDuration, YAWN_BEFORE_SLEEP, type MascotSignal } from './mascot';

describe('tab bar robot', () => {
  it('sleeps without activity, wakes on activity and shows reactions for a while', () => {
    let state = { reactionUntil: 0, activeAt: 0 };
    expect(mascotMood(state, 1000)).toBe('awake');
    expect(mascotMood(state, SLEEP_AFTER)).toBe('sleeping');
    state = nextMascotState(state, 'activity', SLEEP_AFTER + 10);
    expect(mascotMood(state, SLEEP_AFTER + 20)).toBe('awake');
    state = nextMascotState(state, 'angry', 100_000);
    expect(mascotMood(state, 100_000 + REACTION_TIME - 1)).toBe('angry');
    expect(mascotMood(state, 100_000 + REACTION_TIME)).toBe('awake');
    // Activity does not cut a reaction short.
    state = nextMascotState(nextMascotState(state, 'happy', 200_000), 'activity', 200_100);
    expect(mascotMood(state, 200_200)).toBe('happy');
  });

  it('has twenty reactions, yawns before sleeping and stays on alert while an update waits', () => {
    expect(new Set(reactions).size).toBe(20);
    const state = { reactionUntil: 0, activeAt: 0 };
    expect(mascotMood(state, SLEEP_AFTER - YAWN_BEFORE_SLEEP - 1)).toBe('awake');
    expect(mascotMood(state, SLEEP_AFTER - YAWN_BEFORE_SLEEP)).toBe('sleepy');
    expect(mascotMood(state, SLEEP_AFTER, true)).toBe('alert');
    const excited = nextMascotState(state, 'excited', 1000);
    expect(mascotMood(excited, 1500, true)).toBe('excited');
    expect(mascotMood(excited, 1000 + REACTION_TIME, true)).toBe('alert');
  });

  it('sleeps without an active session and after a minute without the user, and reads clicks', () => {
    const state = { reactionUntil: 0, activeAt: 0 };
    expect(SLEEP_AFTER).toBe(60_000);
    expect(mascotMood(state, 1000, false, false)).toBe('sleeping');
    expect(mascotMood(state, 1000, false, true)).toBe('awake');
    expect(mascotMood(state, 59_999, false, true)).toBe('sleepy');
    expect(mascotMood(state, 60_000, false, true)).toBe('sleeping');
    // A reaction shows even without a session; an update keeps it on alert.
    expect(mascotMood(nextMascotState(state, 'happy', 500), 1000, false, false)).toBe('happy');
    expect(mascotMood(state, 1000, true, false)).toBe('alert');
    expect([1, 2, 3, 5].map(clickAction)).toEqual(['react', 'hibernate', 'jump', 'jump']);
    expect(new Set(mascotColors.map(color => color.body)).size).toBe(mascotColors.length);
  });

  it('keeps falling asleep after its own idle reactions', () => {
    const state = nextMascotState({ reactionUntil: 0, activeAt: 0 }, 'happy', 30_000, false);
    expect(mascotMood(state, 30_100)).toBe('happy');
    expect(mascotMood(state, SLEEP_AFTER)).toBe('sleeping');
  });

  it('walks at a steady pace, looks toward a point and stays inside the window', () => {
    expect(walkDuration({ x: 0, y: 0 }, { x: 900, y: 0 })).toBe(9000);
    expect(walkDuration({ x: 0, y: 0 }, { x: 0, y: 0 })).toBe(250);
    expect(walkDuration({ x: 0, y: 0 }, { x: 300, y: 400 })).toBe(5556);
    expect(gazeToward({ x: 0, y: 0 }, { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
    expect(gazeToward({ x: 0, y: 0 }, { x: 600, y: 0 })).toEqual({ x: 1, y: 0 });
    expect(gazeToward({ x: 0, y: 0 }, { x: 0, y: -60 })).toEqual({ x: 0, y: -0.5 });
    expect(randomSpot(800, 600, 34, () => 0)).toEqual({ x: 16, y: 56 });
    expect(randomSpot(800, 600, 34, () => 1)).toEqual({ x: 750, y: 550 });
    expect(clampToWindow({ x: -20, y: 900 }, 800, 600, 34)).toEqual({ x: 0, y: 566 });
  });

  it('throttles activity signals but passes every reaction', () => {
    const received: MascotSignal[] = [];
    const stop = onMascotSignal(signal => received.push(signal));
    mascotSignal('activity', 10_000);
    mascotSignal('activity', 10_100);
    mascotSignal('surprised', 10_150);
    mascotSignal('activity', 10_500);
    stop();
    mascotSignal('sad', 11_000);
    expect(received).toEqual(['activity', 'surprised', 'activity']);
  });
});

describe('robot pranks', () => {
  it('only eats the pointer when it knows where the pointer is, and stays rare', async () => {
    const { pickPrank, PRANK_CHANCE } = await import('./mascot-pranks');
    expect(pickPrank(true, () => 0)).toBe('cursor');
    expect(pickPrank(false, () => 0)).toBe('smash');
    expect(new Set([0, 0.34, 0.67, 0.99].map(value => pickPrank(false, () => value)))).toEqual(new Set(['smash', 'carry', 'hide']));
    expect(PRANK_CHANCE).toBeLessThanOrEqual(0.03);
  });
});
