import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { clampToWindow, gazeToward, mascotMood, nextMascotState, onMascotSignal, randomSpot, SLEEP_AFTER, walkDuration,
  type MascotMood, type MascotSignal, type MascotState, type Point, type Reaction } from '../mascot';

const SIZE = 34;
const eyeCenters = [15, 25];
/** Chance, checked every 5 s while the robot is awake at its slot, of a walk or of an idle reaction. */
const WALK_CHANCE = 0.07;
const WHIM_CHANCE = 0.05;
const whims: Reaction[] = ['happy', 'surprised', 'happy'];

type Mode = 'home' | 'leaving' | 'walking' | 'away' | 'dragging' | 'returning';

function pick<T>(items: T[]) { return items[Math.floor(Math.random() * items.length)]; }
function between(min: number, max: number) { return min + Math.random() * (max - min); }

function Eyes({ mood, look, blink }: { mood: MascotMood; look: Point; blink: boolean }) {
  if (mood === 'sleeping' || mood === 'happy') {
    // Closed eyes curve down when asleep and up when happy.
    const curve = mood === 'happy' ? '-4.5' : '2.5';
    return <g className="mascot-eye-lines">{eyeCenters.map(x =>
      <path key={x} d={`M${x - 3} ${mood === 'happy' ? 21.5 : 20.5} q3 ${curve} 6 0`} />)}</g>;
  }
  const surprised = mood === 'surprised';
  const squint = mood === 'sad' || mood === 'angry';
  const width = surprised ? 7 : 6;
  const height = surprised ? 9.5 : squint ? 6 : 8;
  const top = surprised ? 15 : squint ? 17.5 : 16;
  const pupil: CSSProperties = { transform: `translate(${look.x}px, ${look.y}px)` };
  return <g className="mascot-eyes" style={blink ? { transform: 'scaleY(0.1)' } : undefined}>{eyeCenters.map(x => <g key={x}>
    <rect className="mascot-eye" x={x - width / 2} y={top} width={width} height={height} rx={surprised ? 3 : 2.5} />
    <g className="mascot-pupil" style={pupil}>{surprised
      ? <circle cx={x} cy={top + height / 2} r={1.3} />
      : <rect x={x - 1.2} y={mood === 'sad' ? top + 2.5 : top + (height - 4) / 2} width={2.4} height={mood === 'sad' ? 3.2 : 4} rx={1.2} />}</g>
  </g>)}</g>;
}

function Face({ mood }: { mood: MascotMood }) {
  if (mood === 'sad') return <g className="mascot-lines">
    <path d="M12 16 L18 14" /><path d="M22 14 L28 16" /><path d="M17 27.5 q3 -2.5 6 0" />
    <ellipse className="mascot-tear" cx={12.5} cy={25} rx={0.9} ry={1.4} />
  </g>;
  if (mood === 'angry') return <g className="mascot-lines">
    <path d="M12 13.5 L18 16.5" /><path d="M22 16.5 L28 13.5" /><path d="M17 26.5 h6" />
  </g>;
  if (mood === 'happy') return <g className="mascot-lines"><path d="M17 25.5 q3 3 6 0" /></g>;
  if (mood === 'surprised') return <circle className="mascot-mouth" cx={20} cy={27} r={1.7} />;
  return null;
}

/**
 * The ManusTerm robot. It lives next to the new-tab button, follows terminal activity, falls asleep when idle,
 * reacts to session events, looks around on its own, takes walks across the window and walks back home
 * when it is dragged away.
 */
export function Mascot({ label, moods }: { label: string; moods: Record<MascotMood, string> }) {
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
  const drag = useRef<{ dx: number; dy: number; x: number; y: number; moved: boolean } | undefined>(undefined);
  const lastPointer = useRef(0);

  const mood: MascotMood = mode === 'dragging' ? 'surprised' : mascotMood(state, now);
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

  // Re-render exactly when the mood can change: at the end of a reaction and when the robot falls asleep.
  useEffect(() => {
    const changes = [state.reactionUntil, state.activeAt + SLEEP_AFTER].filter(time => time > now);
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

  // The eyes follow the pointer, and glance around on their own when the pointer stays still.
  useEffect(() => {
    let frame = 0;
    const follow = (event: globalThis.PointerEvent) => {
      lastPointer.current = Date.now();
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const rect = robot.current?.getBoundingClientRect();
        if (rect) setGaze(gazeToward({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }, { x: event.clientX, y: event.clientY }));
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
    drag.current = { dx: event.clientX - rect.left, dy: event.clientY - rect.top, x: event.clientX, y: event.clientY, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (!current) return;
    if (!current.moved) {
      if (Math.hypot(event.clientX - current.x, event.clientY - current.y) < 4) return;
      current.moved = true;
      window.clearTimeout(moveTimer.current);
      setDuration(0);
      setMode('dragging');
    }
    setPos(clampToWindow({ x: event.clientX - current.dx, y: event.clientY - current.dy }, window.innerWidth, window.innerHeight, SIZE));
  }
  function pointerUp() {
    const current = drag.current;
    drag.current = undefined;
    if (!current?.moved) return;
    // Put down somewhere else, it complains and walks back to its place.
    react('angry');
    setMode('away');
    later(1300, goHome);
  }

  const walking = mode === 'walking' || mode === 'returning';
  const screenGaze = walking ? { x: facing, y: 0.1 } : gaze;
  const look = { x: screenGaze.x * 1.6 * facing, y: screenGaze.y * 1.6 };
  const floating = mode !== 'home';
  const description = `${label}: ${moods[mood]}`;
  return <span ref={home} className="mascot-home">
    <div ref={robot} role="img" aria-label={description} title={description}
      className={`mascot mascot-${mood}${floating ? ' is-floating' : ''}${walking ? ' is-walking' : ''}${mode === 'dragging' ? ' is-dragging' : ''}`}
      style={floating ? { left: pos.x, top: pos.y, transitionDuration: `${duration}ms` } : undefined}
      onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp}>
      <svg viewBox="0 0 40 40" width="30" height="30" aria-hidden="true" style={facing < 0 ? { transform: 'scaleX(-1)' } : undefined}>
        <g className="mascot-body">
          <line x1="20" y1="10.5" x2="20" y2="5" className="mascot-antenna" />
          <circle cx="20" cy="4.2" r="2.4" className="mascot-bulb" />
          <g className="mascot-feet"><path d="M14 30 v4" /><path d="M26 30 v4" /></g>
          <path className="mascot-head" d="M12 11 h16 a8 8 0 0 1 8 8 v4 a7 7 0 0 1 -7 7 h-5 l-3.5 5 l-1 -5 h-7.5 a8 8 0 0 1 -8 -8 v-3 a8 8 0 0 1 8 -8 z" />
          <Eyes mood={mood} look={look} blink={blink && mood !== 'sleeping' && mood !== 'happy'} />
          <Face mood={mood} />
        </g>
        {mood === 'sleeping' && <g className="mascot-zzz"><text x="31" y="10">z</text><text x="35" y="5">z</text></g>}
      </svg>
    </div>
  </span>;
}
