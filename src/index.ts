// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// What other tools import: read a project's register and turn its records into credits.
export { findRecord, readManifest } from './manifest.ts';
export type { AssetRecord, Manifest } from './manifest.ts';
export { attributionLine, creditLine } from './credits.ts';
export { isForbidden, licenseFamily, recordTerms } from './licenses.ts';
export { brokenConditions } from './policy.ts';
