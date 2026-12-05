import { describe, expect, it } from "vitest";
import {
  buildIrImport,
  IrImportError,
  normalizeIrParams,
  pickIrValue,
  readNumber,
  readRgb,
  rgbToHex,
  splitIrId,
} from "./irImport";
import type { ImportedEffectIr } from "./api";

const current = {
  radius: 2,
  density: 48,
  rotationSpeed: 0.02,
  particleScale: 0.18,
  beamOffsetX: 0,
  beamOffsetY: 1,
  beamOffsetZ: 0.4,
  yaw: 20,
  pitch: 12,
  length: 8,
  width: 0.3,
};

function ringIr(overrides: Partial<ImportedEffectIr> = {}): ImportedEffectIr {
  return {
    schemaVersion: 1,
    id: "craftfx:ring_test",
    type: "ring",
    params: {
      radius: 3.7,
      color: [1, 0.2, 0.25],
      density: 24,
      rotationSpeed: 0.11,
      particleScale: 0.42,
    },
    lifecycle: { mode: "burst", lifetime: 260 },
    compatibility: { neoforge: ["1.21.1"] },
    ...overrides,
  };
}

function beamIr(overrides: Partial<ImportedEffectIr> = {}): ImportedEffectIr {
  return {
    schemaVersion: 1,
    id: "craftfx:beam_test",
    type: "beam",
    params: {
      offset: [1.2, 2.3, 3.4],
      yaw: 45,
      pitch: -10,
      length: 12,
      width: 0.9,
      color: [0.9, 0.4, 0.1],
      density: 20,
      rotationSpeed: 0.08,
    },
    lifecycle: { mode: "follow", lifetime: 180 },
    compatibility: { neoforge: ["1.21.1"] },
    ...overrides,
  };
}

describe("normalizeIrParams", () => {
  it("accepts objects and JSON strings", () => {
    expect(normalizeIrParams({ radius: 2 })).toEqual({ radius: 2 });
    expect(normalizeIrParams('{"radius":2}')).toEqual({ radius: 2 });
  });

  it("rejects invalid, null, array and primitive values", () => {
    expect(normalizeIrParams("not json")).toEqual({});
    expect(normalizeIrParams('"text"')).toEqual({});
    expect(normalizeIrParams("null")).toEqual({});
    expect(normalizeIrParams(null)).toEqual({});
    expect(normalizeIrParams([1, 2])).toEqual({});
    expect(normalizeIrParams(42)).toEqual({});
  });
});

describe("pickIrValue", () => {
  it("supports camelCase and snake_case fallbacks", () => {
    expect(pickIrValue({ rotationSpeed: 0.11 }, "rotationSpeed", "rotation_speed")).toBe(0.11);
    expect(pickIrValue({ rotation_speed: 0.2 }, "rotationSpeed", "rotation_speed")).toBe(0.2);
  });

  it("preserves zero values and returns undefined when missing", () => {
    expect(pickIrValue({ density: 0 }, "density")).toBe(0);
    expect(pickIrValue({}, "missing")).toBeUndefined();
  });
});

describe("readNumber", () => {
  it("parses finite numbers and numeric strings", () => {
    expect(readNumber(3.5, 1)).toBe(3.5);
    expect(readNumber("3.5", 1)).toBe(3.5);
    expect(readNumber(0, 9)).toBe(0);
  });

  it("falls back for invalid values", () => {
    expect(readNumber(undefined, 9)).toBe(9);
    expect(readNumber(null, 9)).toBe(9);
    expect(readNumber("", 9)).toBe(9);
    expect(readNumber(false, 9)).toBe(9);
    expect(readNumber("nope", 9)).toBe(9);
    expect(readNumber(Number.POSITIVE_INFINITY, 9)).toBe(9);
  });
});

describe("readRgb", () => {
  it("accepts three numeric or numeric-string channels", () => {
    expect(readRgb([0.1, "0.2", 1])).toEqual([0.1, 0.2, 1]);
  });

  it("rejects wrong lengths and non-numeric channels", () => {
    expect(readRgb([0.1, 0.2])).toBeNull();
    expect(readRgb([0.1, 0.2, Number.NaN])).toBeNull();
    expect(readRgb("0,0,0")).toBeNull();
  });
});

describe("rgbToHex", () => {
  it("converts and rounds channels", () => {
    expect(rgbToHex([1, 0.2, 0.25])).toBe("#ff3340");
    expect(rgbToHex([0, 0, 0])).toBe("#000000");
  });

  it("clamps out-of-range channels", () => {
    expect(rgbToHex([-1, 1.5, 0])).toBe("#00ff00");
  });
});

