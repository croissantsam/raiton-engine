//! Build script for zip-js: regenerates the JavaScript bundles from the
//! TypeScript sources before the crate compiles. Set `NODE` to point at a
//! node binary that is not on `PATH`.
// Recompiles when the checkout path changes.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

fn main() {
    let manifest_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    let scripts = manifest_dir.join("scripts");
    let build_script = scripts.join("build.mjs");
    let manifest = scripts.join("bundles.json");
    println!("cargo:rerun-if-changed={}", build_script.display());
    println!("cargo:rerun-if-changed={}", manifest.display());
    for name in [
        "package.json",
        "package-lock.json",
        "scripts/editor-types.mjs",
        "scripts/webidl-dts.mjs",
        "scripts/webidl-supplement.d.ts",
        "../tests/wpt/resources/webidl2/lib/webidl2.js",
    ] {
        let path = manifest_dir.join(name);
        if path.exists() {
            println!("cargo:rerun-if-changed={}", path.display());
        }
    }

    let interfaces_dir = manifest_dir.join("../tests/wpt/interfaces");
    println!("cargo:rerun-if-changed={}", interfaces_dir.display());
    let mut interfaces = Vec::new();
    collect(&interfaces_dir, ".idl", &mut interfaces);
    for path in &interfaces {
        println!("cargo:rerun-if-changed={}", path.display());
    }

    let source_dir = manifest_dir.join("src");
    let mut inputs = Vec::new();
    collect(&source_dir, ".ts", &mut inputs);
    for path in &inputs {
        println!("cargo:rerun-if-changed={}", path.display());
    }

    let node = std::env::var_os("NODE").unwrap_or_else(|| "node".into());
    match Command::new(&node)
        .arg("scripts/build.mjs")
        .current_dir(manifest_dir)
        .status()
    {
        Ok(status) if status.success() => {}
        Ok(_) => panic!("zip-js: node scripts/build.mjs failed; run `npm ci` in zip-js"),
        Err(error) => panic!(
            "zip-js: could not run node ({error}); install Node.js and run `npm ci` in zip-js"
        ),
    }

    let mut outputs = Vec::new();
    collect(&source_dir, ".js", &mut outputs);
    for path in &outputs {
        println!("cargo:rerun-if-changed={}", path.display());
    }
    let mut generated = Vec::new();
    collect(
        &manifest_dir.join("generated-types"),
        ".d.ts",
        &mut generated,
    );
    for path in &generated {
        println!("cargo:rerun-if-changed={}", path.display());
    }
}

fn collect(dir: &Path, suffix: &str, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect(&path, suffix, out);
        } else if path
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| name.ends_with(suffix))
        {
            out.push(path);
        }
    }
}
