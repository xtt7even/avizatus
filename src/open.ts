// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// `open`: the project's page in the browser, with no terminal to keep open. Reuses the project's server when one is
// running; otherwise starts one in the background that stops by itself once no page has been open for a while.
import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const CLI_PATH = resolve(dirname(fileURLToPath(import.meta.url)), 'cli.ts');
const IDLE_MINUTES = 30;
const PORTS_TO_TRY = 10;
const START_WAIT_MS = 5000;

// What answers on a port: nothing, this project's server, or something else (another project, another program).
type PortStatus = 'free' | 'this-project' | 'taken';

// From firstPort up, the first port that serves this project or is free.
export async function openPage(projectDir: string, firstPort: number): Promise<void> {
  const lastPort = Math.min(firstPort + PORTS_TO_TRY - 1, 65535);
  for (let port = firstPort; port <= lastPort; port++) {
    const status = await portStatus(port, projectDir);
    if (status === 'taken') continue;
    const url = `http://127.0.0.1:${port}`;
    if (status === 'free') {
      await startServer(projectDir, port);
      console.log(`avizatus → ${url}  (started; it stops ${IDLE_MINUTES} minutes after the page is closed)`);
    } else {
      console.log(`avizatus → ${url}  (already running)`);
    }
    openInBrowser(url);
    return;
  }
  throw new Error(`ports ${firstPort}–${lastPort} are all taken by other servers: pass --port <another>`);
}

async function portStatus(port: number, projectDir: string): Promise<PortStatus> {
  let response: Response;
  try {
    response = await fetch(`http://127.0.0.1:${port}/api/project`, { signal: AbortSignal.timeout(1000) });
  } catch (error) {
    return connectionRefused(error) ? 'free' : 'taken';
  }
  try {
    const project: unknown = await response.json();
    const served = typeof project === 'object' && project !== null && 'projectDir' in project ? project.projectDir : undefined;
    return response.ok && served === projectDir ? 'this-project' : 'taken';
  } catch {
    return 'taken';
  }
}

function connectionRefused(error: unknown): boolean {
  const cause = error instanceof Error ? error.cause : undefined;
  return typeof cause === 'object' && cause !== null && 'code' in cause && cause.code === 'ECONNREFUSED';
}

// A `serve` of its own that outlives this command; returns once it answers.
async function startServer(projectDir: string, port: number): Promise<void> {
  const args = [CLI_PATH, 'serve', '--project', projectDir, '--port', String(port), '--idle', String(IDLE_MINUTES)];
  const server = spawn(process.execPath, args, { cwd: projectDir, detached: true, stdio: 'ignore' });
  server.unref();
  const deadline = Date.now() + START_WAIT_MS;
  while (Date.now() < deadline) {
    await delay(200);
    if (await portStatus(port, projectDir) === 'this-project') return;
  }
  throw new Error(`the server didn't start on port ${port}; run serve --port ${port} to see why`);
}

// The system's own opener; without one, the printed address is enough.
function openInBrowser(url: string): void {
  let command: string[];
  switch (process.platform) {
    case 'darwin':
      command = ['open', url];
      break;
    case 'win32':
      command = ['cmd', '/c', 'start', '', url]; // '' is start's window title, so the URL isn't taken for one
      break;
    default:
      command = ['xdg-open', url];
  }
  const opener = spawn(command[0], command.slice(1), { detached: true, stdio: 'ignore' });
  opener.on('error', reportNoBrowser);
  opener.unref();
}

function reportNoBrowser(): void {
  console.log('  (no browser opener found: open the address above yourself)');
}