describe("splitIrId", () => {
  it("splits namespace and effect path", () => {
    expect(splitIrId("craftfx:healing_aura")).toEqual({
      namespace: "craftfx",
      effectId: "healing_aura",
    });
  });

  it("rejects ids that cannot be used as Java class names", () => {
    for (const id of [
      "healing_aura",
      ":healing_aura",
      "craftfx:",
      "CraftFX:healing_aura",
      "craftfx:healing/aura",
      "craftfx:a:b",
    ]) {
      expect(() => splitIrId(id)).toThrowError(IrImportError);
    }
  });
});

describe("buildIrImport ring", () => {
  it("maps every ring parameter", () => {
    const result = buildIrImport(ringIr(), current, "neoforge");
    expect(result.patch).toMatchObject({
      modId: "craftfx",
      effectName: "ring_test",
      effectType: "ring",
      mode: "burst",
      lifetime: 260,
      density: 24,
      rotationSpeed: 0.11,
      radius: 3.7,
      particleScale: 0.42,
      color: "#ff3340",
    });
    expect(result.compatibilityMissing).toBe(false);
    expect(result.summary).toContain("radius 3.70");
    expect(result.summary).toContain("density 24");
  });

  it("accepts snake_case optional parameters", () => {
    const result = buildIrImport(
      ringIr({
        params: {
          radius: 4.2,
          color: [0, 1, 0],
          density: 12,
          rotation_speed: 0.07,
          particle_scale: 0.6,
        },
      }),
      current,
    );
    expect(result.patch.rotationSpeed).toBe(0.07);
    expect(result.patch.particleScale).toBe(0.6);
  });

  it("uses current values for missing optional parameters", () => {
    const result = buildIrImport(
      ringIr({ params: { radius: 3 } }),
      current,
    );
    expect(result.patch.density).toBe(current.density);
    expect(result.patch.rotationSpeed).toBe(current.rotationSpeed);
    expect(result.patch.particleScale).toBe(current.particleScale);
    expect(result.patch.color).toBeUndefined();
  });
});

describe("buildIrImport beam", () => {
  it("maps every beam parameter", () => {
    const result = buildIrImport(beamIr(), current, "neoforge");
    expect(result.patch).toMatchObject({
      modId: "craftfx",
      effectName: "beam_test",
      effectType: "beam",
      mode: "follow",
      lifetime: 180,
      density: 20,
      rotationSpeed: 0.08,
      beamOffsetX: 1.2,
      beamOffsetY: 2.3,
      beamOffsetZ: 3.4,
      yaw: 45,
      pitch: -10,
      length: 12,
      width: 0.9,
      color: "#e6661a",
    });
    expect(result.summary).toContain("length 12");
  });

  it("parses params supplied as a JSON string", () => {
    const params = beamIr().params;
    const result = buildIrImport(
      beamIr({
        params: JSON.stringify(params) as unknown as Record<string, unknown>,
      }),
      current,
    );
    expect(result.patch.length).toBe(12);
    expect(result.patch.width).toBe(0.9);
  });

  it("falls back for incomplete offset values", () => {
    const result = buildIrImport(
      beamIr({ params: { offset: [1], yaw: 5 } }),
      current,
    );
    expect(result.patch.beamOffsetX).toBe(1);
    expect(result.patch.beamOffsetY).toBe(current.beamOffsetY);
    expect(result.patch.beamOffsetZ).toBe(current.beamOffsetZ);
    expect(result.patch.length).toBe(current.length);
    expect(result.patch.width).toBe(current.width);
  });
});

describe("buildIrImport errors and compatibility", () => {
  it("rejects empty params", () => {
    try {
      buildIrImport(ringIr({ params: {} }), current);
      throw new Error("expected empty-params error");
    } catch (error) {
      expect(error).toBeInstanceOf(IrImportError);
      expect((error as IrImportError).code).toBe("empty-params");
    }
  });

  it("rejects invalid ids", () => {
    try {
      buildIrImport(ringIr({ id: "bad" }), current);
      throw new Error("expected invalid-id error");
    } catch (error) {
      expect(error).toBeInstanceOf(IrImportError);
      expect((error as IrImportError).code).toBe("invalid-id");
    }
  });

  it("reports missing loader compatibility", () => {
    expect(
      buildIrImport(ringIr(), current, "neoforge").compatibilityMissing,
    ).toBe(false);
    expect(
      buildIrImport(ringIr({ compatibility: {} }), current, "neoforge")
        .compatibilityMissing,
    ).toBe(true);
    expect(buildIrImport(ringIr(), current).compatibilityMissing).toBe(false);
  });
});
