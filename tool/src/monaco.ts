import * as monaco from "monaco-editor";
import { loader } from "@monaco-editor/react";
import editorWorker from "monaco-editor/editor/editor.worker.js?worker";
import jsonWorker from "monaco-editor/language/json/json.worker.js?worker";

declare global {
  interface Window {
    MonacoEnvironment?: {
      getWorker: (moduleId: string, label: string) => Worker;
    };
  }
}

// 本地注册 worker，避免 Monaco 回退到 CDN（Tauri 离线环境不可用）
window.MonacoEnvironment = {
  getWorker: (_moduleId, label) => (label === "json" ? new jsonWorker() : new editorWorker()),
};

loader.config({ monaco });
