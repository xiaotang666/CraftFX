import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { check } from "@tauri-apps/plugin-updater";
import BeamPreview from "./BeamPreview";
import RingPreview from "./RingPreview";
import { Editor } from "@monaco-editor/react";
import {
  checkJava21,
  generateEffect,
  importEffectIr,
  inspectModProject,
  loadEffectLibrary,
  loadGroups,
  saveEffectLibrary,
} from "./api";
import { buildIrImport, IrImportError } from "./irImport";
import { EffectLibraryModal } from "./EffectLibraryModal";
import type {
  EffectFilePayload,
  EffectLibraryState,
  ImportedEffectIr,
  JavaCheck,
  ModProjectInfo,
} from "./api";
import { messages } from "./i18n";
import type { Language } from "./i18n";
import { useTool } from "./store";
import type { BeamParams, ExportMode, GeneratePayload, RingParams } from "./types";

const COLOR_PRESETS = ["#33ccff", "#57e389", "#ff9f45", "#b07cff", "#ffe066"];

const IDENT_RE = /^[a-z0-9_]{1,64}$/;

const REPO_URL = "https://github.com/xiaotang666/CraftFX";
const RELEASES_URL = `${REPO_URL}/releases/latest`;
const SPONSOR_URL = "https://ifdian.net/a/mcupdater";
const EFFECTS_MANIFEST_URL =
  "https://raw.githubusercontent.com/xiaotang666/CraftFX/main/effects/manifest.json";
const JDK21_URL =
  "https://www.azul.com/downloads/?version=java-21-lts&os=windows&architecture=x86-64-bit&package=jdk#zulu";

type SettingsTab = "effects" | "language" | "about";
type UpdateStatus = "idle" | "checking" | "latest" | "available" | "error";
type EffectsStatus = "idle" | "checking" | "latest" | "updated" | "error";

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace("#", "");
  const r = parseInt(value.slice(0, 2), 16) / 255;
  const g = parseInt(value.slice(2, 4), 16) / 255;
  const b = parseInt(value.slice(4, 6), 16) / 255;
  return [Number(r.toFixed(4)), Number(g.toFixed(4)), Number(b.toFixed(4))];
}

function versionExpr(min: string, max: string): string {
  return min === max ? min : `${min}-${max}`;
}

function formatCount(template: string, count: number): string {
  return template.replace("{n}", String(count));
}

