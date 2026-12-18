import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { clampToWindow, clickAction, COLOR_EVERY, gazeToward, mascotColors, mascotMood, mascotSignal, nextMascotState,
  onMascotSay, onMascotSignal, randomSpot, SLEEP_AFTER, walkDuration, YAWN_BEFORE_SLEEP, type MascotMood, type MascotSignal, type MascotState,
  type Point, type Reaction } from '../mascot';
import { storedPreference, storePreference } from '../preference-storage';
import { eatCursor, Loot, pickPrank, pickVictim, PRANK_CHANCE, QUIET_BEFORE_PRANK } from '../mascot-pranks';

const HIBERNATION_PREFERENCE = 'manusterm.mascotHibernating';
/** Clicks closer than this count as one double or triple click. */
const CLICK_WINDOW = 320;
const HINT_TIME = 3200;

const SIZE = 34;
/** Eye centres on the 40×40 drawing; the body block spans x 8–32 and y 10–26. */
const EYES = [15.5, 24.5];
const EYE_TOP = 14;
/** Chance, checked every 5 s while the robot is awake at its slot, of a walk or of an idle reaction. */
const WALK_CHANCE = 0.07;
const WHIM_CHANCE = 0.06;
const whims: Reaction[] = ['happy', 'love', 'laughing', 'wink', 'proud', 'curious', 'thinking', 'bored', 'excited',
  'celebrating', 'confused', 'embarrassed'];
/** A drag longer than this leaves the robot dizzy instead of annoyed. */
const DIZZY_AFTER = 1500;

type Mode = 'home' | 'leaving' | 'walking' | 'away' | 'dragging' | 'returning';

function pick<T>(items: T[]) { return items[Math.floor(Math.random() * items.length)]; }
function between(min: number, max: number) { return min + Math.random() * (max - min); }

const line = (d: string, key?: string | number) => <path key={key} className="mascot-stroke" d={d} />;
const both = (draw: (x: number, side: number) => ReactNode) => EYES.map((x, side) => <g key={x}>{draw(x, side)}</g>);
const heart = (x: number, y: number, scale = 1) =>
  `M${x} ${y + 2.2 * scale} l${-2.1 * scale} ${-2.1 * scale} a${1.1 * scale} ${1.1 * scale} 0 0 1 ${2.1 * scale} ${-1.5 * scale} a${1.1 * scale} ${1.1 * scale} 0 0 1 ${2.1 * scale} ${1.5 * scale} z`;

/** Plain rectangular eyes, moved by the gaze; `height` and `top` let a mood squash or stretch them. */
function BlockEyes({ look, height = 5, top = EYE_TOP, width = 2.8, only }: {
  look: Point; height?: number; top?: number; width?: number; only?: number;
}) {
  return <g className="mascot-pupils" style={{ transform: `translate(${look.x}px, ${look.y}px)` }}>
    {EYES.map((x, side) => only !== undefined && only !== side ? null
      : <rect key={x} className="mascot-ink" x={x - width / 2} y={top} width={width} height={height} rx={0.6} />)}
  </g>;
}

