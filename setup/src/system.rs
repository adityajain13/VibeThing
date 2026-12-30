//! What differs per system. Only the Windows half is real.

#[cfg(windows)]
pub use win::*;

/// An install that is already on this PC. `old_key` is set for one made by the old electron-builder
/// NSIS installer, which is removed before ours goes in. It is None for an install made by this one.
#[derive(Clone, Debug)]
pub struct Install {
    pub folder: std::path::PathBuf,
    pub old_key: Option<String>,
    pub uninstaller: Option<std::path::PathBuf>,
}

#[cfg(windows)]
mod win {
    use super::Install;
    use crate::files::{APP_EXE, REMOVER_EXE};
    use crate::NAME;
    use std::ffi::OsString;
    use std::io;
    use std::os::windows::process::CommandExt;
    use std::path::{Path, PathBuf};
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};
    use windows::core::{w, Interface, HSTRING, PCWSTR, PWSTR};
    use windows::Win32::Foundation::{CloseHandle, ERROR_CANCELLED};
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, IPersistFile, CLSCTX_INPROC_SERVER,
        COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    use windows::Win32::System::Threading::{
        GetExitCodeProcess, OpenProcess, QueryFullProcessImageNameW, TerminateProcess,
        WaitForSingleObject, INFINITE, PROCESS_NAME_FORMAT, PROCESS_QUERY_LIMITED_INFORMATION,
        PROCESS_TERMINATE,
    };
    use windows::Win32::UI::Shell::{
        IShellLinkW, ShellExecuteExW, ShellLink, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS,
        SHELLEXECUTEINFOW,
    };
    use windows::Win32::UI::WindowsAndMessaging::SW_HIDE;
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE};
    use winreg::RegKey;

    const RUN: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
    const RUN_ALLOWED: &str =
        "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run";
    const LISTED: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall";
    const NO_WINDOW: u32 = 0x0800_0000;
    const DETACHED: u32 = 0x0000_0008 | 0x0000_0200;
    const STOP_WAIT: Duration = Duration::from_secs(10);

    fn env_folder(name: &str) -> Option<PathBuf> {
        std::env::var_os(name)
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
    }

    fn mine() -> RegKey {
        RegKey::predef(HKEY_CURRENT_USER)
    }

    /// Program Files, the same place the original installer proposed.
    pub fn usual_folder() -> PathBuf {
        env_folder("ProgramW6432")
            .or_else(|| env_folder("ProgramFiles"))
            .unwrap_or_else(|| PathBuf::from("C:\\Program Files"))
            .join(NAME)
    }

    /// Where the old NSIS installer always put the app. The person could not choose.
    pub fn old_folder() -> Option<PathBuf> {
        Some(env_folder("LOCALAPPDATA")?.join("Programs").join(NAME))
    }

    /// The app's settings, logs and pictures. Only ever this exact folder is deleted.
    pub fn settings_folder() -> PathBuf {
        env_folder("APPDATA").unwrap_or_default().join(NAME)
    }

    /// The program a list entry or a shortcut starts: quoted, or up to the first ".exe".
    fn exe_of(command: &str) -> PathBuf {
        let c = command.trim();
        if let Some(rest) = c.strip_prefix('"') {
            return PathBuf::from(rest.split('"').next().unwrap_or(""));
        }
        match c.to_ascii_lowercase().find(".exe") {
            Some(at) => PathBuf::from(&c[..at + 4]),
            None => PathBuf::from(c.split(' ').next().unwrap_or("")),
        }
    }

    /// Our own entry in Windows' list of installed apps, else an entry the old NSIS installer made.
    pub fn installed_in() -> Option<Install> {
        if let Ok(key) = mine().open_subkey(format!("{LISTED}\\{NAME}")) {
            if let Ok(folder) = key.get_value::<String, _>("InstallLocation") {
                let folder = PathBuf::from(folder.trim_matches('"').trim_end_matches('\\'));
                if folder.join(APP_EXE).exists() {
                    return Some(Install {
                        folder,
                        old_key: None,
                        uninstaller: None,
                    });
                }
            }
        }
        old_copies().into_iter().find(|i| {
            i.folder.join(APP_EXE).exists() || i.uninstaller.as_ref().is_some_and(|u| u.exists())
        })
    }

    /// The old NSIS entries: a GUID-like key, a DisplayName that starts with VibeThing, and an
    /// UninstallString that names "Uninstall VibeThing.exe".
    fn old_copies() -> Vec<Install> {
        let Ok(list) = mine().open_subkey(LISTED) else {
            return Vec::new();
        };
        list.enum_keys()
            .filter_map(Result::ok)
            .filter(|k| !k.eq_ignore_ascii_case(NAME))
            .filter_map(|k| {
                let key = list.open_subkey(&k).ok()?;
                let name: String = key.get_value("DisplayName").ok()?;
                let command: String = key.get_value("UninstallString").ok()?;
                if !name.starts_with(NAME)
                    || !command
                        .to_ascii_lowercase()
                        .contains("uninstall vibething.exe")
                {
                    return None;
                }
                let uninstaller = exe_of(&command);
                let folder = key
                    .get_value::<String, _>("InstallLocation")
                    .map(|s| PathBuf::from(s.trim_matches('"').trim_end_matches('\\')))
                    .ok()
                    .or_else(|| uninstaller.parent().map(Path::to_path_buf))?;
                Some(Install {
                    folder,
                    old_key: Some(k),
                    uninstaller: Some(uninstaller),
                })
            })
            .collect()
    }

    /// The entry in Windows' list of installed apps, for the folder the app is in.
    pub fn register(folder: &Path, version: &str, bytes: u64) -> io::Result<()> {
        let _ = mine().delete_subkey_all(format!("{LISTED}\\{NAME}"));
        let (key, _) = mine().create_subkey(format!("{LISTED}\\{NAME}"))?;
        let remover = format!("\"{}\"", folder.join(REMOVER_EXE).display());
        for (name, value) in [
            ("DisplayName", NAME.to_string()),
            ("DisplayVersion", version.to_string()),
            ("DisplayIcon", folder.join(APP_EXE).display().to_string()),
            ("Publisher", "AdiJ13".to_string()),
            ("InstallLocation", folder.display().to_string()),
            ("QuietUninstallString", format!("{remover} /S")),
            ("UninstallString", remover),
        ] {
            key.set_value(name, &value)?;
        }
        key.set_value(
            "EstimatedSize",
            &u32::try_from(bytes / 1024).unwrap_or(u32::MAX),
        )?;
        key.set_value("NoModify", &1u32)?;
        key.set_value("NoRepair", &1u32)
    }

    /// Deletes one entry of the list, by its exact key name.
    pub fn forget_key(name: &str) {
        let _ = mine().delete_subkey_all(format!("{LISTED}\\{name}"));
    }

    pub fn unregister() {
        forget_key(NAME);
        for old in old_copies() {
            if let Some(key) = old.old_key {
                forget_key(&key);
            }
        }
    }

    /// Run values that name the app's program: the app writes one when "start with Windows" is on.
    fn run_names_for(exe: &Path) -> Vec<String> {
        let Ok(key) = mine().open_subkey_with_flags(RUN, KEY_READ) else {
            return Vec::new();
        };
        let wanted = exe.display().to_string().to_ascii_lowercase();
        key.enum_values()
            .filter_map(Result::ok)
            .map(|(name, _)| name)
            .filter(|name| {
                key.get_value::<String, _>(name)
                    .is_ok_and(|data| data.to_ascii_lowercase().contains(&wanted))
            })
            .collect()
    }

    /// When the app moves folder, the start-with-Windows entries follow it.
    pub fn fix_run_values(old_exe: &Path, new_exe: &Path) {
        let Ok(key) = mine().open_subkey_with_flags(RUN, KEY_READ | KEY_SET_VALUE) else {
            return;
        };
        let old = old_exe.display().to_string().to_ascii_lowercase();
        for name in run_names_for(old_exe) {
            let Ok(data) = key.get_value::<String, _>(&name) else {
                continue;
            };
            if let Some(at) = data.to_ascii_lowercase().find(&old) {
                let fresh = format!(
                    "{}{}{}",
                    &data[..at],
                    new_exe.display(),
                    &data[at + old.len()..]
                );
                let _ = key.set_value(&name, &fresh);
            }
        }
    }

    /// Start-with-Windows goes with the app when it is uninstalled. Its StartupApproved entry too.
    pub fn drop_run_values(exe: &Path) {
        let names = run_names_for(exe);
        if let Ok(key) = mine().open_subkey_with_flags(RUN, KEY_SET_VALUE) {
            for name in &names {
                let _ = key.delete_value(name);
            }
        }
        if let Ok(key) = mine().open_subkey_with_flags(RUN_ALLOWED, KEY_SET_VALUE) {
            for name in &names {
                let _ = key.delete_value(name);
            }
        }
    }

    /// The library, settings and the app's own cache. Only ever these two exact folders.
    pub fn delete_settings() -> io::Result<()> {
        let folders = [
            env_folder("APPDATA").map(|b| b.join(NAME)),
            env_folder("LOCALAPPDATA").map(|b| b.join("vibething-updater")),
        ];
        for folder in folders.into_iter().flatten() {
            let mut left = 25;
            while folder.exists() {
                match std::fs::remove_dir_all(&folder) {
                    Err(e) if left == 0 => return Err(e),
                    Err(_) => std::thread::sleep(Duration::from_millis(200)),
                    Ok(()) => break,
                }
                left -= 1;
            }
        }
        Ok(())
    }

    /// Straight in the Start menu, not in a folder of its own.
    pub fn start_menu_link() -> Option<PathBuf> {
        Some(
            env_folder("APPDATA")?
                .join("Microsoft\\Windows\\Start Menu\\Programs")
                .join(format!("{NAME}.lnk")),
        )
    }

    /// The desktop can live in OneDrive, so Windows is asked where it is.
    pub fn desktop_link() -> Option<PathBuf> {
        let key = mine()
            .open_subkey(
                "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders",
            )
            .ok()?;
        let raw: String = key.get_value("Desktop").ok()?;
        let profile = std::env::var("USERPROFILE").ok()?;
        let one_drive = std::env::var("OneDrive").unwrap_or_default();
        let folder = raw
            .replace("%USERPROFILE%", &profile)
            .replace("%OneDrive%", &one_drive);
        Some(PathBuf::from(folder).join(format!("{NAME}.lnk")))
    }

    fn windows_tool(name: &str) -> PathBuf {
        env_folder("SystemRoot")
            .unwrap_or_else(|| PathBuf::from("C:\\Windows"))
            .join("System32")
            .join(name)
    }

    /// Process ids of the programs with this file name.
    fn pids_named(wanted: &str) -> Vec<u32> {
        let mut found = Vec::new();
        // SAFETY: the snapshot is read here and closed before returning.
        unsafe {
            let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
                return found;
            };
            // A plain struct of numbers, so zeroed is a valid start; the size tells Windows its layout.
            let mut entry: PROCESSENTRY32W = std::mem::zeroed();
            entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
            if Process32FirstW(snap, &mut entry).is_ok() {
                loop {
                    let end = entry
                        .szExeFile
                        .iter()
                        .position(|&c| c == 0)
                        .unwrap_or(entry.szExeFile.len());
                    if String::from_utf16_lossy(&entry.szExeFile[..end])
                        .eq_ignore_ascii_case(wanted)
                    {
                        found.push(entry.th32ProcessID);
                    }
                    if Process32NextW(snap, &mut entry).is_err() {
                        break;
                    }
                }
            }
            let _ = CloseHandle(snap);
        }
        found
    }

    /// The program file a process runs from, if Windows will say.
    fn image_of(pid: u32) -> Option<PathBuf> {
        // SAFETY: the handle is closed before returning.
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let mut buf = [0u16; 1024];
            let mut len = buf.len() as u32;
            let read = QueryFullProcessImageNameW(
                handle,
                PROCESS_NAME_FORMAT(0),
                PWSTR(buf.as_mut_ptr()),
                &mut len,
            );
            let _ = CloseHandle(handle);
            read.ok()?;
            Some(PathBuf::from(String::from_utf16_lossy(
                &buf[..len as usize],
            )))
        }
    }

    fn end_process(pid: u32) {
        // SAFETY: the handle is closed before returning.
        unsafe {
            if let Ok(handle) = OpenProcess(PROCESS_TERMINATE, false, pid) {
                let _ = TerminateProcess(handle, 1);
                let _ = CloseHandle(handle);
            }
        }
    }

    /// Lets VibeThing close by itself for a few seconds, then ends it. Its own children are not
    /// ended, and this installer can itself be a child of VibeThing, so the tree is not ended either.
    pub fn stop_app() {
        let end = Instant::now() + STOP_WAIT;
        while !pids_named(APP_EXE).is_empty() && Instant::now() < end {
            std::thread::sleep(Duration::from_millis(250));
        }
        if !pids_named(APP_EXE).is_empty() {
            let _ = Command::new(windows_tool("taskkill.exe"))
                .args(["/F", "/IM", APP_EXE])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .creation_flags(NO_WINDOW)
                .status();
        }
        std::thread::sleep(Duration::from_secs(1));
    }

    /// Ends the adb.exe programs that run from inside the settings folder, since they lock it.
    /// Any other adb is left alone.
    pub fn stop_adb_in(dir: &Path) {
        let prefix = format!("{}\\", dir.display()).to_ascii_lowercase();
        for pid in pids_named("adb.exe") {
            if image_of(pid).is_some_and(|p| {
                p.display()
                    .to_string()
                    .to_ascii_lowercase()
                    .starts_with(&prefix)
            }) {
                end_process(pid);
            }
        }
    }

    /// Starts the app on its own, not tied to this installer.
    pub fn start_app(exe: &Path) {
        let _ = Command::new(exe).creation_flags(DETACHED).spawn();
    }

    /// Runs a program and says whether it exited with 0.
    pub fn run_exit(exe: &Path, args: &[String]) -> io::Result<bool> {
        Command::new(exe)
            // As they are: NSIS does not understand a quoted _?= argument, even with spaces in it.
            .raw_arg(args.join(" "))
            .creation_flags(NO_WINDOW)
            .status()
            .map(|s| s.success())
    }

    /// Runs this program once more, as administrator, for one file job in the folder, and waits.
    /// Windows asks first: a No leaves the folder as it was.
    pub fn as_administrator(mode: &str, folder: &Path) -> Result<(), String> {
        const REFUSED: &str =
            "Windows needs your permission for that folder. Try again and choose Yes, or pick another folder.";
        let exe = HSTRING::from(
            std::env::current_exe()
                .map_err(|e| e.to_string())?
                .as_os_str(),
        );
        // A path cannot have a quote in it. One that ends in a backslash would escape the quote.
        let line = format!(
            "{mode} \"{}\"",
            folder.display().to_string().trim_end_matches('\\')
        );
        let line = HSTRING::from(line);
        let mut job = SHELLEXECUTEINFOW {
            cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
            fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC,
            lpVerb: w!("runas"),
            lpFile: PCWSTR(exe.as_ptr()),
            lpParameters: PCWSTR(line.as_ptr()),
            nShow: SW_HIDE.0,
            ..Default::default()
        };
        // SAFETY: the strings live until after the call, and the handle is closed once.
        unsafe {
            if let Err(e) = ShellExecuteExW(&mut job) {
                return Err(if e.code() == ERROR_CANCELLED.to_hresult() {
                    REFUSED.into()
                } else {
                    format!("Windows could not ask for permission: {}", e.message())
                });
            }
            WaitForSingleObject(job.hProcess, INFINITE);
            let mut code = 1u32;
            let read = GetExitCodeProcess(job.hProcess, &mut code);
            let _ = CloseHandle(job.hProcess);
            if read.is_ok() && code == 0 {
                Ok(())
            } else {
                Err("The files in that folder could not be changed. Close VibeThing, then try again.".into())
            }
        }
    }

    /// Starts a copy of the uninstaller from temp, which can then delete the real one.
    pub fn go_on_from_temp() -> io::Result<()> {
        let me = std::env::current_exe()?;
        let folder = me.parent().ok_or(io::ErrorKind::NotFound)?;
        let work = crate::work_folder();
        std::fs::create_dir_all(&work)?;
        let copy = work.join(format!("Uninstall {NAME} {}.exe", std::process::id()));
        std::fs::copy(&me, &copy)?;
        Command::new(copy)
            .args(std::env::args_os().skip(1))
            .arg("--from")
            .arg(folder)
            .current_dir(std::env::temp_dir())
            .spawn()
            .map(|_| ())
    }

    /// Removes this program's own temp folder a few seconds after it has closed.
    pub fn sweep_temp(work: &Path) {
        if !work.exists() {
            return;
        }
        let _ = Command::new(windows_tool("cmd.exe"))
            .raw_arg(format!(
                "/D /S /C \"ping -n 5 127.0.0.1 >nul & rd /s /q \"{}\"\"",
                work.display()
            ))
            .current_dir(std::env::temp_dir())
            .creation_flags(NO_WINDOW)
            .spawn();
    }

    pub fn make_link(link: &Path, exe: &Path) -> Result<(), String> {
        let make = || -> windows::core::Result<()> {
            // SAFETY: plain COM calls on interfaces made here, on a thread set up for them.
            unsafe {
                let shell: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
                shell.SetPath(&HSTRING::from(exe))?;
                if let Some(folder) = exe.parent() {
                    shell.SetWorkingDirectory(&HSTRING::from(folder))?;
                }
                shell.SetDescription(&HSTRING::from(NAME))?;
                shell
                    .cast::<IPersistFile>()?
                    .Save(&HSTRING::from(link), true)
            }
        };
        // SAFETY: paired calls on this thread.
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let made = make();
            CoUninitialize();
            made.map_err(|e| e.message())
        }
    }

    pub fn ask_folder(now: &Path) -> Option<PathBuf> {
        let near = now.ancestors().find(|p| p.is_dir()).unwrap_or(now);
        rfd::FileDialog::new()
            .set_title("Where should VibeThing go?")
            .set_directory(near)
            .pick_folder()
    }

    pub fn ask(question: &str) -> bool {
        rfd::MessageDialog::new()
            .set_title(NAME)
            .set_description(question)
            .set_buttons(rfd::MessageButtons::YesNo)
            .show()
            == rfd::MessageDialogResult::Yes
    }

    pub fn tell(what: &str) {
        rfd::MessageDialog::new()
            .set_title(NAME)
            .set_description(what)
            .show();
    }
}

