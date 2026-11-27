// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// A static, read-only copy of a project's page (the page, its data, the files and their thumbnails) for any static
// host: GitHub Pages, a shared folder, a zip for a client. Paths are made relative, so nothing about this machine leaks.
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, extname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localDate, readManifest } from './manifest.ts';
import { PAGE, THUMBNAIL_TYPES, VIDEO_TYPES, ledgerState, servablePath, thumbnailOf } from './server.ts';

const CLI_PATH = resolve(dirname(fileURLToPath(import.meta.url)), 'cli.ts');

// Writes the snapshot to outDir and returns how many files it copied.
export async function writeSnapshot(projectDir: string, outDir: string): Promise<number> {
  prepareFolder(projectDir, outDir);
  const state = ledgerState(projectDir);
  const absoluteTool = state.tool;
  const relativeTool = `node ${slashes(relative(projectDir, CLI_PATH))}`;
  state.projectDir = state.project;
  state.shownDir = '';
  state.tool = relativeTool;
  state.agentsGuide = slashes(relative(projectDir, state.agentsGuide));
  for (const problem of state.problems) problem.fix = problem.fix.replaceAll(absoluteTool, relativeTool);
  state.snapshot = localDate();
  state.thumbnails = {};

  let copied = 0;
  for (const file of filesOnPage(state.records, state.problems)) {
    const path = servablePath(projectDir, file);
    if (!path) continue;
    const target = resolve(outDir, 'files', file);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(path, target);
    copied++;
    const extension = extname(path).toLowerCase();
    const video = VIDEO_TYPES.includes(extension);
    if (!video && !THUMBNAIL_TYPES.includes(extension)) continue;
    const thumbnail = await thumbnailOf(path, video);
    if (!thumbnail) continue;
    const thumbnailFile = `thumbs/${file}${video ? '.jpg' : '.webp'}`;
    mkdirSync(dirname(resolve(outDir, thumbnailFile)), { recursive: true });
    writeFileSync(resolve(outDir, thumbnailFile), thumbnail.bytes);
    state.thumbnails[file] = thumbnailFile;
  }

  writeFileSync(resolve(outDir, 'state.json'), JSON.stringify(state));
  writeFileSync(resolve(outDir, 'index.html'), PAGE.replace('<html lang="en">', '<html lang="en" data-snapshot="true">'));
  writeFileSync(resolve(outDir, '.nojekyll'), ''); // GitHub Pages: serve every file as it is
  return copied;
}

// An empty or new folder, or an earlier snapshot to replace; never one of the project's scanned folders.
function prepareFolder(projectDir: string, outDir: string): void {
  for (const folder of readManifest(projectDir).scan) {
    const scanned = resolve(projectDir, folder);
    if (outDir === scanned || outDir.startsWith(scanned + sep) || outDir === projectDir) {
      throw new Error(`${outDir} is inside the project's scanned folders; pick a folder outside them`);
    }
  }
  if (existsSync(outDir) && readdirSync(outDir).length > 0) {
    if (!existsSync(resolve(outDir, 'state.json')) || !existsSync(resolve(outDir, 'index.html'))) {
      throw new Error(`${outDir} isn't empty and isn't an earlier snapshot; pick an empty folder`);
    }
    rmSync(outDir, { recursive: true });
  }
  mkdirSync(outDir, { recursive: true });
}

// Every recorded file, and every file the page lists because of a problem (not recorded yet).
function filesOnPage(records: { file: string }[], problems: { file: string }[]): string[] {
  const files: string[] = [];
  for (const entry of [...records, ...problems]) {
    if (!files.includes(entry.file)) files.push(entry.file);
  }
  return files;
}

function slashes(path: string): string {
  return path.split(sep).join('/');
}
