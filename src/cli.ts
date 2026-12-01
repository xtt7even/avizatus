#!/usr/bin/env node
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Avizatus: a licence ledger for the third-party files in a project. Run it from the project's root.
//   node ../avizatus/src/cli.ts init [--scan assets,brand]
//   node ../avizatus/src/cli.ts add <file…> [--source URL] [--license ID] [--author NAME] [--title TEXT] [--changes TEXT] [--notes TEXT] [--retrieved YYYY-MM-DD]
//   node ../avizatus/src/cli.ts remove <file…>
//   node ../avizatus/src/cli.ts review <file…> [--clear]   (a person's mark, never an agent's)
//   node ../avizatus/src/cli.ts check [--online]
//   node ../avizatus/src/cli.ts credits
//   node ../avizatus/src/cli.ts policy [--level noncommercial|commercial|strict] [--prohibit needs-credit,…] [--allow …]
//   node ../avizatus/src/cli.ts open [--port 4600]   (the page in the browser; starts a server that stops by itself)
//   node ../avizatus/src/cli.ts serve [--port 4600] [--idle MINUTES]
//   node ../avizatus/src/cli.ts export <folder>   (a static, read-only copy of the page, e.g. for GitHub Pages)
import { existsSync, statSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { findOnlineProblems, findProblems, toolCommand } from './check.ts';
import type { Problem } from './check.ts';
import { writeCredits } from './credits.ts';
import { commonsBySha1, commonsBySource, embeddedLicense, fileFacts } from './identify.ts';
import type { FoundLicense } from './identify.ts';
import { DEMAND_LABELS, isForbidden, licenseIds, licenseMatches, parseLicense, recordTerms } from './licenses.ts';
import type { Demands } from './licenses.ts';
import { defaultManifest, findRecord, localDate, manifestExists, markReviewed, readManifest, recordChanged, removeRecord, upsertRecord, writeManifest } from './manifest.ts';
import type { AssetRecord, Manifest } from './manifest.ts';
import { openPage } from './open.ts';
import { CONDITIONS, LEVELS, applyPolicyChange, brokenConditions, conditionLabels, conditionsOf, prohibitedConditions } from './policy.ts';
import { serve } from './server.ts';
import { writeSnapshot } from './snapshot.ts';
import { findService, planIn, planNames, serviceWithLicense, siteLicenseFor, termsCurrent } from './services.ts';
import type { Service } from './services.ts';

interface AddFlags {
  source?: string;
  title?: string;
  license?: string;
  author?: string;
  changes?: string;
  notes?: string;
  retrieved?: string;
}

const USAGE = 'usage: avizatus <init|add|remove|review|check|credits|policy|open|serve|export> … (see the top of src/cli.ts)';

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      project: { type: 'string', default: process.cwd() },
      scan: { type: 'string', default: 'assets' },
      source: { type: 'string' },
      license: { type: 'string' },
      licence: { type: 'string' }, // the spelling the docs use; same as --license
      author: { type: 'string' },
      title: { type: 'string' },
      changes: { type: 'string' },
      notes: { type: 'string' },
      retrieved: { type: 'string' },
      online: { type: 'boolean', default: false },
      clear: { type: 'boolean', default: false },
      level: { type: 'string' },
      prohibit: { type: 'string' },
      allow: { type: 'string' },
      port: { type: 'string', default: '4600' },
      idle: { type: 'string', default: '0' },
    },
  });
  const [command, ...files] = positionals;
  const projectDir = resolve(values.project);

  switch (command) {
    case 'init':
      initProject(projectDir, values.scan.split(','));
      return;
    case 'add': {
      readManifest(projectDir); // first, so the project's own services' licence ids count as valid below
      const flags = validFlags({ ...values, license: values.license ?? values.licence });
      for (const file of requireFiles(files)) {
        await addFile(projectDir, file, flags);
      }
      return;
    }
    case 'remove':
      for (const file of requireFiles(files)) {
        removeFile(projectDir, file);
      }
      return;
    case 'check':
      await checkProject(projectDir, values.online);
      return;
    case 'credits':
      console.log(`credits → ${writeCredits(projectDir, readManifest(projectDir))}`);
      return;
    case 'review':
      for (const file of requireFiles(files)) {
        reviewFile(projectDir, file, !values.clear);
      }
      return;
    case 'policy':
      changePolicy(projectDir, values.level, values.prohibit, values.allow);
      return;
    case 'export': {
      const [folder] = requireFiles(files);
      const outDir = resolve(folder);
      const copied = await writeSnapshot(projectDir, outDir);
      console.log(`snapshot → ${outDir} (${copied} files); open its index.html through any static web server`);
      return;
    }
    case 'open':
      readManifest(projectDir);
      await openPage(projectDir, validPort(values.port));
      return;
    case 'serve':
      readManifest(projectDir);
      await serve(projectDir, validPort(values.port), validMinutes(values.idle));
      return;
    default:
      throw new Error(USAGE);
  }
}

