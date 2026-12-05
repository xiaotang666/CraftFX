export interface EffectManifestEntry {
  id: string;
  names: Record<string, string>;
  description?: Record<string, string>;
  type: "ring" | "beam";
  file: string;
  sha1?: string;
  author?: string;
  version?: string;
}

export interface EffectManifest {
  schemaVersion: number;
  updatedAt?: string;
  source?: string;
  effects: EffectManifestEntry[];
}

export interface EffectLibraryEntry {
  version: string;
  sha1: string;
  downloadedAt?: string;
}

export interface EffectLibraryIndex {
  effects: Record<string, EffectLibraryEntry>;
}

export type EffectDownloadStatus = "not-downloaded" | "downloaded" | "update";

export const EFFECTS_MANIFEST_URL =
  (import.meta.env.VITE_EFFECTS_MANIFEST_URL as string | undefined)?.trim() ||
  "https://raw.githubusercontent.com/xiaotang666/CraftFX/main/effects/manifest.json";

const EFFECT_ID_RE = /^[a-z0-9_]{1,64}$/;
const EFFECT_FILE_RE = /^[a-z0-9_][a-z0-9._-]*\.json$/i;
const SHA1_RE = /^[0-9a-f]{40}$/i;

function readString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function readStringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const record: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "string") {
      record[key] = item;
    }
  }
  return record;
}

export function parseEffectManifest(text: string): EffectManifest {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("manifest-invalid-json");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("manifest-invalid");
  }

  const raw = value as Record<string, unknown>;
  if (raw.schemaVersion !== 1) {
    throw new Error("manifest-unsupported-version");
  }
  if (!Array.isArray(raw.effects) || raw.effects.length === 0) {
    throw new Error("manifest-empty");
  }

  const seenIds = new Set<string>();
  const seenFiles = new Set<string>();
  const effects: EffectManifestEntry[] = raw.effects.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("manifest-invalid-entry");
    }
    const entry = item as Record<string, unknown>;
    const id = readString(entry.id).trim();
    const file = readString(entry.file).trim();
    const type = entry.type === "ring" || entry.type === "beam" ? entry.type : null;
    if (!EFFECT_ID_RE.test(id) || !EFFECT_FILE_RE.test(file) || !type) {
      throw new Error("manifest-invalid-entry");
    }
    if (
      file === "manifest.json" ||
      file === "index.json" ||
      file.includes("/") ||
      file.includes("\\") ||
      file.includes("..")
    ) {
      throw new Error("manifest-invalid-entry");
    }
    if (seenIds.has(id) || seenFiles.has(file)) {
      throw new Error("manifest-duplicate");
    }
    seenIds.add(id);
    seenFiles.add(file);

    const sha1 = readString(entry.sha1).trim();
    if (sha1 && !SHA1_RE.test(sha1)) {
      throw new Error("manifest-invalid-sha1");
    }

    return {
      id,
      names: readStringRecord(entry.names),
      description: readStringRecord(entry.description),
      type,
      file,
      sha1: sha1 ? sha1.toLowerCase() : undefined,
      author: readString(entry.author).trim() || undefined,
      version: readString(entry.version).trim() || undefined,
    };
  });

  return {
    schemaVersion: 1,
    updatedAt: readString(raw.updatedAt) || undefined,
    source: readString(raw.source) || undefined,
    effects,
  };
}

export function parseEffectIndex(value: unknown): EffectLibraryIndex {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { effects: {} };
  }
  const rawEffects = (value as Record<string, unknown>).effects;
  if (!rawEffects || typeof rawEffects !== "object" || Array.isArray(rawEffects)) {
    return { effects: {} };
  }

  const effects: Record<string, EffectLibraryEntry> = {};
  for (const [file, item] of Object.entries(rawEffects)) {
    if (
      file === "manifest.json" ||
      file === "index.json" ||
      !EFFECT_FILE_RE.test(file) ||
      !item ||
      typeof item !== "object" ||
      Array.isArray(item)
    ) {
      continue;
    }
    const entry = item as Record<string, unknown>;
    const sha1 = readString(entry.sha1).trim().toLowerCase();
    effects[file] = {
      version: readString(entry.version).trim(),
      sha1: SHA1_RE.test(sha1) ? sha1 : "",
      downloadedAt: readString(entry.downloadedAt).trim() || undefined,
    };
  }
  return { effects };
}

export function getEffectStatus(
  entry: EffectManifestEntry,
  index: EffectLibraryIndex,
): EffectDownloadStatus {
  const local = index.effects[entry.file];
  if (!local) return "not-downloaded";

  if (entry.sha1) {
    return local.sha1 === entry.sha1.toLowerCase() ? "downloaded" : "update";
  }
  if (entry.version && local.version !== entry.version) {
    return "update";
  }
  return "downloaded";
}

export function pickLocalized(
  record: Record<string, string> | undefined,
  language: "zh-CN" | "en",
  fallback = "",
): string {
  if (!record) return fallback;
  if (language === "zh-CN") {
    return record["zh-CN"] || record.zh || record.en || fallback;
  }
  return record.en || record["zh-CN"] || fallback;
}

export function effectFileUrl(manifestUrl: string, file: string): string {
  return new URL(file, manifestUrl).toString();
}

export async function sha1Hex(text: string): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("sha1-unavailable");
  }
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-1",
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function verifyEffectSha1(
  text: string,
  expected: string | undefined,
): Promise<void> {
  if (!expected) return;
  const actual = await sha1Hex(text);
  if (actual !== expected.toLowerCase()) {
    throw new Error("sha1-mismatch");
  }
}
