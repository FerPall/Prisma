import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const cwd = process.cwd();
const viteBinRel = path.join('node_modules', 'vite', 'bin', 'vite.js');

function removeStageDir(stageDir) {
  if (!fs.existsSync(stageDir)) return;
  const stageNodeModules = path.join(stageDir, 'node_modules');
  if (fs.existsSync(stageNodeModules)) {
    for (const entry of fs.readdirSync(stageNodeModules)) {
      const full = path.join(stageNodeModules, entry);
      try {
        const stat = fs.lstatSync(full);
        if (stat.isSymbolicLink()) {
          fs.rmdirSync(full);
        }
      } catch {
        // Ignorar
      }
    }
  }
  try {
    fs.rmSync(stageDir, { recursive: true, force: true });
  } catch {
    // Ignorar si algún handle sigue liberándose
  }
}

function copyIfExists(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.cpSync(src, dest, { recursive: true, force: true });
}

function linkOrCopyNodeModules(realNodeModules, stageNodeModules) {
  fs.mkdirSync(stageNodeModules, { recursive: true });
  for (const entry of fs.readdirSync(realNodeModules)) {
    const src = path.join(realNodeModules, entry);
    const dest = path.join(stageNodeModules, entry);
    if (entry === 'vite') {
      // Copiar Vite como carpeta real (2.5 MB) para que CLIENT_ENTRY no contenga `#`
      fs.cpSync(src, dest, { recursive: true, force: true });
      continue;
    }
    const stat = fs.lstatSync(src);
    if (stat.isDirectory()) {
      execSync(`cmd /c mklink /J "${dest}" "${src}"`, { stdio: 'ignore' });
    } else {
      fs.copyFileSync(src, dest);
    }
  }
}

function runCommand(binPath, targetDir, extraArgs, onExit) {
  const child = spawn(process.execPath, [binPath, ...extraArgs], {
    cwd: targetDir,
    stdio: 'inherit',
  });
  child.on('exit', (code) => {
    onExit?.(code ?? 0);
    process.exit(code ?? 0);
  });
  process.on('SIGINT', () => {
    child.kill('SIGINT');
  });
}

if (cwd.includes('#') && process.platform === 'win32') {
  const isBuild = args[0] === 'build';
  const isPreview = args[0] === 'preview';
  const mode = isBuild ? 'build' : isPreview ? 'preview' : 'dev';
  const stageDir = path.join(os.tmpdir(), `prisma-web-stage-${mode}`);
  const stageNodeModules = path.join(stageDir, 'node_modules');
  const realNodeModules = path.join(cwd, 'node_modules');

  removeStageDir(stageDir);
  fs.mkdirSync(stageDir, { recursive: true });

  // Copiar archivos propios del proyecto
  for (const entry of ['index.html', 'package.json', 'vite.config.js', 'src', 'public']) {
    copyIfExists(path.join(cwd, entry), path.join(stageDir, entry));
  }
  if (isPreview) {
    copyIfExists(path.join(cwd, 'dist'), path.join(stageDir, 'dist'));
  }

  linkOrCopyNodeModules(realNodeModules, stageNodeModules);

  // Sincronizar cambios en vivo en modo dev para mantener HMR funcionando
  const watchers = [];
  if (!isBuild && !isPreview) {
    const syncEntry = (rel) => {
      try {
        copyIfExists(path.join(cwd, rel), path.join(stageDir, rel));
      } catch {
        // Ignorar errores transitorios al guardar archivos
      }
    };
    for (const dir of ['src', 'public']) {
      const fullDir = path.join(cwd, dir);
      if (!fs.existsSync(fullDir)) continue;
      watchers.push(
        fs.watch(fullDir, { recursive: true }, (_, filename) => {
          if (filename) syncEntry(path.join(dir, filename));
        })
      );
    }
    for (const file of ['index.html', 'vite.config.js']) {
      const fullFile = path.join(cwd, file);
      if (!fs.existsSync(fullFile)) continue;
      watchers.push(fs.watch(fullFile, () => syncEntry(file)));
    }
  }

  const stageViteBin = path.join(stageDir, viteBinRel);
  const extraArgs = !isBuild && !isPreview ? [...args, '--force'] : args;

  runCommand(stageViteBin, stageDir, extraArgs, (code) => {
    watchers.forEach((w) => {
      try {
        w.close();
      } catch {
        // Ignorar
      }
    });
    const stageDist = path.join(stageDir, 'dist');
    const targetDist = path.join(cwd, 'dist');
    if (isBuild && code === 0 && fs.existsSync(stageDist)) {
      try {
        fs.rmSync(targetDist, { recursive: true, force: true });
      } catch {
        // Ignorar
      }
      copyIfExists(stageDist, targetDist);
    }
    removeStageDir(stageDir);
  });
} else {
  runCommand(path.join(cwd, viteBinRel), cwd, args);
}