export function MascotFace({ mood, look, blink }: { mood: MascotMood; look: Point; blink: boolean }) {
  const eyes = (props: Parameters<typeof BlockEyes>[0]) =>
    <g className="mascot-eyes" style={blink ? { transform: 'scaleY(0.12)' } : undefined}><BlockEyes {...props} /></g>;
  switch (mood) {
    case 'sleeping':
      return <g>{both(x => line(`M${x - 1.8} 17 h3.6`))}</g>;
    case 'sleepy':
      return <g>{eyes({ look, height: 1.8, top: 16.5 })}<ellipse className="mascot-ink mascot-yawn" cx={20} cy={22.5} rx={1.6} ry={1.9} /></g>;
    case 'happy':
      return <g>{both(x => line(`M${x - 1.8} 17.5 l1.8 -2.2 l1.8 2.2`))}{line('M17.8 21.5 q2.2 2 4.4 0')}</g>;
    case 'laughing':
      return <g>{both((x, side) => line(side ? `M${x + 1.6} 14.5 l-3 2 l3 2` : `M${x - 1.6} 14.5 l3 2 l-3 2`))}
        <path className="mascot-ink" d="M17 20.5 h6 q0 3.6 -3 3.6 q-3 0 -3 -3.6 z" /></g>;
    case 'love':
      return <g>{both(x => <path className="mascot-heart" d={heart(x, 14.4)} />)}{line('M18.3 21.8 q1.7 1.3 3.4 0')}
        <path className="mascot-heart mascot-float" d={heart(31, 6, 0.8)} /></g>;
    case 'excited':
      return <g>{eyes({ look: { x: 0, y: -0.4 }, height: 6, top: 13.4, width: 3.2 })}
        <path className="mascot-ink" d="M18 20.8 h4 q0 2.6 -2 2.6 q-2 0 -2 -2.6 z" />
        <g className="mascot-sparkles">{[[5, 7], [34, 9], [3, 22]].map(([x, y]) =>
          <path key={x} className="mascot-spark" d={`M${x} ${y - 2} v4 M${x - 2} ${y} h4`} />)}</g></g>;
    case 'celebrating':
      return <g>{both(x => line(`M${x - 1.8} 17.5 l1.8 -2.2 l1.8 2.2`))}<path className="mascot-ink" d="M17.5 20.5 h5 q0 3 -2.5 3 q-2.5 0 -2.5 -3 z" />
        <g className="mascot-confetti">{[[6, 4, 'a'], [14, 2, 'b'], [27, 3, 'c'], [34, 6, 'a']].map(([x, y, tone]) =>
          <rect key={`${x}`} className={`mascot-confetto mascot-confetto-${tone}`} x={x as number} y={y as number} width={2} height={2} />)}</g></g>;
    case 'proud':
      return <g><path className="mascot-ink" d="M12.5 14 h15 v1.2 h-1.2 v2.8 h-4.6 v-2.8 h-2.4 v2.8 h-4.6 v-2.8 h-2.2 z" />
        {line('M17.8 21.6 q2.4 1.4 4.6 -0.6')}</g>;
    case 'wink':
      return <g>{eyes({ look, only: 0 })}{line(`M${EYES[1] - 1.8} 16.8 l1.8 -1.6 l1.8 1.6`)}{line('M18 21.6 q2 1.6 4 0')}</g>;
    case 'curious':
      return <g>{eyes({ look, height: 5.8, top: 13.4 })}<rect className="mascot-ink" x={19.2} y={21.4} width={1.6} height={1.6} rx={0.8} /></g>;
    case 'thinking':
      return <g>{eyes({ look: { x: -1, y: -1 }, height: 4 })}{line('M18.5 22 h3')}
        <g className="mascot-dots">{[29, 32.5, 36].map((x, index) => <circle key={x} cx={x} cy={8 - index * 1.6} r={0.9 + index * 0.25} />)}</g></g>;
    case 'confused':
      return <g>{eyes({ look, only: 0 })}<rect className="mascot-ink" x={EYES[1] - 1} y={15.4} width={2} height={3} rx={0.5} />
        {line('M17.6 22 l1.5 -0.8 l1.5 0.8 l1.5 -0.8')}<text className="mascot-mark" x={30} y={9}>?</text></g>;
    case 'surprised':
      return <g>{eyes({ look, height: 6.6, top: 12.8, width: 3.2 })}<ellipse className="mascot-ink" cx={20} cy={22.4} rx={1.3} ry={1.6} /></g>;
    case 'scared':
      return <g>{eyes({ look: { x: 0, y: 0 }, height: 3.4, top: 15, width: 2.2 })}{line('M17 22.4 l1 -0.9 l1 0.9 l1 -0.9 l1 0.9 l1 -0.9 l1 0.9')}
        <path className="mascot-sweat" d="M30.5 11.5 q1.3 2 0 2.9 q-1.3 -0.9 0 -2.9 z" /></g>;
    case 'embarrassed':
      return <g>{eyes({ look: { x: 0, y: 1 }, height: 3.6, top: 15 })}
        {both(x => <ellipse className="mascot-blush" cx={x + (x < 20 ? -2.5 : 2.5)} cy={20.2} rx={1.8} ry={1} />)}{line('M18.6 22 q1.4 0.8 2.8 0')}</g>;
    case 'bored':
      return <g>{both(x => <><rect className="mascot-ink" x={x - 1.4} y={16} width={2.8} height={2.4} />{line(`M${x - 1.9} 15.8 h3.8`)}</>)}{line('M18.2 22 h3.6')}</g>;
    case 'sad':
      return <g>{eyes({ look: { x: 0, y: 1 }, height: 3.8, top: 15.4 })}{both((x, side) => line(side ? `M${x - 1.8} 13.2 l3.4 1` : `M${x + 1.8} 13.2 l-3.4 1`))}
        {line('M17.8 22.8 q2.2 -1.8 4.4 0')}</g>;
    case 'crying':
      return <g>{both(x => line(`M${x - 1.8} 15.5 l1.8 1.8 l1.8 -1.8`))}{line('M17.8 23 q2.2 -2 4.4 0')}
        {both(x => <rect className="mascot-tear" x={x - 0.6} y={18} width={1.2} height={6} rx={0.6} />)}</g>;
    case 'angry':
      return <g>{eyes({ look, height: 3.8, top: 15.6 })}{both((x, side) => line(side ? `M${x - 1.8} 14.4 l3.6 -1.4` : `M${x + 1.8} 14.4 l-3.6 -1.4`))}
        {line('M17.6 22.4 h4.8')}</g>;
    case 'dizzy':
      return <g>{both(x => line(`M${x - 1.6} 14.6 l3.2 3.2 M${x + 1.6} 14.6 l-3.2 3.2`))}{line('M17.6 22 q1.2 -1 2.4 0 q1.2 1 2.4 0')}
        <g className="mascot-orbit">{[0, 120, 240].map(angle => <path key={angle} className="mascot-star"
          d="M0 -1.4 l0.4 1 l1 0.4 l-1 0.4 l-0.4 1 l-0.4 -1 l-1 -0.4 l1 -0.4 z" transform={`rotate(${angle} 20 6) translate(26 6)`} />)}</g></g>;
    case 'alert':
      return <g>{eyes({ look, height: 6, top: 13.2, width: 3 })}<rect className="mascot-ink" x={18.6} y={21.2} width={2.8} height={2} rx={0.6} />
        <g className="mascot-exclaim"><rect x={33} y={1} width={2.4} height={6} rx={1} /><rect x={33} y={8.4} width={2.4} height={2.4} rx={1.2} /></g></g>;
    case 'hibernating':
      return <g>{both(x => line(`M${x - 1.8} 17 h3.6`))}{line('M18.6 22 h2.8')}</g>;
    case 'awake':
      return eyes({ look });
  }
}

