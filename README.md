# 方块绘术 · CraftFX

面向 Minecraft NeoForge 1.21.1 的可视化特效制作工具。在图形界面中调节环形光点与定向光束的参数，实时预览效果，一键生成可编译的 Mod 工程或 Java 源码片段。

## 功能特性

- **两种特效类型**
  - 环形光点（`ring`）：半径、颜色、密度、旋转速度、粒子尺寸。
  - 定向光束（`beam`）：偏移、偏航、俯仰、长度、宽度、旋转速度，用于验证矩阵变换输入。
- **Three.js 实时预览**：按当前参数渲染环形光点或光束，支持跟随 / 定点两种生命周期模式。
- **Mod 工程识别**：选择已有工程根目录，自动读取 `build.gradle` 提取 `basePackage` 与加载器类型。
- **IR 导入 / 导出**：基于 JSON 的中间表示，导入后自动回填全部参数。
- **两档导出**
  - 导出完整工程：包含 Gradle Wrapper、模组元数据、资源与贴图。
  - 仅导出 Java 片段：只写 Java 源码与资源文件。
- **云端特效库**：从 GitHub 拉取特效清单，支持搜索、类型筛选、单个下载、SHA-1 校验、本地缓存、版本更新检测与一键回填。
- **环境检查**：检测 JDK 21；未安装时提供 Zulu JDK 21 下载入口。
- **中英文界面**：首次启动跟随系统语言，可在设置中切换。
- **应用更新**：内置 Tauri Updater，更新文件使用 minisign 公钥校验。

## 环境要求

| 场景 | 要求 |
| --- | --- |
| 运行发布版 | Windows 10 / 11 x64，WebView2 运行时 |
| 从源码构建 | Node.js 18+、Rust 稳定版、Tauri 2 构建依赖 |
| 编译生成的 Mod 工程 | JDK 21、Gradle（Wrapper 已内置） |
| 目标平台 | NeoForge 1.21.1 |

JDK 21 下载：[Azul Zulu JDK 21](https://www.azul.com/downloads/?version=java-21-lts&os=windows&architecture=x86-64-bit&package=jdk#zulu)

## 快速开始

1. 从 Releases 下载 `CraftFX_<version>_x64-setup.exe` 安装，或解压便携版压缩包后直接运行 `CraftFX.exe`（便携版需保留同目录的 `version-groups.json`、`templates`、`ir`）。
2. 选择 Mod 工程目录（可选）。工具会识别加载器与 `basePackage`。
3. 选择版本分组与 Minecraft 版本。
4. 选择特效类型并调节参数，右侧实时预览。
5. 选择输出目录，导出完整工程或 Java 片段。
6. 在生成的工程目录执行 `gradlew build` 或 `gradlew runServer`（需要 JDK 21）。

## 从源码运行

```powershell
cd tool
npm install
npm run tauri dev
```

只调试前端界面：

```powershell
cd tool
npm run dev
```

## 云端特效库

工具默认从以下地址读取特效清单：

```text
https://raw.githubusercontent.com/xiaotang666/CraftFX/main/effects/manifest.json
```

可通过环境变量 `VITE_EFFECTS_MANIFEST_URL` 指向其他清单地址（适用于本地调试或镜像）。

- 下载单个特效后按清单中的 `sha1` 校验，不一致会拒绝保存。
- 已下载的特效缓存在应用数据目录的 `effects/` 下，并记录在 `index.json` 中；浏览器预览模式使用 `localStorage`。
- 应用云端特效时会保留当前 Mod 的 `modId`，只替换特效参数，不会把工程改成 `craftfx`。

清单与 IR 格式详见 [docs/EFFECT_IR.md](docs/EFFECT_IR.md)。

## 开发与测试

```powershell
# 前端（Vitest）
cd tool
npm test
npm run build

# 生成器
cd generator
cargo test

# Tauri 后端
cd tool/src-tauri
cargo test
```

模板端到端验证（生成 → 编译 → 启动专用服务器）：

```powershell
.\scripts\verify-group.ps1 -IrPath ir/examples/beam_bolt.json
```

## 打包与发布

```powershell
# 仅构建安装包
.\scripts\package-exe.ps1

# 构建、签名、整理发布资产并生成更新文件
.\scripts\release.ps1 -Version 0.1.0 -Notes "CraftFX v0.1.0"
```

- 签名私钥放在项目根的 `.keys/craftfx.key`，密码可放在 `.keys/craftfx.key.pw-bak` 或环境变量 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`。
- `.keys/`、`*.key`、`*.pem`、`.env` 已被 `.gitignore` 排除，不会进入仓库。
- 发布资产（安装包、便携版、更新清单）输出到仓库同级的 `CraftFX-Assets`，不随源码提交。

## 目录结构

```text
CraftFX/
├─ effects/                 远端特效清单与特效 JSON
├─ generator/               Rust 生成器 crate
├─ ir/                      IR JSON Schema 与示例
├─ runtime/neoforge-1211/   参考验证工程
├─ scripts/                 打包、发布与模板验证脚本
├─ templates/               工程模板（common / neoforge / effects）
├─ tool/                    Tauri 工具（React 前端 + Rust 后端）
├─ version-groups.json      版本分组与工具链配置
└─ LICENSE
```

## 安全说明

- 仓库不包含私钥、GitHub PAT 或环境变量文件。
- `craftfx.key.pub` 是可以分发的公钥，用于校验更新签名；私钥 `craftfx.key` 仅保存在本地。
- 请勿使用 `git add -f` 强制提交被忽略的密钥文件。

## 许可

见 [LICENSE](LICENSE)。
