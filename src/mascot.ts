/** Reactions of the robot shown in the tab bar, and the signals the rest of the app sends it. */
export const reactions = [
  'happy', 'laughing', 'love', 'excited', 'celebrating', 'proud', 'wink', 'curious', 'thinking', 'confused',
  'surprised', 'scared', 'embarrassed', 'bored', 'sleepy', 'sad', 'crying', 'angry', 'dizzy', 'alert',
] as const;
export type Reaction = typeof reactions[number];
export type MascotMood = Reaction | 'awake' | 'sleeping' | 'hibernating';
export type MascotSignal = Reaction | 'activity';

/** Time without user activity (keyboard or mouse) before the robot falls asleep, and the yawning just before it. */
export const SLEEP_AFTER = 60_000;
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

/** Makes the robot say something in its bubble for a while (for example the result of an update check). */
export function mascotSay(text: string, duration = 5000) {
  bus.dispatchEvent(new CustomEvent<{ text: string; duration: number }>('say', { detail: { text, duration } }));
}

export function onMascotSay(listener: (text: string, duration: number) => void) {
  const handler = (event: Event) => {
    const { text, duration } = (event as CustomEvent<{ text: string; duration: number }>).detail;
    listener(text, duration);
  };
  bus.addEventListener('say', handler);
  return () => bus.removeEventListener('say', handler);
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
 * Without an active session the robot sleeps; with one it stays awake while the user works, yawns after
 * a while without keyboard or mouse and falls asleep after a minute.
 */
export function mascotMood(state: MascotState, now: number, updatePending = false, sessionActive = true): MascotMood {
  if (state.reaction && now < state.reactionUntil) return state.reaction;
  if (updatePending) return 'alert';
  if (!sessionActive) return 'sleeping';
  const idle = now - state.activeAt;
  if (idle >= SLEEP_AFTER) return 'sleeping';
  return idle >= SLEEP_AFTER - YAWN_BEFORE_SLEEP ? 'sleepy' : 'awake';
}

/** Body colours the robot moves through over time; sad, angry and sleepy moods still tint it their own way. */
export const mascotColors = [
  { body: '#2bb3a3', shade: '#1f8c80' }, { body: '#7c6cf0', shade: '#5b4dc4' }, { body: '#f08a3c', shade: '#c46a26' },
  { body: '#3d9be9', shade: '#2a78bb' }, { body: '#e2609a', shade: '#b84677' }, { body: '#5fbf4a', shade: '#459436' },
  { body: '#e8b830', shade: '#b88f1c' },
] as const;
export const COLOR_EVERY = 90_000;

/** How many clicks in a row: one reacts and shows the hint, two toggle hibernation, three jump for joy. */
export type ClickAction = 'react' | 'hibernate' | 'jump';
export function clickAction(clicks: number): ClickAction {
  return clicks >= 3 ? 'jump' : clicks === 2 ? 'hibernate' : 'react';
}
