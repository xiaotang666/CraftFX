import { useEffect, useMemo, useState } from "react";
import type { ImportedEffectIr } from "./api";
import {
  loadEffectFile,
  loadEffectIndex,
  saveEffectFile,
  saveEffectIndex,
} from "./api";
import {
  EFFECTS_MANIFEST_URL,
  effectFileUrl,
  getEffectStatus,
  parseEffectIndex,
  parseEffectManifest,
  pickLocalized,
  verifyEffectSha1,
} from "./effects";
import type {
  EffectDownloadStatus,
  EffectLibraryIndex,
  EffectManifest,
  EffectManifestEntry,
} from "./effects";
import type { Language, Messages } from "./i18n";

interface EffectLibraryModalProps {
  t: Messages;
  language: Language;
  onClose: () => void;
  onApply: (ir: ImportedEffectIr) => void;
}

function manifestErrorMessage(t: Messages, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const known: Record<string, string> = {
    "manifest-invalid-json": t.effectManifestInvalid,
    "manifest-invalid": t.effectManifestInvalid,
    "manifest-unsupported-version": t.effectManifestUnsupported,
    "manifest-empty": t.effectManifestEmpty,
    "manifest-invalid-entry": t.effectManifestEntryInvalid,
    "manifest-duplicate": t.effectManifestDuplicate,
    "manifest-invalid-sha1": t.effectManifestSha1Invalid,
    "sha1-mismatch": t.effectSha1Mismatch,
  };
  return known[message] ?? message;
}

function statusLabel(t: Messages, status: EffectDownloadStatus): string {
  if (status === "downloaded") return t.effectDownloaded;
  if (status === "update") return t.effectUpdateAvailable;
  return t.effectNotDownloaded;
}