/// Only so the window can be opened and looked at on other systems.
#[cfg(not(windows))]
pub use other::*;

#[cfg(not(windows))]
mod other {
    use super::Install;
    use std::io;
    use std::path::{Path, PathBuf};

    const ONLY_WINDOWS: &str = "The installer only works on Windows.";

    pub fn usual_folder() -> PathBuf {
        PathBuf::from("/opt").join(crate::NAME)
    }
    pub fn settings_folder() -> PathBuf {
        PathBuf::new()
    }
    pub fn old_folder() -> Option<PathBuf> {
        None
    }
    pub fn installed_in() -> Option<Install> {
        None
    }
    pub fn register(_: &Path, _: &str, _: u64) -> io::Result<()> {
        Ok(())
    }
    pub fn forget_key(_: &str) {}
    pub fn unregister() {}
    pub fn fix_run_values(_: &Path, _: &Path) {}
    pub fn drop_run_values(_: &Path) {}
    pub fn delete_settings() -> io::Result<()> {
        Ok(())
    }
    pub fn start_menu_link() -> Option<PathBuf> {
        None
    }
    pub fn desktop_link() -> Option<PathBuf> {
        None
    }
    pub fn stop_app() {}
    pub fn stop_adb_in(_: &Path) {}
    pub fn start_app(_: &Path) {}
    pub fn run_exit(_: &Path, _: &[String]) -> io::Result<bool> {
        Err(io::ErrorKind::Unsupported.into())
    }
    pub fn as_administrator(_: &str, _: &Path) -> Result<(), String> {
        Err(ONLY_WINDOWS.into())
    }
    pub fn go_on_from_temp() -> io::Result<()> {
        Err(io::ErrorKind::Unsupported.into())
    }
    pub fn sweep_temp(_: &Path) {}
    pub fn make_link(_: &Path, _: &Path) -> Result<(), String> {
        Ok(())
    }
    pub fn ask_folder(_: &Path) -> Option<PathBuf> {
        None
    }
    pub fn ask(_: &str) -> bool {
        false
    }
    pub fn tell(what: &str) {
        eprintln!("{what}");
    }
}
