/**
 * Question-image cache — pure planning logic.
 *
 * Gabriel's choice (2026-12-24): light bank in the app, images on
 * demand. Text stays tiny (~13.5 MB gz for ~35k questions, fetched
 * at runtime / 600-question offline pack); figures are NOT embedded
 * (~500 MB). Instead each figure downloads once, lazily, into a
 * permanent on-device cache keyed by a hash of its canonical URL,
 * so shared texto-base figures dedupe across bancas/editions and a
 * seen question works offline forever after.
 *
 * Budgets (measured estimates in docs/IMAGE-CACHE.md):
 * - whole cache cap 150 MB with LRU eviction (a heavy student sees
 *   ~2-3 figures per 10-question session at ~55 KB ≈ 150 KB/session,
 *   so the cap is years of study, not weeks);
 * - offline-pack figure prefetch budget 6 MB inside the existing
 *   12 MB pack cap (600 questions ≈ 150 figures; thumbnails where
 *   the host supports resizing, full figure otherwise);
 * - per-image ceiling 2 MB: anything larger is a scan, not a
 *   figure, and stays remote-only.
 */
import { isRenderableImageUrl, parseRichText } from "./rich-text-logic";

export const IMAGE_CACHE_MAX_BYTES = 150 * 1024 * 1024;
/**
 * Gabriel's exact budget (2026-12-24): ALL question text in the
 * app, at most 100 preinstalled/prefetched images, every other
 * figure downloaded on demand into the permanent cache.
 */
export const PREINSTALLED_IMAGE_MAX = 100;
export const IMAGE_PACK_PREFETCH_BUDGET_BYTES = 6 * 1024 * 1024;
/** Compressed text-bank seed ceiling (~35k questions ≈ 13.5 MB gz). */
export const TEXT_BANK_SEED_MAX_BYTES = 16 * 1024 * 1024;
export const IMAGE_MAX_BYTES = 2 * 1024 * 1024;
/** Assumed average optimized figure, for estimates only. */
export const IMAGE_EST_BYTES = 55 * 1024;
export const IMAGE_THUMB_EST_BYTES = 12 * 1024;

export type ImageVariant = "thumb" | "full";

/** Strip tracking params + fragment so the same figure dedupes. */
export function canonicalImageUrl(raw: string): string {
  const trimmed = raw.trim();
  try {
    const url = new URL(trimmed);
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|fbclid|gclid)/i.test(key)) url.searchParams.delete(key);
    }
    url.hash = "";
    return url.toString();
  } catch {
    return trimmed;
  }
}

