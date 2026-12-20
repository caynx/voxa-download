import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dir, '..');
const candidates = [
  path.join(root, 'release', 'electron', 'VoxaSetup.exe'),
  path.join(root, 'release', 'electron', 'VoxaSetup Setup.exe'),
];
const source = candidates.find((item) => existsSync(item));
if (!source) {
  console.error('Kurulum dosyası bulunamadı. Önce "bun run build:desktop" çalıştır.');
  process.exit(1);
}
copyFileSync(source, path.join(root, 'release', 'VoxaSetup.exe'));
console.log('Hazır: release/VoxaSetup.exe');
