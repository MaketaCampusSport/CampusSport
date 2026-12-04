import { spawnSync } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { delimiter, join } from 'node:path';

/**
 * The `node` that runs the suites. Inside Electron, process.execPath is Electron itself, so we look on
 * PATH; an app opened from the Dock gets a short PATH, so on macOS/Linux we also ask the login shell.
 */
export function findNode(env: NodeJS.ProcessEnv = process.env, platform = process.platform): string | null {
  const exe = platform === 'win32' ? 'node.exe' : 'node';
  for (const dir of (env.PATH ?? '').split(delimiter)) {
    if (!dir) continue;
    const candidate = join(dir, exe);
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      /* next */
    }
  }
  if (platform === 'win32') return null;
  const shell = env.SHELL || '/bin/sh';
  const res = spawnSync(shell, ['-lc', 'command -v node'], { encoding: 'utf8', timeout: 5000 });
  const found = res.stdout?.trim().split('\n').pop();
  return res.status === 0 && found ? found : null;
}
