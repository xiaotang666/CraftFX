import { invoke } from "@tauri-apps/api/core";
import type { GeneratePayload, GenerateReport, GroupsFile } from "./types";

/** 读取 version-groups.json（由 Rust 侧定位项目根目录） */
export function loadGroups(): Promise<GroupsFile> {
  return invoke<GroupsFile>("load_groups");
}

/** 调用 Rust 生成器，返回写入文件清单与警告 */
export function generateEffect(payload: GeneratePayload): Promise<GenerateReport> {
  return invoke<GenerateReport>("generate_effect", { payload });
}

export interface JavaCheck {
  found: boolean;
  version: string | null;
  path: string | null;
}

/** 检查本机是否安装 JDK 21 */
export function checkJava21(): Promise<JavaCheck> {
  return invoke<JavaCheck>("check_java_21");
}

export interface ModProjectInfo {
  root: string;
  loader: string;
  basePackage: string | null;
  modId: string | null;
  modName: string | null;
  minecraftVersion: string | null;
}

/** 读取 Mod 工程根目录，识别加载器与 basePackage */
export function inspectModProject(root: string): Promise<ModProjectInfo> {
  return invoke<ModProjectInfo>("inspect_mod_project", { root });
}

export interface ImportedEffectIr {
  schemaVersion: number;
  id: string;
  type: "ring" | "beam";
  params: Record<string, unknown>;
  lifecycle: {
    mode: "follow" | "burst";
    lifetime: number;
  };
  compatibility: Record<string, string[]>;
}

/** 读取并校验 IR JSON 文件 */
export function importEffectIr(path: string): Promise<ImportedEffectIr> {
  return invoke<ImportedEffectIr>("import_effect_ir", { path });
}

export interface EffectLibraryState {
  updatedAt: string;
  count: number;
}

export interface EffectFilePayload {
  name: string;
  content: string;
}

const EFFECTS_STORAGE_KEY = "craftfx.effects.library";
const EFFECTS_FILES_KEY = "craftfx.effects.files";
const EFFECTS_INDEX_KEY = "craftfx.effects.index";

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function readBrowserEffectFiles(): Record<string, string> {
  try {
    const raw = localStorage.getItem(EFFECTS_FILES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

function readBrowserEffectLibrary(): EffectLibraryState | null {
  try {
    const raw = localStorage.getItem(EFFECTS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { updatedAt?: string; count?: number };
    return {
      updatedAt: String(parsed.updatedAt ?? ""),
      count: Number(parsed.count ?? 0),
    };
  } catch {
    return null;
  }
}

/** 读取本地特效库摘要；Tauri 环境写入应用数据目录，浏览器预览回退到 localStorage */
export async function loadEffectLibrary(): Promise<EffectLibraryState | null> {
  try {
    return await invoke<EffectLibraryState | null>("load_effect_library");
  } catch {
    return readBrowserEffectLibrary();
  }
}

/** 保存从仓库下载的特效库，返回特效文件数量 */
export async function saveEffectLibrary(
  manifest: string,
  files: EffectFilePayload[],
): Promise<number> {
  try {
    return await invoke<number>("save_effect_library", { manifest, files });
  } catch {
    // 浏览器预览没有 Tauri 后端，回退到 localStorage 便于验证流程
    const parsed = JSON.parse(manifest) as {
      updatedAt?: string;
      effects?: Array<{ file?: string; version?: string; sha1?: string }>;
    };
    const state = {
      updatedAt: String(parsed.updatedAt ?? ""),
      count: parsed.effects?.length ?? files.length,
      files,
    };
    localStorage.setItem(EFFECTS_STORAGE_KEY, JSON.stringify(state));

    const fileMap = readBrowserEffectFiles();
    for (const file of files) {
      fileMap[file.name] = file.content;
    }
    localStorage.setItem(EFFECTS_FILES_KEY, JSON.stringify(fileMap));

    const index = { effects: {} as Record<string, { version: string; sha1: string }> };
    for (const effect of parsed.effects ?? []) {
      if (typeof effect.file === "string") {
        index.effects[effect.file] = {
          version: String(effect.version ?? ""),
          sha1: String(effect.sha1 ?? "").toLowerCase(),
        };
      }
    }
    localStorage.setItem(EFFECTS_INDEX_KEY, JSON.stringify(index));
    return state.count;
  }
}

/** 缓存单个特效文件 */
export async function saveEffectFile(name: string, content: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("save_effect_file", { name, content });
    return;
  }
  const files = readBrowserEffectFiles();
  files[name] = content;
  localStorage.setItem(EFFECTS_FILES_KEY, JSON.stringify(files));
}

/** 读取已缓存的单个特效文件；不存在时返回 null */
export async function loadEffectFile(name: string): Promise<string | null> {
  if (isTauriRuntime()) {
    return invoke<string | null>("load_effect_file", { name });
  }
  return readBrowserEffectFiles()[name] ?? null;
}

/** 读取本地特效索引 */
export async function loadEffectIndex(): Promise<unknown> {
  if (isTauriRuntime()) {
    return invoke<unknown>("load_effect_index");
  }
  try {
    const raw = localStorage.getItem(EFFECTS_INDEX_KEY);
    return raw ? (JSON.parse(raw) as unknown) : { effects: {} };
  } catch {
    return { effects: {} };
  }
}

/** 保存本地特效索引 */
export async function saveEffectIndex(index: unknown): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("save_effect_index", { index: JSON.stringify(index) });
    return;
  }
  localStorage.setItem(EFFECTS_INDEX_KEY, JSON.stringify(index));
}
