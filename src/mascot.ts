/** Reactions of the robot shown in the tab bar, and the signals the rest of the app sends it. */
export type Reaction = 'happy' | 'sad' | 'angry' | 'surprised';
export type MascotMood = Reaction | 'awake' | 'sleeping';
export type MascotSignal = Reaction | 'activity';

/** Time without terminal activity before the robot falls asleep. */
export const SLEEP_AFTER = 45_000;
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

export function nextMascotState(state: MascotState, signal: MascotSignal, now: number): MascotState {
  if (signal === 'activity') return { ...state, activeAt: now };
  // A reaction also wakes the robot up.
  return { reaction: signal, reactionUntil: now + REACTION_TIME, activeAt: now };
}

export function mascotMood(state: MascotState, now: number): MascotMood {
  if (state.reaction && now < state.reactionUntil) return state.reaction;
  return now - state.activeAt >= SLEEP_AFTER ? 'sleeping' : 'awake';
}
