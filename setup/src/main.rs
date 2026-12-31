#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
//! The window that installs, updates and uninstalls VibeThing.
//!
//! It runs as the person, never as administrator. Only when a folder such as Program Files needs
//! permission does it start itself once more as administrator, with one file job: put the app in
//! that folder, or take its files out (see `files.rs`). Registry, shortcuts and starting the app
//! always stay here, in the person's own process.

mod files;
mod system;

use serde::{Deserialize, Serialize};
use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};
use system::Install;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

const NAME: &str = "VibeThing";
const UNINSTALLER: bool = cfg!(uninstaller);
const VERSION: &str = env!("SETUP_VERSION");

#[derive(Serialize)]
struct Folder {
    folder: String,
    /// Windows will ask for permission before anything is written there.
    asks: bool,
}

impl From<PathBuf> for Folder {
    fn from(p: PathBuf) -> Folder {
        Folder {
            asks: !files::can_write(&p),
            folder: p.to_string_lossy().into_owned(),
        }
    }
}

#[derive(Serialize)]
struct Facts {
    uninstaller: bool,
    version: &'static str,
    folder: Folder,
    /// Already installed: the window offers an update and shows what is set now.
    installed: bool,
    start_menu: bool,
    desktop: bool,
}

#[derive(Deserialize)]
struct Choices {
    folder: String,
    start_menu: bool,
    desktop: bool,
}

#[tauri::command]
async fn facts() -> Facts {
    let now = system::installed_in();
    let installed = now.is_some();
    let folder = if UNINSTALLER {
        folder_after("--from")
            .or_else(|| now.as_ref().map(|i| i.folder.clone()))
            .unwrap_or_else(system::usual_folder)
    } else {
        // An install of ours keeps its folder. The old NSIS install moves to Program Files.
        match &now {
            Some(i) if i.old_key.is_none() => i.folder.clone(),
            _ => system::usual_folder(),
        }
    };
    Facts {
        uninstaller: UNINSTALLER,
        version: VERSION,
        folder: folder.into(),
        installed,
        // A first install gets the Start menu shortcut. An update keeps what is there.
        start_menu: !installed || system::start_menu_link().is_some_and(|l| l.exists()),
        // Off unless it was chosen here before. The old installer always made one, so that is no choice.
        desktop: now.as_ref().is_some_and(|i| i.old_key.is_none())
            && system::desktop_link().is_some_and(|l| l.exists()),
    }
}

/// The folder the person picked, with the app's name added when they picked its parent.
#[tauri::command]
async fn pick_folder(now: String) -> Option<Folder> {
    Some(files::app_folder(system::ask_folder(Path::new(&now))?).into())
}

#[tauri::command]
async fn install(choices: Choices) -> Result<(), String> {
    install_now(&choices)
}

/// Installs or updates. When that fails and the old copy is still there, the old copy starts again.
fn install_now(choices: &Choices) -> Result<(), String> {
    let before = system::installed_in();
    let result = put_in_place(choices, before.as_ref());
    if result.is_err() {
        if let Some(old) = &before {
            let exe = old.folder.join(files::APP_EXE);
            if exe.exists() {
                system::start_app(&exe);
            }
        }
    }
    result
}

fn put_in_place(choices: &Choices, before: Option<&Install>) -> Result<(), String> {
    let target = PathBuf::from(choices.folder.trim());
    if !target.is_absolute() {
        return Err("Choose a folder, such as one on your C: drive.".into());
    }
    let old_nsis = before.filter(|i| i.old_key.is_some()).cloned();
    // Stopped first, so its files are free. A No at the permission prompt starts it again.
    system::stop_app();
    let needs_admin = !files::can_write(&target);
    if needs_admin {
        system::as_administrator("--place", &target)?;
    }
    if let Some(old) = &old_nsis {
        remove_old_copy(old);
    }
    if !needs_admin {
        files::place(&target)?;
    }
    let exe = target.join(files::APP_EXE);
    if !exe.exists() {
        return Err("The app did not arrive in that folder. Try another folder.".into());
    }
    system::register(&target, VERSION, files::installed_size(&target))
        .map_err(|e| format!("The app is installed, but Windows could not list it: {e}"))?;
    if let Some(old) = before {
        if !files::same_folder(&old.folder, &target) {
            system::fix_run_values(&old.folder.join(files::APP_EXE), &exe);
            if old.old_key.is_none() {
                // The new copy is in place and listed, so a copy that stays behind is only untidy.
                let _ = take_out(&old.folder);
            }
        }
    }
    for (link, wanted) in [
        (system::start_menu_link(), choices.start_menu),
        (system::desktop_link(), choices.desktop),
    ] {
        let Some(link) = link else { continue };
        if wanted {
            let _ = system::make_link(&link, &exe);
        } else {
            let _ = fs::remove_file(link);
        }
    }
    Ok(())
}