/** Deterministic 64-bit-ish hash (two FNV-1a lanes) as hex. */
export function imageCacheKey(rawUrl: string): string {
  const url = canonicalImageUrl(rawUrl);
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x9e3779b9;
  for (let i = 0; i < url.length; i += 1) {
    const code = url.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = Math.imul(b ^ (code + i), 0x85ebca6b) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

export function imageExtension(rawUrl: string): string {
  const match = /\.(png|jpe?g|gif|webp|bmp|svg)(?:[?#].*)?$/i.exec(rawUrl.trim());
  const ext = (match?.[1] ?? "img").toLowerCase();
  return ext === "jpeg" ? "jpg" : ext;
}

export function imageCacheFileName(rawUrl: string, variant: ImageVariant): string {
  return `${imageCacheKey(rawUrl)}-${variant}.${imageExtension(rawUrl)}`;
}

/**
 * Resized-thumbnail URL where the host supports it natively
 * (Wikimedia thumbor, YouTube thumbs already small). Unknown hosts
 * return the original: we never route figures through a third-party
 * resizing proxy (privacy + a new dependency for the student).
 * Full variant is always the original — the banca's own file.
 */
/**
 * Hosted-figure URL forms in the wild: seed rows use the canonical
 * root form `main/<sha>.webp`, while content-pack rows (CEFET-MG,
 * 2026-12-30) use `main/figures/<sha>.webp`. Both name the same
 * figure; group 1 is the optional `figures/` segment, group 2 the
 * `<sha>.webp` file name. Anything else is not a hosted figure.
 */
const HOSTED_FIGURE_URL =
  /^https:\/\/raw\.githubusercontent\.com\/ImGxbs\/goStudy\/main\/(figures\/)?([0-9a-f]{64}\.webp)$/i;

/**
 * Mirror for goStudy-hosted figures (Gabriel 2026-12-24):
 * raw.githubusercontent rate-limits bursts (429 observed live), so a
 * failed primary download retries once through jsDelivr, which
 * serves the same public repo at the same path (root or figures/).
 * Other hosts have no mirror.
 */
export function hostedFigureMirrorUrl(rawUrl: string): string | null {
  const match = HOSTED_FIGURE_URL.exec(rawUrl.trim());
  return match
    ? `https://cdn.jsdelivr.net/gh/ImGxbs/goStudy@main/${match[1] ?? ""}${match[2]}`
    : null;
}

/**
 * Base64-text fallback for hosted figures (Gabriel, 2026-12-24:
 * host them somewhere, no manual upload). The GitHub connector
 * only writes UTF-8 text and corrupts binary, and no
 * Cloudflare/Dropbox/Vercel account is connected, so the 134
 * figures that were not already live as root .webp files are
 * hosted as `figures/<sha>.webp.b64.txt` in the same public repo;
 * the cache service fetches the text, decodes it and stores the
 * real WebP bytes. Seed URLs stay the canonical root .webp form.
 */
export function hostedFigureB64Urls(rawUrl: string): string[] {
  const match = HOSTED_FIGURE_URL.exec(rawUrl.trim());
  if (!match) return [];
  // The base64 copy always lives under figures/, whichever form
  // (root or figures/) the row used to name the figure.
  return [
    `https://raw.githubusercontent.com/ImGxbs/goStudy/main/figures/${match[2]}.b64.txt`,
    `https://cdn.jsdelivr.net/gh/ImGxbs/goStudy@main/figures/${match[2]}.b64.txt`,
  ];
}

/** True when bytes look like a raster image, not an HTML error page. */
export function hasImageMagicBytes(bytes: readonly number[]): boolean {
  const [a, b, c, d] = bytes;
  if (a === 0x89 && b === 0x50 && c === 0x4e && d === 0x47) return true; // PNG
  if (a === 0xff && b === 0xd8 && c === 0xff) return true; // JPEG
  if (a === 0x47 && b === 0x49 && c === 0x46 && d === 0x38) return true; // GIF
  if (a === 0x42 && b === 0x4d) return true; // BMP
  // WebP: RIFF....WEBP
  return (
    a === 0x52 && b === 0x49 && c === 0x46 && d === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  );
}

export function imageVariantUrl(rawUrl: string, variant: ImageVariant): string {
  const url = canonicalImageUrl(rawUrl);
  if (variant === "full") return url;
  const wiki = /^(https:\/\/upload\.wikimedia\.org\/wikipedia\/[^/]+\/)((?:[0-9a-f]\/[0-9a-f]{2}\/)(.+))$/i.exec(url);
  if (wiki && !url.includes("/thumb/")) {
    return `${wiki[1]}thumb/${wiki[2]}/480px-${wiki[3]}`;
  }
  return url;
}

/** Every figure URL embedded in a question's texts, deduped. */
export function extractImageUrls(texts: readonly (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const text of texts) {
    if (!text) continue;
    for (const segment of parseRichText(text)) {
      if (segment.kind !== "image") continue;
      const key = imageCacheKey(segment.url);
      if (seen.has(key)) continue;
      seen.add(key);
      urls.push(segment.url);
    }
  }
  return urls;
}

export interface CachedImageEntry {
  fileName: string;
  bytes: number;
  /** Epoch ms of last use (file mtime); oldest evicts first. */
  lastUsedAt: number;
}

/**
 * LRU eviction plan: file names to delete so total <= cap.
 * `protectFileName` (the figure just downloaded / on screen) is
 * never evicted, even if it alone exceeds the cap.
 */
export function planImageEviction(
  entries: readonly CachedImageEntry[],
  capBytes = IMAGE_CACHE_MAX_BYTES,
  protectFileName?: string,
): string[] {
  let total = entries.reduce((sum, entry) => sum + entry.bytes, 0);
  if (total <= capBytes) return [];
  const oldestFirst = [...entries].sort((x, y) => x.lastUsedAt - y.lastUsedAt);
  const evict: string[] = [];
  for (const entry of oldestFirst) {
    if (total <= capBytes) break;
    if (entry.fileName === protectFileName) continue;
    evict.push(entry.fileName);
    total -= entry.bytes;
  }
  return evict;
}

/** How many pack figures fit the prefetch budget (estimate-based). */
export function packPrefetchRoom(alreadyBytes: number, alreadyCount = 0): number {
  const remaining = IMAGE_PACK_PREFETCH_BUDGET_BYTES - Math.max(0, alreadyBytes);
  const byBytes = Math.max(0, Math.floor(remaining / IMAGE_THUMB_EST_BYTES));
  return Math.min(byBytes, Math.max(0, PREINSTALLED_IMAGE_MAX - alreadyCount));
}

export interface PreinstallCandidate {
  url: string;
  /** Official bank first; unofficial only fills leftover slots. */
  official: boolean;
  /** Lower = closer to the student's track/subject. */
  trackRank: number;
}

/**
 * Choose the <=100 preinstalled figures: deduped by hash, official
 * first, then track relevance. Everything else is on-demand.
 */
export function selectPreinstalledImages(
  candidates: readonly PreinstallCandidate[],
  limit = PREINSTALLED_IMAGE_MAX,
): string[] {
  const seen = new Set<string>();
  const unique = candidates.filter((candidate) => {
    const key = imageCacheKey(candidate.url);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return unique
    .sort(
      (a, b) =>
        Number(b.official) - Number(a.official) ||
        a.trackRank - b.trackRank ||
        a.url.localeCompare(b.url),
    )
    .slice(0, Math.max(0, Math.min(limit, PREINSTALLED_IMAGE_MAX)))
    .map((candidate) => candidate.url);
}

/** Validate a bundled seed against Gabriel's budget. */
export function seedBudgetCheck(input: {
  textSeedBytes: number;
  preinstalledImageCount: number;
  preinstalledImageBytes: number;
}): { ok: boolean; totalBytes: number; problems: string[] } {
  const problems: string[] = [];
  if (input.textSeedBytes > TEXT_BANK_SEED_MAX_BYTES) problems.push("text-seed-over-16mb");
  if (input.preinstalledImageCount > PREINSTALLED_IMAGE_MAX) problems.push("over-100-images");
  if (input.preinstalledImageBytes > IMAGE_PACK_PREFETCH_BUDGET_BYTES)
    problems.push("images-over-6mb");
  return {
    ok: problems.length === 0,
    totalBytes: input.textSeedBytes + input.preinstalledImageBytes,
    problems,
  };
}

/** Estimated on-device size of the light design, for UI/docs. */
export function estimateLightBankBytes(input: {
  packQuestions: number;
  packFigures: number;
  cachedFigures: number;
}): { textBytes: number; packFigureBytes: number; cacheBytes: number; totalBytes: number } {
  const textBytes = input.packQuestions * 1536;
  const packFigureBytes = Math.min(
    IMAGE_PACK_PREFETCH_BUDGET_BYTES,
    input.packFigures * IMAGE_THUMB_EST_BYTES,
  );
  const cacheBytes = Math.min(IMAGE_CACHE_MAX_BYTES, input.cachedFigures * IMAGE_EST_BYTES);
  return { textBytes, packFigureBytes, cacheBytes, totalBytes: textBytes + packFigureBytes + cacheBytes };
}

/* ------------------------------------------------------------------ */
/* On-demand load + session prefetch decisions (pure)                  */
/*                                                                     */
/* Gabriel (2026-12-24): figures are hosted externally and download   */
/* on demand — NO preinstalled images. A figure on screen downloads   */
/* once into the cache and renders from that download; proactive      */
/* session prefetch is stricter (unmetered only by default) so it     */
/* never burns a mobile-data franchise for questions not yet seen.    */
/* ------------------------------------------------------------------ */

/** Hard cap on proactive session-prefetch downloads per session. */
export const SESSION_PREFETCH_MAX_IMAGES = 40;

export type ImageLoadDecision = "cached" | "download" | "tap-to-load";

/**
 * What a figure on screen should do:
 * - already cached -> render the local file, no network;
 * - data saver blocks automatic fills (Wi-Fi-only on, not on Wi-Fi)
 *   and the student has not asked -> tap-to-load placeholder;
 * - otherwise (or after an explicit tap/retry) -> download once
 *   into the cache and render from that result.
 */
export function decideImageLoad(input: {
  cached: boolean;
  dataSaverBlocked: boolean;
  userRequested?: boolean | undefined;
}): ImageLoadDecision {
  if (input.cached) return "cached";
  if (input.dataSaverBlocked && !input.userRequested) return "tap-to-load";
  return "download";
}

/**
 * Proactive session prefetch gate: never when data saver blocks
 * fills, and by default only on unmetered networks (Wi-Fi/Ethernet).
 * `allowMetered` is an explicit caller opt-in (e.g. a manual action);
 * the automatic session hook never sets it.
 */
export function shouldPrefetchSessionImages(input: {
  dataSaverBlocked: boolean;
  unmetered: boolean;
  allowMetered?: boolean | undefined;
}): boolean {
  if (input.dataSaverBlocked) return false;
  return input.unmetered || input.allowMetered === true;
}

/**
 * Ordered, deduped figure URLs to prefetch for a session: figures
 * embedded in the session texts (prompt + alternatives + explanation
 * texts as passed in), skipping anything already cached, capped so a
 * 60-question simulado cannot queue an unbounded download storm.
 */
export function planSessionPrefetchUrls(
  texts: readonly (string | null | undefined)[],
  isCached: (url: string) => boolean,
  limit: number = SESSION_PREFETCH_MAX_IMAGES,
): string[] {
  const cap = Math.max(0, Math.min(Math.trunc(limit) || 0, SESSION_PREFETCH_MAX_IMAGES));
  return extractImageUrls(texts)
    .filter((url) => isRenderableImageUrl(url) && !isCached(url))
    .slice(0, cap);
}
