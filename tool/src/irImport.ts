import type { ImportedEffectIr } from "./api";

export interface IrCurrentValues {
  radius: number;
  density: number;
  rotationSpeed: number;
  particleScale: number;
  beamOffsetX: number;
  beamOffsetY: number;
  beamOffsetZ: number;
  yaw: number;
  pitch: number;
  length: number;
  width: number;
}

export interface IrImportPatch {
  modId: string;
  effectName: string;
  effectType: "ring" | "beam";
  mode: "follow" | "burst";
  lifetime: number;
  density: number;
  rotationSpeed: number;
  color?: string;
  radius?: number;
  particleScale?: number;
  beamOffsetX?: number;
  beamOffsetY?: number;
  beamOffsetZ?: number;
  yaw?: number;
  pitch?: number;
  length?: number;
  width?: number;
}

export interface IrImportResult {
  patch: IrImportPatch;
  summary: string;
  compatibilityMissing: boolean;
}

export type IrImportErrorCode = "invalid-id" | "empty-params";

export class IrImportError extends Error {
  constructor(public readonly code: IrImportErrorCode) {
    super(code);
    this.name = "IrImportError";
  }
}

const IR_ID_PART_RE = /^[a-z0-9_]{1,64}$/;

export function normalizeIrParams(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function pickIrValue(
  params: Record<string, unknown>,
  ...keys: string[]
): unknown {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(params, key)) {
      return params[key];
    }
  }
  return undefined;
}

export function readNumber(value: unknown, fallback: number): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : fallback;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

export function readRgb(value: unknown): [number, number, number] | null {
  if (!Array.isArray(value) || value.length !== 3) return null;
  const rgb = value.map((item) => Number(item));
  if (rgb.some((item) => !Number.isFinite(item))) return null;
  return [rgb[0], rgb[1], rgb[2]];
}

export function rgbToHex(rgb: [number, number, number]): string {
  const channel = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value * 255)))
      .toString(16)
      .padStart(2, "0");
  return `#${channel(rgb[0])}${channel(rgb[1])}${channel(rgb[2])}`;
}

export function splitIrId(id: string): { namespace: string; effectId: string } {
  const separator = id.indexOf(":");
  const namespace = separator > 0 ? id.slice(0, separator) : "";
  const effectId = separator > 0 ? id.slice(separator + 1) : "";
  if (!IR_ID_PART_RE.test(namespace) || !IR_ID_PART_RE.test(effectId)) {
    throw new IrImportError("invalid-id");
  }
  return { namespace, effectId };
}

export function buildIrImport(
  ir: ImportedEffectIr,
  current: IrCurrentValues,
  loader?: string,
): IrImportResult {
  const { namespace, effectId } = splitIrId(ir.id);
  const params = normalizeIrParams(ir.params);
  if (Object.keys(params).length === 0) {
    throw new IrImportError("empty-params");
  }

  const importedDensity = readNumber(
    pickIrValue(params, "density"),
    current.density,
  );
  const patch: IrImportPatch = {
    modId: namespace,
    effectName: effectId,
    effectType: ir.type,
    mode: ir.lifecycle.mode,
    lifetime: ir.lifecycle.lifetime,
    density: importedDensity,
    rotationSpeed: readNumber(
      pickIrValue(params, "rotationSpeed", "rotation_speed"),
      current.rotationSpeed,
    ),
  };

  const rgb = readRgb(pickIrValue(params, "color"));
  if (rgb) {
    patch.color = rgbToHex(rgb);
  }

  let summary: string;
  if (ir.type === "ring") {
    const importedRadius = readNumber(
      pickIrValue(params, "radius"),
      current.radius,
    );
    const importedScale = readNumber(
      pickIrValue(params, "particleScale", "particle_scale"),
      current.particleScale,
    );
    patch.radius = importedRadius;
    patch.particleScale = importedScale;
    summary = `ring · radius ${importedRadius.toFixed(2)} · density ${importedDensity} · scale ${importedScale.toFixed(2)}`;
  } else {
    const offsetValue = pickIrValue(params, "offset");
    const offset = Array.isArray(offsetValue) ? offsetValue : [];
    const importedYaw = readNumber(pickIrValue(params, "yaw"), current.yaw);
    const importedPitch = readNumber(
      pickIrValue(params, "pitch"),
      current.pitch,
    );
    const importedLength = readNumber(
      pickIrValue(params, "length"),
      current.length,
    );
    const importedWidth = readNumber(
      pickIrValue(params, "width"),
      current.width,
    );
    patch.beamOffsetX = readNumber(offset[0], current.beamOffsetX);
    patch.beamOffsetY = readNumber(offset[1], current.beamOffsetY);
    patch.beamOffsetZ = readNumber(offset[2], current.beamOffsetZ);
    patch.yaw = importedYaw;
    patch.pitch = importedPitch;
    patch.length = importedLength;
    patch.width = importedWidth;
    summary = `beam · yaw ${importedYaw} · pitch ${importedPitch} · length ${importedLength} · width ${importedWidth}`;
  }

  const compatibilityMissing = loader
    ? (ir.compatibility?.[loader]?.length ?? 0) === 0
    : false;

  return { patch, summary, compatibilityMissing };
}
