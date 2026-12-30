//! One program, built twice. First alone: that is the uninstaller. Then with the app and the
//! uninstaller inside: that is the installer. Both show the same window.
//!
//! Environment: SETUP_APP = the packed app (`vibething-pack`, makes app.tar.zst), SETUP_UNINSTALLER
//! = the uninstaller exe, SETUP_VERSION = the release version shown and listed.
use std::path::{Path, PathBuf};

fn main() {
    let out = PathBuf::from(std::env::var("OUT_DIR").expect("cargo sets OUT_DIR"));
    let manifest =
        PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").expect("cargo sets CARGO_MANIFEST_DIR"));
    let app = bring("SETUP_APP", &out.join("app.tar.zst"));
    let remover = bring("SETUP_UNINSTALLER", &out.join("uninstall.exe"));
    println!("cargo:rustc-check-cfg=cfg(uninstaller)");
    if !app && !remover {
        println!("cargo:rustc-cfg=uninstaller");
    }

    // The icon is drawn in build/stable; the copies here are made at build time, never committed.
    let brand = manifest.join("../build/stable");
    for (from, to) in [
        ("icon.ico", "icons/icon.ico"),
        ("icon.png", "icons/icon.png"),
        ("icon.png", "ui/icon.png"),
    ] {
        println!("cargo:rerun-if-changed={}", brand.join(from).display());
        let dest = manifest.join(to);
        std::fs::create_dir_all(dest.parent().expect("a folder")).expect("the folder can be made");
        std::fs::copy(brand.join(from), &dest).expect("the brand icon is there");
    }

    println!("cargo:rerun-if-env-changed=SETUP_VERSION");
    let version = std::env::var("SETUP_VERSION")
        .unwrap_or_else(|_| std::env::var("CARGO_PKG_VERSION").unwrap_or_default());
    println!("cargo:rustc-env=SETUP_VERSION={version}");

    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "facts",
            "pick_folder",
            "install",
            "uninstall",
            "finish",
        ]),
    ))
    .expect("the build script runs");
}

/// Copies the file an environment variable names to where the code includes it from.
fn bring(name: &str, dest: &Path) -> bool {
    println!("cargo:rerun-if-env-changed={name}");
    match std::env::var(name) {
        Ok(path) => {
            println!("cargo:rerun-if-changed={path}");
            std::fs::copy(path, dest).expect("the file is there");
            true
        }
        Err(_) => {
            std::fs::write(dest, b"").expect("OUT_DIR can be written");
            false
        }
    }
}
