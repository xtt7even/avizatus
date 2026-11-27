// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// A project's licenses.json: its licence policy plus one record per third-party file.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseConditions, parseLevel } from './policy.ts';
import { setProjectServices } from './services.ts';
import type { Service } from './services.ts';

export const MANIFEST_NAME = 'licenses.json';

export interface AssetRecord {
  file: string; // path from the project root, with forward slashes
  title?: string; // the work's own title, which CC BY 2.0–3.0 ask for in the credit
  license: string; // an id from licenseIds()
  author: string; // '' when nobody knows
  source: string; // the page the file came from; for own or generated work, what made it
  retrieved: string; // YYYY-MM-DD
  sha256: string; // written by `add`, so a swapped file shows up in `check`
  changes?: string; // what was done to it: 'cropped', 'border shaved', 'animated'
  notes?: string;
  reviewed?: string; // YYYY-MM-DD: when a person checked this record against its source; cleared when the record changes
}

export interface Manifest {
  scan: string[]; // folders in which every file needs a record
  ignore: string[]; // paths or folders inside them that don't
  forbidden: string[]; // licences this project must not publish with
  level: string; // the kind of project: 'noncommercial', 'commercial' or 'strict' (see policy.ts); '' when not set
  prohibit: string[]; // conditions prohibited on top of the level, e.g. 'ai-generated'
  allow: string[]; // conditions the level prohibits that this project allows anyway
  creditsFile: string; // where `credits` writes the Markdown list
  creditsNotes: string[]; // extra lines for that list, for things that are not files
  services?: Service[]; // the project's own services, in the format of services.json
  assets: AssetRecord[];
}

export function defaultManifest(scan: string[]): Manifest {
  return {
    scan,
    ignore: [],
    forbidden: [],
    level: 'commercial',
    prohibit: [],
    allow: [],
    creditsFile: 'CREDITS.md',
    creditsNotes: [],
    assets: [],
  };
}

export function manifestExists(projectDir: string): boolean {
  return existsSync(resolve(projectDir, MANIFEST_NAME));
}

// Fields a hand-edited or older file lacks fall back to the defaults, except the level: a ledger from before
// levels existed has none set, rather than suddenly failing. A mistyped level or condition stops here.
export function readManifest(projectDir: string): Manifest {
  const path = resolve(projectDir, MANIFEST_NAME);
  if (!existsSync(path)) {
    throw new Error(`no ${MANIFEST_NAME} in ${projectDir}: run \`init\` there first`);
  }
  let parsed: Partial<Manifest>;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<Manifest>;
  } catch (error) {
    throw new Error(`${path} is not valid JSON (${error instanceof Error ? error.message : String(error)})`);
  }
  const manifest = { ...defaultManifest(['assets']), level: '', ...parsed };
  try {
    if (manifest.level) manifest.level = parseLevel(manifest.level);
    parseConditions(manifest.prohibit.join(','));
    parseConditions(manifest.allow.join(','));
    setProjectServices(manifest.services ?? []);
  } catch (error) {
    throw new Error(`${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  return manifest;
}

// Records stay sorted by path, so a diff shows exactly which file changed.
export function writeManifest(projectDir: string, manifest: Manifest): void {
  const byFile = new Map<string, AssetRecord>();
  for (const record of manifest.assets) {
    byFile.set(record.file, record);
  }
  const files = [...byFile.keys()].sort();
  const sorted: AssetRecord[] = [];
  for (const file of files) {
    sorted.push(byFile.get(file) as AssetRecord);
  }
  const output = { ...manifest, assets: sorted };
  writeFileSync(resolve(projectDir, MANIFEST_NAME), `${JSON.stringify(output, null, 2)}\n`);
}

export function findRecord(manifest: Manifest, file: string): AssetRecord | undefined {
  for (const record of manifest.assets) {
    if (record.file === file) return record;
  }
  return undefined;
}

export function upsertRecord(manifest: Manifest, record: AssetRecord): void {
  const existing = findRecord(manifest, record.file);
  if (existing) {
    manifest.assets[manifest.assets.indexOf(existing)] = record;
  } else {
    manifest.assets.push(record);
  }
}

// Today in the person's own time zone, YYYY-MM-DD.
export function localDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

// A person's mark that the record matches its source, or its removal. Only people set it; agents never do.
export function markReviewed(manifest: Manifest, file: string, reviewed: boolean, today: string): AssetRecord {
  const record = findRecord(manifest, file);
  if (!record) throw new Error(`${file} has no record to review`);
  if (reviewed) record.reviewed = today;
  else delete record.reviewed;
  return record;
}

// Whether a re-added record differs in anything a reviewer checked; notes and dates don't count.
export function recordChanged(before: AssetRecord, after: AssetRecord): boolean {
  return before.license !== after.license || before.author !== after.author || before.source !== after.source ||
    before.title !== after.title || before.changes !== after.changes || before.sha256 !== after.sha256;
}

export function removeRecord(manifest: Manifest, file: string): boolean {
  const record = findRecord(manifest, file);
  if (!record) return false;
  manifest.assets.splice(manifest.assets.indexOf(record), 1);
  return true;
}
