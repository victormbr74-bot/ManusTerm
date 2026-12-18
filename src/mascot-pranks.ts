import type { Point } from './mascot';

/**
 * The robot's pranks: now and then, while the user works, it grabs a piece of the interface and smashes it,
 * carries it to another corner or hides it, or eats the mouse pointer. Nothing real is ever moved or removed:
 * the element is only made invisible while a visual copy plays the scene, and it is back when the scene ends.
 * Only decorative, non-typing parts of the window are taken; the terminal, fields and open dialogs never are.
 */
export type PrankKind = 'smash' | 'carry' | 'hide' | 'cursor';

/** Chance, checked every 5 s while the robot is awake at home during a session: roughly once every few minutes. */
export const PRANK_CHANCE = 0.02;
/** Recent typing postpones a prank, so it never gets in the way of a command being written. */
export const QUIET_BEFORE_PRANK = 4000;
/** How long the pointer stays eaten; any click or key gives it back at once. */
export const CURSOR_EATEN_FOR = 2600;

const VICTIMS = [
  '.brand', '.top-menu > button', '.quick-connect', '.activity-bar .icon-button', '.shortcut-bar button',
  '.status-bar > span', '.status-bar > div > span', '.welcome-actions button', '.welcome h2', '.sidebar-local',
  '.profile-row', '.pane-header h2',
];

export function pickPrank(cursorKnown: boolean, random = Math.random): PrankKind {
  const kinds: PrankKind[] = cursorKnown ? ['cursor', 'cursor', 'smash', 'carry', 'hide'] : ['smash', 'carry', 'hide'];
  return kinds[Math.floor(random() * kinds.length)];
}

/** A visible, small, decorative element of the window, or nothing when none is suitable. */
export function pickVictim(random = Math.random): HTMLElement | undefined {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const focused = document.activeElement;
  const candidates = VICTIMS.flatMap(selector => [...document.querySelectorAll<HTMLElement>(selector)]).filter(element => {
    const rect = element.getBoundingClientRect();
    return rect.width >= 12 && rect.height >= 12 && rect.width <= 280 && rect.height <= 90
      && rect.left >= 0 && rect.top >= 0 && rect.right <= width && rect.bottom <= height
      && !element.closest('dialog, .mascot, .mascot-loot, [hidden]')
      && !(focused && element.contains(focused))
      && getComputedStyle(element).visibility !== 'hidden';
  });
  return candidates[Math.floor(random() * candidates.length)];
}

/** Properties copied from the original, node by node, so the copy looks the same outside its own container. */
const LOOKS = [
  'color', 'background-color', 'background-image', 'border-top', 'border-right', 'border-bottom', 'border-left',
  'border-radius', 'padding', 'display', 'flex-direction', 'align-items', 'justify-content', 'gap', 'font-family',
  'font-size', 'font-weight', 'line-height', 'letter-spacing', 'white-space', 'text-align', 'width', 'height', 'fill',
  'stroke', 'stroke-width', 'opacity', 'box-shadow', 'text-decoration',
];
const MAX_COPIED_NODES = 80;

function copyLooks(source: Element, target: Element, budget: { left: number }) {
  if (budget.left-- <= 0 || !(target instanceof HTMLElement || target instanceof SVGElement)) return;
  const style = getComputedStyle(source);
  for (const property of LOOKS) target.style.setProperty(property, style.getPropertyValue(property));
  [...source.children].forEach((child, index) => {
    const twin = target.children[index];
    if (twin) copyLooks(child, twin, budget);
  });
}

/** A stand-in for an element taken by the robot. */
export class Loot {
  readonly copy: HTMLElement;
  readonly home: Point;
  readonly size: { width: number; height: number };
  private visibility: string;
  private done = false;

  constructor(private original: HTMLElement) {
    const rect = original.getBoundingClientRect();
    this.home = { x: rect.left, y: rect.top };
    this.size = { width: rect.width, height: rect.height };
    const copy = original.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
    copy.removeAttribute('id');
    copyLooks(original, copy, { left: MAX_COPIED_NODES });
    copy.setAttribute('aria-hidden', 'true');
    copy.inert = true;
    copy.classList.add('mascot-loot');
    Object.assign(copy.style, {
      position: 'fixed', left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`,
      margin: '0', boxSizing: 'border-box', zIndex: '24', pointerEvents: 'none',
    });
    document.body.append(copy);
    this.copy = copy;
    this.visibility = original.style.visibility;
    original.style.visibility = 'hidden';
  }

  /** Moves the copy, in the same time the robot takes to walk, so it looks carried. */
  moveTo(point: Point, duration: number) {
    this.copy.style.transitionDuration = `${duration}ms`;
    this.copy.style.left = `${point.x}px`;
    this.copy.style.top = `${point.y}px`;
  }

  /** Breaks the copy into pieces; the original stays away for a moment before it is back. */
  smash() { this.copy.classList.add('is-smashed'); }

  /** Shrinks the copy into the robot, as if it put it in a pocket. */
  pocket(into: Point) {
    this.copy.classList.add('is-pocketed');
    this.moveTo(into, 450);
  }

  /** Flies the copy back to its place, then shows the original again. */
  goBack(duration = 650) {
    this.copy.classList.remove('is-pocketed', 'is-smashed');
    this.moveTo(this.home, duration);
    window.setTimeout(() => this.restore(), duration + 30);
  }

  /** Puts everything back at once. Safe to call more than once. */
  restore() {
    if (this.done) return;
    this.done = true;
    this.copy.remove();
    this.original.style.visibility = this.visibility;
    this.original.classList.add('mascot-returned');
    window.setTimeout(() => this.original.classList.remove('mascot-returned'), 700);
  }
}

const ATE_CURSOR = 'mascot-ate-cursor';

/** Hides the mouse pointer everywhere; any click or key, or the timer, gives it back. Returns the release. */
export function eatCursor(onRelease: () => void): () => void {
  const root = document.documentElement;
  root.classList.add(ATE_CURSOR);
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    root.classList.remove(ATE_CURSOR);
    window.clearTimeout(timer);
    window.removeEventListener('pointerdown', release, true);
    window.removeEventListener('keydown', release, true);
    onRelease();
  };
  const timer = window.setTimeout(release, CURSOR_EATEN_FOR);
  window.addEventListener('pointerdown', release, true);
  window.addEventListener('keydown', release, true);
  return release;
}