/**
 * The ManusTerm robot: a small block creature next to the new-tab button. It follows terminal activity, yawns and
 * falls asleep when idle, shows twenty reactions to session events and on its own, looks around, takes walks across
 * the window and walks back home when it is dragged away. When an update is available it stays on alert with a
 * speech bubble, and clicking it opens the version window. Without an active session it sleeps; with one it sleeps
 * after a minute without keyboard or mouse. One click makes it react and tells how to turn it off, two clicks
 * put it into hibernation (still, in its place) and wake it again, three make it jump for joy. Its colour changes
 * now and then.
 */
export function Mascot({ label, moods, update, onUpdate, onCheck, active, hints }: {
  label: string; moods: Record<MascotMood, string>; update?: string; onUpdate: () => void; active: boolean;
  /** Asks for an update check; the answer comes back through `mascotSay`. */
  onCheck: () => void;
  hints: { disable: string; wake: string; checking: string };
}) {
  const [hibernating, setHibernating] = useState(() => storedPreference(HIBERNATION_PREFERENCE) === 'true');
  const [hint, setHint] = useState<string>();
  const [color, setColor] = useState(() => Math.floor(Math.random() * mascotColors.length));
  const clicks = useRef({ count: 0, timer: 0 });
  const hintTimer = useRef(0);
  const home = useRef<HTMLSpanElement>(null);
  const robot = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<MascotState>(() => ({ reactionUntil: 0, activeAt: Date.now() }));
  const [now, setNow] = useState(() => Date.now());
  const [mode, setMode] = useState<Mode>('home');
  const [pos, setPos] = useState<Point>({ x: 0, y: 0 });
  const [duration, setDuration] = useState(0);
  const [facing, setFacing] = useState(1);
  const [gaze, setGaze] = useState<Point>({ x: 0, y: 0 });
  const [blink, setBlink] = useState(false);
  const moveTimer = useRef<number | undefined>(undefined);
  const drag = useRef<{ dx: number; dy: number; x: number; y: number; moved: boolean; started: number } | undefined>(undefined);
  const lastPointer = useRef(0);
  const lastCurious = useRef(0);
  const lastKey = useRef(0);
  const pointerAt = useRef<Point>(undefined);
  const prank = useRef<{ loot?: Loot; release?: () => void; timer: number }>({ timer: 0 });

  const mood: MascotMood = hibernating ? 'hibernating' : mode === 'dragging' ? 'scared' : mascotMood(state, now, !!update, active);
  const live = useRef({ mode, pos, mood });
  live.current = { mode, pos, mood };

  function react(signal: MascotSignal, wake = true) {
    const time = Date.now();
    setState(current => nextMascotState(current, signal, time, wake));
    setNow(time);
  }
  function later(delay: number, action: () => void) {
    window.clearTimeout(moveTimer.current);
    moveTimer.current = window.setTimeout(action, delay);
  }
  function homePoint(): Point | undefined {
    const rect = home.current?.getBoundingClientRect();
    return rect && { x: rect.left, y: rect.top };
  }
  function walkTo(target: Point, walking: 'walking' | 'returning', arrived: () => void) {
    const from = live.current.pos;
    const time = walkDuration(from, target);
    if (Math.abs(target.x - from.x) > 2) setFacing(target.x < from.x ? -1 : 1);
    setDuration(time);
    setMode(walking);
    setPos(target);
    later(time + 60, arrived);
  }
  function goHome() {
    const target = homePoint();
    if (!target) { setMode('home'); return; }
    walkTo(target, 'returning', () => { setMode('home'); setFacing(1); setDuration(0); });
  }
  function wander() {
    const start = homePoint();
    if (!start) return;
    setDuration(0);
    setPos(start);
    setMode('leaving');
    // Show the robot floating over its slot first, so the walk that follows is animated.
    later(60, () => walkTo(randomSpot(window.innerWidth, window.innerHeight, SIZE), 'walking', () => {
      setMode('away');
      if (Math.random() < 0.5) react(pick(whims), false);
      later(between(3500, 8000), goHome);
    }));
  }
  function endPrank() {
    const current = prank.current;
    window.clearTimeout(current.timer);
    current.loot?.restore();
    current.release?.();
    prank.current = { timer: 0 };
  }
  function prankLater(delay: number, action: () => void) {
    window.clearTimeout(prank.current.timer);
    prank.current.timer = window.setTimeout(action, delay);
  }
  /** Leaves the slot like a walk does, then heads for `target`. */
  function setOff(target: Point, arrived: () => void) {
    const start = homePoint();
    if (!start) return;
    setDuration(0);
    setPos(start);
    setMode('leaving');
    later(60, () => walkTo(target, 'walking', arrived));
  }
  /** Where the robot stands to grab an element: just below it, or above when it sits at the bottom. */
  function beside(rect: DOMRect): Point {
    const below = rect.bottom + 2 + SIZE <= window.innerHeight;
    return clampToWindow({ x: rect.left + rect.width / 2 - SIZE / 2, y: below ? rect.bottom + 2 : rect.top - SIZE - 2 },
      window.innerWidth, window.innerHeight, SIZE);
  }
  function prankScene() {
    const kind = pickPrank(!!pointerAt.current);
    if (kind === 'cursor' && pointerAt.current) {
      const at = pointerAt.current;
      setOff(clampToWindow({ x: at.x - SIZE / 2, y: at.y - SIZE / 2 }, window.innerWidth, window.innerHeight, SIZE), () => {
        setMode('away');
        react('laughing');
        prank.current.release = eatCursor(() => {
          prank.current.release = undefined;
          react('happy');
          later(900, goHome);
        });
      });
      return;
    }
    const victim = pickVictim();
    if (!victim) return;
    setOff(beside(victim.getBoundingClientRect()), () => {
      setMode('away');
      // The window may have changed during the walk.
      if (!victim.isConnected || getComputedStyle(victim).visibility === 'hidden' || document.querySelector('dialog[open]')) {
        goHome();
        return;
      }
      const loot = new Loot(victim);
      prank.current.loot = loot;
      if (kind === 'smash') {
        react('angry');
        loot.smash();
        prankLater(2800, () => { endPrank(); react('laughing'); goHome(); });
      } else if (kind === 'hide') {
        react('wink');
        loot.pocket(live.current.pos);
        later(700, goHome);
        prankLater(4500, () => { endPrank(); react('happy'); });
      } else {
        // Carried over its head to another corner, left there for a moment, then sent back.
        react('proud');
        const overHead = (point: Point) => ({ x: point.x + SIZE / 2 - loot.size.width / 2, y: point.y - loot.size.height + 4 });
        loot.moveTo(overHead(live.current.pos), 250);
        later(300, () => {
          const target = randomSpot(window.innerWidth, window.innerHeight, SIZE);
          loot.moveTo(overHead(target), walkDuration(live.current.pos, target));
          walkTo(target, 'walking', () => {
            setMode('away');
            loot.moveTo({ x: target.x + SIZE + 4, y: target.y + SIZE - loot.size.height }, 300);
            react('laughing');
            prankLater(2600, () => {
              loot.goBack();
              prank.current = { timer: 0 };
              goHome();
            });
          });
        });
      }
    });
  }
  const actions = useRef({ wander, goHome, react, prankScene, endPrank, showHint });
  actions.current = { wander, goHome, react, prankScene, endPrank, showHint };

  useEffect(() => onMascotSignal(signal => actions.current.react(signal)), []);

  // What keeps the robot awake is the user: keyboard, clicks, scrolling and mouse movement anywhere in the window
  // (the signal is throttled). Terminal output and keep-alive traffic do not count.
  useEffect(() => {
    const busy = (event: Event) => {
      if (event.type === 'keydown') lastKey.current = Date.now();
      mascotSignal('activity');
    };
    const events = ['keydown', 'pointerdown', 'wheel', 'pointermove'] as const;
    events.forEach(name => window.addEventListener(name, busy, { passive: true, capture: true }));
    return () => events.forEach(name => window.removeEventListener(name, busy, { capture: true }));
  }, []);
  // Opening a session counts as activity, so the robot wakes up with it.
  useEffect(() => { if (active) actions.current.react('activity'); }, [active]);

  // A new colour every now and then, while awake and not hibernating.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.hidden || live.current.mood === 'hibernating' || live.current.mood === 'sleeping') return;
      setColor(current => (current + 1) % mascotColors.length);
    }, COLOR_EVERY);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => () => {
    window.clearTimeout(clicks.current.timer);
    window.clearTimeout(hintTimer.current);
    actions.current.endPrank();
  }, []);

  // A new update gets a celebration first; the alert and its bubble stay afterwards until the user opens the
  // version window, and a hop every half minute keeps reminding.
  useEffect(() => {
    if (!update) return;
    actions.current.endPrank();
    setHint(undefined);
    actions.current.react('excited');
    if (live.current.mode !== 'home') actions.current.goHome();
    const remind = window.setInterval(() => {
      if (!document.hidden && live.current.mood === 'alert') actions.current.react('excited', false);
    }, 30_000);
    return () => window.clearInterval(remind);
  }, [update]);
  // What the app asks the robot to say, such as the answer to an update check.
  useEffect(() => onMascotSay((text, duration) => actions.current.showHint(text, duration)), []);

  // Re-render exactly when the mood can change: at the end of a reaction, at the yawn and when the robot falls asleep.
  useEffect(() => {
    const changes = [state.reactionUntil, state.activeAt + SLEEP_AFTER - YAWN_BEFORE_SLEEP, state.activeAt + SLEEP_AFTER]
      .filter(time => time > now);
    if (!changes.length) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(...changes) - now + 20);
    return () => window.clearTimeout(timer);
  }, [state, now]);

  // Idle life: now and then a walk across the window or a small reaction of its own.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const { mode: current, mood: feeling } = live.current;
      // Automated test browsers get a robot that stays home, so it never covers what a test clicks.
      if (document.hidden || navigator.webdriver) return;
      if (current === 'away' && feeling === 'sleeping') { actions.current.goHome(); return; }
      if (current !== 'home' || feeling !== 'awake') return;
      const roll = Math.random();
      if (roll < WALK_CHANCE) actions.current.wander();
      else if (roll < WALK_CHANCE + WHIM_CHANCE) actions.current.react(pick(whims), false);
      // Pranks only while the user is not typing and no dialog is open.
      else if (roll < WALK_CHANCE + WHIM_CHANCE + PRANK_CHANCE && Date.now() - lastKey.current > QUIET_BEFORE_PRANK
        && !document.querySelector('dialog[open]')) actions.current.prankScene();
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);

  // The eyes follow the pointer and glance around on their own when it stays still; a pointer that lingers
  // close by makes the robot curious.
  useEffect(() => {
    let frame = 0;
    const follow = (event: globalThis.PointerEvent) => {
      lastPointer.current = Date.now();
      pointerAt.current = { x: event.clientX, y: event.clientY };
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const rect = robot.current?.getBoundingClientRect();
        if (!rect) return;
        const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        setGaze(gazeToward(center, { x: event.clientX, y: event.clientY }));
        const near = Math.hypot(event.clientX - center.x, event.clientY - center.y) < 70;
        if (near && live.current.mood === 'awake' && !drag.current && Date.now() - lastCurious.current > 30_000) {
          lastCurious.current = Date.now();
          actions.current.react('curious', false);
        }
      });
    };
    const glance = window.setInterval(() => {
      if (Date.now() - lastPointer.current < 3000) return;
      setGaze(Math.random() < 0.3 ? { x: 0, y: 0 } : { x: between(-1, 1), y: between(-0.7, 0.7) });
    }, 1800);
    window.addEventListener('pointermove', follow);
    return () => { window.removeEventListener('pointermove', follow); window.clearInterval(glance); cancelAnimationFrame(frame); };
  }, []);

  useEffect(() => {
    let timer = 0;
    const schedule = () => {
      timer = window.setTimeout(() => {
        setBlink(true);
        timer = window.setTimeout(() => { setBlink(false); schedule(); }, 140);
      }, between(2500, 6000));
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const keepInside = () => {
      if (live.current.mode !== 'home') setPos(current => clampToWindow(current, window.innerWidth, window.innerHeight, SIZE));
    };
    window.addEventListener('resize', keepInside);
    return () => { window.removeEventListener('resize', keepInside); window.clearTimeout(moveTimer.current); };
  }, []);

  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    drag.current = { dx: event.clientX - rect.left, dy: event.clientY - rect.top, x: event.clientX, y: event.clientY,
      moved: false, started: Date.now() };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    // A hibernating robot stays in its place.
    if (!current || hibernating) return;
    if (!current.moved) {
      if (Math.hypot(event.clientX - current.x, event.clientY - current.y) < 4) return;
      current.moved = true;
      endPrank();
      current.started = Date.now();
      window.clearTimeout(moveTimer.current);
      setDuration(0);
      setMode('dragging');
    }
    setPos(clampToWindow({ x: event.clientX - current.dx, y: event.clientY - current.dy }, window.innerWidth, window.innerHeight, SIZE));
  }
  function pointerUp() {
    const current = drag.current;
    drag.current = undefined;
    if (!current) return;
    if (!current.moved) { countClick(); return; }
    // Put down somewhere else, it complains (or is dizzy after a long ride) and walks back to its place.
    react(Date.now() - current.started > DIZZY_AFTER ? 'dizzy' : 'angry');
    setMode('away');
    later(1500, goHome);
  }

  function showHint(text: string, duration = HINT_TIME) {
    window.clearTimeout(hintTimer.current);
    setHint(text);
    hintTimer.current = window.setTimeout(() => setHint(undefined), duration);
  }
  /** Waits a moment after each click to tell a single click from a double or triple one. */
  function countClick() {
    const counter = clicks.current;
    counter.count++;
    window.clearTimeout(counter.timer);
    counter.timer = window.setTimeout(() => {
      const action = clickAction(counter.count);
      counter.count = 0;
      if (action === 'hibernate') {
        const next = !hibernating;
        if (next) endPrank();
        setHibernating(next);
        storePreference(HIBERNATION_PREFERENCE, next ? 'true' : null);
        setHint(undefined);
        if (next) { if (live.current.mode !== 'home') goHome(); } else react('happy');
      } else if (hibernating) {
        showHint(hints.wake);
      } else if (action === 'jump') {
        setHint(undefined);
        react('celebrating');
      } else if (update) {
        onUpdate();
      } else {
        // A single click is a question: the robot wonders, checks GitHub and answers in its bubble.
        react('confused');
        showHint(`${hints.checking} ${hints.disable}`, 30_000);
        onCheck();
      }
    }, CLICK_WINDOW);
  }

  const walking = mode === 'walking' || mode === 'returning';
  const screenGaze = walking ? { x: facing, y: 0.1 } : gaze;
  const look = { x: screenGaze.x * 1.5 * facing, y: screenGaze.y * 1.3 };
  const floating = mode !== 'home';
  const description = `${label}: ${moods[mood]}`;
  const palette = mascotColors[color];
  const style = { '--mascot-base': palette.body, '--mascot-base-shade': palette.shade,
    ...(floating ? { left: pos.x, top: pos.y, transitionDuration: `${duration}ms` } : {}) } as CSSProperties;
  const bubble = hint ?? (update && mode === 'home' ? update : undefined);
  return <span ref={home} className="mascot-home">
    <div ref={robot} role="button" tabIndex={0} aria-label={description} title={description}
      className={`mascot mascot-${mood}${floating ? ' is-floating' : ''}${walking ? ' is-walking' : ''}${mode === 'dragging' ? ' is-dragging' : ''}`}
      style={style}
      onKeyDown={event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        countClick();
      }}
      onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={() => { drag.current = undefined; }}>
      <svg viewBox="0 0 40 40" width="32" height="32" aria-hidden="true" style={facing < 0 ? { transform: 'scaleX(-1)' } : undefined}>
        <g className="mascot-body">
          <g className="mascot-legs">{[10.5, 14.5, 23, 27].map((x, index) =>
            <rect key={x} className={`mascot-block mascot-leg mascot-leg-${index % 2}`} x={x} y={25} width={2.6} height={6.5} />)}</g>
          <rect className="mascot-block mascot-arm mascot-arm-left" x={3.5} y={15.5} width={5} height={5} />
          <rect className="mascot-block mascot-arm mascot-arm-right" x={31.5} y={15.5} width={5} height={5} />
          <rect className="mascot-block" x={8} y={10} width={24} height={16} rx={1.2} />
          <MascotFace mood={mood} look={look} blink={blink && (mood === 'awake' || mood === 'alert' || mood === 'curious')} />
        </g>
        {mood === 'sleeping' && <g className="mascot-zzz"><text x="31" y="9">z</text><text x="35" y="4">z</text></g>}
      </svg>
      {bubble && <span className={hint ? 'mascot-bubble mascot-hint' : 'mascot-bubble'} role="status">{bubble}</span>}
    </div>
  </span>;
}
