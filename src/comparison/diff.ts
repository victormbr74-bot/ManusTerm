import { diffArrays, diffWordsWithSpace } from 'diff';
import type { TextLine } from './snapshot';

export type Range = { start: number; end: number };
export type NumberedLine = TextLine & { number: number; changes?: Range[] };
export type DiffRow = {
  kind: 'same' | 'changed' | 'added' | 'removed';
  left?: NumberedLine;
  right?: NumberedLine;
};

function wordChanges(left: NumberedLine, right: NumberedLine) {
  const words = diffWordsWithSpace(left.text, right.text, { timeout: 8 });
  if (!words) return;
  left.changes = [];
  right.changes = [];
  let a = 0;
  let b = 0;
  for (const word of words) {
    const size = word.value.length;
    if (word.removed) left.changes.push({ start: a, end: a + size });
    if (word.added) right.changes.push({ start: b, end: b + size });
    if (!word.added) a += size;
    if (!word.removed) b += size;
  }
}

export function compareLines(left: TextLine[], right: TextLine[]) {
  const rows: DiffRow[] = [];
  const changes = diffArrays(left.map(line => line.text), right.map(line => line.text), { timeout: 500 });
  const wordDeadline = performance.now() + 120;
  let a = 0;
  let b = 0;
  function append(leftCount: number, rightCount: number) {
    for (let index = 0; index < Math.max(leftCount, rightCount); index++) {
      const lhs = index < leftCount ? { ...left[a], number: ++a } : undefined;
      const rhs = index < rightCount ? { ...right[b], number: ++b } : undefined;
      const kind = !lhs ? 'added' : !rhs ? 'removed' : lhs.text === rhs.text ? 'same' : 'changed';
      if (kind === 'changed' && lhs && rhs && lhs.text.length + rhs.text.length <= 4000 && performance.now() < wordDeadline) {
        wordChanges(lhs, rhs);
      }
      rows.push({ kind, left: lhs, right: rhs });
    }
  }
  if (!changes) {
    append(left.length, right.length);
  } else {
    let removed = 0;
    let added = 0;
    for (const change of changes) {
      if (change.removed) removed += change.count;
      else if (change.added) added += change.count;
      else {
        append(removed, added);
        removed = added = 0;
        append(change.count, change.count);
      }
    }
    append(removed, added);
  }
  return { rows, simplified: !changes };
}