function initProject(projectDir: string, scan: string[]): void {
  if (manifestExists(projectDir)) {
    console.log('licenses.json already exists; nothing changed');
    return;
  }
  writeManifest(projectDir, defaultManifest(scan));
  console.log(`licenses.json created, scanning ${scan.join(', ')}. Next: ${toolCommand(projectDir)} check`);
}

// Refuses what would otherwise be stored as-is: a mistyped licence, a date that isn't one.
function validFlags(flags: AddFlags): AddFlags {
  const valid = { ...flags };
  if (flags.license !== undefined) {
    const license = parseLicense(flags.license);
    if (!license) {
      throw new Error(`"${flags.license}" is not a licence id; use one of: ${licenseIds().join(', ')}`);
    }
    valid.license = license;
  }
  if (flags.retrieved !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(flags.retrieved)) {
    throw new Error(`--retrieved must be a date like 2026-11-27, not "${flags.retrieved}"`);
  }
  return valid;
}

function validPort(port: string): number {
  const number = Number(port);
  if (!Number.isInteger(number) || number < 1 || number > 65535) {
    throw new Error(`--port must be a number between 1 and 65535, not "${port}"`);
  }
  return number;
}

// 0 means never.
function validMinutes(minutes: string): number {
  const number = Number(minutes);
  if (!Number.isInteger(number) || number < 0) {
    throw new Error(`--idle must be a whole number of minutes, not "${minutes}"`);
  }
  return number;
}

// The path as the ledger writes it: from the project root, with forward slashes.
function projectPath(projectDir: string, file: string): string {
  const path = resolve(projectDir, file);
  if (!path.startsWith(projectDir + sep)) {
    throw new Error(`${file} is outside ${projectDir}`);
  }
  return relative(projectDir, path).split(sep).join('/');
}

// Records one file. Flags always win. For the licence, Commons comes next (re-adding picks up a corrected licence),
// then a site's own licence when the source is a page on it (services.json);
// for author and title, what was recorded before does (a person's correction outlives a re-add).
async function addFile(projectDir: string, file: string, flags: AddFlags): Promise<void> {
  const manifest = readManifest(projectDir);
  const relativePath = projectPath(projectDir, file);
  const path = resolve(projectDir, relativePath);
  if (!existsSync(path) || !statSync(path).isFile()) {
    throw new Error(`${file} is not a file (for a folder, pass its files: add ${file}/*)`);
  }
  const facts = fileFacts(path);
  const existing = findRecord(manifest, relativePath);
  const source = flags.source ?? existing?.source;
  const fetched = source || !flags.license ? await lookUpOnline(source, facts.sha1) : undefined;
  const embedded = embeddedLicense(path);
  const retrieved = flags.retrieved ?? existing?.retrieved ?? facts.modified;
  // A site's licence is applied only while its entry in services.json is fresh for this file's date.
  const service = findService(source ?? '');
  const site = service && termsCurrent(service, retrieved) ? siteLicenseFor(source ?? '') : undefined;

  const record: AssetRecord = {
    file: relativePath,
    license: flags.license ?? fetched?.license ?? site?.id ?? existing?.license ?? embedded?.license ?? 'unknown',
    author: flags.author ?? existing?.author ?? fetched?.author ?? embedded?.author ?? '',
    source: flags.source ?? fetched?.source ?? existing?.source ?? '',
    retrieved,
    sha256: facts.sha256,
  };
  const title = flags.title ?? existing?.title ?? fetched?.title;
  if (title) record.title = title;
  const changes = flags.changes ?? existing?.changes;
  const notes = flags.notes ?? existing?.notes;
  if (changes) record.changes = changes;
  if (notes) record.notes = notes;
  // A person's review holds only while the record is what they reviewed.
  const reviewKept = existing?.reviewed !== undefined && !recordChanged(existing, record);
  if (reviewKept) record.reviewed = existing?.reviewed;
  upsertRecord(manifest, record);
  writeManifest(projectDir, manifest);
  printRecord(record, manifest, licenseOrigin(flags, fetched, site !== undefined, existing, embedded));
  if (existing?.reviewed && !reviewKept) console.log(`  reviewed  no longer: the record changed since a person reviewed it on ${existing.reviewed}`);
}

