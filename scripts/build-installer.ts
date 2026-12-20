import { copyFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dir, '..');
const iscc = path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Inno Setup 6', 'ISCC.exe');

if (!existsSync(iscc)) {
  console.error('Inno Setup bulunamadı:', iscc);
  process.exit(1);
}
const desktopExe = path.join(root, 'desktop', 'bin', 'Release', 'net8.0-windows', 'win-x64', 'publish', 'Voxa.exe');
if (!existsSync(desktopExe)) {
  console.error('Önce masaüstü uygulamayı derleyin: bun run build:desktop');
  process.exit(1);
}

const result = Bun.spawnSync({ cmd: [iscc, path.join(root, 'scripts', 'VoxaDesktop.iss')], cwd: root, stdout: 'inherit', stderr: 'inherit' });
if (result.exitCode !== 0) {
  console.error('Kurulum dosyası oluşturulamadı.');
  process.exit(1);
}
console.log('Hazır: release/VoxaSetup.exe');
