import { describe, expect, it } from 'vitest';
import { mascotMood, mascotSignal, nextMascotState, onMascotSignal, REACTION_TIME, SLEEP_AFTER, type MascotSignal } from './mascot';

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
