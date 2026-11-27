// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// The services files come from and what their terms say, read from services.json next to this tool.
// A source URL finds its service by host; a text source ("ElevenLabs sound effects, Starter plan") by the service's name.
// Terms change, so every service carries the date someone last read them; past that by STALE_AFTER_DAYS, nothing is applied.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Permission } from './licenses.ts';

// A licence a site gives its own files (Pixabay Content License, Mixkit Stock Music Free License): records store its id.
export interface SiteLicense {
  id: string;
  label: string;
  url: string;
  credit: boolean;
  commercial: Permission;
  changes: Permission;
  restrictions: string[];
}

// What a generator's plan allows. `names` are the words that name it in a source ('starter', 'free plan');
// a plan without names holds for every plan, or for any the source doesn't name.
export interface Plan {
  names: string[];
  commercial: Permission;
  changes: Permission;
  credit: boolean;
  restrictions: string[];
}

export interface Service {
  name: string;
  aliases: string[]; // other names a text source may use: 'ChatGPT' for OpenAI
  hosts: string[]; // domains of its pages and downloads; subdomains match too, the most specific wins
  terms: string; // its terms or licence page
  checked: string; // YYYY-MM-DD: when someone last read the terms and updated this entry
  licenses: SiteLicense[]; // its own licences; with exactly one and no `offers`, every file from it has that one
  offers?: string[]; // each file has its own licence: the ids its files can carry
  exceptions?: string[]; // licences a file from a single-licence site may carry instead (see `verify`), e.g. CC0 on Pixabay
  where?: string; // where a file's page shows its licence
  verify?: string; // what to look at on the file's page before trusting the default
  plans?: Plan[]; // generated media: what each plan allows, checked in order
  restrictions: string[]; // apply to every file from it
}

const SERVICES_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'services.json');
const STALE_AFTER_DAYS = 183;
const PERMISSIONS = ['yes', 'no', 'check'];
const SERVICES = loadServices();
let projectServices: Service[] = [];

// A project's own services, from `services` in its licenses.json: a company stock library, a bought licence.
// readManifest sets them, and every command and page request goes through it; they come before the tool's own.
export function setProjectServices(entries: Service[]): void {
  const services: Service[] = [];
  for (const entry of entries) services.push(validService(entry, 'licenses.json'));
  projectServices = services;
}

export function allServices(): Service[] {
  return [...projectServices, ...SERVICES];
}

// The service with the most specific match: 'plus.unsplash.com' is Unsplash+, not Unsplash.
export function findService(source: string): Service | undefined {
  const host = hostOf(source);
  let best: Service | undefined;
  let bestLength = 0;
  for (const service of allServices()) {
    const length = host ? hostMatchLength(service, host) : nameMatchLength(service, source);
    if (length > bestLength) {
      best = service;
      bestLength = length;
    }
  }
  return best;
}

// The licence every file from a single-licence site has; only from a URL on the site itself
// (a text source merely mentioning Pixabay sets nothing).
export function singleLicense(service: Service): SiteLicense | undefined {
  return service.licenses.length === 1 && !service.offers ? service.licenses[0] : undefined;
}

export function siteLicenseFor(source: string): SiteLicense | undefined {
  const service = hostOf(source) ? findService(source) : undefined;
  return service ? singleLicense(service) : undefined;
}

// Whether the entry was read recently enough to speak for a file fetched or made on this date.
export function termsCurrent(service: Service, date: string): boolean {
  const limit = new Date(service.checked);
  limit.setDate(limit.getDate() + STALE_AFTER_DAYS);
  return new Date(date) <= limit;
}

export function serviceWithLicense(id: string): Service | undefined {
  for (const service of allServices()) {
    if (siteLicenseIn(service, id)) return service;
  }
  return undefined;
}

export function siteLicense(id: string): SiteLicense | undefined {
  const service = serviceWithLicense(id);
  return service ? siteLicenseIn(service, id) : undefined;
}

export function siteLicenseIds(): string[] {
  const ids: string[] = [];
  for (const service of allServices()) {
    for (const license of service.licenses) ids.push(license.id);
  }
  return ids;
}

export function planIn(service: Service, source: string): Plan | undefined {
  for (const plan of service.plans ?? []) {
    for (const name of plan.names) {
      if (containsWords(source, name)) return plan;
    }
  }
  for (const plan of service.plans ?? []) {
    if (plan.names.length === 0) return plan;
  }
  return undefined;
}

export function planNames(service: Service): string[] {
  const names: string[] = [];
  for (const plan of service.plans ?? []) {
    if (plan.names.length > 0) names.push(plan.names[0]);
  }
  return names;
}

function siteLicenseIn(service: Service, id: string): SiteLicense | undefined {
  for (const license of service.licenses) {
    if (license.id === id) return license;
  }
  return undefined;
}

function hostMatchLength(service: Service, host: string): number {
  let longest = 0;
  for (const domain of service.hosts) {
    if (host === domain || host.endsWith(`.${domain}`)) longest = Math.max(longest, domain.length);
  }
  return longest;
}

function nameMatchLength(service: Service, text: string): number {
  let longest = 0;
  for (const name of [service.name, ...service.aliases]) {
    if (containsWords(text, name)) longest = Math.max(longest, name.length);
  }
  return longest;
}

// Whole words only, so 'pro' doesn't match 'prompt'.
function containsWords(text: string, words: string): boolean {
  const escaped = words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'iu').test(text);
}

function hostOf(source: string): string {
  if (!/^https?:\/\//i.test(source)) return '';
  try {
    return new URL(source).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function loadServices(): Service[] {
  const parsed = JSON.parse(readFileSync(SERVICES_PATH, 'utf8')) as { services: Service[] };
  const services: Service[] = [];
  for (const entry of parsed.services) services.push(validService(entry, 'services.json'));
  return services;
}

// A mistake in an entry stops the tool at once, rather than quietly giving a file the wrong terms.
function validService(entry: Service, where: string): Service {
  const service: Service = { ...entry, aliases: entry.aliases ?? [], licenses: entry.licenses ?? [], restrictions: entry.restrictions ?? [] };
  const problem = entryProblem(service);
  if (problem) throw new Error(`${where}, service ${service.name ?? '(no name)'}: ${problem}`);
  return service;
}

function entryProblem(service: Service): string | undefined {
  if (!service.name || !Array.isArray(service.hosts) || !service.terms) return 'needs a name, hosts and a terms URL';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(service.checked ?? '')) return 'needs "checked": the date its terms were last read, like 2026-11-27';
  for (const license of service.licenses) {
    if (!license.id || !license.label || !license.url || !PERMISSIONS.includes(license.commercial) || !PERMISSIONS.includes(license.changes)) {
      return 'every licence needs id, label, url, and commercial/changes of yes, no or check';
    }
    license.restrictions = license.restrictions ?? [];
  }
  for (const plan of service.plans ?? []) {
    if (!PERMISSIONS.includes(plan.commercial) || !PERMISSIONS.includes(plan.changes)) {
      return 'every plan needs commercial/changes of yes, no or check';
    }
    plan.names = plan.names ?? [];
    plan.restrictions = plan.restrictions ?? [];
  }
  return undefined;
}
