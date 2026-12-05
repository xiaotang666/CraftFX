use craftfx_generator::{
    generate_from_ir, load_groups as read_groups, EffectIr, GenerateReport, GenerateRequest, Group,
    OutputMode,
};
use serde::Deserialize;
use serde_json::json;
use std::path::{Path, PathBuf};
use tauri::Manager;

mod commands;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LifecyclePayload {
    pub mode: String,
    pub lifetime: u32,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneratePayload {
    pub group_id: String,
    pub minecraft_version: String,
    pub output_dir: String,
    pub mode: String,
    pub mod_id: String,
    #[serde(default)]
    pub mod_name: String,
    #[serde(default)]
    pub package_name: String,
    pub effect_id: String,
    #[serde(rename = "type")]
    pub effect_type: String,
    pub params: serde_json::Value,
    pub lifecycle: LifecyclePayload,
}

fn locate_root(candidate: &Path) -> Option<PathBuf> {
    let groups = candidate.join("version-groups.json");
    let templates = candidate.join("templates");
    if groups.is_file() && templates.is_dir() {
        Some(candidate.to_path_buf())
    } else {
        None
    }
}

/// 解析项目根目录：环境变量 > 开发目录 > 打包资源目录
fn project_root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if let Ok(value) = std::env::var("CRAFTFX_ROOT") {
        if let Some(root) = locate_root(Path::new(&value)) {
            return Ok(root);
        }
    }

    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    if let Some(root) = manifest_dir
        .parent()
        .and_then(Path::parent)
        .and_then(locate_root)
    {
        return Ok(root);
    }

    let resource_dir = app
        .path()
        .resource_dir()
        .map_err(|e| format!("无法定位资源目录: {e}"))?;
    locate_root(&resource_dir).ok_or_else(|| {
        format!(
            "未找到 version-groups.json 与 templates 目录，请设置 CRAFTFX_ROOT（当前检查: {}）",
            resource_dir.display()
        )
    })
}

fn version_expr_group(group: &Group) -> String {
    if group.version_range.min == group.version_range.max {
        group.version_range.min.clone()
    } else {
        format!("{}-{}", group.version_range.min, group.version_range.max)
    }
}

fn generate_in_root(root: &Path, payload: &GeneratePayload) -> Result<GenerateReport, String> {
    if payload.output_dir.trim().is_empty() {
        return Err("输出目录不能为空".to_string());
    }

    let groups = read_groups(root)?;
    let group = groups
        .groups
        .iter()
        .find(|item| item.id == payload.group_id)
        .cloned()
        .ok_or_else(|| format!("未找到版本分组: {}", payload.group_id))?;

    let mut compatibility = serde_json::Map::new();
    compatibility.insert(
        group.loader.clone(),
        json!([version_expr_group(&group)]),
    );

    let ir_value = json!({
        "schemaVersion": 1,
        "id": payload.effect_id,
        "type": payload.effect_type,
        "params": payload.params,
        "lifecycle": {
            "mode": payload.lifecycle.mode,
            "lifetime": payload.lifecycle.lifetime
        },
        "compatibility": serde_json::Value::Object(compatibility)
    });
    let ir: EffectIr =
        serde_json::from_value(ir_value).map_err(|e| format!("构造 IR 失败: {e}"))?;

    let output_mode = match payload.mode.as_str() {
        "project" => OutputMode::Project,
        "fragments" => OutputMode::Fragments,
        other => return Err(format!("未知导出模式: {other}")),
    };

    let optional = |value: &str| {
        let trimmed = value.trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        }
    };

    let request = GenerateRequest {
        root: root.to_path_buf(),
        ir_path: PathBuf::new(),
        out_dir: PathBuf::from(payload.output_dir.trim()),
        mode: output_mode,
        group_id: Some(payload.group_id.clone()),
        loader: None,
        minecraft_version: Some(payload.minecraft_version.clone()),
        mod_id: Some(payload.mod_id.clone()),
        package: optional(&payload.package_name),
        mod_name: optional(&payload.mod_name),
        mod_class: None,
    };

    generate_from_ir(&request, ir)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            commands::load_groups,
            commands::generate_effect,
            commands::save_effect_library,
            commands::load_effect_library,
            commands::save_effect_file,
            commands::load_effect_file,
            commands::load_effect_index,
            commands::save_effect_index,
            commands::check_java_21,
            commands::inspect_mod_project,
            commands::import_effect_ir
        ])
        .run(tauri::generate_context!())
        .expect("CraftFX 启动失败");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn test_root() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .and_then(Path::parent)
            .expect("定位项目根目录")
            .to_path_buf()
    }

    fn sample_payload(output_dir: PathBuf) -> GeneratePayload {
        GeneratePayload {
            group_id: "neoforge-1211".into(),
            minecraft_version: "1.21.1".into(),
            output_dir: output_dir.to_string_lossy().to_string(),
            mode: "project".into(),
            mod_id: "craftfx_test".into(),
            mod_name: String::new(),
            package_name: String::new(),
            effect_id: "craftfx_test:test_aura".into(),
            effect_type: "ring".into(),
            params: json!({
                "radius": 2.0,
                "color": [0.2, 0.8, 1.0],
                "density": 48,
                "rotationSpeed": 0.02,
                "particleScale": 0.18
            }),
            lifecycle: LifecyclePayload {
                mode: "follow".into(),
                lifetime: 400,
            },
        }
    }

    #[test]
    fn generates_project_from_payload() {
        let output_dir = std::env::temp_dir().join(format!("craftfx-tool-gen-{}", std::process::id()));
        let _ = fs::remove_dir_all(&output_dir);

        let payload = sample_payload(output_dir.clone());
        let report = generate_in_root(&test_root(), &payload).expect("生成工程");

        assert!(report.files_written.len() >= 10, "文件数量不足: {}", report.files_written.len());
        assert!(report
            .files_written
            .iter()
            .any(|file| file.ends_with("TestAuraRenderer.java")));
        assert!(output_dir.join("build.gradle").is_file());
        assert!(output_dir.join("gradlew").is_file());

        let _ = fs::remove_dir_all(&output_dir);
    }

    #[test]
    fn rejects_empty_output_dir() {
        let payload = sample_payload(PathBuf::new());
        assert!(generate_in_root(&test_root(), &payload).is_err());
    }

    #[test]
    fn generates_beam_project_from_payload() {
        let output_dir =
            std::env::temp_dir().join(format!("craftfx-tool-beam-{}", std::process::id()));
        let _ = fs::remove_dir_all(&output_dir);

        let mut payload = sample_payload(output_dir.clone());
        payload.effect_id = "craftfx_test:beam_bolt".into();
        payload.effect_type = "beam".into();
        payload.params = json!({
            "offset": [0.0, 1.0, 0.4],
            "yaw": 20.0,
            "pitch": 12.0,
            "length": 8.0,
            "width": 0.3,
            "color": [0.35, 0.85, 1.0],
            "density": 32,
            "rotationSpeed": 0.05
        });

        let report = generate_in_root(&test_root(), &payload).expect("生成 beam 工程");
        assert!(report
            .files_written
            .iter()
            .any(|file| file.ends_with("BeamBoltRenderer.java")));
        assert!(output_dir
            .join("src/main/java/com/example/craftfx_test/client/BeamBoltRenderer.java")
            .is_file());

        let _ = fs::remove_dir_all(&output_dir);
    }
}