export function EffectLibraryModal({
  t,
  language,
  onClose,
  onApply,
}: EffectLibraryModalProps) {
  const [manifest, setManifest] = useState<EffectManifest | null>(null);
  const [index, setIndex] = useState<EffectLibraryIndex>({ effects: {} });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState("");
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "ring" | "beam">("all");

  async function refresh() {
    setLoading(true);
    setError("");
    setNotice("");
    try {
      const [response, rawIndex] = await Promise.all([
        fetch(EFFECTS_MANIFEST_URL, { cache: "no-store" }),
        loadEffectIndex(),
      ]);
      if (!response.ok) {
        throw new Error(`${response.status} ${response.statusText}`);
      }
      const parsed = parseEffectManifest(await response.text());
      setManifest(parsed);
      setIndex(parseEffectIndex(rawIndex));
    } catch (e) {
      setManifest(null);
      setError(`${t.effectLibraryLoadFailed}: ${manifestErrorMessage(t, e)}`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function download(effect: EffectManifestEntry): Promise<string> {
    const response = await fetch(
      effectFileUrl(EFFECTS_MANIFEST_URL, effect.file),
      { cache: "no-store" },
    );
    if (!response.ok) {
      throw new Error(`${response.status} ${response.statusText}`);
    }
    const text = await response.text();
    await verifyEffectSha1(text, effect.sha1);
    await saveEffectFile(effect.file, text);

    const current = parseEffectIndex(await loadEffectIndex());
    current.effects[effect.file] = {
      version: effect.version ?? "",
      sha1: effect.sha1?.toLowerCase() ?? "",
      downloadedAt: new Date().toISOString(),
    };
    await saveEffectIndex(current);
    setIndex(current);
    return text;
  }

  async function handleDownload(effect: EffectManifestEntry) {
    setBusyId(effect.id);
    setError("");
    setNotice("");
    try {
      await download(effect);
      setNotice(`${t.effectDownloaded}: ${effectDisplayName(effect)}`);
    } catch (e) {
      setError(`${t.effectDownloadFailed}: ${manifestErrorMessage(t, e)}`);
    } finally {
      setBusyId("");
    }
  }

  async function handleApply(effect: EffectManifestEntry) {
    setBusyId(effect.id);
    setError("");
    setNotice("");
    try {
      const status = getEffectStatus(effect, index);
      let text: string | null = null;
      if (status === "downloaded") {
        try {
          text = await loadEffectFile(effect.file);
        } catch {
          text = null;
        }
      }
      if (!text) {
        text = await download(effect);
      }

      onApply(JSON.parse(text) as ImportedEffectIr);
      onClose();
    } catch (e) {
      setError(`${t.effectApplyFailed}: ${manifestErrorMessage(t, e)}`);
    } finally {
      setBusyId("");
    }
  }

  function effectDisplayName(effect: EffectManifestEntry): string {
    return pickLocalized(effect.names, language, effect.id);
  }

  const filtered = useMemo(() => {
    if (!manifest) return [];
    const keyword = query.trim().toLowerCase();
    return manifest.effects.filter((effect) => {
      if (typeFilter !== "all" && effect.type !== typeFilter) return false;
      if (!keyword) return true;
      const haystack = [
        effect.id,
        effect.file,
        effect.author ?? "",
        ...Object.values(effect.names),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(keyword);
    });
  }, [manifest, query, typeFilter]);

  return (
    <div className="settings-layer" onMouseDown={onClose}>
      <div
        className="settings-dialog library-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t.effectLibrary}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="library-header">
          <div>
            <h2>{t.effectLibrary}</h2>
            <p>{t.effectLibraryHint}</p>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label={t.effectClose}
            title={t.effectClose}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </header>

        <div className="library-toolbar">
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t.effectSearch}
            aria-label={t.effectSearch}
          />
          <select
            value={typeFilter}
            onChange={(event) =>
              setTypeFilter(event.target.value as "all" | "ring" | "beam")
            }
            aria-label={t.effectTypeAll}
          >
            <option value="all">{t.effectTypeAll}</option>
            <option value="ring">{t.effectTypeRing}</option>
            <option value="beam">{t.effectTypeBeam}</option>
          </select>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={refresh}
            disabled={loading}
          >
            {t.effectRefresh}
          </button>
        </div>

        {error && <p className="hint warn-text library-message">{error}</p>}
        {notice && <p className="hint library-message">{notice}</p>}

        <div className="library-list">
          {loading && <p className="hint">{t.effectLoading}</p>}
          {!loading && !error && filtered.length === 0 && (
            <p className="hint">
              {manifest && manifest.effects.length > 0
                ? t.effectNoMatch
                : t.effectEmpty}
            </p>
          )}

          {filtered.map((effect) => {
            const status = getEffectStatus(effect, index);
            const busy = busyId === effect.id;
            const description = pickLocalized(
              effect.description,
              language,
              "",
            );
            return (
              <article className="effect-card" key={effect.id}>
                <div className="effect-card-head">
                  <div>
                    <h3>{effectDisplayName(effect)}</h3>
                    <p className="effect-meta">
                      {effect.id}
                      {effect.version ? ` · v${effect.version}` : ""}
                      {effect.author ? ` · ${effect.author}` : ""}
                    </p>
                  </div>
                  <span className={`effect-status ${status}`}>
                    {statusLabel(t, status)}
                  </span>
                </div>
                {description && (
                  <p className="effect-desc">{description}</p>
                )}
                <div className="effect-card-actions">
                  {status !== "downloaded" && (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => handleDownload(effect)}
                      disabled={busy}
                    >
                      {busy
                        ? t.effectWorking
                        : status === "update"
                          ? t.effectUpdate
                          : t.effectDownload}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => handleApply(effect)}
                    disabled={busy}
                  >
                    {busy
                      ? t.effectWorking
                      : status === "update"
                        ? t.effectUpdateAndApply
                        : status === "downloaded"
                          ? t.effectApply
                          : t.effectDownloadAndApply}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
}