// A person's mark that the record matches its source; --clear takes it back.
function reviewFile(projectDir: string, file: string, reviewed: boolean): void {
  const manifest = readManifest(projectDir);
  const relativePath = projectPath(projectDir, file);
  markReviewed(manifest, relativePath, reviewed, localDate());
  writeManifest(projectDir, manifest);
  console.log(reviewed ? `reviewed ${relativePath}` : `review cleared for ${relativePath}`);
}

function licenseOrigin(flags: AddFlags, fetched: FoundLicense | undefined, fromSite: boolean, existing: AssetRecord | undefined, embedded: FoundLicense | undefined): string {
  if (flags.license) return 'as given';
  if (fetched?.license) return 'from Commons';
  if (fromSite) return 'the site\'s own licence';
  if (existing) return 'as recorded before';
  if (embedded?.license) return 'from the file\'s metadata';
  return '';
}

// Commons by source URL, or, with no URL, by being the byte-identical original.
async function lookUpOnline(source: string | undefined, sha1: string): Promise<FoundLicense | undefined> {
  try {
    if (source) return await commonsBySource(source);
    return await commonsBySha1(sha1);
  } catch (error) {
    console.warn(`  (Commons lookup failed: ${String(error)}; recorded from what is known)`);
    return undefined;
  }
}

function printRecord(record: AssetRecord, manifest: Manifest, origin: string): void {
  const terms = recordTerms(record);
  console.log(`${record.file}`);
  console.log(`  licence   ${terms.label} (${record.license}), ${DEMAND_LABELS[terms.demands]}${origin ? `, ${origin}` : ''}`);
  console.log(`  author    ${record.author || '(unknown)'}`);
  if (record.title) console.log(`  title     ${record.title}`);
  console.log(`  source    ${record.source || '(none)'}`);
  const service = serviceWithLicense(record.license) ?? findService(record.source);
  if (terms.service) console.log(`  service   ${terms.service} (terms checked ${terms.serviceChecked})`);
  if (terms.grantedBy) console.log(`  note      ${terms.grantedBy} grants this licence on the uploader's word; it can't prove the uploader owned the work`);
  for (const obligation of terms.obligations) {
    console.log(`  must      ${obligation}`);
  }
  if (terms.service && service?.verify) console.log(`  verify    ${service.verify}`);
  for (const warning of addWarnings(record, manifest, service)) {
    console.log(`  ! ${warning}`);
  }
}

// What the agent must act on after `add`: a licence still to find, one the project won't take, one that doesn't fit
// what the service gives, or a service whose terms nobody has read lately (then only that, since it comes first).
function addWarnings(record: AssetRecord, manifest: Manifest, service: Service | undefined): string[] {
  const sourceService = findService(record.source);
  if (sourceService && !termsCurrent(sourceService, record.retrieved)) {
    return [`${sourceService.name}'s terms in services.json were last read on ${sourceService.checked}: read ${sourceService.terms}, ` +
      'update its entry and "checked" (see "Keeping services.json current"), then add this file again'];
  }
  const warnings: string[] = [];
  const broken = brokenConditions(record, prohibitedConditions(manifest));
  if (record.license === 'unknown' && service?.offers) {
    warnings.push(`licence not found: on ${service.name} each file has its own, ${service.where ?? 'on its page'}; re-run with --license <${service.offers.join(', ')}>`);
  } else if (record.license === 'unknown') {
    warnings.push(`licence not found: read it on the source page and re-run with --license <id> (${licenseIds().join(', ')})`);
  } else if (isForbidden(record.license, manifest.forbidden)) {
    warnings.push(`${record.license} is ruled out in this project: don't use the file here; tell a human`);
  } else if (broken.length > 0) {
    warnings.push(`doesn't fit this project (${conditionLabels(broken)}): don't use the file here; tell a human`);
  }
  const site = siteLicenseFor(record.source);
  if (site && sourceService && record.license !== site.id && !(sourceService.exceptions ?? []).includes(record.license)) {
    warnings.push(`${sourceService.name} gives its files the ${site.label}, but ${record.license} was recorded as given: make sure that is right`);
  }
  if (service?.offers && record.license !== 'unknown' && !licenseMatches(record.license, service.offers)) {
    warnings.push(`${service.name} doesn't offer ${record.license} (only ${service.offers.join(', ')}): check the file's page`);
  }
  if (service?.plans && record.license === 'generated' && !planIn(service, record.source)) {
    warnings.push(`name the ${service.name} plan in --source (${planNames(service).join(', ')}): commercial use depends on it`);
  }
  return warnings;
}

