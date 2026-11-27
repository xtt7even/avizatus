// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Everything wrong with a project's licences, each with the command that fixes it.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { commonsBySource, commonsTitle, currentSha256 } from './identify.ts';
import type { FoundLicense } from './identify.ts';
import { isForbidden, isKnownLicense, licenseIds, recordTerms } from './licenses.ts';
import { MANIFEST_NAME, findRecord } from './manifest.ts';
import type { Manifest } from './manifest.ts';
import { brokenConditions, conditionLabels, prohibitedConditions } from './policy.ts';

export type ProblemKind =
  'untracked' | 'missing' | 'changed' | 'unknown' | 'unrecognized' | 'forbidden' | 'prohibited' | 'incomplete' | 'licence-changed' | 'source-gone';

export interface Problem {
  file: string;
  kind: ProblemKind;
  message: string;
  fix: string;
}

const CLI_PATH = resolve(dirname(fileURLToPath(import.meta.url)), 'cli.ts');
const NEEDS_NO_SOURCE = ['own', 'generated'];

// How to run this tool from the project, e.g. `node ../avizatus/src/cli.ts`.
// A sibling folder reads best as a relative path; anything further away, as the absolute one.
export function toolCommand(projectDir: string): string {
  const path = relative(projectDir, CLI_PATH).split(sep).join('/');
  return `node ${path.startsWith('../../') ? CLI_PATH : path}`;
}

export function findProblems(projectDir: string, manifest: Manifest): Problem[] {
  const tool = toolCommand(projectDir);
  const problems: Problem[] = [];
  const prohibited = prohibitedConditions(manifest);

  for (const file of scannedFiles(projectDir, manifest)) {
    if (!findRecord(manifest, file)) {
      problems.push({ file, kind: 'untracked', message: 'no licence record', fix: `${tool} add ${file} --source <URL of the page it came from>` });
    }
  }

  for (const record of manifest.assets) {
    const path = resolve(projectDir, record.file);
    if (!existsSync(path) || !statSync(path).isFile()) {
      problems.push({ file: record.file, kind: 'missing', message: 'recorded, but the file is gone', fix: `${tool} remove ${record.file}` });
      continue;
    }
    if (currentSha256(path) !== record.sha256) {
      problems.push({
        file: record.file,
        kind: 'changed',
        message: 'the file changed since it was recorded',
        fix: `${tool} add ${record.file}   (if it now comes from somewhere else, also pass --source)`,
      });
    }
    const broken = brokenConditions(record, prohibited);
    if (!isKnownLicense(record.license)) {
      problems.push({
        file: record.file,
        kind: 'unrecognized',
        message: `"${record.license}" is not a licence id this tool knows`,
        fix: `${tool} add ${record.file} --license <one of: ${licenseIds().join(', ')}>`,
      });
    } else if (record.license === 'unknown') {
      problems.push({
        file: record.file,
        kind: 'unknown',
        message: 'licence unknown',
        fix: `find the licence on the source page, then: ${tool} add ${record.file} --license <id>; if nobody knows, ask a human`,
      });
    } else if (isForbidden(record.license, manifest.forbidden)) {
      problems.push({
        file: record.file,
        kind: 'forbidden',
        message: `${record.license} is ruled out in this project`,
        fix: 'replace the file with one under a licence this project accepts, or ask a human',
      });
    } else if (broken.length > 0) {
      problems.push({
        file: record.file,
        kind: 'prohibited',
        message: `doesn't fit this project: ${conditionLabels(broken)}`,
        fix: 'replace the file with one whose terms fit this project, or ask a human',
      });
    }
    if (!record.source && !NEEDS_NO_SOURCE.includes(record.license)) {
      problems.push({ file: record.file, kind: 'incomplete', message: 'no source', fix: `${tool} add ${record.file} --source <URL>` });
    }
    // A generator's credit names the service (see credits.ts), so generated media needs no author.
    if (!record.author && record.license !== 'generated' && recordTerms(record).credit) {
      problems.push({ file: record.file, kind: 'incomplete', message: 'the licence requires a credit, but no author is recorded', fix: `${tool} add ${record.file} --author "<name>"` });
    }
  }
  return problems;
}

// Asks Commons again for every file recorded from it: a licence can be corrected, a file deleted.
export async function findOnlineProblems(manifest: Manifest, projectDir: string): Promise<Problem[]> {
  const tool = toolCommand(projectDir);
  const problems: Problem[] = [];
  for (const record of manifest.assets) {
    if (!commonsTitle(record.source)) continue;
    let found: FoundLicense | undefined;
    try {
      found = await commonsBySource(record.source);
    } catch (error) {
      console.warn(`  (${record.file}: Commons lookup failed: ${String(error)}; skipped)`);
      continue;
    }
    if (!found) {
      problems.push({ file: record.file, kind: 'source-gone', message: 'the Commons page no longer exists', fix: 'check whether it was deleted for a copyright reason, then replace the file or ask a human' });
    } else if (found.license && found.license !== record.license) {
      problems.push({
        file: record.file,
        kind: 'licence-changed',
        message: `recorded as ${record.license}, Commons now says ${found.license}`,
        fix: `${tool} add ${record.file}   (picks up the current licence)`,
      });
    }
    await sleep(150);
  }
  return problems;
}

// Every file under the scan folders, minus dotfiles, Markdown notes and the ignore list.
export function scannedFiles(projectDir: string, manifest: Manifest): string[] {
  const files: string[] = [];
  for (const folder of manifest.scan) {
    const root = resolve(projectDir, folder);
    if (!existsSync(root)) continue;
    for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const file = relative(projectDir, resolve(entry.parentPath, entry.name)).split(sep).join('/');
      if (isSkipped(file, manifest)) continue;
      files.push(file);
    }
  }
  return files.sort();
}

function isSkipped(file: string, manifest: Manifest): boolean {
  if (file === MANIFEST_NAME || file.endsWith('.md')) return true;
  for (const part of file.split('/')) {
    if (part.startsWith('.')) return true;
  }
  for (const ignored of manifest.ignore) {
    if (file === ignored || file.startsWith(`${ignored.replace(/\/$/, '')}/`)) return true;
  }
  return false;
}
