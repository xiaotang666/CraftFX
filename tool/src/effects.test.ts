import { describe, expect, it } from "vitest";
import {
  effectFileUrl,
  getEffectStatus,
  parseEffectIndex,
  parseEffectManifest,
  pickLocalized,
  sha1Hex,
  verifyEffectSha1,
} from "./effects";
import type { EffectManifestEntry } from "./effects";

const SHA = "a".repeat(40);

function manifestValue() {
  const effects: EffectManifestEntry[] = [
    {
      id: "healing_aura",
      names: { "zh-CN": "治愈光环", en: "Healing Aura" },
      description: { "zh-CN": "青色光环", en: "Cyan ring" },
      type: "ring",
      file: "healing_aura.json",
      sha1: SHA,
      author: "xiaotang666",
      version: "1.0.0",
    },
  ];
  return {
    schemaVersion: 1,
    updatedAt: "2026-12-05",
    source: "https://github.com/xiaotang666/CraftFX",
    effects,
  };
}

describe("parseEffectManifest", () => {
  it("parses a valid manifest and normalizes fields", () => {
    const manifest = parseEffectManifest(JSON.stringify(manifestValue()));
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.effects).toHaveLength(1);
    expect(manifest.effects[0]).toMatchObject({
      id: "healing_aura",
      type: "ring",
      file: "healing_aura.json",
      sha1: SHA,
      version: "1.0.0",
      author: "xiaotang666",
    });
  });

  it("rejects malformed or unsupported manifests", () => {
    expect(() => parseEffectManifest("not json")).toThrow("manifest-invalid-json");
    expect(() =>
      parseEffectManifest(JSON.stringify({ schemaVersion: 2, effects: [] })),
    ).toThrow("manifest-unsupported-version");
    expect(() =>
      parseEffectManifest(JSON.stringify({ schemaVersion: 1, effects: [] })),
    ).toThrow("manifest-empty");
    expect(() => parseEffectManifest("[]")).toThrow("manifest-invalid");
  });

  it("rejects invalid entries and duplicate files", () => {
    const invalid = manifestValue();
    invalid.effects[0].id = "Bad-ID";
    expect(() => parseEffectManifest(JSON.stringify(invalid))).toThrow(
      "manifest-invalid-entry",
    );

    const traversal = manifestValue();
    traversal.effects[0].file = "../escape.json";
    expect(() => parseEffectManifest(JSON.stringify(traversal))).toThrow(
      "manifest-invalid-entry",
    );

    const badHash = manifestValue();
    badHash.effects[0].sha1 = "xyz";
    expect(() => parseEffectManifest(JSON.stringify(badHash))).toThrow(
      "manifest-invalid-sha1",
    );

    const duplicate = manifestValue();
    duplicate.effects.push({ ...duplicate.effects[0] });
    expect(() => parseEffectManifest(JSON.stringify(duplicate))).toThrow(
      "manifest-duplicate",
    );
  });
});

describe("parseEffectIndex", () => {
  it("keeps valid entries and drops unsafe or malformed ones", () => {
    const index = parseEffectIndex({
      effects: {
        "healing_aura.json": {
          version: "1.0.0",
          sha1: "B".repeat(40),
          downloadedAt: "2026-12-05T00:00:00Z",
        },
        "manifest.json": { version: "1", sha1: SHA },
        "bad.txt": { version: "1", sha1: SHA },
        "beam_bolt.json": { version: "1", sha1: "not-a-hash" },
      },
    });

    expect(index.effects["healing_aura.json"]).toEqual({
      version: "1.0.0",
      sha1: "b".repeat(40),
      downloadedAt: "2026-12-05T00:00:00Z",
    });
    expect(index.effects["manifest.json"]).toBeUndefined();
    expect(index.effects["bad.txt"]).toBeUndefined();
    expect(index.effects["beam_bolt.json"].sha1).toBe("");
  });

  it("returns an empty index for invalid input", () => {
    expect(parseEffectIndex(null)).toEqual({ effects: {} });
    expect(parseEffectIndex("bad")).toEqual({ effects: {} });
    expect(parseEffectIndex({ effects: [] })).toEqual({ effects: {} });
  });
});

describe("getEffectStatus", () => {
  const entry = manifestValue().effects[0];

  it("detects missing, downloaded and update states", () => {
    expect(getEffectStatus(entry, { effects: {} })).toBe("not-downloaded");
    expect(
      getEffectStatus(entry, {
        effects: { "healing_aura.json": { version: "1.0.0", sha1: SHA } },
      }),
    ).toBe("downloaded");
    expect(
      getEffectStatus(entry, {
        effects: { "healing_aura.json": { version: "1.0.0", sha1: "b".repeat(40) } },
      }),
    ).toBe("update");
    expect(
      getEffectStatus(entry, {
        effects: { "healing_aura.json": { version: "1.0.0", sha1: "" } },
      }),
    ).toBe("update");
  });

  it("falls back to version comparison when manifest has no sha1", () => {
    const versioned = { ...entry, sha1: undefined };
    expect(
      getEffectStatus(versioned, {
        effects: { "healing_aura.json": { version: "0.9.0", sha1: "" } },
      }),
    ).toBe("update");
    expect(
      getEffectStatus(versioned, {
        effects: { "healing_aura.json": { version: "1.0.0", sha1: "" } },
      }),
    ).toBe("downloaded");
  });
});

describe("localization and URLs", () => {
  it("picks localized names with fallbacks", () => {
    const names = { "zh-CN": "治愈光环", en: "Healing Aura" };
    expect(pickLocalized(names, "zh-CN")).toBe("治愈光环");
    expect(pickLocalized(names, "en")).toBe("Healing Aura");
    expect(pickLocalized({ en: "Only EN" }, "zh-CN")).toBe("Only EN");
    expect(pickLocalized(undefined, "en", "fallback")).toBe("fallback");
  });

  it("resolves effect files relative to the manifest URL", () => {
    expect(
      effectFileUrl(
        "https://example.com/effects/manifest.json",
        "healing_aura.json",
      ),
    ).toBe("https://example.com/effects/healing_aura.json");
  });
});

describe("SHA-1 verification", () => {
  it("computes a known SHA-1 vector", async () => {
    await expect(sha1Hex("abc")).resolves.toBe(
      "a9993e364706816aba3e25717850c26c9cd0d89d",
    );
  });

  it("accepts matching hashes and rejects mismatches", async () => {
    await expect(
      verifyEffectSha1("abc", "A9993E364706816ABA3E25717850C26C9CD0D89D"),
    ).resolves.toBeUndefined();
    await expect(verifyEffectSha1("abc", undefined)).resolves.toBeUndefined();
    await expect(
      verifyEffectSha1("abc", "0".repeat(40)),
    ).rejects.toThrow("sha1-mismatch");
  });
});
