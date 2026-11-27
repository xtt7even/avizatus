// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Licence families: how much each one asks of you, and what it obliges you to do. This is a summary of what the
// licences say, not legal advice: the licence's own text decides.
// Site licences (Pixabay, Unsplash …) come from services.json; recordTerms() adds what a file's service and plan change.
import type { AssetRecord } from './manifest.ts';
import { findService, planIn, serviceWithLicense, siteLicense, siteLicenseIds, termsCurrent } from './services.ts';
import type { Service, SiteLicense } from './services.ts';

// How much a licence asks: next to nothing, a condition to meet (a credit, a plan's terms), a limit on use
// (no commercial use, no edits, share-alike), or nobody knows yet.
export type Demands = 'few' | 'some' | 'limits' | 'unknown';

export const DEMAND_LABELS: Record<Demands, string> = {
  few: 'few conditions',
  some: 'conditions apply',
  limits: 'limits use',
  unknown: 'terms unknown',
};

export interface LicenseFamily {
  label: string;
  demands: Demands;
  credit: boolean; // the author must be credited wherever the file appears
  obligations: string[];
}

export type Permission = 'yes' | 'no' | 'check';

// What a licence lets you do, for the "can I use this in an ad?" question. 'check' means it depends on terms
// the ledger doesn't hold: a generator's plan, a bought licence, or an unknown owner.
export interface LicensePermissions {
  commercial: Permission;
  changes: Permission;
  credit: boolean;
  shareAlike: boolean;
}

// Everything that holds for one file: its licence's terms, narrowed by the service and plan it came from.
export interface Terms extends LicensePermissions {
  label: string;
  demands: Demands;
  obligations: string[];
  url: string; // '' when the licence has no page
  service: string; // '' when it came from no known service
  serviceChecked: string; // when that service's terms were last read, YYYY-MM-DD
  grantedBy: string; // the site whose own licence this is, granted on the uploader's word; '' otherwise
}

// The ids `add --license` accepts; versions follow the source (CC-BY-2.0, CC-BY-4.0 …). Site licences include
// the project's own services, so this is read after licenses.json.
export function licenseIds(): string[] {
  return [
    'PD', 'CC0-1.0', 'CC-BY-<version>', 'CC-BY-SA-<version>', 'CC-BY-NC-<version>', 'CC-BY-ND-<version>',
    'OFL-1.1', ...siteLicenseIds(), 'own', 'generated', 'licensed', 'unknown',
  ];
}

const ATTRIBUTION = [
  'Credit the author',
  'Name the licence and link to it',
  'Say what you changed (cropped, recoloured, animated …)',
  "Don't suggest the author endorses you",
];
const LABEL_AI = 'Label AI-made media where the platform asks';

const PUBLIC_DOMAIN: LicenseFamily = { label: 'Public domain', demands: 'few', credit: false, obligations: [] };
const CC0: LicenseFamily = { label: 'CC0', demands: 'few', credit: false, obligations: [] };
const OWN: LicenseFamily = { label: 'Own work', demands: 'few', credit: false, obligations: [] };
const OFL: LicenseFamily = { label: 'SIL Open Font License', demands: 'few', credit: false, obligations: ['Ship the licence text with the font files', "Don't sell the font on its own"] };
const CC_BY: LicenseFamily = { label: 'CC BY', demands: 'some', credit: true, obligations: ATTRIBUTION };
const GENERATED: LicenseFamily = {
  label: 'AI-generated',
  demands: 'some',
  credit: false,
  obligations: ["Follow the generator's terms: commercial use may need a paid plan", LABEL_AI],
};
const LICENSED: LicenseFamily = { label: 'Licensed', demands: 'some', credit: false, obligations: ['Stay inside what was bought: media, territory, term, seats'] };
const CC_BY_SA: LicenseFamily = { label: 'CC BY-SA', demands: 'limits', credit: true, obligations: [...ATTRIBUTION, 'Release whatever you build from it under the same licence'] };
const CC_BY_NC: LicenseFamily = { label: 'CC BY-NC', demands: 'limits', credit: true, obligations: [...ATTRIBUTION, 'No commercial use: ads, promotion and paid products all count'] };
const CC_BY_ND: LicenseFamily = { label: 'CC BY-ND', demands: 'limits', credit: true, obligations: [...ATTRIBUTION, 'No changes at all: no crops, edits or animation'] };
const UNKNOWN: LicenseFamily = { label: 'Unknown', demands: 'unknown', credit: false, obligations: ['Find the owner and the licence before publishing'] };

