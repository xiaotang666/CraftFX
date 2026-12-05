use craftfx_generator::{generate, GenerateRequest, OutputMode};
use std::path::PathBuf;
use std::process::ExitCode;

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("错误: {message}");
            ExitCode::FAILURE
        }
    }
}

fn run() -> Result<(), String> {
    let mut root: PathBuf = std::env::current_dir().map_err(|e| e.to_string())?;
    let mut ir: Option<PathBuf> = None;
    let mut out: Option<PathBuf> = None;
    let mut mode = OutputMode::Project;
    let mut group_id = None;
    let mut loader = None;
    let mut mc_version = None;
    let mut mod_id = None;
    let mut package = None;
    let mut mod_name = None;
    let mut mod_class = None;

    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut index = 0;
    while index < args.len() {
        let key = args[index].as_str();
        let mut next = |name: &str| -> Result<String, String> {
            index += 1;
            args.get(index)
                .cloned()
                .ok_or_else(|| format!("参数 {name} 缺少值"))
        };
        match key {
            "--root" => root = PathBuf::from(next("--root")?),
            "--ir" => ir = Some(PathBuf::from(next("--ir")?)),
            "--out" => out = Some(PathBuf::from(next("--out")?)),
            "--mode" => {
                mode = match next("--mode")?.as_str() {
                    "project" => OutputMode::Project,
                    "fragments" => OutputMode::Fragments,
                    other => return Err(format!("未知 mode: {other}")),
                }
            }
            "--group" => group_id = Some(next("--group")?),
            "--loader" => loader = Some(next("--loader")?),
            "--mc-version" => mc_version = Some(next("--mc-version")?),
            "--modid" => mod_id = Some(next("--modid")?),
            "--package" => package = Some(next("--package")?),
            "--mod-name" => mod_name = Some(next("--mod-name")?),
            "--mod-class" => mod_class = Some(next("--mod-class")?),
            "--help" | "-h" => {
                print_help();
                return Ok(());
            }
            other => return Err(format!("未知参数: {other}")),
        }
        index += 1;
    }

    let ir = ir.ok_or("必须提供 --ir")?;
    let out = out.ok_or("必须提供 --out")?;

    let request = GenerateRequest {
        root,
        ir_path: ir,
        out_dir: out,
        mode,
        group_id,
        loader,
        minecraft_version: mc_version,
        mod_id,
        package,
        mod_name,
        mod_class,
    };

    let report = generate(&request)?;
    println!("分组: {} ({} {})", report.group_id, report.loader, report.minecraft_version);
    println!("输出: {}", report.output_dir.display());
    println!("文件: {}", report.files_written.len());
    for warning in &report.warnings {
        eprintln!("警告: {warning}");
    }
    Ok(())
}

fn print_help() {
    println!(
        "craftfx-gen --ir <effect.json> --out <dir> [--root <project>] [--mode project|fragments]\n\
         \x20          [--group <id> | --loader <loader> --mc-version <version>]\n\
         \x20          [--modid <id>] [--package <pkg>] [--mod-name <name>] [--mod-class <class>]"
    );
}