/// Takes out a copy the old NSIS installer made. It always used one folder of its own, which its
/// uninstaller deletes whole, but that uninstaller can crash and leave files behind. So that exact
/// folder is deleted here. A copy anywhere else is left to its own uninstaller.
fn remove_old_copy(old: &Install) {
    if system::old_folder().is_some_and(|f| files::same_folder(&f, &old.folder)) {
        files::delete_whole(&old.folder);
    } else if let Some(uninstaller) = old.uninstaller.as_ref().filter(|u| u.exists()) {
        let args = [
            "/S".to_string(),
            "--updated".to_string(),
            format!("_?={}", old.folder.display()),
        ];
        let _ = system::run_exit(uninstaller, &args);
    }
    if let Some(key) = &old.old_key {
        system::forget_key(key);
    }
}

fn take_out(folder: &Path) -> Result<(), String> {
    if files::can_write(folder) {
        files::clear(folder)
    } else {
        system::as_administrator("--clear", folder)
    }
}

#[tauri::command]
async fn uninstall(delete_settings: bool) -> Result<(), String> {
    let folder = folder_after("--from")
        .or_else(|| system::installed_in().map(|i| i.folder))
        .ok_or("VibeThing is not installed any more.")?;
    take_away(&folder, delete_settings)
}

fn take_away(folder: &Path, delete_settings: bool) -> Result<(), String> {
    system::stop_app();
    // adb outlives the app. It locks the settings, and also the app's folder when it was started there.
    system::stop_adb_in(&system::settings_folder());
    let ours = [files::APP_EXE, files::REMOVER_EXE, files::LIST];
    if ours.iter().any(|name| folder.join(name).exists()) {
        take_out(folder)?;
    }
    for link in [system::start_menu_link(), system::desktop_link()]
        .into_iter()
        .flatten()
    {
        let _ = fs::remove_file(link);
    }
    system::drop_run_values(&folder.join(files::APP_EXE));
    system::unregister();
    if delete_settings {
        system::delete_settings().map_err(|e| {
            format!("VibeThing is gone, but some of its settings are still there: {e}")
        })?;
    }
    Ok(())
}

/// Closes the window, and opens the app when asked to.
#[tauri::command]
async fn finish(app: AppHandle, open: Option<String>) {
    if let Some(folder) = open {
        system::start_app(&Path::new(&folder).join(files::APP_EXE));
    }
    app.exit(0);
}

fn args() -> Vec<OsString> {
    std::env::args_os().skip(1).collect()
}

fn folder_after(name: &str) -> Option<PathBuf> {
    let all = args();
    let at = all.iter().position(|a| a == name)?;
    all.get(at + 1).map(PathBuf::from)
}

fn code(done: Result<(), String>) -> i32 {
    match done {
        Ok(()) => 0,
        Err(why) => {
            // Nobody sees a silent run fail, so the reason is kept in temp.
            let _ = fs::write(std::env::temp_dir().join("vibething-setup-error.txt"), &why);
            eprintln!("{why}");
            1
        }
    }
}

