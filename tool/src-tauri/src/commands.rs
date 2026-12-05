use crate::{generate_in_root, project_root, GeneratePayload, GenerateReport};
use craftfx_generator::{load_groups as read_groups, GroupFile};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::Manager;

/// 读取版本分组表（前端下拉与分组路由的依据）
#[tauri::command]
pub fn load_groups(app: tauri::AppHandle) -> Result<GroupFile, String> {
    let root = project_root(&app)?;
    read_groups(&root)
}

/// 根据 UI 参数构造 IR 并生成代码
#[tauri::command]
pub fn generate_effect(
    app: tauri::AppHandle,
    payload: GeneratePayload,
) -> Result<GenerateReport, String> {
    let root = project_root(&app)?;
    generate_in_root(&root, &payload)
}

#[derive(Debug, Deserialize)]
pub struct EffectFilePayload {
    pub name: String,
    pub content: String,
}

fn effects_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法定位应用数据目录: {e}"))?
        .join("effects");
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建特效目录失败: {e}"))?;
    Ok(dir)
}

fn validate_effect_file_name(name: &str) -> Result<(), String> {
    let name = name.trim();
    if name.is_empty()
        || name == "manifest.json"
        || name == "index.json"
        || name.contains('/')
        || name.contains('\\')
        || name.contains(':')
        || name.contains("..")
        || !name.ends_with(".json")
    {
        return Err(format!("非法的特效文件名: {name}"));
    }
    Ok(())
}

fn write_effect_file(dir: &Path, name: &str, content: &str) -> Result<(), String> {
    validate_effect_file_name(name)?;
    craftfx_generator::validate_effect_ir_json(content)
        .map_err(|e| format!("特效文件 {name} 校验失败: {e}"))?;
    std::fs::write(dir.join(name.trim()), content)
        .map_err(|e| format!("写入特效文件 {name} 失败: {e}"))
}

fn read_effect_file(dir: &Path, name: &str) -> Result<Option<String>, String> {
    validate_effect_file_name(name)?;
    let path = dir.join(name.trim());
    if !path.is_file() {
        return Ok(None);
    }
    let text =
        std::fs::read_to_string(&path).map_err(|e| format!("读取特效文件 {name} 失败: {e}"))?;
    craftfx_generator::validate_effect_ir_json(&text)
        .map_err(|e| format!("缓存的特效文件 {name} 已损坏: {e}"))?;
    Ok(Some(text))
}

fn default_effect_index() -> serde_json::Value {
    json!({ "effects": {} })
}

fn read_effect_index(dir: &Path) -> Result<serde_json::Value, String> {
    let path = dir.join("index.json");
    if !path.is_file() {
        return Ok(default_effect_index());
    }
    let text =
        std::fs::read_to_string(&path).map_err(|e| format!("读取特效索引失败: {e}"))?;
    let value: serde_json::Value =
        serde_json::from_str(&text).map_err(|e| format!("解析特效索引失败: {e}"))?;
    if !value.is_object() {
        return Err("特效索引必须是 JSON 对象".to_string());
    }
    Ok(value)
}

fn write_effect_index(dir: &Path, index: &str) -> Result<(), String> {
    let value: serde_json::Value =
        serde_json::from_str(index).map_err(|e| format!("特效索引不是合法 JSON: {e}"))?;
    if !value.is_object() {
        return Err("特效索引必须是 JSON 对象".to_string());
    }
    std::fs::write(dir.join("index.json"), index)
        .map_err(|e| format!("写入特效索引失败: {e}"))
}

fn effect_index_entries_mut(
    index: &mut serde_json::Value,
) -> Option<&mut serde_json::Map<String, serde_json::Value>> {
    let object = index.as_object_mut()?;
    if !object.contains_key("effects") {
        object.insert("effects".to_string(), json!({}));
    }
    object.get_mut("effects")?.as_object_mut()
}

fn merge_manifest_into_index(index: &mut serde_json::Value, manifest: &serde_json::Value) {
    let Some(items) = manifest.get("effects").and_then(|value| value.as_array()) else {
        return;
    };
    let Some(entries) = effect_index_entries_mut(index) else {
        return;
    };
    for item in items {
        let Some(file) = item.get("file").and_then(|value| value.as_str()) else {
            continue;
        };
        if validate_effect_file_name(file).is_err() {
            continue;
        }
        let version = item
            .get("version")
            .and_then(|value| value.as_str())
            .unwrap_or("");
        let sha1 = item
            .get("sha1")
            .and_then(|value| value.as_str())
            .unwrap_or("");
        entries.insert(file.to_string(), json!({ "version": version, "sha1": sha1 }));
    }
}

/// 将远程特效库写入应用数据目录，返回写入的特效文件数量
#[tauri::command]
pub fn save_effect_library(
    app: tauri::AppHandle,
    manifest: String,
    files: Vec<EffectFilePayload>,
) -> Result<usize, String> {
    let manifest_value: serde_json::Value =
        serde_json::from_str(&manifest).map_err(|e| format!("特效清单不是合法 JSON: {e}"))?;
    if manifest_value
        .get("schemaVersion")
        .and_then(|value| value.as_u64())
        != Some(1)
    {
        return Err("不支持的特效清单版本".to_string());
    }

    let dir = effects_dir(&app)?;
    for file in &files {
        write_effect_file(&dir, &file.name, &file.content)?;
    }

    std::fs::write(dir.join("manifest.json"), manifest)
        .map_err(|e| format!("写入特效清单失败: {e}"))?;

    let mut index = read_effect_index(&dir)?;
    merge_manifest_into_index(&mut index, &manifest_value);
    let index_text =
        serde_json::to_string_pretty(&index).map_err(|e| format!("序列化特效索引失败: {e}"))?;
    write_effect_index(&dir, &index_text)?;

    Ok(files.len())
}

