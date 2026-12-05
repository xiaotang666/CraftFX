use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupFile {
    pub schema_version: u32,
    #[serde(default = "default_effect_templates_path")]
    pub effect_templates_path: String,
    pub groups: Vec<Group>,
}

fn default_effect_templates_path() -> String {
    "templates/effects".to_string()
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Group {
    pub id: String,
    pub loader: String,
    pub display_name: String,
    pub minecraft_versions: Vec<String>,
    pub version_range: VersionRange,
    pub template_path: String,
    pub common_template_path: String,
    pub source_set_policy: String,
    pub client_isolation: String,
    pub deprecation_status: String,
    #[serde(default)]
    pub deprecation_note: String,
    pub toolchain: Toolchain,
    #[serde(default)]
    pub maven_mirrors: Vec<MavenMirror>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionRange {
    pub min: String,
    pub max: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Toolchain {
    pub java: u32,
    pub gradle: String,
    pub gradle_distribution_url: String,
    pub mod_dev_gradle: String,
    pub neo_forge: String,
    pub parchment_minecraft: String,
    pub parchment_mappings: String,
    pub loader_version_range: String,
    pub minecraft_version_range: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MavenMirror {
    pub url: String,
    #[serde(default)]
    pub include_group: Option<String>,
    #[serde(default)]
    pub comment: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectIr {
    pub schema_version: u32,
    pub id: String,
    #[serde(rename = "type")]
    pub effect_type: String,
    pub params: serde_json::Value,
    pub lifecycle: Lifecycle,
    pub compatibility: HashMap<String, Vec<String>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RingParams {
    pub radius: f32,
    pub color: [f32; 3],
    pub density: u32,
    #[serde(default = "default_rotation_speed")]
    pub rotation_speed: f32,
    #[serde(default = "default_particle_scale")]
    pub particle_scale: f32,
}

/// 定向光束参数：offset/yaw/pitch 由渲染器组合为 translate -> rotateY -> rotateX 矩阵。
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BeamParams {
    pub offset: [f32; 3],
    pub yaw: f32,
    pub pitch: f32,
    pub length: f32,
    pub width: f32,
    pub color: [f32; 3],
    pub density: u32,
    #[serde(default = "default_rotation_speed")]
    pub rotation_speed: f32,
}

fn default_rotation_speed() -> f32 {
    0.02
}

fn default_particle_scale() -> f32 {
    0.18
}

/// 按 type 解析后的强类型参数，供校验与占位符生成共用。
pub enum EffectParams {
    Ring(RingParams),
    Beam(BeamParams),
}

fn parse_params(ir: &EffectIr) -> Result<EffectParams, String> {
    match ir.effect_type.as_str() {
        "ring" => serde_json::from_value(ir.params.clone())
            .map(EffectParams::Ring)
            .map_err(|e| format!("ring 参数解析失败: {e}")),
        "beam" => serde_json::from_value(ir.params.clone())
            .map(EffectParams::Beam)
            .map_err(|e| format!("beam 参数解析失败: {e}")),
        other => Err(format!(
            "不支持的特效类型 {other}，仅支持 ring / beam"
        )),
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Lifecycle {
    pub mode: String,
    pub lifetime: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OutputMode {
    Project,
    Fragments,
}

#[derive(Debug, Clone)]
pub struct GenerateRequest {
    pub root: PathBuf,
    pub ir_path: PathBuf,
    pub out_dir: PathBuf,
    pub mode: OutputMode,
    pub group_id: Option<String>,
    pub loader: Option<String>,
    pub minecraft_version: Option<String>,
    pub mod_id: Option<String>,
    pub package: Option<String>,
    pub mod_name: Option<String>,
    pub mod_class: Option<String>,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerateReport {
    pub group_id: String,
    pub loader: String,
    pub minecraft_version: String,
    pub output_dir: PathBuf,
    pub files_written: Vec<String>,
    pub warnings: Vec<String>,
}

pub fn load_groups(root: &Path) -> Result<GroupFile, String> {
    let path = root.join("version-groups.json");
    let text = fs::read_to_string(&path)
        .map_err(|e| format!("无法读取 {}: {e}", path.display()))?;
    let file: GroupFile = serde_json::from_str(&text)
        .map_err(|e| format!("解析 {} 失败: {e}", path.display()))?;
    if file.schema_version != 1 {
        return Err(format!("不支持的 version-groups schemaVersion: {}", file.schema_version));
    }
    Ok(file)
}

pub fn load_ir(path: &Path) -> Result<EffectIr, String> {
    let text = fs::read_to_string(path)
        .map_err(|e| format!("无法读取 IR {}: {e}", path.display()))?;
    let ir: EffectIr = serde_json::from_str(&text)
        .map_err(|e| format!("解析 IR {} 失败: {e}", path.display()))?;
    validate_ir(&ir)?;
    Ok(ir)
}

fn validate_ir(ir: &EffectIr) -> Result<(), String> {
    if ir.schema_version != 1 {
        return Err(format!("不支持的 IR schemaVersion: {}", ir.schema_version));
    }    let params = parse_params(ir)?;
    let (namespace, name) = split_id(&ir.id)?;
    if !is_valid_ident(&namespace) {
        return Err(format!("IR id 命名空间不合法: {namespace}"));
    }
    if name.is_empty() {
        return Err("IR id 缺少路径部分".to_string());
    }
    match &params {
        EffectParams::Ring(p) => {
            if !(0.25..=16.0).contains(&p.radius) {
                return Err(format!("radius 超出范围 0.25..16: {}", p.radius));
            }
            if !(1..=256).contains(&p.density) {
                return Err(format!("density 超出范围 1..256: {}", p.density));
            }
            if !(-1.0..=1.0).contains(&p.rotation_speed) {
                return Err(format!(
                    "rotationSpeed 超出范围 -1..1: {}",
                    p.rotation_speed
                ));
            }
            if !(0.05..=2.0).contains(&p.particle_scale) {
                return Err(format!(
                    "particleScale 超出范围 0.05..2: {}",
                    p.particle_scale
                ));
            }
            validate_color(&p.color)?;
        }
        EffectParams::Beam(p) => {
            for (axis, value) in ["x", "y", "z"].iter().zip(p.offset.iter()) {
                if !(-16.0..=16.0).contains(value) {
                    return Err(format!("offset.{axis} 超出范围 -16..16: {value}"));
                }
            }
            if !(-180.0..=180.0).contains(&p.yaw) {
                return Err(format!("yaw 超出范围 -180..180: {}", p.yaw));
            }
            if !(-90.0..=90.0).contains(&p.pitch) {
                return Err(format!("pitch 超出范围 -90..90: {}", p.pitch));
            }
            if !(0.5..=32.0).contains(&p.length) {
                return Err(format!("length 超出范围 0.5..32: {}", p.length));
            }
            if !(0.05..=2.0).contains(&p.width) {
                return Err(format!("width 超出范围 0.05..2: {}", p.width));
            }
            if !(1..=128).contains(&p.density) {
                return Err(format!("density 超出范围 1..128: {}", p.density));
            }
            if !(-0.5..=0.5).contains(&p.rotation_speed) {
                return Err(format!(
                    "rotationSpeed 超出范围 -0.5..0.5: {}",
                    p.rotation_speed
                ));
            }
            validate_color(&p.color)?;
        }
    }
    if !(20..=12000).contains(&ir.lifecycle.lifetime) {
        return Err(format!("lifetime 超出范围 20..12000: {}", ir.lifecycle.lifetime));
    }
    if ir.lifecycle.mode != "follow" && ir.lifecycle.mode != "burst" {
        return Err(format!("lifecycle.mode 只能是 follow 或 burst: {}", ir.lifecycle.mode));
    }
    Ok(())
}

/// 解析并校验一段 IR JSON，返回原始 JSON 供工具端回填表单。
pub fn validate_effect_ir_json(json: &str) -> Result<serde_json::Value, String> {
    let value: serde_json::Value =
        serde_json::from_str(json).map_err(|e| format!("解析 IR 失败: {e}"))?;
    let ir: EffectIr =
        serde_json::from_value(value.clone()).map_err(|e| format!("IR 结构不合法: {e}"))?;
    validate_ir(&ir)?;
    Ok(value)
}

fn validate_color(color: &[f32; 3]) -> Result<(), String> {
    for c in color {
        if !(0.0..=1.0).contains(c) {
            return Err(format!("color 分量必须在 0..1: {c}"));
        }
    }
    Ok(())
}

pub fn resolve_group<'a>(
    groups: &'a [Group],
    group_id: Option<&str>,
    loader: Option<&str>,
    minecraft_version: Option<&str>,
) -> Result<(&'a Group, String), String> {
    if let Some(id) = group_id {
        let group = groups
            .iter()
            .find(|g| g.id == id)
            .ok_or_else(|| format!("未找到分组: {id}"))?;
        let version = minecraft_version
            .map(|v| v.to_string())
            .unwrap_or_else(|| group.version_range.min.clone());
        if !version_in_range(&version, &group.version_range) {
            return Err(format!(
                "版本 {version} 不在分组 {} 覆盖范围 {}..{} 内",
                group.id, group.version_range.min, group.version_range.max
            ));
        }
        return Ok((group, version));
    }
    let loader = loader.ok_or("必须提供 --group 或 --loader + --mc-version")?;
    let version = minecraft_version.ok_or("提供 --loader 时必须同时提供 --mc-version")?;
    let group = groups
        .iter()
        .find(|g| g.loader == loader && version_in_range(version, &g.version_range))
        .ok_or_else(|| format!("没有分组覆盖 {loader} {version}"))?;
    Ok((group, version.to_string()))
}

pub fn generate(req: &GenerateRequest) -> Result<GenerateReport, String> {
    let ir = load_ir(&req.ir_path)?;
    generate_from_ir(req, ir)
}

/// 直接使用调用方构造的 IR 生成工程（供工具 UI 使用，无需落地 IR 文件）。
pub fn generate_from_ir(req: &GenerateRequest, ir: EffectIr) -> Result<GenerateReport, String> {
    let groups = load_groups(&req.root)?;
    validate_ir(&ir)?;
    let (group, target_version) = resolve_group(
        &groups.groups,
        req.group_id.as_deref(),
        req.loader.as_deref(),
        req.minecraft_version.as_deref(),
    )?;
    let group = group.clone();

    let (namespace, effect_name) = split_id(&ir.id)?;
    let mod_id = req.mod_id.clone().unwrap_or_else(|| namespace.to_string());
    if !is_valid_ident(&mod_id) {
        return Err(format!("modid 不合法（需小写字母/数字/下划线）: {mod_id}"));
    }

    let mut warnings = Vec::new();
    if group.deprecation_status != "active" {
        warnings.push(format!(
            "分组 {} 状态为 {}：{}",
            group.id, group.deprecation_status, group.deprecation_note
        ));
    }
    match ir.compatibility.get(&group.loader) {
        None => warnings.push(format!(
            "IR 未声明加载器 {} 的 compatibility，导出前请人工确认",
            group.loader
        )),
        Some(exprs) => {
            if !exprs.iter().any(|e| version_matches(&target_version, e)) {
                warnings.push(format!(
                    "该特效在 {} {} 下可能因渲染签名变化而需要手动调整（compatibility: {:?}）",
                    group.loader, target_version, exprs
                ));
            }
        }
    }
    let _ = &group.source_set_policy;
    let _ = &group.client_isolation;

    let package = req
        .package
        .clone()
        .unwrap_or_else(|| format!("com.example.{mod_id}"));
    if package.split('.').any(|seg| !is_valid_ident(seg)) {
        return Err(format!("包名不合法: {package}"));
    }
    let mod_class = req
        .mod_class
        .clone()
        .unwrap_or_else(|| to_pascal_case(&mod_id));
    let effect_class = to_pascal_case(&effect_name);
    let effect_const = to_upper_snake(&effect_name);

    let params = parse_params(&ir)?;
    let placeholders = build_placeholders(
        &params,
        &ir,
        &group,
        &target_version,
        &mod_id,
        &effect_name,
        &effect_class,
        &effect_const,
        &mod_class,
        &package,
        req.mod_name.as_deref(),
    );

    let mut report = GenerateReport {
        group_id: group.id.clone(),
        loader: group.loader.clone(),
        minecraft_version: target_version,
        output_dir: req.out_dir.clone(),
        ..Default::default()
    };
    report.warnings = warnings;

    let common_dir = req.root.join(&group.common_template_path);
    let group_dir = req.root.join(&group.template_path);
    let type_dir = req
        .root
        .join(&groups.effect_templates_path)
        .join(&ir.effect_type);
    if !common_dir.is_dir() {
        return Err(format!("公共模板目录不存在: {}", common_dir.display()));
    }
    if !group_dir.is_dir() {
        return Err(format!("分组模板目录不存在: {}", group_dir.display()));
    }
    // ring 作为基线模板保留在公共/分组目录；其它类型必须提供类型覆盖层。
    if !type_dir.is_dir() && ir.effect_type != "ring" {
        return Err(format!(
            "特效类型 {} 的模板目录不存在: {}",
            ir.effect_type,
            type_dir.display()
        ));
    }

    // 渲染顺序：公共 -> 分组 -> 类型覆盖层。先收集类型层会覆盖的输出路径，
    // 基线层跳过这些文件，避免用错误类型的占位符渲染（如 beam 工程命中 ring 模板）。
    let mut type_overrides = BTreeSet::new();
    if type_dir.is_dir() {
        type_overrides = collect_output_paths(&type_dir, &placeholders)?;
    }
    render_tree(&common_dir, &req.out_dir, req.mode, &placeholders, &type_overrides, &mut report)?;
    render_tree(&group_dir, &req.out_dir, req.mode, &placeholders, &type_overrides, &mut report)?;
    if type_dir.is_dir() {
        render_tree(
            &type_dir,
            &req.out_dir,
            req.mode,
            &placeholders,
            &BTreeSet::new(),
            &mut report,
        )?;
    }

    Ok(report)
}

fn build_placeholders(
    params: &EffectParams,
    ir: &EffectIr,
    group: &Group,
    target_version: &str,
    mod_id: &str,
    effect_name: &str,
    effect_class: &str,
    effect_const: &str,
    mod_class: &str,
    package: &str,
    mod_name: Option<&str>,
) -> BTreeMap<String, String> {
    let mut map = BTreeMap::new();
    let color = match params {
        EffectParams::Ring(p) => &p.color,
        EffectParams::Beam(p) => &p.color,
    };
    let (r, g, b) = (
        (color[0] * 255.0).round() as u32,
        (color[1] * 255.0).round() as u32,
        (color[2] * 255.0).round() as u32,
    );
    let default_mode = if ir.lifecycle.mode == "follow" {
        "MODE_FOLLOW"
    } else {
        "MODE_BURST"
    };

    map.insert("MODID".into(), mod_id.into());
    map.insert(
        "MOD_NAME".into(),
        mod_name
            .map(|s| s.to_string())
            .unwrap_or_else(|| format!("{effect_class} FX")),
    );
    map.insert("MOD_CLASS".into(), mod_class.into());
    map.insert("MOD_VERSION".into(), "1.0.0".into());
    map.insert("MOD_GROUP_ID".into(), package.into());
    map.insert("MOD_AUTHORS".into(), "CraftFX".into());
    map.insert(
        "MOD_DESCRIPTION".into(),
        format!("Generated by CraftFX from {}", ir.id),
    );
    map.insert("PACKAGE".into(), package.into());
    map.insert("PACKAGE_PATH".into(), package.replace('.', "/"));
    map.insert("EFFECT_CLASS".into(), effect_class.into());
    map.insert("EFFECT_NAME".into(), effect_name.into());
    map.insert("EFFECT_CONST".into(), effect_const.into());
    map.insert("COLOR_ARGB".into(), format!("0xFF{r:02X}{g:02X}{b:02X}"));
    match params {
        EffectParams::Ring(p) => {
            map.insert("RADIUS".into(), format_float(p.radius));
            map.insert("DENSITY".into(), p.density.to_string());
            map.insert(
                "ROTATION_SPEED".into(),
                format_float(p.rotation_speed),
            );
            map.insert(
                "PARTICLE_SCALE".into(),
                format_float(p.particle_scale),
            );
        }
        EffectParams::Beam(p) => {
            map.insert("OFFSET_X".into(), format_float(p.offset[0]));
            map.insert("OFFSET_Y".into(), format_float(p.offset[1]));
            map.insert("OFFSET_Z".into(), format_float(p.offset[2]));
            map.insert("YAW".into(), format_float(p.yaw));
            map.insert("PITCH".into(), format_float(p.pitch));
            map.insert("LENGTH".into(), format_float(p.length));
            map.insert("WIDTH".into(), format_float(p.width));
            map.insert("DENSITY".into(), p.density.to_string());
            map.insert(
                "ROLL_SPEED".into(),
                format_float(p.rotation_speed),
            );
        }
    }
    map.insert("DEFAULT_MODE".into(), default_mode.into());
    map.insert("LIFETIME".into(), ir.lifecycle.lifetime.to_string());

    let toolchain = &group.toolchain;
    map.insert("MC_VERSION".into(), target_version.into());
    map.insert(
        "MC_VERSION_RANGE".into(),
        toolchain.minecraft_version_range.clone(),
    );
    map.insert("NEO_VERSION".into(), toolchain.neo_forge.clone());
    map.insert(
        "LOADER_VERSION_RANGE".into(),
        toolchain.loader_version_range.clone(),
    );
    map.insert("MDG_VERSION".into(), toolchain.mod_dev_gradle.clone());
    map.insert("JAVA_VERSION".into(), toolchain.java.to_string());
    map.insert("GRADLE_VERSION".into(), toolchain.gradle.clone());
    map.insert(
        "GRADLE_DIST_URL".into(),
        toolchain.gradle_distribution_url.replace(':', "\\:"),
    );
    map.insert(
        "PARCHMENT_MC".into(),
        toolchain.parchment_minecraft.clone(),
    );
    map.insert(
        "PARCHMENT_MAPPINGS".into(),
        toolchain.parchment_mappings.clone(),
    );
    map.insert(
        "NEOFORGE_REPO_BLOCK".into(),
        build_repo_block(&group.maven_mirrors, "    "),
    );
    map.insert(
        "NEOFORGE_PLUGIN_REPO_BLOCK".into(),
        build_repo_block(&group.maven_mirrors, "        "),
    );
    map
}

fn build_repo_block(mirrors: &[MavenMirror], indent: &str) -> String {
    if mirrors.is_empty() {
        return format!(
            "{indent}maven {{ url = 'https://maven.neoforged.net/releases' }}"
        );
    }
    let mut parts = Vec::new();
    for (index, mirror) in mirrors.iter().enumerate() {
        match &mirror.include_group {
            Some(group) => parts.push(format!(
                "{indent}maven {{\n{indent}    name = 'NeoForged-Mirror-{index}'\n{indent}    url = '{}'\n{indent}    content {{ includeGroup '{}' }}\n{indent}}}",
                mirror.url, group
            )),
            None => parts.push(format!(
                "{indent}maven {{\n{indent}    name = 'NeoForged-Mirror-{index}'\n{indent}    url = '{}'\n{indent}}}",
                mirror.url
            )),
        }
    }
    parts.join("\n")
}

fn render_tree(
    source_root: &Path,
    out_root: &Path,
    mode: OutputMode,
    placeholders: &BTreeMap<String, String>,
    skip: &BTreeSet<String>,
    report: &mut GenerateReport,
) -> Result<(), String> {
    let mut files = Vec::new();
    collect_files(source_root, &mut files)?;
    for file in files {
        let relative = file
            .strip_prefix(source_root)
            .map_err(|e| format!("路径处理失败: {e}"))?;
        let relative_str = relative.to_string_lossy().replace('\\', "/");
        let rendered = render_text(&relative_str, placeholders)?;
        let (rendered_path, is_template) = match rendered.strip_suffix(".tpl") {
            Some(value) => (value.to_string(), true),
            None => (rendered, false),
        };
        if skip.contains(&rendered_path) {
            continue;
        }
        if mode == OutputMode::Fragments && !is_fragment(&rendered_path) {
            continue;
        }
        let target = out_root.join(&rendered_path);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("创建目录失败 {}: {e}", parent.display()))?;
        }
        if is_template {
            let text = fs::read_to_string(&file)
                .map_err(|e| format!("读取模板失败 {}: {e}", file.display()))?;
            let output = render_text(&text, placeholders)?;
            check_unresolved(&output, &file)?;
            fs::write(&target, output)
                .map_err(|e| format!("写入失败 {}: {e}", target.display()))?;
        } else {
            fs::copy(&file, &target).map_err(|e| {
                format!("复制失败 {} -> {}: {e}", file.display(), target.display())
            })?;
        }
        report.files_written.push(rendered_path);
    }
    Ok(())
}

fn is_fragment(path: &str) -> bool {
    path.starts_with("src/main/java/")
        || path.starts_with("src/main/resources/assets/")
}

/// 计算某个模板目录渲染后会写入的相对路径（含占位符解析与 .tpl 去后缀）。
fn collect_output_paths(
    source_root: &Path,
    placeholders: &BTreeMap<String, String>,
) -> Result<BTreeSet<String>, String> {
    let mut files = Vec::new();
    collect_files(source_root, &mut files)?;
    let mut paths = BTreeSet::new();
    for file in files {
        let relative = file
            .strip_prefix(source_root)
            .map_err(|e| format!("路径处理失败: {e}"))?;
        let relative_str = relative.to_string_lossy().replace('\\', "/");
        let rendered = render_text(&relative_str, placeholders)?;
        let rendered_path = rendered
            .strip_suffix(".tpl")
            .map(|value| value.to_string())
            .unwrap_or(rendered);
        paths.insert(rendered_path);
    }
    Ok(paths)
}

fn collect_files(dir: &Path, out: &mut Vec<PathBuf>) -> Result<(), String> {
    let entries = fs::read_dir(dir).map_err(|e| format!("读取目录失败 {}: {e}", dir.display()))?;
    for entry in entries {
        let entry = entry.map_err(|e| format!("读取目录项失败: {e}"))?;
        let path = entry.path();
        if path.is_dir() {
            collect_files(&path, out)?;
        } else if path.is_file() {
            out.push(path);
        }
    }
    out.sort();
    Ok(())
}

fn render_text(text: &str, placeholders: &BTreeMap<String, String>) -> Result<String, String> {
    let mut output = text.to_string();
    for (key, value) in placeholders {
        output = output.replace(&format!("{{{{{key}}}}}"), value);
    }
    Ok(output)
}

fn check_unresolved(text: &str, source: &Path) -> Result<(), String> {
    if let Some(start) = text.find("{{") {
        let rest = &text[start..];
        let end = rest.find("}}").map(|i| start + i + 2).unwrap_or(text.len());
        let token = &text[start..end];
        return Err(format!(
            "模板 {} 存在未解析占位符 {}",
            source.display(),
            token
        ));
    }
    Ok(())
}

fn split_id(id: &str) -> Result<(&str, &str), String> {
    let (namespace, path) = id
        .split_once(':')
        .ok_or_else(|| format!("IR id 必须为 命名空间:路径，例如 mymod:healing_aura（收到 {id}）"))?;
    if path.is_empty() {
        return Err(format!("IR id 缺少路径部分: {id}"));
    }
    Ok((namespace, path))
}

fn is_valid_ident(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 64
        && value
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
}

fn to_pascal_case(value: &str) -> String {
    value
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|part| !part.is_empty())
        .map(|part| {
            let mut chars = part.chars();
            match chars.next() {
                Some(first) => format!("{}{}", first.to_ascii_uppercase(), chars.as_str()),
                None => String::new(),
            }
        })
        .collect()
}

fn to_upper_snake(value: &str) -> String {
    value
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() {
                c.to_ascii_uppercase()
            } else {
                '_'
            }
        })
        .collect()
}

fn format_float(value: f32) -> String {
    let mut s = format!("{value}");
    if !s.contains('.') && !s.contains('e') && !s.contains('E') {
        s.push_str(".0");
    }
    s
}

fn parse_version(value: &str) -> Option<(u32, u32, u32)> {
    let mut parts = value.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next().unwrap_or("0").parse().ok()?;
    let patch = parts.next().unwrap_or("0").parse().ok()?;
    Some((major, minor, patch))
}

fn version_matches(version: &str, expr: &str) -> bool {
    let Some(v) = parse_version(version) else {
        return false;
    };
    if let Some(base) = expr.strip_suffix('+') {
        return parse_version(base).map(|b| v >= b).unwrap_or(false);
    }
    if let Some((low, high)) = expr.split_once('-') {
        let lo = parse_version(low);
        let hi = parse_version(high);
        return lo.map(|l| v >= l).unwrap_or(false) && hi.map(|h| v <= h).unwrap_or(false);
    }
    parse_version(expr).map(|e| v == e).unwrap_or(false)
}

fn version_in_range(version: &str, range: &VersionRange) -> bool {
    let Some(v) = parse_version(version) else {
        return false;
    };
    let min = parse_version(&range.min);
    let max = parse_version(&range.max);
    min.map(|m| v >= m).unwrap_or(false) && max.map(|m| v <= m).unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn version_expressions() {
        assert!(version_matches("1.21.1", "1.21.1"));
        assert!(version_matches("1.21.5", "1.21.2-1.21.8"));
        assert!(!version_matches("1.21.9", "1.21.2-1.21.8"));
        assert!(version_matches("1.21.10", "1.21.9+"));
        assert!(!version_matches("1.21.8", "1.21.9+"));
    }

    fn project_root() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .expect("定位项目根目录")
            .to_path_buf()
    }

    #[test]
    fn generates_beam_project() {
        let out = std::env::temp_dir().join(format!("craftfx-beam-gen-{}", std::process::id()));
        let _ = fs::remove_dir_all(&out);

        let ir: EffectIr = serde_json::from_value(json!({
            "schemaVersion": 1,
            "id": "craftfx_test:beam_bolt",
            "type": "beam",
            "params": {
                "offset": [0.0, 1.0, 0.5],
                "yaw": 30.0,
                "pitch": 15.0,
                "length": 6.0,
                "width": 0.35,
                "color": [0.2, 0.8, 1.0],
                "density": 32,
                "rotationSpeed": 0.05
            },
            "lifecycle": { "mode": "follow", "lifetime": 400 },
            "compatibility": { "neoforge": ["1.21.1"] }
        }))
        .expect("构造 beam IR");

        let req = GenerateRequest {
            root: project_root(),
            ir_path: PathBuf::new(),
            out_dir: out.clone(),
            mode: OutputMode::Project,
            group_id: Some("neoforge-1211".into()),
            loader: None,
            minecraft_version: Some("1.21.1".into()),
            mod_id: Some("craftfx_test".into()),
            package: None,
            mod_name: None,
            mod_class: None,
        };
        let report = generate_from_ir(&req, ir).expect("生成 beam 工程");
        assert!(
            report
                .files_written
                .iter()
                .any(|file| file.ends_with("BeamBoltRenderer.java")),
            "缺少 BeamBoltRenderer.java: {:?}",
            report.files_written
        );

        let renderer_path = out.join(
            "src/main/java/com/example/craftfx_test/client/BeamBoltRenderer.java",
        );
        let renderer = fs::read_to_string(&renderer_path).expect("读取 beam 渲染器");
        assert!(renderer.contains("poseStack.translate"));
        assert!(renderer.contains("poseStack.mulPose"));

        let entity_path = out.join(
            "src/main/java/com/example/craftfx_test/BeamBoltEntity.java",
        );
        let entity = fs::read_to_string(&entity_path).expect("读取 beam 实体");
        assert!(entity.contains("0.35F"));
        assert!(entity.contains("6.0F"));

        let _ = fs::remove_dir_all(&out);
    }

    #[test]
    fn rejects_unknown_effect_type() {
        let ir: EffectIr = serde_json::from_value(json!({
            "schemaVersion": 1,
            "id": "craftfx_test:bad",
            "type": "torus",
            "params": {},
            "lifecycle": { "mode": "follow", "lifetime": 400 },
            "compatibility": {}
        }))
        .expect("构造 IR");
        assert!(validate_ir(&ir).is_err());
    }

    fn valid_ring_ir() -> serde_json::Value {
        json!({
            "schemaVersion": 1,
            "id": "craftfx:ring_test",
            "type": "ring",
            "params": {
                "radius": 2.0,
                "color": [0.2, 0.8, 1.0],
                "density": 48
            },
            "lifecycle": { "mode": "follow", "lifetime": 400 },
            "compatibility": { "neoforge": ["1.21.1"] }
        })
    }

    #[test]
    fn validates_ring_ir_json() {
        let value = valid_ring_ir();
        let parsed = validate_effect_ir_json(&value.to_string()).expect("ring IR 应通过");
        assert_eq!(parsed["type"], "ring");
    }

    #[test]
    fn validates_beam_ir_json_with_defaults() {
        let value = json!({
            "schemaVersion": 1,
            "id": "craftfx:beam_test",
            "type": "beam",
            "params": {
                "offset": [0.0, 1.0, 0.5],
                "yaw": 30.0,
                "pitch": 15.0,
                "length": 6.0,
                "width": 0.35,
                "color": [0.2, 0.8, 1.0],
                "density": 32
            },
            "lifecycle": { "mode": "burst", "lifetime": 200 },
            "compatibility": { "neoforge": ["1.21.1"] }
        });
        assert!(validate_effect_ir_json(&value.to_string()).is_ok());
    }

    #[test]
    fn rejects_invalid_ring_ir_json() {
        let mut value = valid_ring_ir();
        value["params"]["radius"] = json!(0.1);
        let error = validate_effect_ir_json(&value.to_string()).unwrap_err();
        assert!(error.contains("radius"));
    }

    #[test]
    fn rejects_malformed_or_incomplete_ir_json() {
        assert!(validate_effect_ir_json("{not json").is_err());

        let mut value = valid_ring_ir();
        value
            .as_object_mut()
            .expect("IR 应为对象")
            .remove("compatibility");
        assert!(validate_effect_ir_json(&value.to_string()).is_err());
    }

    #[test]
    fn rejects_invalid_lifecycle_mode_in_json() {
        let mut value = valid_ring_ir();
        value["lifecycle"]["mode"] = json!("fixed");
        let error = validate_effect_ir_json(&value.to_string()).unwrap_err();
        assert!(error.contains("follow") || error.contains("burst"));
    }
}