/// Without a window: `/S`, or `--updated` from the app's own updater. For an install, `/D=folder`
/// as the last argument; `--force-run` starts the app afterwards. Returns the exit code.
fn quiet() -> Option<i32> {
    let all = args();
    let silent = all
        .iter()
        .any(|a| a.eq_ignore_ascii_case("/S") || a.eq_ignore_ascii_case("--updated"));
    if !silent {
        return None;
    }
    if UNINSTALLER {
        let folder = folder_after("--from").or_else(|| system::installed_in().map(|i| i.folder));
        return Some(match folder {
            Some(folder) => code(take_away(&folder, false)),
            None => code(Err("VibeThing is not installed any more.".into())),
        });
    }
    let line: Vec<String> = all
        .iter()
        .map(|a| a.to_string_lossy().into_owned())
        .collect();
    let asked = line.join(" ");
    let installed = system::installed_in();
    let folder = match asked.split_once("/D=") {
        Some((_, f)) => PathBuf::from(f.trim().trim_matches('"')),
        None => installed
            .as_ref()
            .map(|i| i.folder.clone())
            .unwrap_or_else(system::usual_folder),
    };
    let choices = Choices {
        folder: folder.to_string_lossy().into_owned(),
        start_menu: installed.is_none() || system::start_menu_link().is_some_and(|l| l.exists()),
        desktop: installed.is_some() && system::desktop_link().is_some_and(|l| l.exists()),
    };
    let done = install_now(&choices);
    if done.is_ok() && all.iter().any(|a| a.eq_ignore_ascii_case("--force-run")) {
        system::start_app(&folder.join(files::APP_EXE));
    }
    Some(code(done))
}

/// The administrator's part: one file job on one folder, then gone. The folder must be absolute.
fn elevated_job(mode: &str, folder: Option<PathBuf>) -> ! {
    let Some(folder) = folder.filter(|f| f.is_absolute()) else {
        std::process::exit(1)
    };
    let done = match mode {
        "--place" => files::place(&folder),
        _ => files::clear(&folder),
    };
    std::process::exit(code(done))
}

fn main() {
    if let Some(folder) = folder_after("--place") {
        elevated_job("--place", Some(folder));
    }
    if let Some(folder) = folder_after("--clear") {
        elevated_job("--clear", Some(folder));
    }
    // A program cannot delete its own file, so the uninstaller goes on from a copy in temp.
    if UNINSTALLER && folder_after("--from").is_none() && system::go_on_from_temp().is_ok() {
        return;
    }
    if let Some(done) = quiet() {
        system::sweep_temp(&work_folder());
        std::process::exit(done);
    }
    window();
    system::sweep_temp(&work_folder());
}

/// This program's own folder in temp, so nothing stays behind in the person's profile.
fn work_folder() -> PathBuf {
    std::env::temp_dir().join(if UNINSTALLER {
        "vibething-uninstall"
    } else {
        "vibething-setup"
    })
}

fn window() {
    let title = if UNINSTALLER {
        format!("Uninstall {NAME}")
    } else {
        format!("Install {NAME}")
    };
    let built = tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            facts,
            pick_folder,
            install,
            uninstall,
            finish
        ])
        .setup(move |app| {
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title(title)
                .inner_size(820.0, 520.0)
                .resizable(false)
                .maximizable(false)
                .decorations(false)
                .center()
                .data_directory(work_folder().join("window"))
                // Dark from the first moment. The page can take a few seconds the first time.
                .background_color(tauri::window::Color(15, 17, 16, 255))
                .on_page_load(|window, page| {
                    if let tauri::webview::PageLoadEvent::Finished = page.event() {
                        let _ = window.set_focus();
                    }
                })
                .always_on_top(true)
                .build()?;
            // In front of the browser or folder it was started from, then an ordinary window again.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(2));
                if let Some(window) = handle.get_webview_window("main") {
                    let _ = window.set_focus();
                    let _ = window.set_always_on_top(false);
                }
            });
            Ok(())
        })
        .build(tauri::generate_context!());
    match built {
        Ok(app) => {
            app.run_return(|app, event| {
                if let tauri::RunEvent::ExitRequested { .. } = event {
                    let _ = app.get_webview_window("main").map(|w| w.hide());
                }
            });
        }
        // No WebView2 on this PC, so there is no window to show and the app would have none too.
        Err(_) if UNINSTALLER => {
            if system::ask(&format!("Uninstall {NAME}? Your settings stay on this PC.")) {
                let done = folder_after("--from")
                    .or_else(|| system::installed_in().map(|i| i.folder))
                    .map_or(Ok(()), |f| take_away(&f, false));
                if let Err(why) = done {
                    system::tell(&why);
                }
            }
        }
        Err(_) => system::tell(
            "This PC is missing Microsoft Edge WebView2, a part of Windows this app needs. Get it from Microsoft, then run this again.",
        ),
    }
}
