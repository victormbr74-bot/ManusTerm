import { createReadStream } from 'node:fs';
import { readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const root = process.argv[2];
if (!root) throw new Error('Usage: node scripts/checksums.mjs <directory>');
const names = (await readdir(root, { withFileTypes: true }))
  .filter(entry => entry.isFile() && entry.name !== 'SHA256SUMS.txt')
  .map(entry => entry.name).sort();
if (!names.length) throw new Error('No artifacts to hash');
const checksums = [];
for (const name of names) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(join(root, name))) hash.update(chunk);
  checksums.push(`${hash.digest('hex')}  ${name}`);
}
await writeFile(join(root, 'SHA256SUMS.txt'), `${checksums.join('\n')}\n`);