export default function App() {
  const {
    groups,
    groupId,
    minecraftVersion,
    language,
    effectType,
    effectName,
    modId,
    modName,
    packageName,
    radius,
    color,
    density,
    rotationSpeed,
    particleScale,
    mode,
    lifetime,
    beamOffsetX,
    beamOffsetY,
    beamOffsetZ,
    yaw,
    pitch,
    length,
    width,
    outputDir,
    busy,
    result,
    error,
    applyGroups,
    selectGroup,
    selectEffectType,
    setLanguage,
    patch,
    resetResult,
  } = useTool();

  const t = messages[language];
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("effects");
  const [appVersion, setAppVersion] = useState("0.1.0");
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>("idle");
  const [updateVersion, setUpdateVersion] = useState("");
  const [updateError, setUpdateError] = useState("");
  const [localEffects, setLocalEffects] = useState<EffectLibraryState | null>(null);
  const [effectsStatus, setEffectsStatus] = useState<EffectsStatus>("idle");
  const [effectsMessage, setEffectsMessage] = useState("");
  const [javaCheck, setJavaCheck] = useState<JavaCheck | null>(null);
  const [javaChecking, setJavaChecking] = useState(false);
  const [projectPath, setProjectPath] = useState("");
  const [projectInfo, setProjectInfo] = useState<ModProjectInfo | null>(null);
  const [projectError, setProjectError] = useState("");
  const [inspectingProject, setInspectingProject] = useState(false);
  const [importingIr, setImportingIr] = useState(false);
  const [irNotice, setIrNotice] = useState("");
  const [irError, setIrError] = useState("");

  useEffect(() => {
    loadGroups()
      .then((file) => applyGroups(file.groups))
      .catch((e) => {
        // 浏览器预览没有 Tauri 后端，忽略分组加载失败
        if ("__TAURI_INTERNALS__" in window) patch({ error: String(e) });
      });
    // 只加载一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 窗口标题与浏览器标签页随语言同步；非 Tauri 环境仅更新 document.title
  useEffect(() => {
    const title = language === "zh-CN" ? "方块绘术 · CraftFX" : "CraftFX";
    document.title = title;
    if ("__TAURI_INTERNALS__" in window) {
      getCurrentWindow().setTitle(title).catch(() => {});
    }
  }, [language]);

  useEffect(() => {
    getVersion()
      .then(setAppVersion)
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadEffectLibrary()
      .then(setLocalEffects)
      .catch(() => {});
  }, []);

  useEffect(() => {
    void refreshJavaCheck();
  }, []);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSettingsOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [settingsOpen]);

  useEffect(() => {
    if (!libraryOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLibraryOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [libraryOpen]);

  const group = groups.find((item) => item.id === groupId) ?? null;
  const effectId = `${modId}:${effectName}`;
  const compatibilityExpr = group
    ? versionExpr(group.versionRange.min, group.versionRange.max)
    : minecraftVersion;
  const rgb = hexToRgb(color);

  const ringParams: RingParams = {
    radius,
    color: rgb,
    density,
    rotationSpeed,
    particleScale,
  };
  const beamParams: BeamParams = {
    offset: [beamOffsetX, beamOffsetY, beamOffsetZ],
    yaw,
    pitch,
    length,
    width,
    color: rgb,
    density,
    rotationSpeed,
  };

  const irPreview = {
    schemaVersion: 1,
    id: effectId,
    type: effectType,
    params: effectType === "ring" ? ringParams : beamParams,
    lifecycle: { mode, lifetime },
    compatibility: group ? { [group.loader]: [compatibilityExpr] } : {},
  };

  function validate(): string | null {
    if (!group) return t.groupNotLoaded;
    if (!IDENT_RE.test(modId)) return t.modidInvalid;
    if (!IDENT_RE.test(effectName)) return t.effectNameInvalid;
    if (packageName.trim()) {
      const segments = packageName.trim().split(".");
      if (segments.some((seg) => !IDENT_RE.test(seg))) {
        return t.packageInvalid;
      }
    }
    return null;
  }

  async function handleExport(exportMode: ExportMode) {
    const problem = validate();
    if (problem) {
      patch({ error: problem, result: null });
      return;
    }
    if (!group) return;

    const dir = await open({
      directory: true,
      multiple: false,
      title: exportMode === "project" ? t.selectProjectDir : t.selectFragmentsDir,
    });
    if (typeof dir !== "string") return;

    const payload: GeneratePayload = {
      groupId: group.id,
      minecraftVersion,
      outputDir: dir,
      mode: exportMode,
      modId,
      modName: modName.trim(),
      packageName: packageName.trim(),
      effectId,
      type: effectType,
      params: effectType === "ring" ? ringParams : beamParams,
      lifecycle: { mode, lifetime },
    };

    patch({ busy: true, error: "", result: null, outputDir: dir });
    try {
      const report = await generateEffect(payload);
      patch({ result: report });
    } catch (e) {
      patch({ error: String(e) });
    } finally {
      patch({ busy: false });
    }
  }

  async function openExternal(url: string) {
    try {
      await openUrl(url);
    } catch {
      // 非 Tauri 环境回退到浏览器新标签页
      window.open(url, "_blank", "noopener,noreferrer");
    }
  }

  async function handleCheckUpdate() {
    setUpdateStatus("checking");
    setUpdateError("");
    try {
      const update = await check();
      if (update) {
        setUpdateVersion(update.version);
        setUpdateStatus("available");
      } else {
        setUpdateStatus("latest");
      }
    } catch (e) {
      setUpdateError(String(e));
      setUpdateStatus("error");
    }
  }

  async function refreshJavaCheck() {
    setJavaChecking(true);
    try {
      setJavaCheck(await checkJava21());
    } catch {
      // 浏览器预览没有 Tauri 后端，按未检测到处理
      setJavaCheck({ found: false, version: null, path: null });
    } finally {
      setJavaChecking(false);
    }
  }

  async function handlePickProject() {
    let dir: string | string[] | null = null;
    try {
      dir = await open({
        directory: true,
        multiple: false,
        title: t.selectProject,
      });
    } catch (e) {
      setProjectError(String(e));
      return;
    }
    const selected = Array.isArray(dir) ? dir[0] : dir;
    if (!selected) return;

    setProjectPath(selected);
    setProjectInfo(null);
    setProjectError("");
    setInspectingProject(true);
    try {
      const info = await inspectModProject(selected);
      setProjectInfo(info);
      if (info.basePackage) {
        patch({ packageName: info.basePackage });
      }
    } catch (e) {
      const separator = language === "zh-CN" ? "：" : ": ";
      setProjectError(`${t.inspectFailed}${separator}${String(e)}`);
    } finally {
      setInspectingProject(false);
    }
  }

  function applyImportedIr(
    ir: ImportedEffectIr,
    options?: { keepModId?: boolean },
  ): string[] {
    let source = ir;
    if (options?.keepModId) {
      const separator = ir.id.indexOf(":");
      const effectPath = separator > 0 ? ir.id.slice(separator + 1) : "";
      source = { ...ir, id: `${modId}:${effectPath}` };
    }

    let result: ReturnType<typeof buildIrImport>;
    try {
      result = buildIrImport(
        source,
        {
          radius,
          density,
          rotationSpeed,
          particleScale,
          beamOffsetX,
          beamOffsetY,
          beamOffsetZ,
          yaw,
          pitch,
          length,
          width,
        },
        group?.loader,
      );
    } catch (e) {
      if (e instanceof IrImportError) {
        if (e.code === "invalid-id") throw new Error(t.irIdUnsupported);
        if (e.code === "empty-params") throw new Error(t.irParamsEmpty);
      }
      throw e;
    }

    patch(result.patch);
    resetResult();

    const notices = [t.irImported, t.irPackageKept, result.summary];
    if (result.compatibilityMissing) {
      notices.push(t.irCompatibilityWarning);
    }
    return notices;
  }

  async function handleImportIr() {
    setIrError("");
    setIrNotice("");
    let path: string | string[] | null = null;
    try {
      path = await open({
        multiple: false,
        filters: [{ name: "CraftFX IR", extensions: ["json"] }],
      });
    } catch (e) {
      setIrError(`${t.irImportFailed}: ${String(e)}`);
      return;
    }
    const selected = Array.isArray(path) ? path[0] : path;
    if (!selected) return;

    setImportingIr(true);
    try {
      const ir: ImportedEffectIr = await importEffectIr(selected);
      setIrNotice(applyImportedIr(ir).join(" "));
    } catch (e) {
      setIrError(`${t.irImportFailed}: ${String(e)}`);
    } finally {
      setImportingIr(false);
    }
  }

  async function handleCheckEffects() {
    setEffectsStatus("checking");
    setEffectsMessage("");
    try {
      const manifestResponse = await fetch(EFFECTS_MANIFEST_URL, { cache: "no-store" });
      if (!manifestResponse.ok) {
        throw new Error(`${manifestResponse.status} ${manifestResponse.statusText}`);
      }
      const manifestText = await manifestResponse.text();
      const manifest = JSON.parse(manifestText) as {
        updatedAt?: string;
        effects?: Array<{ file?: string }>;
      };
      if (!Array.isArray(manifest.effects) || manifest.effects.length === 0) {
        throw new Error("effects manifest is empty");
      }

      const updatedAt = String(manifest.updatedAt ?? "");
      const current = await loadEffectLibrary();
      if (
        current &&
        current.updatedAt === updatedAt &&
        current.count === manifest.effects.length
      ) {
        setEffectsStatus("latest");
        return;
      }

      const files: EffectFilePayload[] = [];
      for (const item of manifest.effects) {
        if (!item.file) {
          throw new Error("effects manifest entry is missing file");
        }
        const fileResponse = await fetch(
          new URL(item.file, EFFECTS_MANIFEST_URL).toString(),
          { cache: "no-store" },
        );
        if (!fileResponse.ok) {
          throw new Error(`${item.file}: ${fileResponse.status}`);
        }
        files.push({ name: item.file, content: await fileResponse.text() });
      }

      const count = await saveEffectLibrary(manifestText, files);
      setLocalEffects({ updatedAt, count });
      setEffectsMessage(String(count));
      setEffectsStatus("updated");
    } catch (e) {
      setEffectsMessage(String(e));
      setEffectsStatus("error");
    }
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">FX</div>
          <div className="brand-text">
            <h1>{t.brandTitle}</h1>
            <p>{t.brandSubtitle}</p>
          </div>
        </div>
        <div className="topbar-right">
          <span className="pill pill-ok">{t.verified}</span>
          <span className="pill">{t.routing}</span>
          <button
            type="button"
            className={`icon-btn ${libraryOpen ? "active" : ""}`}
            onClick={() => setLibraryOpen((open) => !open)}
            aria-label={t.effectLibrary}
            aria-expanded={libraryOpen}
            title={t.effectLibrary}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3 21 8 12 13 3 8 12 3z" />
              <path d="M3 12.5 12 17.5 21 12.5" />
              <path d="M3 17 12 22 21 17" />
            </svg>
          </button>
          <button
            type="button"
            className={`icon-btn ${settingsOpen ? "active" : ""}`}
            onClick={() => {
              setSettingsTab("effects");
              setSettingsOpen((open) => !open);
            }}
            aria-label={t.settings}
            aria-expanded={settingsOpen}
            title={t.settings}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="3.2" />
              <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.64 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z" />
            </svg>
          </button>
        </div>
      </header>

      {libraryOpen && (
        <EffectLibraryModal
          t={t}
          language={language}
          onClose={() => setLibraryOpen(false)}
          onApply={(ir) => {
            setIrError("");
            setIrNotice(applyImportedIr(ir, { keepModId: true }).join(" "));
          }}
        />
      )}

      {settingsOpen && (
        <div className="settings-layer" onMouseDown={() => setSettingsOpen(false)}>
          <div
            className="settings-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={t.settings}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <aside className="settings-nav">
              <div className="settings-nav-title">{t.settings}</div>
              {/* 新增菜单请插入到「语言」之前，保证「语言」倒数第二、「关于」始终在最后 */}
              <button
                type="button"
                className={`settings-nav-item ${settingsTab === "effects" ? "active" : ""}`}
                onClick={() => setSettingsTab("effects")}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 3l1.7 4.8L18.5 9.5l-4.8 1.7L12 16l-1.7-4.8L5.5 9.5l4.8-1.7L12 3z" />
                  <path d="M18.5 15l.8 2.2L21.5 18l-2.2.8-.8 2.2-.8-2.2L15.5 18l2.2-.8.8-2.2z" />
                </svg>
                {t.effects}
              </button>
              <button
                type="button"
                className={`settings-nav-item ${settingsTab === "language" ? "active" : ""}`}
                onClick={() => setSettingsTab("language")}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="9" />
                  <path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18" />
                </svg>
                {t.languageMenu}
              </button>
              <button
                type="button"
                className={`settings-nav-item ${settingsTab === "about" ? "active" : ""}`}
                onClick={() => setSettingsTab("about")}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 11v5M12 8h.01" />
                </svg>
                {t.about}
              </button>
            </aside>

            <section className="settings-content">
              <header className="settings-content-head">
                <h2>
                  {settingsTab === "language"
                    ? t.languageMenu
                    : settingsTab === "about"
                      ? t.about
                      : t.effects}
                </h2>
                <button
                  type="button"
                  className="icon-btn icon-btn-sm"
                  onClick={() => setSettingsOpen(false)}
                  aria-label={t.settingsClose}
                >
                  ×
                </button>
              </header>

              {settingsTab === "effects" && (
                <div className="settings-section">
                  <p className="hint">{t.effectsDescription}</p>
                  <div className="about-meta">
                    <div className="about-meta-item">
                      <span>{t.effectsUpdatedAt}</span>
                      <strong>{localEffects?.updatedAt || t.effectsNever}</strong>
                    </div>
                    <div className="about-meta-item">
                      <span>{t.effectsDownloaded}</span>
                      <strong>{localEffects ? localEffects.count : 0}</strong>
                    </div>
                  </div>
                  <div className="about-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={effectsStatus === "checking"}
                      onClick={handleCheckEffects}
                    >
                      {effectsStatus === "checking" ? t.checkingEffects : t.checkEffectsUpdate}
                    </button>
                  </div>
                  {effectsStatus === "latest" && (
                    <p className="settings-status ok">{t.effectsUpToDate}</p>
                  )}
                  {effectsStatus === "updated" && (
                    <p className="settings-status ok">
                      {t.effectsUpdated.replace("{n}", effectsMessage)}
                    </p>
                  )}
                  {effectsStatus === "error" && (
                    <p className="settings-status error" title={effectsMessage}>
                      {t.effectsCheckFailed}
                    </p>
                  )}
                </div>
              )}

              {settingsTab === "language" && (
                <div className="settings-section">
                  <label className="settings-field">
                    <span>{t.language}</span>
                    <select
                      className="settings-select"
                      value={language}
                      onChange={(event) => setLanguage(event.target.value as Language)}
                    >
                      <option value="zh-CN">{t.zhCN}</option>
                      <option value="en">{t.english}</option>
                    </select>
                  </label>
                  <p className="hint">{t.languageDescription}</p>
                </div>
              )}

              {settingsTab === "about" && (
                <div className="settings-section">
                  <div className="about-brand">
                    <div className="brand-mark">FX</div>
                    <div>
                      <h3>{t.brandTitle}</h3>
                      <p>{t.aboutIntro}</p>
                    </div>
                  </div>

                  <div className="about-meta">
                    <div className="about-meta-item">
                      <span>{t.author}</span>
                      <strong>xiaotang666</strong>
                    </div>
                    <div className="about-meta-item">
                      <span>{t.currentVersion}</span>
                      <strong>v{appVersion}</strong>
                    </div>
                  </div>

                  <div className="about-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={updateStatus === "checking"}
                      onClick={handleCheckUpdate}
                    >
                      {updateStatus === "checking" ? t.checkingUpdate : t.checkUpdate}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => openExternal(REPO_URL)}
                    >
                      {t.repository}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => openExternal(SPONSOR_URL)}
                    >
                      {t.sponsor}
                    </button>
                  </div>

                  {updateStatus === "latest" && (
                    <p className="settings-status ok">{t.upToDate}</p>
                  )}
                  {updateStatus === "available" && (
                    <p className="settings-status ok">
                      {t.updateAvailable.replace("{version}", updateVersion)}
                      <button
                        type="button"
                        className="text-link"
                        onClick={() => openExternal(RELEASES_URL)}
                      >
                        {t.downloadLatest}
                      </button>
                    </p>
                  )}
                  {updateStatus === "error" && (
                    <p className="settings-status error" title={updateError}>
                      {t.updateCheckFailed}
                    </p>
                  )}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      <main className="layout">
        <aside className="panel form-panel">
          {javaCheck && !javaCheck.found && (
            <section className="card jdk-banner">
              <div className="jdk-banner-head">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
                  <path d="M12 9v4M12 17h.01" />
                </svg>
                <strong>{t.jdkMissingTitle}</strong>
              </div>
              <p>{t.jdkMissingDesc}</p>
              {javaCheck.version && (
                <p className="jdk-detected">
                  {t.jdkDetected.replace("{version}", javaCheck.version)}
                </p>
              )}
              <div className="jdk-banner-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => openExternal(JDK21_URL)}
                >
                  {t.jdkDownload}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={refreshJavaCheck}
                  disabled={javaChecking}
                >
                  {javaChecking ? t.jdkChecking : t.jdkRecheck}
                </button>
              </div>
            </section>
          )}
          <section className="card">
            <h2>{t.modProject}</h2>
            <p className="hint">{t.modProjectHint}</p>
            <div className="output-path" title={projectPath}>
              {projectPath || t.noProjectSelected}
            </div>
            <div className="export-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={handlePickProject}
                disabled={inspectingProject}
              >
                {inspectingProject ? t.inspectingProject : t.selectProject}
              </button>
            </div>
            {projectError && <p className="hint warn-text">{projectError}</p>}
            {projectInfo && (
              <div className="group-meta">
                <div className="meta-row">
                  <span className="meta-label">{t.detectedLoader}</span>
                  <span
                    className={`badge ${projectInfo.loader === "neoforge" ? "badge-ok" : "badge-warn"}`}
                  >
                    {projectInfo.loader === "neoforge"
                      ? "NeoForge"
                      : projectInfo.loader === "fabric"
                        ? "Fabric"
                        : projectInfo.loader === "forge"
                          ? "Forge"
                          : t.loaderUnknown}
                  </span>
                </div>
                <div className="meta-row">
                  <span className="meta-label">{t.detectedPackage}</span>
                  <code>{projectInfo.basePackage || t.notDetected}</code>
                </div>
                {projectInfo.modId && (
                  <div className="meta-row">
                    <span className="meta-label">modid</span>
                    <code>{projectInfo.modId}</code>
                  </div>
                )}
                {projectInfo.loader !== "neoforge" && projectInfo.loader !== "unknown" && (
                  <p className="hint warn-text">{t.unsupportedLoader}</p>
                )}
              </div>
            )}
          </section>

          <section className="card">
            <h2>{t.targetPlatform}</h2>
            <label className="field">
              <span>{t.versionGroup}</span>
              <select value={groupId} onChange={(e) => selectGroup(e.target.value)}>
                {groups.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.displayName}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{t.minecraftVersion}</span>
              <select
                value={minecraftVersion}
                onChange={(e) => {
                  patch({ minecraftVersion: e.target.value });
                  resetResult();
                }}
              >
                {(group?.minecraftVersions ?? []).map((version) => (
                  <option key={version} value={version}>
                    {version}
                  </option>
                ))}
              </select>
            </label>
            {group && (
              <div className="group-meta">
                <div className="meta-row">
                  <span className="meta-label">{t.group}</span>
                  <code>{group.id}</code>
                </div>
                <div className="meta-row">
                  <span className="meta-label">{t.status}</span>
                  <span className={`badge ${group.deprecationStatus === "active" ? "badge-ok" : "badge-warn"}`}>
                    {group.deprecationStatus}
                  </span>
                </div>
                <div className="meta-row">
                  <span className="meta-label">{t.sourceSet}</span>
                  <code>{group.sourceSetPolicy}</code>
                </div>
                {group.deprecationNote && <p className="hint warn-text">{group.deprecationNote}</p>}
              </div>
            )}
          </section>

          <section className="card">
            <h2>{t.effectType}</h2>
            <div className="segmented">
              <button
                type="button"
                className={effectType === "ring" ? "active" : ""}
                onClick={() => selectEffectType("ring")}
              >
                {t.ringLabel}
              </button>
              <button
                type="button"
                className={effectType === "beam" ? "active" : ""}
                onClick={() => selectEffectType("beam")}
              >
                {t.beamLabel}
              </button>
            </div>
            <p className="hint">
              {effectType === "ring" ? t.ringDescription : t.beamDescription}
            </p>
          </section>

          <section className="card">
            <h2>{t.effectParams}</h2>

            {effectType === "ring" && (
              <label className="field">
                <span>
                  {t.radius} <em>{radius.toFixed(2)}</em>
                </span>
                <input
                  type="range"
                  min={0.25}
                  max={8}
                  step={0.05}
                  value={radius}
                  onChange={(e) => patch({ radius: Number(e.target.value) })}
                />
              </label>
            )}

            <div className="field">
              <span>{t.color}</span>
              <div className="color-row">
                <input
                  className="color-input"
                  type="color"
                  value={color}
                  onChange={(e) => patch({ color: e.target.value })}
                />
                <code>{color.toUpperCase()}</code>
                <div className="swatches">
                  {COLOR_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className={`swatch ${preset === color ? "active" : ""}`}
                      style={{ background: preset }}
                      onClick={() => patch({ color: preset })}
                      aria-label={preset}
                    />
                  ))}
                </div>
              </div>
            </div>

            {effectType === "ring" && (
              <>
                <label className="field">
                  <span>
                    {t.density} <em>{density}</em>
                  </span>
                  <input
                    type="range"
                    min={8}
                    max={128}
                    step={1}
                    value={density}
                    onChange={(e) => patch({ density: Number(e.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>
                    {t.rotationSpeed} <em>{rotationSpeed.toFixed(3)}</em>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={0.12}
                    step={0.002}
                    value={rotationSpeed}
                    onChange={(e) => patch({ rotationSpeed: Number(e.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>
                    {t.particleScale} <em>{particleScale.toFixed(2)}</em>
                  </span>
                  <input
                    type="range"
                    min={0.04}
                    max={0.8}
                    step={0.01}
                    value={particleScale}
                    onChange={(e) => patch({ particleScale: Number(e.target.value) })}
                  />
                </label>
              </>
            )}

            {effectType === "beam" && (
              <>
                <div className="field">
                  <span>
                    {t.offset}{" "}
                    <em>
                      ({beamOffsetX.toFixed(1)}, {beamOffsetY.toFixed(1)}, {beamOffsetZ.toFixed(1)})
                    </em>
                  </span>
                  <div className="vec-grid">
                    <label className="vec-item">
                      <span>X</span>
                      <input
                        type="number"
                        step={0.1}
                        value={beamOffsetX}
                        onChange={(e) => patch({ beamOffsetX: Number(e.target.value) })}
                      />
                    </label>
                    <label className="vec-item">
                      <span>Y</span>
                      <input
                        type="number"
                        step={0.1}
                        value={beamOffsetY}
                        onChange={(e) => patch({ beamOffsetY: Number(e.target.value) })}
                      />
                    </label>
                    <label className="vec-item">
                      <span>Z</span>
                      <input
                        type="number"
                        step={0.1}
                        value={beamOffsetZ}
                        onChange={(e) => patch({ beamOffsetZ: Number(e.target.value) })}
                      />
                    </label>
                  </div>
                </div>
                <label className="field">
                  <span>
                    {t.length} <em>{length.toFixed(2)}</em>
                  </span>
                  <input
                    type="range"
                    min={0.5}
                    max={24}
                    step={0.1}
                    value={length}
                    onChange={(e) => patch({ length: Number(e.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>
                    {t.width} <em>{width.toFixed(2)}</em>
                  </span>
                  <input
                    type="range"
                    min={0.05}
                    max={1.5}
                    step={0.01}
                    value={width}
                    onChange={(e) => patch({ width: Number(e.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>
                    {t.yaw} <em>{yaw.toFixed(0)}°</em>
                  </span>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={1}
                    value={yaw}
                    onChange={(e) => patch({ yaw: Number(e.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>
                    {t.pitch} <em>{pitch.toFixed(0)}°</em>
                  </span>
                  <input
                    type="range"
                    min={-90}
                    max={90}
                    step={1}
                    value={pitch}
                    onChange={(e) => patch({ pitch: Number(e.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>
                    {t.sliceDensity} <em>{density}</em>
                  </span>
                  <input
                    type="range"
                    min={8}
                    max={96}
                    step={1}
                    value={density}
                    onChange={(e) => patch({ density: Number(e.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>
                    {t.axialRoll} <em>{rotationSpeed.toFixed(3)}</em>
                  </span>
                  <input
                    type="range"
                    min={-0.2}
                    max={0.2}
                    step={0.005}
                    value={rotationSpeed}
                    onChange={(e) => patch({ rotationSpeed: Number(e.target.value) })}
                  />
                </label>
              </>
            )}

            <div className="field">
              <span>{t.mode}</span>
              <div className="segmented">
                <button
                  type="button"
                  className={mode === "follow" ? "active" : ""}
                  onClick={() => patch({ mode: "follow" })}
                >
                  {t.follow}
                </button>
                <button
                  type="button"
                  className={mode === "burst" ? "active" : ""}
                  onClick={() => patch({ mode: "burst" })}
                >
                  {t.burst}
                </button>
              </div>
            </div>
            <label className="field">
              <span>
                {t.lifetime} <em>{lifetime} tick</em>
              </span>
              <input
                type="range"
                min={20}
                max={1200}
                step={20}
                value={lifetime}
                onChange={(e) => patch({ lifetime: Number(e.target.value) })}
              />
            </label>
          </section>

          <section className="card">
            <h2>{t.modInfo}</h2>
            <label className="field">
              <span>modid</span>
              <input
                type="text"
                value={modId}
                spellCheck={false}
                onChange={(e) => patch({ modId: e.target.value.trim() })}
              />
            </label>
            <label className="field">
              <span>{t.effectName}</span>
              <input
                type="text"
                value={effectName}
                spellCheck={false}
                onChange={(e) => patch({ effectName: e.target.value.trim() })}
              />
            </label>
            <p className="hint">
              {t.fullEffectId}
              {language === "zh-CN" ? "：" : ": "}
              <code>{effectId}</code>
            </p>
            <label className="field">
              <span>
                {t.modName} <i>{t.optional}</i>
              </span>
              <input
                type="text"
                value={modName}
                placeholder={t.modNamePlaceholder}
                onChange={(e) => patch({ modName: e.target.value })}
              />
            </label>
            <label className="field">
              <span>
                {t.packageName} <i>{t.optional}</i>
              </span>
              <input
                type="text"
                value={packageName}
                spellCheck={false}
                placeholder={`com.example.${modId || "craftfx"}`}
                onChange={(e) => patch({ packageName: e.target.value.trim() })}
              />
            </label>
          </section>

          <section className="card export-card">
            <h2>{t.exportTitle}</h2>
            <div className="output-path" title={outputDir}>
              {outputDir || t.noOutputDir}
            </div>
            <div className="export-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || !group}
                onClick={() => handleExport("project")}
              >
                {busy ? t.generating : t.exportProject}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={busy || !group}
                onClick={() => handleExport("fragments")}
              >
                {t.exportFragments}
              </button>
            </div>
            <p className="hint">{t.exportHint}</p>
          </section>
        </aside>

        <section className="workspace">
          <div className="preview-card">
            {effectType === "ring" ? (
              <RingPreview
                radius={radius}
                color={color}
                density={density}
                particleScale={particleScale}
                rotationSpeed={rotationSpeed}
                mode={mode}
                lifetime={lifetime}
              />
            ) : (
              <BeamPreview
                offset={[beamOffsetX, beamOffsetY, beamOffsetZ]}
                yaw={yaw}
                pitch={pitch}
                length={length}
                width={width}
                color={color}
                density={density}
                rotationSpeed={rotationSpeed}
                mode={mode}
                lifetime={lifetime}
              />
            )}
            <div className="preview-overlay">
              <span className="preview-tag">{t.previewTag}</span>
              <span className="preview-tag">
                {mode === "follow" ? t.follow : t.burst} ·{" "}
                {effectType === "ring"
                  ? `r=${radius.toFixed(2)} · ${density} ${t.particles}`
                  : `L=${length.toFixed(1)} · yaw ${yaw.toFixed(0)}° · pitch ${pitch.toFixed(0)}°`}
              </span>
            </div>
          </div>

          <div className="bottom-row">
            <div className="card ir-card">
              <h2>{t.irPreview}</h2>
              <div className="ir-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={handleImportIr}
                  disabled={importingIr}
                >
                  {importingIr ? t.importingIr : t.importIr}
                </button>
              </div>
              {irError && <p className="hint warn-text">{irError}</p>}
              {irNotice && <p className="hint">{irNotice}</p>}
              <div className="ir-editor">
                <Editor
                  height="100%"
                  language="json"
                  theme="vs-dark"
                  value={JSON.stringify(irPreview, null, 2)}
                  options={{
                    readOnly: true,
                    minimap: { enabled: false },
                    fontSize: 12,
                    lineNumbers: "on",
                    scrollBeyondLastLine: false,
                    wordWrap: "on",
                    automaticLayout: true,
                    padding: { top: 8, bottom: 8 },
                    renderLineHighlight: "none",
                  }}
                />
              </div>
            </div>

            <div className="card result-card">
              <h2>{t.result}</h2>
              {error && <div className="alert alert-error">{error}</div>}
              {!error && !result && <p className="hint">{t.resultHint}</p>}
              {result && (
                <div className="result-body">
                  <div className="result-head">
                    <span className="badge badge-ok">{t.generated}</span>
                    <span className="hint">{formatCount(t.fileCount, result.filesWritten.length)}</span>
                  </div>
                  <div className="result-path" title={result.outputDir}>{result.outputDir}</div>
                  {result.warnings.length > 0 && (
                    <ul className="warnings">
                      {result.warnings.map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                  )}
                  <ul className="file-list">
                    {result.filesWritten.map((file) => (
                      <li key={file}>{file}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
