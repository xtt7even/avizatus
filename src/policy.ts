// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// What fits a project: the kind of project it is (a level) decides which licence conditions it can work with, e.g. a
// commercial project can't use "no commercial use" files. Conditions are named by what a licence asks rather than by
// the licence ("needs-credit" catches CC BY, BY-SA and a free AI plan alike). The human picks a `level` in
// licenses.json and fine-tunes it with `prohibit` (more) and `allow` (fewer). This sorts files; it doesn't judge the law.
import { recordTerms } from './licenses.ts';
import type { AssetRecord, Manifest } from './manifest.ts';

// Condition id → how a person says it.
export const CONDITIONS: Record<string, string> = {
  'needs-credit': 'needs a credit',
  'non-commercial': 'no commercial use',
  'commercial-unclear': 'commercial use unclear',
  'no-edits': 'no edits allowed',
  'share-alike': 'share-alike',
  'ai-generated': 'AI-generated',
};

export interface Level {
  name: string;
  suits: string; // the kind of project it is for
  prohibits: string[]; // conditions that don't fit such a project
}

// Every licence's terms still apply at every level; a level only says which kinds of terms the project can meet.
// An unknown licence is a problem at every level; AI-generated is a preference, not a level.
export const LEVELS: Record<string, Level> = {
  noncommercial: { name: 'Non-commercial', suits: 'a non-commercial project, where no-commercial-use files fit', prohibits: [] },
  commercial: { name: 'Commercial', suits: 'a commercial project that edits its files', prohibits: ['non-commercial', 'no-edits'] },
  strict: {
    name: 'Strict',
    suits: 'a commercial product that shows no credits, shares nothing alike and needs confirmed rights',
    prohibits: ['non-commercial', 'no-edits', 'needs-credit', 'share-alike', 'commercial-unclear'],
  },
};

// What the project's level rules out; nothing while no level is set.
function levelProhibits(manifest: Manifest): string[] {
  return manifest.level ? LEVELS[manifest.level].prohibits : [];
}

// The level's conditions plus the project's own, minus those it allows anyway; in the order of CONDITIONS.
export function prohibitedConditions(manifest: Manifest): string[] {
  const prohibited: string[] = [];
  for (const condition of Object.keys(CONDITIONS)) {
    const wanted = levelProhibits(manifest).includes(condition) || manifest.prohibit.includes(condition);
    if (wanted && !manifest.allow.includes(condition)) prohibited.push(condition);
  }
  return prohibited;
}

// The names levels had before (same conditions), so older ledgers keep working; they're saved under the new name.
const FORMER_LEVEL_NAMES: Record<string, string> = { open: 'noncommercial', standard: 'commercial' };

// 'Non-commercial', 'non-commercial' and 'noncommercial' are all the same level.
export function parseLevel(input: string): string {
  const written = input.trim().toLowerCase().replace('-', '');
  const level = FORMER_LEVEL_NAMES[written] ?? written;
  if (!(level in LEVELS)) throw new Error(`"${input}" is not a level; use: ${Object.keys(LEVELS).join(', ')}`);
  return level;
}

// A change from `policy` or the page: a new level, and conditions ('needs-credit,ai-generated') to prohibit or allow.
export interface PolicyChange {
  level?: string;
  prohibit?: string;
  allow?: string;
}

// Applies a change to the manifest in memory; a mistyped level or condition throws before anything changes.
export function applyPolicyChange(manifest: Manifest, change: PolicyChange): void {
  const level = change.level === undefined ? manifest.level : parseLevel(change.level);
  const toProhibit = parseConditions(change.prohibit ?? '');
  const toAllow = parseConditions(change.allow ?? '');
  manifest.level = level;
  for (const condition of toProhibit) {
    manifest.prohibit.push(condition);
    manifest.allow = without(manifest.allow, condition);
  }
  for (const condition of toAllow) {
    manifest.allow.push(condition);
    manifest.prohibit = without(manifest.prohibit, condition);
  }
  tidyPolicy(manifest);
}

// licenses.json keeps only what differs from the level: prohibiting what it already prohibits, or allowing what it
// doesn't, would be noise.
function tidyPolicy(manifest: Manifest): void {
  const inLevel = levelProhibits(manifest);
  const prohibit: string[] = [];
  for (const condition of manifest.prohibit) {
    if (!inLevel.includes(condition) && !prohibit.includes(condition)) prohibit.push(condition);
  }
  const allow: string[] = [];
  for (const condition of manifest.allow) {
    if (inLevel.includes(condition) && !allow.includes(condition)) allow.push(condition);
  }
  manifest.prohibit = prohibit;
  manifest.allow = allow;
}

function without(list: string[], item: string): string[] {
  const result: string[] = [];
  for (const entry of list) {
    if (entry !== item) result.push(entry);
  }
  return result;
}

// An unknown licence is a problem of its own, so it doesn't also count as "commercial use unclear".
export function conditionsOf(record: AssetRecord): string[] {
  const terms = recordTerms(record);
  const conditions: string[] = [];
  if (terms.credit) conditions.push('needs-credit');
  if (terms.commercial === 'no') conditions.push('non-commercial');
  if (terms.commercial === 'check' && record.license !== 'unknown') conditions.push('commercial-unclear');
  if (terms.changes === 'no') conditions.push('no-edits');
  if (terms.shareAlike) conditions.push('share-alike');
  if (record.license === 'generated') conditions.push('ai-generated');
  return conditions;
}

export function brokenConditions(record: AssetRecord, prohibit: string[]): string[] {
  const broken: string[] = [];
  for (const condition of conditionsOf(record)) {
    if (prohibit.includes(condition)) broken.push(condition);
  }
  return broken;
}

export function conditionLabels(conditions: string[]): string {
  const labels: string[] = [];
  for (const condition of conditions) labels.push(CONDITIONS[condition]);
  return labels.join(', ');
}

// 'needs-credit,ai-generated' → the ids; a typo is refused, so it can't silently allow what it meant to prohibit.
export function parseConditions(input: string): string[] {
  const conditions: string[] = [];
  for (const part of input.split(',')) {
    const condition = part.trim();
    if (!condition) continue;
    if (!(condition in CONDITIONS)) {
      throw new Error(`"${condition}" is not a condition; use: ${Object.keys(CONDITIONS).join(', ')}`);
    }
    conditions.push(condition);
  }
  return conditions;
}
