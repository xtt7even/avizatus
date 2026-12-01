// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// The page over a project's ledger, on 127.0.0.1 only: every file with its licence, what it asks, and any problem.
// It reads everything and writes two things, the project's level and a person's review marks, only when asked by the
// page itself.
// What it shows is the record you or your agent made, not legal advice.
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { createReadStream, existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import { basename, dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { findProblems, scannedFiles, toolCommand } from './check.ts';
import type { Problem } from './check.ts';
import { attributionLine, creditLine } from './credits.ts';
import { DEMAND_LABELS, isForbidden, licenseFamily, recordTerms } from './licenses.ts';
import type { Demands, LicensePermissions } from './licenses.ts';
import { findRecord, localDate, markReviewed, readManifest, writeManifest } from './manifest.ts';
import type { AssetRecord, Manifest } from './manifest.ts';
import { CONDITIONS, LEVELS, applyPolicyChange, conditionsOf, prohibitedConditions } from './policy.ts';
import type { Level, PolicyChange } from './policy.ts';

const TOOL_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PAGE = readFileSync(resolve(TOOL_DIR, 'src', 'ui.html'), 'utf8');
const CONTENT_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
};
const SECURITY_HEADERS = {
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
  'x-content-type-options': 'nosniff',
};
// Raster images get a thumbnail; SVG is drawn at any size as it is.
export const THUMBNAIL_TYPES = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'];
export const VIDEO_TYPES = ['.mp4', '.m4v', '.webm', '.mov'];
// Fills 400 px on the short side and never enlarges; WebP keeps transparency.
const THUMBNAIL_ARGS = ['-auto-orient', '-thumbnail', '400x400^>', '-strip', '-quality', '75', 'webp:-'];
// A frame from the start of a video, picked by ffmpeg's thumbnail filter (it passes over black frames), as JPEG.
const VIDEO_THUMBNAIL_ARGS = ['-vf', 'thumbnail=50,scale=400:400:force_original_aspect_ratio=increase', '-frames:v', '1',
  '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '5', 'pipe:1'];
const MAX_THUMBNAIL_BYTES = 16 * 1024 * 1024;

export interface Thumbnail {
  bytes: Buffer;
  type: string;
}

const thumbnailCache = new Map<string, { size: number; modified: number; thumbnail: Thumbnail }>();
const runFile = promisify(execFile);

interface RecordView extends AssetRecord {
  licenseLabel: string;
  family: string; // 'CC BY' for every CC BY version, so the page can group by it
  demands: Demands; // how much the licence asks, as DEMAND_LABELS says it
  obligations: string[];
  forbidden: boolean;
  credit: string;
  attribution: string;
  needsCredit: boolean;
  permissions: LicensePermissions;
  licenseUrl: string;
  service: string; // '' when it came from no known service
  serviceChecked: string; // when its terms were last read
  grantedBy: string; // the site that grants its licence on the uploader's word; '' otherwise
  conditions: string[]; // condition ids it has, prohibited here or not
  size: number | null; // bytes; null when the file is gone
}

export interface LedgerState {
  project: string;
  projectDir: string;
  shownDir: string; // projectDir with the home folder as ~, for the header and screenshots
  agentsGuide: string;
  tool: string;
  conditionNames: Record<string, string>;
  level: string;
  levels: Record<string, Level>; // each level: its name, the project it suits, what it rules out
  demandLabels: Record<Demands, string>;
  prohibit: string[]; // what the level and the project's own choices prohibit
  forbiddenLicenses: string[];
  counts: Record<Demands, number>;
  problems: Problem[];
  records: RecordView[];
  snapshot?: string; // set by `export`: the day the static copy was made
  thumbnails?: Record<string, string>; // set by `export`: file → its thumbnail, relative to the page
}

// idleMinutes > 0 (set by `open`): stops once nothing has asked for that long. An open page asks every few seconds.
export async function serve(projectDir: string, port: number, idleMinutes: number): Promise<void> {
  const server = createServer(handleRequest);
  let idleTimer: NodeJS.Timeout | undefined;
  server.listen(port, '127.0.0.1');
  try {
    await once(server, 'listening');
  } catch (error) {
    const busy = error instanceof Error && 'code' in error && error.code === 'EADDRINUSE';
    throw new Error(busy ? `port ${port} is in use (another serve?): pass --port <another>` : String(error));
  }
  console.log(`avizatus → http://127.0.0.1:${port}  (${projectDir})`);
  if (idleMinutes > 0) idleTimer = setTimeout(stopWhenIdle, idleMinutes * 60_000);

  // Only this machine's own names: a web page can't reach the ledger by pointing a domain at 127.0.0.1.
  const allowedHosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  // The writes (the level, review marks) are accepted only from this page, not from another site open in the browser.
  const allowedOrigins = [`http://127.0.0.1:${port}`, `http://localhost:${port}`];

  async function handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    idleTimer?.refresh();
    if (!allowedHosts.includes(request.headers.host ?? '')) {
      response.writeHead(403).end();
      return;
    }
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    try {
      if (request.method === 'POST' && (url.pathname === '/api/policy' || url.pathname === '/api/review')) {
        await changeFromPage(projectDir, url.pathname, request, response, allowedOrigins);
      } else if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.writeHead(405, { allow: 'GET, HEAD' }).end();
      } else if (url.pathname === '/') {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        response.end(PAGE);
      } else if (url.pathname === '/api/project') {
        // How `open` tells this project's server from another one on the port.
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ projectDir }));
      } else if (url.pathname === '/api/state') {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify(ledgerState(projectDir)));
      } else if (url.pathname === '/file') {
        sendAsset(projectDir, url.searchParams.get('path') ?? '', request, response);
      } else if (url.pathname === '/thumb') {
        await sendThumbnail(projectDir, url.searchParams.get('path') ?? '', request, response);
      } else {
        response.writeHead(404).end();
      }
    } catch (error) {
      response.writeHead(500, { 'content-type': 'text/plain' }).end(String(error));
    }
  }

  function stopWhenIdle(): void {
    console.log(`no page open for ${idleMinutes} minutes: stopping`);
    server.close();
    server.closeAllConnections();
  }
}

