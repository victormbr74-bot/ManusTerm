/** Reactions of the robot shown in the tab bar, and the signals the rest of the app sends it. */
export const reactions = [
  'happy', 'laughing', 'love', 'excited', 'celebrating', 'proud', 'wink', 'curious', 'thinking', 'confused',
  'surprised', 'scared', 'embarrassed', 'bored', 'sleepy', 'sad', 'crying', 'angry', 'dizzy', 'alert',
] as const;
export type Reaction = typeof reactions[number];
export type MascotMood = Reaction | 'awake' | 'sleeping';
export type MascotSignal = Reaction | 'activity';

/** Time without terminal activity before the robot falls asleep, and the yawning just before it. */
export const SLEEP_AFTER = 45_000;
export const YAWN_BEFORE_SLEEP = 6_000;
/** How long a reaction stays on screen. */
export const REACTION_TIME = 2_600;
const ACTIVITY_THROTTLE = 400;

const bus = new EventTarget();
let lastActivity = 0;

/** Sends a signal to the robot. Activity is throttled, since terminal output can arrive many times a second. */
export function mascotSignal(signal: MascotSignal, now = Date.now()) {
  if (signal === 'activity') {
    if (now - lastActivity < ACTIVITY_THROTTLE) return;
    lastActivity = now;
  }
  bus.dispatchEvent(new CustomEvent<MascotSignal>('signal', { detail: signal }));
}

export function onMascotSignal(listener: (signal: MascotSignal) => void) {
  const handler = (event: Event) => listener((event as CustomEvent<MascotSignal>).detail);
  bus.addEventListener('signal', handler);
  return () => bus.removeEventListener('signal', handler);
}

export type MascotState = { reaction?: Reaction; reactionUntil: number; activeAt: number };

/** `wake` is false for the robot's own idle whims, which must not keep it from falling asleep. */
export function nextMascotState(state: MascotState, signal: MascotSignal, now: number, wake = true): MascotState {
  if (signal === 'activity') return { ...state, activeAt: now };
  // A reaction to a session event also wakes the robot up.
  return { reaction: signal, reactionUntil: now + REACTION_TIME, activeAt: wake ? now : state.activeAt };
}

export type Point = { x: number; y: number };

/** Walking speed in pixels per second, and the bounds of one walk. */
const WALK_SPEED = 90;

export function walkDuration(from: Point, to: Point) {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  return Math.round(Math.min(9000, Math.max(250, distance / WALK_SPEED * 1000)));
}

/** Direction the pupils point to, each axis in -1..1; close targets get a smaller look. */
export function gazeToward(from: Point, to: Point): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 1) return { x: 0, y: 0 };
  const strength = Math.min(1, distance / 120);
  return { x: dx / distance * strength, y: dy / distance * strength };
}

/** A random place inside the window where the robot (size x size) stays fully visible. */
export function randomSpot(width: number, height: number, size: number, random = Math.random): Point {
  const margin = 16;
  return {
    x: Math.round(margin + random() * Math.max(0, width - size - margin * 2)),
    y: Math.round(56 + random() * Math.max(0, height - size - 56 - margin)),
  };
}

export function clampToWindow(point: Point, width: number, height: number, size: number): Point {
  return { x: Math.min(Math.max(0, point.x), Math.max(0, width - size)), y: Math.min(Math.max(0, point.y), Math.max(0, height - size)) };
}

/**
 * A timed reaction wins; otherwise a pending update keeps the robot on alert until the user looks at it.
 * Without either, the robot yawns for a few seconds and then falls asleep.
 */
export function mascotMood(state: MascotState, now: number, updatePending = false): MascotMood {
  if (state.reaction && now < state.reactionUntil) return state.reaction;
  if (updatePending) return 'alert';
  const idle = now - state.activeAt;
  if (idle >= SLEEP_AFTER) return 'sleeping';
  return idle >= SLEEP_AFTER - YAWN_BEFORE_SLEEP ? 'sleepy' : 'awake';
}