/// 下载并缓存单个特效文件
#[tauri::command]
pub fn save_effect_file(
    app: tauri::AppHandle,
    name: String,
    content: String,
) -> Result<(), String> {
    let dir = effects_dir(&app)?;
    write_effect_file(&dir, &name, &content)
}

/// 读取已缓存的单个特效文件；不存在时返回 null
#[tauri::command]
pub fn load_effect_file(
    app: tauri::AppHandle,
    name: String,
) -> Result<Option<String>, String> {
    let dir = effects_dir(&app)?;
    read_effect_file(&dir, &name)
}

/// 读取本地特效索引（记录已下载版本与 SHA-1）
#[tauri::command]
pub fn load_effect_index(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let dir = effects_dir(&app)?;
    read_effect_index(&dir)
}

/// 保存本地特效索引
#[tauri::command]
pub fn save_effect_index(app: tauri::AppHandle, index: String) -> Result<(), String> {
    let dir = effects_dir(&app)?;
    write_effect_index(&dir, &index)
}

/// 读取本地已下载的特效库摘要；未下载时返回 null
#[tauri::command]
pub fn load_effect_library(app: tauri::AppHandle) -> Result<Option<serde_json::Value>, String> {
    let dir = match app.path().app_data_dir() {
        Ok(dir) => dir.join("effects"),
        Err(_) => return Ok(None),
    };
    let manifest_path = dir.join("manifest.json");
    if !manifest_path.is_file() {
        return Ok(None);
    }

    let manifest =
        std::fs::read_to_string(&manifest_path).map_err(|e| format!("读取特效清单失败: {e}"))?;
    let value: serde_json::Value =
        serde_json::from_str(&manifest).map_err(|e| format!("解析特效清单失败: {e}"))?;
    let updated_at = value
        .get("updatedAt")
        .and_then(|item| item.as_str())
        .unwrap_or("")
        .to_string();
    let count = value
        .get("effects")
        .and_then(|item| item.as_array())
        .map(|items| items.len())
        .unwrap_or(0);

    Ok(Some(serde_json::json!({
        "updatedAt": updated_at,
        "count": count
    })))
}

#[derive(Debug, Serialize)]
pub struct JavaCheck {
    pub found: bool,
    pub version: Option<String>,
    pub path: Option<String>,
}

fn parse_java_version(output: &str) -> Option<String> {
    let marker = "version \"";
    let start = output.find(marker)? + marker.len();
    let rest = &output[start..];
    let end = rest.find('"')?;
    Some(rest[..end].to_string())
}

fn java_major(version: &str) -> Option<u32> {
    let mut parts = version.split('.');
    let first = parts.next()?;
    if first == "1" {
        return parts.next()?.parse().ok();
    }
    first
        .chars()
        .take_while(|ch| ch.is_ascii_digit())
        .collect::<String>()
        .parse()
        .ok()
}

fn read_java_version(path: &Path) -> Option<String> {
    let mut command = Command::new(path);
    command.arg("-version");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let output = command.output().ok()?;
    let text = format!(
        "{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    parse_java_version(&text)
}

fn candidate_java_paths() -> Vec<PathBuf> {
    let executable = if cfg!(windows) { "java.exe" } else { "java" };
    let mut candidates = Vec::new();

    if let Some(home) = std::env::var_os("JAVA_HOME") {
        candidates.push(PathBuf::from(home).join("bin").join(executable));
    }

    if let Some(path) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path) {
            let candidate = dir.join(executable);
            if candidate.is_file() {
                candidates.push(candidate);
            }
        }
    }

    #[cfg(windows)]
    {
        let roots = [
            (r"C:\Program Files\Zulu", "zulu-21"),
            (r"C:\Program Files\Java", "jdk-21"),
            (r"C:\Program Files\Eclipse Adoptium", "jdk-21"),
            (r"C:\Program Files\Microsoft", "jdk-21"),
            (r"C:\Program Files\Amazon Corretto", "jdk21"),
            (r"C:\Program Files\BellSoft", "jdk-21"),
        ];
        for (root, prefix) in roots {
            if let Ok(entries) = std::fs::read_dir(root) {
                for entry in entries.flatten() {
                    let name = entry.file_name().to_string_lossy().to_lowercase();
                    if name.starts_with(prefix) {
                        let candidate = entry.path().join("bin").join(executable);
                        if candidate.is_file() {
                            candidates.push(candidate);
                        }
                    }
                }
            }
        }
    }

    let mut seen = std::collections::HashSet::new();
    candidates.retain(|candidate| {
        let key = std::fs::canonicalize(candidate).unwrap_or_else(|_| candidate.clone());
        seen.insert(key)
    });
    candidates
}

fn check_java_21_impl() -> JavaCheck {
    let mut fallback: Option<(String, String)> = None;
    for path in candidate_java_paths() {
        let Some(version) = read_java_version(&path) else {
            continue;
        };
        if java_major(&version) == Some(21) {
            return JavaCheck {
                found: true,
                version: Some(version),
                path: Some(path.display().to_string()),
            };
        }
        if fallback.is_none() {
            fallback = Some((version, path.display().to_string()));
        }
    }

    match fallback {
        Some((version, path)) => JavaCheck {
            found: false,
            version: Some(version),
            path: Some(path),
        },
        None => JavaCheck {
            found: false,
            version: None,
            path: None,
        },
    }
}

