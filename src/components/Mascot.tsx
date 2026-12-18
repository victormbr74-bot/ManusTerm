import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { clampToWindow, gazeToward, mascotMood, nextMascotState, onMascotSignal, randomSpot, SLEEP_AFTER, walkDuration,
  YAWN_BEFORE_SLEEP, type MascotMood, type MascotSignal, type MascotState, type Point, type Reaction } from '../mascot';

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
    case 'awake':
      return eyes({ look });
  }
}

/**
 * The ManusTerm robot: a small block creature next to the new-tab button. It follows terminal activity, yawns and
 * falls asleep when idle, shows twenty reactions to session events and on its own, looks around, takes walks across
 * the window and walks back home when it is dragged away. When an update is available it stays on alert with a
 * speech bubble, and clicking it opens the version window.
 */
export function Mascot({ label, moods, update, onUpdate }: {
  label: string; moods: Record<MascotMood, string>; update?: string; onUpdate: () => void;
}) {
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

  const mood: MascotMood = mode === 'dragging' ? 'scared' : mascotMood(state, now, !!update);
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
  const actions = useRef({ wander, goHome, react });
  actions.current = { wander, goHome, react };

  useEffect(() => onMascotSignal(signal => actions.current.react(signal)), []);

  // A new update gets a celebration first; the alert stays afterwards until the user opens the version window.
  useEffect(() => {
    if (!update) return;
    actions.current.react('excited');
    if (live.current.mode !== 'home') actions.current.goHome();
  }, [update]);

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
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);

  // The eyes follow the pointer and glance around on their own when it stays still; a pointer that lingers
  // close by makes the robot curious.
  useEffect(() => {
    let frame = 0;
    const follow = (event: globalThis.PointerEvent) => {
      lastPointer.current = Date.now();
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
    if (!current) return;
    if (!current.moved) {
      if (Math.hypot(event.clientX - current.x, event.clientY - current.y) < 4) return;
      current.moved = true;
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
    // A plain click only does something while there is news to tell: it opens the version window.
    if (!current.moved) { if (update) onUpdate(); return; }
    // Put down somewhere else, it complains (or is dizzy after a long ride) and walks back to its place.
    react(Date.now() - current.started > DIZZY_AFTER ? 'dizzy' : 'angry');
    setMode('away');
    later(1500, goHome);
  }

  const walking = mode === 'walking' || mode === 'returning';
  const screenGaze = walking ? { x: facing, y: 0.1 } : gaze;
  const look = { x: screenGaze.x * 1.5 * facing, y: screenGaze.y * 1.3 };
  const floating = mode !== 'home';
  const description = `${label}: ${moods[mood]}`;
  return <span ref={home} className="mascot-home">
    <div ref={robot} role={update ? 'button' : 'img'} tabIndex={update ? 0 : undefined} aria-label={description} title={description}
      className={`mascot mascot-${mood}${floating ? ' is-floating' : ''}${walking ? ' is-walking' : ''}${mode === 'dragging' ? ' is-dragging' : ''}`}
      style={floating ? { left: pos.x, top: pos.y, transitionDuration: `${duration}ms` } : undefined}
      onKeyDown={event => { if (update && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); onUpdate(); } }}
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
      {update && mode === 'home' && <span className="mascot-bubble" aria-hidden="true">{update}</span>}
    </div>
  </span>;
}
