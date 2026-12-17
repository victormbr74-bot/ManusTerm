import { useEffect, useState } from 'react';
import { mascotMood, nextMascotState, onMascotSignal, SLEEP_AFTER, type MascotMood, type MascotState, type Reaction } from '../mascot';

const reactions: Reaction[] = ['happy', 'surprised', 'sad', 'angry'];
const eyeCenters = [15, 25];

function Eyes({ mood }: { mood: MascotMood }) {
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
  return <g className="mascot-eyes">{eyeCenters.map(x => <g key={x}>
    <rect className="mascot-eye" x={x - width / 2} y={top} width={width} height={height} rx={surprised ? 3 : 2.5} />
    <g className="mascot-pupil">{surprised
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

/** The ManusTerm robot: follows terminal activity, falls asleep when idle and reacts to session events. */
export function Mascot({ label, moods }: { label: string; moods: Record<MascotMood, string> }) {
  const [state, setState] = useState<MascotState>(() => ({ reactionUntil: 0, activeAt: Date.now() }));
  const [now, setNow] = useState(() => Date.now());
  const [next, setNext] = useState(0);

  useEffect(() => onMascotSignal(signal => {
    const time = Date.now();
    setState(current => nextMascotState(current, signal, time));
    setNow(time);
  }), []);

  // Re-render exactly when the mood can change: at the end of a reaction and when the robot falls asleep.
  useEffect(() => {
    const changes = [state.reactionUntil, state.activeAt + SLEEP_AFTER].filter(time => time > now);
    if (!changes.length) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(...changes) - now + 20);
    return () => window.clearTimeout(timer);
  }, [state, now]);

  const mood = mascotMood(state, now);
  const description = `${label}: ${moods[mood]}`;
  return <button type="button" className={`mascot mascot-${mood}`} aria-label={description} title={description}
    onClick={() => {
      const time = Date.now();
      setState(current => nextMascotState(current, reactions[next % reactions.length], time));
      setNext(next + 1);
      setNow(time);
    }}>
    <svg viewBox="0 0 40 40" width="30" height="30" aria-hidden="true">
      <g className="mascot-body">
        <line x1="20" y1="10.5" x2="20" y2="5" className="mascot-antenna" />
        <circle cx="20" cy="4.2" r="2.4" className="mascot-bulb" />
        <path className="mascot-head" d="M12 11 h16 a8 8 0 0 1 8 8 v4 a7 7 0 0 1 -7 7 h-5 l-3.5 5 l-1 -5 h-7.5 a8 8 0 0 1 -8 -8 v-3 a8 8 0 0 1 8 -8 z" />
        <Eyes mood={mood} />
        <Face mood={mood} />
      </g>
      {mood === 'sleeping' && <g className="mascot-zzz"><text x="31" y="10">z</text><text x="35" y="5">z</text></g>}
    </svg>
  </button>;
}