/// 检查本机是否安装 JDK 21；找不到时返回已检测到的最低版本供 UI 提示
#[tauri::command]
pub async fn check_java_21() -> JavaCheck {
    tauri::async_runtime::spawn_blocking(check_java_21_impl)
        .await
        .unwrap_or(JavaCheck {
            found: false,
            version: None,
            path: None,
        })
}

/// 读取并校验 IR 文件，返回原始 JSON 供 UI 回填
#[tauri::command]
pub fn import_effect_ir(path: String) -> Result<serde_json::Value, String> {
    let trimmed = path.trim();
    if !trimmed.to_lowercase().ends_with(".json") {
        return Err("请选择 .json 格式的 IR 文件".to_string());
    }
    let text = std::fs::read_to_string(trimmed).map_err(|e| format!("读取 IR 文件失败: {e}"))?;
    craftfx_generator::validate_effect_ir_json(&text)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModProjectInfo {
    pub root: String,
    pub loader: String,
    pub base_package: Option<String>,
    pub mod_id: Option<String>,
    pub mod_name: Option<String>,
    pub minecraft_version: Option<String>,
}

fn property_value(text: &str, key: &str) -> Option<String> {
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') || trimmed.starts_with("//") {
            continue;
        }
        let Some((name, value)) = trimmed.split_once('=') else {
            continue;
        };
        if name.trim() != key {
            continue;
        }
        let value = value.trim().trim_matches('"').trim_matches('\'').trim();
        if !value.is_empty() {
            return Some(value.to_string());
        }
    }
    None
}

fn quoted_assignment(text: &str, key: &str) -> Option<String> {
    for line in text.lines() {
        let trimmed = line.trim();
        if !trimmed.starts_with(key) {
            continue;
        }
        let rest = trimmed[key.len()..].trim_start();
        let Some(rest) = rest.strip_prefix('=') else {
            continue;
        };
        let rest = rest.trim();
        let quote = rest.chars().next()?;
        if quote != '\'' && quote != '"' {
            continue;
        }
        let value = &rest[1..];
        if let Some(end) = value.find(quote) {
            let candidate = value[..end].trim();
            if !candidate.is_empty() {
                return Some(candidate.to_string());
            }
        }
    }
    None
}

fn is_valid_package_segment(value: &str) -> bool {
    !value.is_empty()
        && value
            .chars()
            .next()
            .map(|ch| ch.is_ascii_alphabetic() || ch == '_')
            .unwrap_or(false)
        && value
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '_')
}

fn is_valid_package(value: &str) -> bool {
    !value.is_empty() && value.split('.').all(is_valid_package_segment)
}

fn detect_loader(text: &str) -> &'static str {
    let lower = text.to_lowercase();
    if lower.contains("fabric-loom")
        || lower.contains("net.fabricmc")
        || lower.contains("fabric_loader_version")
    {
        "fabric"
    } else if lower.contains("net.neoforged")
        || lower.contains("neoforge")
        || lower.contains("moddev")
    {
        "neoforge"
    } else if lower.contains("net.minecraftforge") || lower.contains("forge_version") {
        "forge"
    } else {
        "unknown"
    }
}

fn parse_package(text: &str) -> Option<String> {
    for line in text.lines().take(120) {
        let trimmed = line.trim();
        let Some(rest) = trimmed.strip_prefix("package") else {
            continue;
        };
        if !rest
            .chars()
            .next()
            .map(char::is_whitespace)
            .unwrap_or(false)
        {
            continue;
        }
        let name = rest.trim_start().split(';').next().unwrap_or("").trim();
        if is_valid_package(name) {
            return Some(name.to_string());
        }
    }
    None
}

fn collect_java_packages(dir: &Path, depth: usize, out: &mut Vec<(String, bool)>) {
    if depth > 10 {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_java_packages(&path, depth + 1, out);
        } else if path.extension().and_then(|ext| ext.to_str()) == Some("java") {
            if std::fs::metadata(&path)
                .map(|meta| meta.len() > 512 * 1024)
                .unwrap_or(true)
            {
                continue;
            }
            let Ok(text) = std::fs::read_to_string(&path) else {
                continue;
            };
            if let Some(package) = parse_package(&text) {
                out.push((package, text.contains("@Mod")));
            }
        }
    }
}

fn common_package_prefix(packages: &[String]) -> Option<String> {
    let mut iter = packages.iter();
    let first = iter.next()?;
    if first.is_empty() {
        return None;
    }
    let mut prefix: Vec<&str> = first.split('.').collect();
    for package in iter {
        let segments: Vec<&str> = package.split('.').collect();
        let shared = prefix
            .iter()
            .zip(segments.iter())
            .take_while(|(left, right)| left == right)
            .count();
        prefix.truncate(shared);
        if prefix.is_empty() {
            return None;
        }
    }
    let result = prefix.join(".");
    if result.is_empty() {
        None
    } else {
        Some(result)
    }
}

#[derive(Debug, Default)]
struct SourcePackages {
    mod_package: Option<String>,
    common_prefix: Option<String>,
}

fn scan_source_packages(root: &Path) -> SourcePackages {
    let java_root = root.join("src").join("main").join("java");
    let mut packages = Vec::new();
    if java_root.is_dir() {
        collect_java_packages(&java_root, 0, &mut packages);
    }

    let mod_package = packages
        .iter()
        .filter(|(_, is_mod)| *is_mod)
        .map(|(package, _)| package.clone())
        .min_by_key(|package| package.len());
    let all_packages = packages
        .into_iter()
        .map(|(package, _)| package)
        .collect::<Vec<_>>();

    SourcePackages {
        mod_package,
        common_prefix: common_package_prefix(&all_packages),
    }
}