// The page's writes: the level and conditions (/api/policy) or a review mark (/api/review). A write must come from the
// page's own origin with a JSON body; another site can't send that, because the browser would first ask this server
// for permission and never get it.
async function changeFromPage(projectDir: string, path: string, request: IncomingMessage, response: ServerResponse, allowedOrigins: string[]): Promise<void> {
  const json = (request.headers['content-type'] ?? '').startsWith('application/json');
  if (!allowedOrigins.includes(request.headers.origin ?? '') || !json) {
    response.writeHead(403).end();
    return;
  }
  const body = await readBody(request, 10_000);
  try {
    const manifest = readManifest(projectDir);
    const change: unknown = JSON.parse(body);
    if (path === '/api/policy') applyPolicyChange(manifest, policyChangeFrom(change));
    else markReviewedFrom(manifest, change);
    writeManifest(projectDir, manifest);
  } catch (error) {
    response.writeHead(400, { 'content-type': 'text/plain' }).end(error instanceof Error ? error.message : String(error));
    return;
  }
  response.writeHead(204).end();
}

// { file, reviewed: true | false }
function markReviewedFrom(manifest: Manifest, value: unknown): void {
  const fields = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  if (typeof fields.file !== 'string' || typeof fields.reviewed !== 'boolean') throw new Error('expected { file, reviewed }');
  markReviewed(manifest, fields.file, fields.reviewed, localDate());
}

function policyChangeFrom(value: unknown): PolicyChange {
  if (typeof value !== 'object' || value === null) throw new Error('expected a JSON object');
  const fields = value as Record<string, unknown>;
  const change: PolicyChange = {};
  for (const key of ['level', 'prohibit', 'allow'] as const) {
    const field = fields[key];
    if (field === undefined) continue;
    if (typeof field !== 'string') throw new Error(`${key} must be a string`);
    change[key] = field;
  }
  return change;
}

async function readBody(request: IncomingMessage, limit: number): Promise<string> {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > limit) throw new Error('request too large');
  }
  return body;
}

// Read fresh on every request, so the page follows an agent's edits.
export function ledgerState(projectDir: string): LedgerState {
  const manifest = readManifest(projectDir);
  const counts: Record<Demands, number> = { few: 0, some: 0, limits: 0, unknown: 0 };
  const records: RecordView[] = [];
  for (const record of manifest.assets) {
    const terms = recordTerms(record);
    counts[terms.demands]++;
    records.push({
      ...record,
      licenseLabel: terms.label,
      family: licenseFamily(record.license).label,
      demands: terms.demands,
      obligations: terms.obligations,
      forbidden: isForbidden(record.license, manifest.forbidden),
      credit: creditLine(record),
      attribution: attributionLine(record),
      needsCredit: terms.credit,
      permissions: { commercial: terms.commercial, changes: terms.changes, credit: terms.credit, shareAlike: terms.shareAlike },
      licenseUrl: terms.url,
      service: terms.service,
      serviceChecked: terms.serviceChecked,
      grantedBy: terms.grantedBy,
      conditions: conditionsOf(record),
      size: fileSize(resolve(projectDir, record.file)),
    });
  }
  return {
    project: basename(projectDir),
    projectDir,
    shownDir: projectDir.startsWith(homedir() + sep) ? `~${projectDir.slice(homedir().length)}` : projectDir,
    agentsGuide: resolve(TOOL_DIR, 'AGENTS.md'),
    tool: toolCommand(projectDir),
    conditionNames: CONDITIONS,
    level: manifest.level,
    levels: LEVELS,
    demandLabels: DEMAND_LABELS,
    prohibit: prohibitedConditions(manifest),
    forbiddenLicenses: manifest.forbidden,
    counts,
    problems: findProblems(projectDir, manifest),
    records,
  };
}

