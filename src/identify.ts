// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// What can be learned about a file without asking anyone: its hashes, the metadata embedded in it,
// and what Wikimedia Commons says about it, found by its source URL or by being the identical original.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { extname } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { normalizeLicense } from './licenses.ts';

const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
// Commons asks for an identifying agent; it must never carry anyone's personal email.
const USER_AGENT = 'avizatus/0.1 (local licence ledger)';
const COMMONS_ATTEMPTS = 4;
const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff', '.gif', '.avif', '.heic'];
const MEDIA_EXTENSIONS = ['.mp3', '.wav', '.ogg', '.oga', '.opus', '.flac', '.m4a', '.aac', '.mp4', '.mov', '.webm'];

export interface FileFacts {
  sha256: string;
  sha1: string; // what Commons indexes originals by
  modified: string; // YYYY-MM-DD: for a downloaded file, close to when it was downloaded
}

export interface FoundLicense {
  from: 'commons' | 'embedded';
  license?: string;
  author?: string;
  source?: string;
  title?: string;
}

interface EmbeddedTags {
  author: string;
  rights: string; // a copyright or rights statement, which sometimes names the licence
  licenseLink: string;
}

interface FfprobeOutput {
  format?: { tags?: Record<string, string> };
}

interface CommonsMetadataField {
  value: string;
}

interface CommonsPage {
  title: string;
  missing?: boolean;
  imageinfo?: { descriptionurl: string; extmetadata?: Record<string, CommonsMetadataField> }[];
}

interface CommonsResponse {
  query?: { pages?: CommonsPage[]; allimages?: { title: string }[] };
}

// The page re-checks every few seconds; a file is only hashed again when its size or modification time moves.
const hashCache = new Map<string, { size: number; modified: number; sha256: string }>();

export function currentSha256(path: string): string {
  const stat = statSync(path);
  const cached = hashCache.get(path);
  if (cached && cached.size === stat.size && cached.modified === stat.mtimeMs) return cached.sha256;
  const sha256 = createHash('sha256').update(readFileSync(path)).digest('hex');
  hashCache.set(path, { size: stat.size, modified: stat.mtimeMs, sha256 });
  return sha256;
}

export function fileFacts(path: string): FileFacts {
  const bytes = readFileSync(path);
  return {
    sha256: createHash('sha256').update(bytes).digest('hex'),
    sha1: createHash('sha1').update(bytes).digest('hex'),
    modified: statSync(path).mtime.toISOString().slice(0, 10),
  };
}

// Metadata inside the file: EXIF/XMP for images (ImageMagick), tags for audio and video (ffprobe).
// Cameras and music tools often write the author; a licence is rarely there.
export function embeddedLicense(path: string): FoundLicense | undefined {
  const extension = extname(path).toLowerCase();
  let tags: EmbeddedTags;
  if (IMAGE_EXTENSIONS.includes(extension)) {
    tags = imageTags(path);
  } else if (MEDIA_EXTENSIONS.includes(extension)) {
    tags = mediaTags(path);
  } else {
    return undefined;
  }
  const license = normalizeLicense(tags.licenseLink) ?? normalizeLicense(tags.rights);
  if (!tags.author && !license) return undefined;
  return { from: 'embedded', author: tags.author || undefined, license };
}

function imageTags(path: string): EmbeddedTags {
  const exif = spawnSync('magick', ['identify', '-format', '%[EXIF:Artist]\n%[EXIF:Copyright]', `${path}[0]`], { encoding: 'utf8' });
  const xmp = spawnSync('magick', [`${path}[0]`, 'xmp:-'], { encoding: 'utf8' });
  const [artist, copyright] = (exif.status === 0 ? exif.stdout : '\n').split('\n');
  const packet = xmp.status === 0 ? xmp.stdout : '';
  return {
    author: cleanText(artist) || firstListItem(packet, 'dc:creator'),
    rights: cleanText(copyright) || firstListItem(packet, 'dc:rights'),
    licenseLink: xmlValue(packet, 'cc:license') || xmlValue(packet, 'xmpRights:WebStatement'),
  };
}