fn detect_base_package(
    root: &Path,
    build: &str,
    properties: &str,
    mod_id: Option<&str>,
) -> Option<String> {
    let source = scan_source_packages(root);
    if let Some(package) = source.mod_package {
        return Some(package);
    }
    if let Some(package) = source
        .common_prefix
        .filter(|package| package.split('.').count() >= 2)
    {
        return Some(package);
    }

    if let Some(package) = quoted_assignment(build, "basePackage")
        .or_else(|| quoted_assignment(build, "base_package"))
        .or_else(|| quoted_assignment(build, "packageName"))
        .filter(|package| is_valid_package(package))
    {
        return Some(package);
    }

    let group = property_value(properties, "mod_group_id")
        .or_else(|| property_value(properties, "maven_group"))
        .or_else(|| property_value(properties, "group"))
        .or_else(|| quoted_assignment(build, "group"))?;
    if !is_valid_package(&group) {
        return None;
    }

    match mod_id.filter(|id| is_valid_package_segment(id)) {
        Some(id) => Some(format!("{group}.{id}")),
        None => Some(group),
    }
}

/// 读取 Mod 工程根目录，识别加载器与 basePackage
#[tauri::command]
pub fn inspect_mod_project(root: String) -> Result<ModProjectInfo, String> {
    let root_path = PathBuf::from(root.trim());
    if !root_path.is_dir() {
        return Err("选择的目录不存在".to_string());
    }

    let build_path = [root_path.join("build.gradle"), root_path.join("build.gradle.kts")]
        .into_iter()
        .find(|path| path.is_file())
        .ok_or_else(|| {
            "未找到 build.gradle 或 build.gradle.kts，请选择 Mod 工程根目录".to_string()
        })?;
    let build =
        std::fs::read_to_string(&build_path).map_err(|e| format!("读取 build.gradle 失败: {e}"))?;

    let properties_path = root_path.join("gradle.properties");
    let properties = if properties_path.is_file() {
        std::fs::read_to_string(&properties_path)
            .map_err(|e| format!("读取 gradle.properties 失败: {e}"))?
    } else {
        String::new()
    };

    let loader = detect_loader(&format!("{build}\n{properties}")).to_string();
    let mod_id = property_value(&properties, "mod_id")
        .or_else(|| property_value(&properties, "archives_base_name"));
    let mod_name = property_value(&properties, "mod_name");
    let minecraft_version = property_value(&properties, "minecraft_version");
    let base_package = detect_base_package(&root_path, &build, &properties, mod_id.as_deref());

    Ok(ModProjectInfo {
        root: root_path.display().to_string(),
        loader,
        base_package,
        mod_id,
        mod_name,
        minecraft_version,
    })
}

#[cfg(test)]
mod java_tests {
    use super::{java_major, parse_java_version};

    #[test]
    fn parses_java_21_version() {
        let output =
            "openjdk version \"21.0.13.1\" 2026-11-17 LTS\nOpenJDK Runtime Environment";
        assert_eq!(parse_java_version(output).as_deref(), Some("21.0.13.1"));
        assert_eq!(java_major("21.0.13.1"), Some(21));
    }

    #[test]
    fn parses_legacy_java_8_version() {
        assert_eq!(java_major("1.8.0_402"), Some(8));
    }

    #[test]
    fn ignores_output_without_version() {
        assert_eq!(parse_java_version("no version here"), None);
    }
}

#[cfg(test)]
mod effect_library_tests {
    use super::{
        merge_manifest_into_index, read_effect_file, read_effect_index, validate_effect_file_name,
        write_effect_file, write_effect_index,
    };
    use serde_json::json;
    use std::fs;
    use std::path::PathBuf;

    struct TempDir {
        root: PathBuf,
    }

    impl TempDir {
        fn new(name: &str) -> Self {
            let root = std::env::temp_dir().join(format!(
                "craftfx-effects-{}-{}",
                std::process::id(),
                name
            ));
            let _ = fs::remove_dir_all(&root);
            fs::create_dir_all(&root).expect("创建临时目录");
            Self { root }
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.root);
        }
    }

    fn example_ir() -> String {
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .and_then(std::path::Path::parent)
            .expect("定位项目根目录")
            .join("ir")
            .join("examples")
            .join("healing_aura.json");
        fs::read_to_string(path).expect("读取示例 IR")
    }

    #[test]
    fn validates_effect_file_names() {
        assert!(validate_effect_file_name("healing_aura.json").is_ok());
        for name in [
            "",
            "manifest.json",
            "index.json",
            "../escape.json",
            "a/b.json",
            "a\\b.json",
            "a:b.json",
            "effect.txt",
        ] {
            assert!(
                validate_effect_file_name(name).is_err(),
                "{name} 应被拒绝"
            );
        }
    }

    #[test]
    fn writes_and_reads_effect_file() {
        let dir = TempDir::new("roundtrip");
        let content = example_ir();
        write_effect_file(&dir.root, "healing_aura.json", &content).expect("写入特效");
        assert!(dir.root.join("healing_aura.json").is_file());
        assert_eq!(
            read_effect_file(&dir.root, "healing_aura.json")
                .expect("读取特效")
                .as_deref(),
            Some(content.as_str())
        );
    }

    #[test]
    fn rejects_invalid_effect_content() {
        let dir = TempDir::new("invalid-content");
        let error = write_effect_file(
            &dir.root,
            "broken.json",
            r#"{"schemaVersion":1,"id":"craftfx:broken","type":"ring","params":{"radius":0.1,"color":[0,0,0],"density":8},"lifecycle":{"mode":"follow","lifetime":200},"compatibility":{}}"#,
        )
        .unwrap_err();
        assert!(error.contains("校验失败"));
        assert!(!dir.root.join("broken.json").exists());
    }

    #[test]
    fn reads_missing_effect_file_as_none() {
        let dir = TempDir::new("missing");
        assert_eq!(
            read_effect_file(&dir.root, "missing.json").expect("读取缺失文件"),
            None
        );
    }

    #[test]
    fn index_defaults_and_roundtrips() {
        let dir = TempDir::new("index");
        assert_eq!(
            read_effect_index(&dir.root).expect("默认索引"),
            json!({ "effects": {} })
        );

        let index = r#"{"effects":{"healing_aura.json":{"version":"1.0.0","sha1":"abc"}}}"#;
        write_effect_index(&dir.root, index).expect("写入索引");
        assert_eq!(
            read_effect_index(&dir.root).expect("读取索引"),
            json!({
                "effects": {
                    "healing_aura.json": { "version": "1.0.0", "sha1": "abc" }
                }
            })
        );
    }

    #[test]
    fn rejects_invalid_index_json() {
        let dir = TempDir::new("bad-index");
        assert!(write_effect_index(&dir.root, "not json").is_err());
        assert!(write_effect_index(&dir.root, "[]").is_err());
    }

    #[test]
    fn merges_manifest_entries_and_skips_invalid_names() {
        let mut index = json!({ "effects": {} });
        let manifest = json!({
            "effects": [
                { "file": "healing_aura.json", "version": "1.2.0", "sha1": "abc" },
                { "file": "../bad.json", "version": "9.9.9", "sha1": "bad" },
                { "file": "beam_bolt.json", "version": "2.0.0", "sha1": "def" }
            ]
        });
        merge_manifest_into_index(&mut index, &manifest);
        assert_eq!(index["effects"]["healing_aura.json"]["version"], "1.2.0");
        assert_eq!(index["effects"]["beam_bolt.json"]["sha1"], "def");
        assert!(index["effects"].get("../bad.json").is_none());
    }
}