function fileSize(path: string): number | null {
  return existsSync(path) ? statSync(path).size : null;
}

// Only files the ledger knows about, only images and audio, never a path outside the project.
export function servablePath(projectDir: string, file: string): string | null {
  const manifest = readManifest(projectDir);
  const known = findRecord(manifest, file) !== undefined || scannedFiles(projectDir, manifest).includes(file);
  const path = resolve(projectDir, file);
  const type = CONTENT_TYPES[extname(path).toLowerCase()];
  // realpath, so a symlink inside the project can't point the page at a file outside it.
  if (!known || !type || !existsSync(path) || !realpathSync(path).startsWith(realpathSync(projectDir) + sep)) return null;
  return path;
}

// Audio is served in ranges, so the player can seek.
function sendAsset(projectDir: string, file: string, request: IncomingMessage, response: ServerResponse): void {
  const path = servablePath(projectDir, file);
  if (!path) {
    response.writeHead(404).end();
    return;
  }
  const size = statSync(path).size;
  const headers = { 'content-type': CONTENT_TYPES[extname(path).toLowerCase()], 'accept-ranges': 'bytes', ...SECURITY_HEADERS };
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? '');
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end) {
      response.writeHead(416, { 'content-range': `bytes */${size}` }).end();
      return;
    }
    response.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 });
    createReadStream(path, { start, end }).pipe(response);
    return;
  }
  response.writeHead(200, { ...headers, 'content-length': size });
  createReadStream(path).pipe(response);
}

// A small image for the list and the gallery, so the page never decodes every original at once.
// SVG, and any image ImageMagick can't read (or no ImageMagick at all), goes out as the original;
// a video without a frame (or no ffmpeg) gets nothing, and the page shows its type instead.
async function sendThumbnail(projectDir: string, file: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
  const path = servablePath(projectDir, file);
  const extension = path ? extname(path).toLowerCase() : '';
  const video = VIDEO_TYPES.includes(extension);
  const thumbnail = path && (video || THUMBNAIL_TYPES.includes(extension)) ? await thumbnailOf(path, video) : null;
  if (!thumbnail && video) {
    response.writeHead(404).end();
    return;
  }
  if (!thumbnail) {
    sendAsset(projectDir, file, request, response);
    return;
  }
  response.writeHead(200, { 'content-type': thumbnail.type, 'content-length': thumbnail.bytes.length, ...SECURITY_HEADERS });
  response.end(thumbnail.bytes);
}

// Made once per version of the file (size and modified time), then served from memory.
export async function thumbnailOf(path: string, video: boolean): Promise<Thumbnail | null> {
  const stat = statSync(path);
  const cached = thumbnailCache.get(path);
  if (cached && cached.size === stat.size && cached.modified === stat.mtimeMs) return cached.thumbnail;
  let thumbnail: Thumbnail;
  try {
    if (video) {
      const result = await runFile('ffmpeg', ['-loglevel', 'error', '-i', path, ...VIDEO_THUMBNAIL_ARGS], { encoding: 'buffer', maxBuffer: MAX_THUMBNAIL_BYTES });
      thumbnail = { bytes: result.stdout, type: 'image/jpeg' };
    } else {
      // The size hint lets libjpeg decode a big photo at a fraction of its full size: 0.5 s → 0.2 s for a 22-megapixel JPEG.
      const result = await runFile('magick', ['-define', 'jpeg:size=800x800', `${path}[0]`, ...THUMBNAIL_ARGS], { encoding: 'buffer', maxBuffer: MAX_THUMBNAIL_BYTES });
      thumbnail = { bytes: result.stdout, type: 'image/webp' };
    }
  } catch {
    return null;
  }
  if (thumbnail.bytes.length === 0) return null;
  thumbnailCache.set(path, { size: stat.size, modified: stat.mtimeMs, thumbnail });
  return thumbnail;
}