export function licenseFamily(license: string): LicenseFamily {
  const site = siteLicense(license);
  if (site) return { label: site.label, demands: siteDemands(site), credit: site.credit, obligations: site.restrictions };
  if (license === 'PD' || license.startsWith('PD-')) return PUBLIC_DOMAIN;
  if (license.startsWith('CC0')) return CC0;
  if (license.startsWith('CC-BY-NC')) return CC_BY_NC;
  if (license.startsWith('CC-BY-ND')) return CC_BY_ND;
  if (license.startsWith('CC-BY-SA')) return CC_BY_SA;
  if (license.startsWith('CC-BY-')) return CC_BY;
  if (license.startsWith('OFL')) return OFL;
  if (license === 'own') return OWN;
  if (license === 'generated') return GENERATED;
  if (license === 'licensed') return LICENSED;
  return UNKNOWN;
}

export function licensePermissions(license: string): LicensePermissions {
  const site = siteLicense(license);
  if (site) return { commercial: site.commercial, changes: site.changes, credit: site.credit, shareAlike: false };
  const family = licenseFamily(license);
  const termsElsewhere = family === GENERATED || family === LICENSED || family === UNKNOWN;
  return {
    commercial: license.includes('-NC') ? 'no' : termsElsewhere ? 'check' : 'yes',
    changes: license.includes('-ND') ? 'no' : termsElsewhere ? 'check' : 'yes',
    credit: family.credit,
    shareAlike: license.includes('-SA'),
  };
}

// The licence's terms, plus the restrictions of the service the file came from; for generated media,
// the plan named in the source decides commercial use and credit.
export function recordTerms(record: AssetRecord): Terms {
  const family = licenseFamily(record.license);
  const terms: Terms = {
    ...licensePermissions(record.license),
    label: licenseLabel(record.license),
    demands: family.demands,
    obligations: family.obligations,
    url: licenseUrl(record.license) ?? '',
    service: '',
    serviceChecked: '',
    grantedBy: '',
  };
  const service = serviceWithLicense(record.license) ?? findService(record.source);
  if (!service || !serviceApplies(service, record.license)) return terms;
  terms.service = service.name;
  terms.serviceChecked = service.checked;
  if (siteLicense(record.license)) terms.grantedBy = service.name;
  if (service.plans && termsCurrent(service, record.retrieved)) applyPlan(terms, service, record.source);
  terms.obligations = [...terms.obligations, ...service.restrictions];
  return terms;
}

// A site's terms hold for files under one of its licences or any it offers, a generator's only for generated media;
// a text source that merely mentions a service ("after a Pixabay photo") changes nothing.
function serviceApplies(service: Service, license: string): boolean {
  if (siteLicense(license) && serviceWithLicense(license) === service) return true;
  if (service.plans) return license === 'generated';
  return service.offers !== undefined;
}

// With no plan named in the source, commercial use stays to be checked.
function applyPlan(terms: Terms, service: Service, source: string): void {
  const plan = planIn(service, source);
  if (!plan) return;
  terms.commercial = plan.commercial;
  terms.changes = plan.changes;
  terms.credit = plan.credit;
  terms.obligations = [...plan.restrictions, LABEL_AI];
  if (plan.commercial === 'no') terms.demands = 'limits';
}