#[cfg(test)]
mod ir_import_tests {
    use super::import_effect_ir;
    use std::path::PathBuf;

    fn example_ir(name: &str) -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .and_then(std::path::Path::parent)
            .expect("定位项目根目录")
            .join("ir")
            .join("examples")
            .join(name)
    }

    #[test]
    fn imports_bundled_ring_ir() {
        let value = import_effect_ir(example_ir("healing_aura.json").display().to_string())
            .expect("导入 ring IR");
        assert_eq!(value["type"], "ring");
        assert_eq!(value["schemaVersion"], 1);
        assert_eq!(value["params"]["radius"], 2.0);
        assert_eq!(value["params"]["density"], 32);
        assert_eq!(value["params"]["rotationSpeed"], 0.02);
        assert_eq!(value["lifecycle"]["mode"], "follow");
    }

    #[test]
    fn imports_bundled_beam_ir() {
        let value = import_effect_ir(example_ir("beam_bolt.json").display().to_string())
            .expect("导入 beam IR");
        assert_eq!(value["type"], "beam");
        assert_eq!(value["schemaVersion"], 1);
        assert_eq!(value["params"]["length"], 8.0);
        assert_eq!(value["params"]["offset"][0], 0.0);
        assert_eq!(value["params"]["offset"][1], 1.0);
        assert_eq!(value["lifecycle"]["mode"], "follow");
    }

    #[test]
    fn rejects_non_json_path() {
        let error = import_effect_ir("C:\\tmp\\effect.txt".to_string()).unwrap_err();
        assert!(error.contains(".json"));
    }

    #[test]
    fn rejects_missing_ir_file() {
        let missing = std::env::temp_dir().join(format!(
            "craftfx-missing-ir-{}.json",
            std::process::id()
        ));
        let _ = std::fs::remove_file(&missing);
        let error = import_effect_ir(missing.display().to_string()).unwrap_err();
        assert!(error.contains("读取 IR 文件失败"));
    }
}

#[cfg(test)]
mod project_tests {
    use super::{
        common_package_prefix, detect_loader, inspect_mod_project, is_valid_package,
        is_valid_package_segment, parse_package, property_value, quoted_assignment,
        scan_source_packages, ModProjectInfo,
    };
    use std::fs;
    use std::path::PathBuf;

    struct TempProject {
        root: PathBuf,
    }

    impl TempProject {
        fn new(name: &str) -> Self {
            let root = std::env::temp_dir().join(format!(
                "craftfx-test-{}-{}",
                std::process::id(),
                name
            ));
            let _ = fs::remove_dir_all(&root);
            fs::create_dir_all(&root).expect("创建临时工程目录");
            Self { root }
        }