// Shows the level, what it prohibits and the files that break it; --level, --prohibit and --allow change it.
// A human's decision.
function changePolicy(projectDir: string, level: string | undefined, prohibit: string | undefined, allow: string | undefined): void {
  const manifest = readManifest(projectDir);
  if (level !== undefined || prohibit !== undefined || allow !== undefined) {
    applyPolicyChange(manifest, { level, prohibit, allow });
    writeManifest(projectDir, manifest);
  }
  printPolicy(manifest);
}

function printPolicy(manifest: Manifest): void {
  const prohibited = prohibitedConditions(manifest);
  const counts: Record<string, number> = {};
  const breaking: string[] = [];
  for (const record of manifest.assets) {
    for (const condition of conditionsOf(record)) counts[condition] = (counts[condition] ?? 0) + 1;
    const broken = brokenConditions(record, prohibited);
    if (broken.length > 0) breaking.push(`  ${record.file}: ${conditionLabels(broken)}`);
  }
  const extra = manifest.prohibit.length > 0 ? `, also ruling out ${manifest.prohibit.join(', ')}` : '';
  const allowed = manifest.allow.length > 0 ? `, accepting ${manifest.allow.join(', ')}` : '';
  const level = manifest.level ? LEVELS[manifest.level].name : 'level not set';
  console.log(`this project: ${level}${extra}${allowed}   (levels: ${Object.keys(LEVELS).join(', ')})`);
  console.log('  ✕ doesn\'t fit, ✓ fits                                files');
  for (const [condition, label] of Object.entries(CONDITIONS)) {
    const mark = prohibited.includes(condition) ? '✕' : '✓';
    console.log(`  ${mark} ${condition.padEnd(20)} ${label.padEnd(30)} ${counts[condition] ?? 0}`);
  }
  if (manifest.forbidden.length > 0) console.log(`licences ruled out by name: ${manifest.forbidden.join(', ')}`);
  console.log(breaking.length === 0 ? 'every file fits' : `${breaking.length} ${breaking.length === 1 ? 'file doesn\'t' : 'files don\'t'} fit:\n${breaking.join('\n')}`);
}

function removeFile(projectDir: string, file: string): void {
  const manifest = readManifest(projectDir);
  const relativePath = projectPath(projectDir, file);
  if (!removeRecord(manifest, relativePath)) {
    console.log(`${relativePath} had no record`);
    return;
  }
  writeManifest(projectDir, manifest);
  console.log(`removed ${relativePath}`);
}

async function checkProject(projectDir: string, online: boolean): Promise<void> {
  const manifest = readManifest(projectDir);
  const problems: Problem[] = findProblems(projectDir, manifest);
  if (online) {
    problems.push(...(await findOnlineProblems(manifest, projectDir)));
  }
  const counts: Record<Demands, number> = { few: 0, some: 0, limits: 0, unknown: 0 };
  for (const record of manifest.assets) {
    counts[recordTerms(record).demands]++;
  }
  console.log(`${manifest.assets.length} files: ${counts.few} with few conditions, ${counts.some} with conditions, ` +
    `${counts.limits} limiting use, ${counts.unknown} with unknown terms`);
  const unreviewed = manifest.assets.length - reviewedCount(manifest);
  if (unreviewed > 0) console.log(`${unreviewed} not reviewed by a person yet (review <file> once you have checked it)`);
  if (problems.length === 0) {
    console.log('ok: every file is recorded, unchanged and fits this project');
    return;
  }
  for (const problem of problems) {
    console.log(`✗ ${problem.file}: ${problem.message}\n    fix: ${problem.fix}`);
  }
  console.log(`${problems.length} ${problems.length === 1 ? 'problem' : 'problems'}`);
  process.exitCode = 1;
}

function requireFiles(files: string[]): string[] {
  if (files.length === 0) {
    throw new Error(USAGE);
  }
  return files;
}

function reviewedCount(manifest: Manifest): number {
  let count = 0;
  for (const record of manifest.assets) {
    if (record.reviewed) count++;
  }
  return count;
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