// A site licence that rules something out limits use; one that asks for a credit or leaves a question has conditions.
function siteDemands(site: SiteLicense): Demands {
  if (site.commercial === 'no' || site.changes === 'no') return 'limits';
  if (site.credit || site.commercial === 'check' || site.changes === 'check') return 'some';
  return 'few';
}

// 'CC-BY-SA-4.0' → 'CC BY-SA 4.0', the way the licence names itself.
export function licenseLabel(license: string): string {
  const creativeCommons = license.match(/^CC-(BY(?:-(?:SA|NC|ND))*)-([\d.]+)$/);
  if (creativeCommons) return `CC ${creativeCommons[1]} ${creativeCommons[2]}`;
  if (license === 'CC0-1.0') return 'CC0';
  return licenseFamily(license).label;
}

export function licenseUrl(license: string): string | undefined {
  const site = siteLicense(license);
  if (site) return site.url;
  const creativeCommons = license.match(/^CC-(BY(?:-(?:SA|NC|ND))*)-([\d.]+)$/);
  if (creativeCommons) return `https://creativecommons.org/licenses/${creativeCommons[1].toLowerCase()}/${creativeCommons[2]}/`;
  if (license === 'CC0-1.0') return 'https://creativecommons.org/publicdomain/zero/1.0/';
  if (license.startsWith('OFL')) return 'https://openfontlicense.org/';
  return undefined;
}

// A licence as Commons, EXIF, an audio tag or a creativecommons.org link writes it ('CC BY-SA 4.0',
// 'Copyright 2019 X, CC BY 4.0') → the id used here ('CC-BY-SA-4.0').
export function normalizeLicense(text: string): string | undefined {
  const value = text.trim();
  if (/\bcc0\b|publicdomain\/zero/i.test(value)) return 'CC0-1.0';
  if (/^public domain|^pd\b|publicdomain\/mark/i.test(value)) return 'PD';
  const name = value.match(/\bCC[ -](BY(?:[ -](?:SA|NC|ND))*)[ -](\d(?:\.\d)?)/i);
  if (name) return `CC-${name[1].toUpperCase().replaceAll(' ', '-')}-${fullVersion(name[2])}`;
  const link = value.match(/creativecommons\.org\/licenses\/([a-z-]+)\/(\d(?:\.\d)?)/i);
  if (link) return `CC-${link[1].toUpperCase()}-${fullVersion(link[2])}`;
  return undefined;
}

const WORD_IDS = ['own', 'generated', 'licensed', 'unknown'];
const KNOWN_ID = /^(PD(-[\w.-]+)?|CC0-1\.0|CC-BY(-(SA|NC|ND))*-\d\.\d|OFL-1\.1|own|generated|licensed|unknown)$/;

// What a person or an agent typed → a valid id ('CC BY 4.0' and 'cc-by-4.0' both → 'CC-BY-4.0'); anything else is refused,
// so a typo can't slip into the ledger looking like a licence.
export function parseLicense(input: string): string | undefined {
  if (isKnownLicense(input)) return input;
  const word = input.trim().toLowerCase();
  if (WORD_IDS.includes(word)) return word;
  for (const id of siteLicenseIds()) {
    if (word === id.toLowerCase()) return id;
  }
  const normalized = normalizeLicense(input);
  return normalized && KNOWN_ID.test(normalized) ? normalized : undefined;
}

export function isKnownLicense(license: string): boolean {
  return KNOWN_ID.test(license) || serviceWithLicense(license) !== undefined;
}

// Creative Commons versions are always written with a decimal: 4 → 4.0.
function fullVersion(version: string): string {
  return version.includes('.') ? version : `${version}.0`;
}

// 'CC-BY-SA' in a list covers every version of it.
export function licenseMatches(license: string, entries: string[]): boolean {
  for (const entry of entries) {
    if (license === entry || license.startsWith(`${entry}-`)) return true;
  }
  return false;
}

export function isForbidden(license: string, forbidden: string[]): boolean {
  return licenseMatches(license, forbidden);
}