// ID3, Vorbis comments, MP4 atoms: ffprobe gives them all as one tag list.
function mediaTags(path: string): EmbeddedTags {
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format_tags', '-of', 'json', path], { encoding: 'utf8' });
  const raw = probe.status === 0 ? ((JSON.parse(probe.stdout) as FfprobeOutput).format?.tags ?? {}) : {};
  const tags: Record<string, string> = {};
  for (const key of Object.keys(raw)) {
    tags[key.toLowerCase()] = raw[key];
  }
  return {
    author: cleanText(tags.artist || tags.composer || tags.album_artist || tags.author),
    rights: cleanText(tags.copyright || tags.comment),
    licenseLink: tags.license || tags.wcop || '',
  };
}

// A Commons page or upload URL (including thumbnails) → 'File:Name.jpg'.
export function commonsTitle(url: string): string | undefined {
  let parsed: URL;
  let path: string;
  try {
    parsed = new URL(url);
    path = decodeURIComponent(parsed.pathname);
  } catch {
    return undefined;
  }
  if (parsed.hostname === 'commons.wikimedia.org') {
    const page = path.match(/^\/wiki\/(File:.+)$/);
    const title = page ? page[1] : parsed.searchParams.get('title');
    return title?.startsWith('File:') ? title.replaceAll('_', ' ') : undefined;
  }
  if (parsed.hostname === 'upload.wikimedia.org') {
    const original = path.match(/^\/wikipedia\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/]+)/);
    return original ? `File:${original[1].replaceAll('_', ' ')}` : undefined;
  }
  return undefined;
}

export async function commonsBySource(url: string): Promise<FoundLicense | undefined> {
  const title = commonsTitle(url);
  return title ? commonsByTitle(title) : undefined;
}

// Finds the Commons page of a file that was saved untouched; a crop or a thumbnail has a different hash.
export async function commonsBySha1(sha1: string): Promise<FoundLicense | undefined> {
  const response = await commonsQuery({ list: 'allimages', aisha1: sha1, ailimit: '1' });
  const match = response.query?.allimages?.[0];
  return match ? commonsByTitle(match.title) : undefined;
}

async function commonsByTitle(title: string): Promise<FoundLicense | undefined> {
  const response = await commonsQuery({ titles: title, prop: 'imageinfo', iiprop: 'url|extmetadata' });
  const page = response.query?.pages?.[0];
  const info = page?.imageinfo?.[0];
  if (!page || page.missing || !info) return undefined;
  const metadata = info.extmetadata ?? {};
  return {
    from: 'commons',
    title: workTitle(cleanText(metadata.ObjectName?.value) || page.title),
    source: info.descriptionurl,
    author: cleanText(metadata.Artist?.value).replace(/^No machine-readable author provided\.\s*/i, '') || undefined,
    license: normalizeLicense(metadata.LicenseShortName?.value ?? '') ?? normalizeLicense(metadata.LicenseUrl?.value ?? ''),
  };
}

// 'File:Old harbour (26559782835).jpg' → 'Old harbour': no namespace, no extension, no Flickr photo number.
function workTitle(name: string): string {
  return name.replace(/^File:/, '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/\s*\(\d{6,}\)$/, '').trim();
}

// Commons rate-limits bursts with 429; wait as long as it asks (or a little longer each time) and retry.
async function commonsQuery(params: Record<string, string>): Promise<CommonsResponse> {
  const query = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', ...params });
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(`${COMMONS_API}?${query}`, { headers: { 'User-Agent': USER_AGENT } });
    if (response.status === 429 && attempt < COMMONS_ATTEMPTS) {
      const seconds = Number(response.headers.get('retry-after')) || attempt * 10;
      console.warn(`  (Commons asks to slow down; retrying in ${seconds}s)`);
      await sleep(seconds * 1000);
      continue;
    }
    if (!response.ok) {
      throw new Error(`Commons answered ${response.status}`);
    }
    return (await response.json()) as CommonsResponse;
  }
}

// Commons' author field is HTML, with a hidden machine-readable copy of the name; keep what a reader sees.
function cleanText(html: string | undefined): string {
  return (html ?? '')
    .replace(/<([a-z]+)[^>]*display:\s*none[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function firstListItem(packet: string, tag: string): string {
  const block = packet.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
  const item = block?.[1].match(/<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/);
  return cleanText(item?.[1]);
}

function xmlValue(packet: string, tag: string): string {
  const attribute = packet.match(new RegExp(`${tag}(?:=|\\s+rdf:resource=)"([^"]+)"`));
  const element = packet.match(new RegExp(`<${tag}>([^<]+)</${tag}>`));
  return attribute?.[1] ?? element?.[1] ?? '';
}
