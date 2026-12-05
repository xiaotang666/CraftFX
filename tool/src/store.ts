import { create } from "zustand";
import { detectLanguage, LANGUAGE_STORAGE_KEY } from "./i18n";
import type { Language } from "./i18n";
import type { EffectType, GenerateReport, Group } from "./types";

export type LifecycleMode = "follow" | "burst";

const DEFAULT_BEAM_OFFSET: [number, number, number] = [0, 1, 0.4];

interface ToolState {
  groups: Group[];
  groupId: string;
  minecraftVersion: string;

  language: Language;
  effectType: EffectType;

  effectName: string;
  modId: string;
  modName: string;
  packageName: string;

  radius: number;
  color: string;
  density: number;
  rotationSpeed: number;
  particleScale: number;
  mode: LifecycleMode;
  lifetime: number;

  beamOffsetX: number;
  beamOffsetY: number;
  beamOffsetZ: number;
  yaw: number;
  pitch: number;
  length: number;
  width: number;

  outputDir: string;
  busy: boolean;
  result: GenerateReport | null;
  error: string;

  applyGroups: (groups: Group[]) => void;
  selectGroup: (id: string) => void;
  selectEffectType: (type: EffectType) => void;
  setLanguage: (language: Language) => void;
  patch: (partial: Partial<ToolState>) => void;
  resetResult: () => void;
}

export const useTool = create<ToolState>((set) => ({
  groups: [],
  groupId: "",
  minecraftVersion: "",

  language: detectLanguage(),
  effectType: "ring",

  effectName: "healing_aura",
  modId: "craftfx",
  modName: "",
  packageName: "",

  radius: 2,
  color: "#33ccff",
  density: 48,
  rotationSpeed: 0.02,
  particleScale: 0.18,
  mode: "follow",
  lifetime: 400,

  beamOffsetX: DEFAULT_BEAM_OFFSET[0],
  beamOffsetY: DEFAULT_BEAM_OFFSET[1],
  beamOffsetZ: DEFAULT_BEAM_OFFSET[2],
  yaw: 20,
  pitch: 12,
  length: 8,
  width: 0.3,

  outputDir: "",
  busy: false,
  result: null,
  error: "",

  applyGroups: (groups) =>
    set((state) => {
      if (groups.length === 0) return { groups };
      const current = groups.find((g) => g.id === state.groupId) ?? groups[0];
      const version =
        current.minecraftVersions.find((v) => v === state.minecraftVersion) ??
        current.minecraftVersions[0] ??
        current.versionRange.min;
      return { groups, groupId: current.id, minecraftVersion: version };
    }),

  selectGroup: (id) =>
    set((state) => {
      const group = state.groups.find((g) => g.id === id);
      if (!group) return {};
      const version = group.minecraftVersions.includes(state.minecraftVersion)
        ? state.minecraftVersion
        : group.minecraftVersions[0] ?? group.versionRange.min;
      return { groupId: id, minecraftVersion: version, result: null, error: "" };
    }),

  selectEffectType: (type) =>
    set((state) => {
      // 仅在仍使用另一类型的默认标识时自动切换，避免覆盖用户自定义名称。
      const defaults: Record<EffectType, string> = {
        ring: "healing_aura",
        beam: "beam_bolt",
      };
      const otherDefault = type === "ring" ? defaults.beam : defaults.ring;
      const effectName =
        state.effectName === otherDefault ? defaults[type] : state.effectName;
      return { effectType: type, effectName, result: null, error: "" };
    }),

  setLanguage: (language) => {
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    } catch {
      // 无法持久化时仍切换当前会话语言
    }
    set({ language });
  },

  patch: (partial) => set(partial),
  resetResult: () => set({ result: null, error: "" }),
}));