        fn write(&self, relative: &str, content: &str) {
            let path = self.root.join(relative);
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent).expect("创建测试子目录");
            }
            fs::write(path, content).expect("写入测试文件");
        }

        fn inspect(&self) -> ModProjectInfo {
            inspect_mod_project(self.root.display().to_string()).expect("识别 Mod 工程")
        }
    }

    impl Drop for TempProject {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.root);
        }
    }

    #[test]
    fn extracts_properties_and_gradle_group() {
        let properties = " # comment\nmod_group_id = com.example\nmod_id='examplemod'\n\n";
        assert_eq!(
            property_value(properties, "mod_group_id").as_deref(),
            Some("com.example")
        );
        assert_eq!(
            property_value(properties, "mod_id").as_deref(),
            Some("examplemod")
        );
        assert_eq!(property_value(properties, "missing"), None);

        assert_eq!(
            quoted_assignment("group = 'com.example'\n", "group").as_deref(),
            Some("com.example")
        );
        assert_eq!(
            quoted_assignment("group = \"com.example\"\n", "group").as_deref(),
            Some("com.example")
        );
        assert_eq!(quoted_assignment("group = mod_group_id\n", "group"), None);
    }

    #[test]
    fn validates_java_packages() {
        assert!(is_valid_package("com.example.examplemod"));
        assert!(is_valid_package("_internal.mod"));
        assert!(!is_valid_package(""));
        assert!(!is_valid_package("com..example"));
        assert!(!is_valid_package("com.example.123mod"));
        assert!(!is_valid_package("com.example.${modid}"));
        assert!(is_valid_package_segment("examplemod"));
        assert!(is_valid_package_segment("_example"));
        assert!(!is_valid_package_segment("example-mod"));
        assert!(!is_valid_package_segment(""));
    }

    #[test]
    fn detects_supported_loaders_case_insensitively() {
        assert_eq!(detect_loader("fabric-loom"), "fabric");
        assert_eq!(detect_loader("NET.FABRICMC"), "fabric");
        assert_eq!(detect_loader("fabric_loader_version=0.16"), "fabric");
        assert_eq!(detect_loader("NET.NEOFORGED.MODDEV"), "neoforge");
        assert_eq!(detect_loader("net.minecraftforge.gradle"), "forge");
        assert_eq!(detect_loader("plugins { id 'java' }"), "unknown");
    }

    #[test]
    fn parses_package_declaration() {
        assert_eq!(
            parse_package("package com.example.examplemod;\n@Mod(\"example\")"),
            Some("com.example.examplemod".to_string())
        );
        assert_eq!(
            parse_package("// package com.wrong;\npackage com.right.mod;"),
            Some("com.right.mod".to_string())
        );
        assert_eq!(parse_package("package 123.bad;"), None);
        assert_eq!(parse_package("class NoPackage {}"), None);
    }

    #[test]
    fn computes_common_package_prefix() {
        let nested = vec![
            "com.example.examplemod".to_string(),
            "com.example.examplemod.client".to_string(),
        ];
        assert_eq!(
            common_package_prefix(&nested).as_deref(),
            Some("com.example.examplemod")
        );

        let divergent = vec!["com.foo".to_string(), "net.bar".to_string()];
        assert_eq!(common_package_prefix(&divergent), None);

        let single = vec!["com.example.mod".to_string()];
        assert_eq!(
            common_package_prefix(&single).as_deref(),
            Some("com.example.mod")
        );

        let empty: Vec<String> = Vec::new();
        assert_eq!(common_package_prefix(&empty), None);
    }

    #[test]
    fn scans_mod_package_from_sources() {
        let project = TempProject::new("scan-mod");
        project.write(
            "src/main/java/com/example/examplemod/ExampleMod.java",
            "package com.example.examplemod;\n@Mod(\"examplemod\")\nclass ExampleMod {}\n",
        );

        let result = scan_source_packages(&project.root);
        assert_eq!(
            result.mod_package.as_deref(),
            Some("com.example.examplemod")
        );
        assert_eq!(
            result.common_prefix.as_deref(),
            Some("com.example.examplemod")
        );
    }

    #[test]
    fn inspects_neoforge_project_end_to_end() {
        let project = TempProject::new("neoforge-e2e");
        project.write(
            "build.gradle",
            "plugins { id 'net.neoforged.moddev' version '2.0.149' }\ngroup = mod_group_id\n",
        );
        project.write(
            "gradle.properties",
            "mod_id=examplemod\nmod_name=Example Mod\nmod_group_id=com.example\nminecraft_version=1.21.1\n",
        );
        project.write(
            "src/main/java/com/example/examplemod/ExampleMod.java",
            "package com.example.examplemod;\n@Mod(\"examplemod\")\nclass ExampleMod {}\n",
        );

        let info = project.inspect();
        assert_eq!(info.loader, "neoforge");
        assert_eq!(info.base_package.as_deref(), Some("com.example.examplemod"));
        assert_eq!(info.mod_id.as_deref(), Some("examplemod"));
        assert_eq!(info.mod_name.as_deref(), Some("Example Mod"));
        assert_eq!(info.minecraft_version.as_deref(), Some("1.21.1"));
    }

    #[test]
    fn inspects_fabric_project_end_to_end() {
        let project = TempProject::new("fabric-e2e");
        project.write(
            "build.gradle",
            "plugins { id 'fabric-loom' version '1.9-SNAPSHOT' }\ngroup = 'com.example'\n",
        );
        project.write(
            "gradle.properties",
            "maven_group=com.example\narchives_base_name=examplemod\n",
        );

        let info = project.inspect();
        assert_eq!(info.loader, "fabric");
        assert_eq!(info.base_package.as_deref(), Some("com.example.examplemod"));
        assert_eq!(info.mod_id.as_deref(), Some("examplemod"));
    }

    #[test]
    fn inspects_forge_project_end_to_end() {
        let project = TempProject::new("forge-e2e");
        project.write(
            "build.gradle",
            "plugins { id 'net.minecraftforge.gradle' }\ngroup = 'com.example'\n",
        );
        project.write("gradle.properties", "mod_id=examplemod\n");

        let info = project.inspect();
        assert_eq!(info.loader, "forge");
        assert_eq!(info.base_package.as_deref(), Some("com.example.examplemod"));
    }

    #[test]
    fn prefers_mod_class_package_over_group() {
        let project = TempProject::new("source-priority");
        project.write(
            "build.gradle",
            "plugins { id 'net.neoforged.moddev' }\ngroup = mod_group_id\n",
        );
        project.write(
            "gradle.properties",
            "mod_id=examplemod\nmod_group_id=com.example\n",
        );
        project.write(
            "src/main/java/com/acme/custom/ExampleMod.java",
            "package com.acme.custom;\n@Mod(\"x\")\nclass ExampleMod {}\n",
        );

        let info = project.inspect();
        assert_eq!(info.base_package.as_deref(), Some("com.acme.custom"));
    }

    #[test]
    fn uses_common_source_prefix_without_mod_annotation() {
        let project = TempProject::new("common-prefix");
        project.write(
            "build.gradle",
            "plugins { id 'net.neoforged.moddev' }\ngroup = 'com.example'\n",
        );
        project.write(
            "src/main/java/com/acme/mod/A.java",
            "package com.acme.mod;\nclass A {}\n",
        );
        project.write(
            "src/main/java/com/acme/mod/client/B.java",
            "package com.acme.mod.client;\nclass B {}\n",
        );

        let info = project.inspect();
        assert_eq!(info.base_package.as_deref(), Some("com.acme.mod"));
    }

    #[test]
    fn reads_build_gradle_kts_group_literal() {
        let project = TempProject::new("kts");
        project.write(
            "build.gradle.kts",
            "plugins { id(\"net.neoforged.moddev\") }\ngroup = \"com.example\"\n",
        );

        let info = project.inspect();
        assert_eq!(info.loader, "neoforge");
        assert_eq!(info.base_package.as_deref(), Some("com.example"));
        assert_eq!(info.mod_id, None);
    }

    #[test]
    fn uses_explicit_base_package_property() {
        let project = TempProject::new("explicit-package");
        project.write(
            "build.gradle",
            "plugins { id 'net.neoforged.moddev' }\ngroup = 'com.example'\nbasePackage = 'com.acme.effects'\n",
        );

        let info = project.inspect();
        assert_eq!(info.base_package.as_deref(), Some("com.acme.effects"));
    }

    #[test]
    fn uses_group_literal_without_properties() {
        let project = TempProject::new("no-props");
        project.write(
            "build.gradle",
            "plugins { id 'net.neoforged.moddev' }\ngroup = 'com.example'\n",
        );

        let info = project.inspect();
        assert_eq!(info.loader, "neoforge");
        assert_eq!(info.base_package.as_deref(), Some("com.example"));
        assert_eq!(info.mod_id, None);
    }

    #[test]
    fn returns_no_package_without_hints() {
        let project = TempProject::new("no-hints");
        project.write("build.gradle", "plugins { id 'java' }\n");

        let info = project.inspect();
        assert_eq!(info.loader, "unknown");
        assert_eq!(info.base_package, None);
    }

    #[test]
    fn rejects_missing_directory() {
        let missing =
            std::env::temp_dir().join(format!("craftfx-missing-{}", std::process::id()));
        let _ = fs::remove_dir_all(&missing);

        let error = inspect_mod_project(missing.display().to_string()).unwrap_err();
        assert!(error.contains("目录不存在"));
    }

    #[test]
    fn rejects_directory_without_build_file() {
        let project = TempProject::new("no-build");
        let error = inspect_mod_project(project.root.display().to_string()).unwrap_err();
        assert!(error.contains("build.gradle"));
    }

    #[test]
    fn handles_property_edge_cases() {
        let properties =
            "  mod_id =   examplemod   \nmod_id=second\nempty=\n# mod_group_id=ignored\n";
        assert_eq!(
            property_value(properties, "mod_id").as_deref(),
            Some("examplemod")
        );
        assert_eq!(property_value(properties, "empty"), None);
        assert_eq!(property_value(properties, "mod_group_id"), None);
        assert_eq!(property_value(properties, "MOD_ID"), None);
    }

    #[test]
    fn handles_quoted_assignment_edge_cases() {
        assert_eq!(
            quoted_assignment("  group = ' com.example ' \n", "group").as_deref(),
            Some("com.example")
        );
        assert_eq!(
            quoted_assignment("group = \"com.example\" // note\n", "group").as_deref(),
            Some("com.example")
        );
        assert_eq!(quoted_assignment("group = ''\n", "group"), None);
        assert_eq!(quoted_assignment("group = \"com.example\n", "group"), None);
        assert_eq!(
            quoted_assignment("group.ext = 'com.example'\n", "group"),
            None
        );
    }

    #[test]
    fn package_validation_edge_cases() {
        assert!(!is_valid_package("com.example."));
        assert!(!is_valid_package(".com.example"));
        assert!(!is_valid_package("com. example"));
        assert!(!is_valid_package_segment("9mod"));
        assert!(!is_valid_package_segment("mod-name"));
        assert!(is_valid_package("com.example.mod_2"));
    }

    #[test]
    fn loader_precedence_and_empty_text() {
        assert_eq!(detect_loader("fabric-loom net.minecraftforge"), "fabric");
        assert_eq!(
            detect_loader("net.neoforged net.minecraftforge"),
            "neoforge"
        );
        assert_eq!(detect_loader("moddev"), "neoforge");
        assert_eq!(detect_loader(""), "unknown");
    }

    #[test]
    fn parses_package_with_whitespace_and_annotations() {
        assert_eq!(
            parse_package("package\tcom.example.mod ;\r\n"),
            Some("com.example.mod".to_string())
        );
        assert_eq!(
            parse_package("@Deprecated\npackage com.example.mod; // note\n"),
            Some("com.example.mod".to_string())
        );
        assert_eq!(parse_package("package ;"), None);
        assert_eq!(
            parse_package("package com.example.mod"),
            Some("com.example.mod".to_string())
        );
    }

    #[test]
    fn common_package_prefix_edge_cases() {
        let empty_name = vec!["".to_string()];
        assert_eq!(common_package_prefix(&empty_name), None);

        let single_segment = vec!["mod".to_string()];
        assert_eq!(
            common_package_prefix(&single_segment).as_deref(),
            Some("mod")
        );

        let shared_one_segment = vec!["com.foo".to_string(), "com.bar".to_string()];
        assert_eq!(
            common_package_prefix(&shared_one_segment).as_deref(),
            Some("com")
        );

        let case_diff = vec!["Com.Example".to_string(), "com.example".to_string()];
        assert_eq!(common_package_prefix(&case_diff), None);
    }

    #[test]
    fn scan_source_packages_ignores_invalid_files() {
        let project = TempProject::new("scan-invalid");
        project.write(
            "src/main/java/com/acme/mod/A.java",
            "package com.acme.mod;\nclass A {}\n",
        );
        project.write("src/main/java/com/acme/mod/README.txt", "not java");
        project.write(
            "src/main/java/com/acme/mod/NoPackage.java",
            "class NoPackage {}\n",
        );
        project.write(
            "src/main/java/com/acme/mod/BadPackage.java",
            "package 123.bad;\nclass BadPackage {}\n",
        );

        let result = scan_source_packages(&project.root);
        assert_eq!(result.mod_package, None);
        assert_eq!(result.common_prefix.as_deref(), Some("com.acme.mod"));
    }

    #[test]
    fn scan_source_packages_prefers_shortest_mod_package() {
        let project = TempProject::new("scan-multi-mod");
        project.write(
            "src/main/java/com/acme/mod/ModA.java",
            "package com.acme.mod;\n@Mod(\"a\")\nclass ModA {}\n",
        );
        project.write(
            "src/main/java/com/acme/mod/client/ModB.java",
            "package com.acme.mod.client;\n@Mod(\"b\")\nclass ModB {}\n",
        );

        let result = scan_source_packages(&project.root);
        assert_eq!(result.mod_package.as_deref(), Some("com.acme.mod"));
    }

    #[test]
    fn inspect_reads_group_from_properties() {
        let project = TempProject::new("props-group");
        project.write(
            "build.gradle",
            "plugins { id 'net.neoforged.moddev' }\ngroup = project.group\n",
        );
        project.write("gradle.properties", "group=com.example\nmod_id=examplemod\n");

        let info = project.inspect();
        assert_eq!(info.loader, "neoforge");
        assert_eq!(info.base_package.as_deref(), Some("com.example.examplemod"));
    }

    #[test]
    fn inspect_prefers_build_gradle_when_both_exist() {
        let project = TempProject::new("both-build-files");
        project.write(
            "build.gradle",
            "plugins { id 'net.neoforged.moddev' }\ngroup = 'com.gradle'\n",
        );
        project.write(
            "build.gradle.kts",
            "plugins { id(\"fabric-loom\") }\ngroup = \"com.kts\"\n",
        );

        let info = project.inspect();
        assert_eq!(info.loader, "neoforge");
        assert_eq!(info.base_package.as_deref(), Some("com.gradle"));
    }

    #[test]
    fn rejects_non_utf8_build_file() {
        let project = TempProject::new("non-utf8");
        fs::write(project.root.join("build.gradle"), [0xff, 0xfe, 0x00]).expect("写入非 UTF-8");

        let error = inspect_mod_project(project.root.display().to_string()).unwrap_err();
        assert!(error.contains("读取 build.gradle 失败"));
    }

    #[test]
    fn inspect_trims_root_path() {
        let project = TempProject::new("trim-root");
        project.write(
            "build.gradle",
            "plugins { id 'net.neoforged.moddev' }\ngroup = 'com.example'\n",
        );

        let info =
            inspect_mod_project(format!("  {}  ", project.root.display())).expect("识别工程");
        assert_eq!(info.loader, "neoforge");
    }

    #[test]
    fn ignores_invalid_group_values() {
        let project = TempProject::new("invalid-group");
        project.write(
            "build.gradle",
            "plugins { id 'net.neoforged.moddev' }\ngroup = mod_group_id\n",
        );
        project.write(
            "gradle.properties",
            "mod_group_id=com.example.\nmod_id=examplemod\n",
        );

        let info = project.inspect();
        assert_eq!(info.base_package, None);
    }

    #[test]
    fn hyphenated_mod_id_falls_back_to_group() {
        let project = TempProject::new("hyphen-modid");
        project.write(
            "build.gradle",
            "plugins { id 'net.neoforged.moddev' }\ngroup = 'com.example'\n",
        );
        project.write("gradle.properties", "mod_id=example-mod\n");

        let info = project.inspect();
        assert_eq!(info.base_package.as_deref(), Some("com.example"));
    }

    #[test]
    fn trims_explicit_base_package() {
        let project = TempProject::new("explicit-space");
        project.write(
            "build.gradle",
            "plugins { id 'net.neoforged.moddev' }\nbasePackage = '  com.acme.effects  '\n",
        );

        let info = project.inspect();
        assert_eq!(info.base_package.as_deref(), Some("com.acme.effects"));
    }

    #[test]
    fn fabric_source_package_preferred_over_group() {
        let project = TempProject::new("fabric-source");
        project.write(
            "build.gradle",
            "plugins { id 'fabric-loom' }\ngroup = 'com.example'\n",
        );
        project.write(
            "gradle.properties",
            "maven_group=com.example\narchives_base_name=examplemod\n",
        );
        project.write(
            "src/main/java/com/acme/fabric/ExampleMod.java",
            "package com.acme.fabric;\npublic class ExampleMod {}\n",
        );

        let info = project.inspect();
        assert_eq!(info.loader, "fabric");
        assert_eq!(info.base_package.as_deref(), Some("com.acme.fabric"));
    }
}
