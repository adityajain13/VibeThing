//! The app's own files in its folder. Nothing else in that folder is ever touched, so a person can
//! pick a folder that has other things in it. The list the app writes beside its files is the only
//! thing that says which files are ours, and every line of it is checked before anything is deleted.

use std::collections::HashSet;
use std::fs::{self, File};
use std::io;
use std::path::{Component, Path, PathBuf};
use std::time::Duration;

pub static APP_ARCHIVE: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/app.tar.zst"));
static REMOVER: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/uninstall.exe"));
pub const APP_EXE: &str = "VibeThing.exe";
pub const REMOVER_EXE: &str = "Uninstall VibeThing.exe";
pub const LIST: &str = "installed-files.txt";
const NEW_DIR: &str = ".vibething-new";

/// Tries it, because Windows' own rules are too many to work out: a folder that does not exist
/// yet is tried at the nearest one above it that does.
pub fn can_write(folder: &Path) -> bool {
    let Some(near) = folder.ancestors().find(|p| p.is_dir()) else {
        return false;
    };
    let probe = near.join(format!(".vibething-probe-{}", std::process::id()));
    match fs::create_dir(&probe) {
        Ok(()) => {
            let _ = fs::remove_dir(&probe);
            // Files can have another owner than their folder.
            let app = folder.join(APP_EXE);
            !app.exists() || fs::OpenOptions::new().append(true).open(app).is_ok()
        }
        Err(_) => false,
    }
}

/// The folder the app goes in. A picked parent gets the app's name added to it.
pub fn app_folder(picked: PathBuf) -> PathBuf {
    let own = picked
        .file_name()
        .is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case(super::NAME));
    if own || picked.join(APP_EXE).exists() {
        picked
    } else {
        picked.join(super::NAME)
    }
}

pub fn same_folder(a: &Path, b: &Path) -> bool {
    let plain = |p: &Path| fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    let (a, b) = (plain(a), plain(b));
    a.to_string_lossy()
        .trim_end_matches(['\\', '/'])
        .eq_ignore_ascii_case(b.to_string_lossy().trim_end_matches(['\\', '/']))
}

/// A path from the archive or from the list: relative, plain names only, never `..`, never a drive,
/// never a root. Anything else is refused.
pub fn safe_relative(raw: &str) -> Result<PathBuf, String> {
    let refused = || format!("a path is not allowed: {raw}");
    if raw.is_empty() || raw.len() > 1024 || raw.contains(['\\', ':', '\0']) || raw.starts_with('/')
    {
        return Err(refused());
    }
    let mut out = PathBuf::new();
    for part in raw.split('/') {
        if part.is_empty() || part == "." || part == ".." {
            return Err(refused());
        }
        out.push(part);
    }
    Ok(out)
}

fn name_of(rel: &Path) -> String {
    rel.components()
        .filter_map(|c| match c {
            Component::Normal(s) => s.to_str(),
            _ => None,
        })
        .collect::<Vec<_>>()
        .join("/")
}

fn windows_reparse(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const REPARSE_POINT: u32 = 0x400;
        meta.file_attributes() & REPARSE_POINT != 0
    }
    #[cfg(not(windows))]
    {
        let _ = meta;
        false
    }
}

/// A symbolic link, or a junction on Windows, which would send a file somewhere else.
fn is_link(meta: &fs::Metadata) -> bool {
    meta.file_type().is_symlink() || windows_reparse(meta)
}

/// The path inside the folder. Refused when the folder or any part of the way to the file is a
/// link, so nothing is reached through a junction that points somewhere else.
fn inside(folder: &Path, rel: &Path) -> Result<PathBuf, String> {
    if let Ok(meta) = fs::symlink_metadata(folder) {
        if is_link(&meta) {
            return Err(format!(
                "{} is a link, so nothing in it is touched",
                folder.display()
            ));
        }
    }
    let mut at = folder.to_path_buf();
    for part in rel.components() {
        let Component::Normal(name) = part else {
            return Err(format!("{} is not inside the folder", rel.display()));
        };
        at.push(name);
        if let Ok(meta) = fs::symlink_metadata(&at) {
            if is_link(&meta) {
                return Err(format!("{} is a link, so it is left alone", at.display()));
            }
        }
    }
    Ok(at)
}

/// A closed program's file can stay locked for a moment, by Windows or by a virus scanner.
fn patiently(mut job: impl FnMut() -> io::Result<()>) -> io::Result<()> {
    let mut left = 25;
    loop {
        match job() {
            Err(e) if left > 0 && e.kind() != io::ErrorKind::NotFound => {
                left -= 1;
                std::thread::sleep(Duration::from_millis(200));
            }
            other => return other,
        }
    }
}

fn io_message(e: io::Error) -> String {
    format!("The app could not be put in that folder: {e}")
}

/// The files the app put in the folder last time, each one checked before anything is deleted.
/// A list with one line that is not allowed refuses the whole job, so nothing is changed.
fn read_list(folder: &Path) -> Result<Vec<String>, String> {
    let text = match fs::read_to_string(folder.join(LIST)) {
        Ok(text) => text,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(format!("{LIST} could not be read: {e}")),
    };
    text.lines()
        .map(|line| line.trim_end_matches('\r'))
        .filter(|line| !line.is_empty())
        .map(|line| {
            safe_relative(line).map(|p| name_of(&p)).map_err(|_| {
                format!("{LIST} lists a path that is not allowed, so nothing was changed: {line}")
            })
        })
        .collect()
}

fn write_file(folder: &Path, name: &str, bytes: &[u8]) -> Result<(), String> {
    // Written beside the old one and then takes its place, so a full disk never leaves half a file.
    let new = folder.join(format!("{name}.new"));
    fs::write(&new, bytes).map_err(io_message)?;
    let to = inside(folder, Path::new(name))?;
    patiently(|| fs::rename(&new, &to)).map_err(io_message)
}

/// Unpacks the archive into a folder of its own, one file at a time. Only plain files are taken;
/// a path that is absolute or has `..` in it stops the whole job.
fn extract(archive: &[u8], dest: &Path) -> Result<Vec<String>, String> {
    let fail = |e: io::Error| format!("The app could not be unpacked: {e}");
    let packed = zstd::stream::read::Decoder::new(archive).map_err(fail)?;
    let mut tar = tar::Archive::new(packed);
    let mut names = Vec::new();
    for entry in tar.entries().map_err(fail)? {
        let mut entry = entry.map_err(fail)?;
        if !matches!(
            entry.header().entry_type(),
            tar::EntryType::Regular | tar::EntryType::Continuous
        ) {
            return Err(
                "The app archive holds something other than files, so it is refused.".into(),
            );
        }
        let raw = entry
            .path()
            .map_err(fail)?
            .to_str()
            .map(str::to_owned)
            .ok_or("A path in the app archive is not text, so it is refused.")?;
        let rel = safe_relative(&raw)?;
        let target = dest.join(&rel);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(fail)?;
        }
        let mut out = File::create(&target).map_err(fail)?;
        io::copy(&mut entry, &mut out).map_err(fail)?;
        names.push(name_of(&rel));
    }
    Ok(names)
}

/// Removes one listed file. Folders, links and anything missing are left alone.
fn delete_listed(folder: &Path, name: &str) -> Result<(), String> {
    let path = inside(folder, &safe_relative(name)?)?;
    match fs::symlink_metadata(&path) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("{name} could not be checked: {e}")),
        Ok(meta) if meta.is_dir() => Err(format!("{name} is a folder, so it is left alone")),
        Ok(_) => patiently(|| fs::remove_file(&path))
            .map_err(|e| format!("{name} could not be removed: {e}")),
    }
}

/// Puts the app in the folder. The new files are unpacked beside the old ones first, so a damaged
/// archive leaves the old app as it was. Then files the new version no longer has are removed,
/// the rest take the place of the old ones, and the remover and a new list are written.
pub fn place(folder: &Path) -> Result<(), String> {
    place_from(folder, APP_ARCHIVE, REMOVER)
}

pub fn place_from(folder: &Path, archive: &[u8], remover: &[u8]) -> Result<(), String> {
    if archive.is_empty() || remover.is_empty() {
        return Err("This installer has no app inside. Download it again.".into());
    }
    fs::create_dir_all(folder).map_err(io_message)?;
    let fresh = inside(folder, Path::new(NEW_DIR))?;
    let _ = fs::remove_dir_all(&fresh);
    let result = swap_in(folder, &fresh, archive, remover);
    let _ = fs::remove_dir_all(&fresh);
    result
}

fn swap_in(folder: &Path, fresh: &Path, archive: &[u8], remover: &[u8]) -> Result<(), String> {
    let old = read_list(folder)?;
    let names = extract(archive, fresh)?;
    let keep: HashSet<String> = names.iter().map(|n| n.to_lowercase()).collect();
    let gone: Vec<String> = old
        .iter()
        .filter(|n| !keep.contains(&n.to_lowercase()))
        .cloned()
        .collect();
    for name in &gone {
        delete_listed(folder, name)?;
    }
    remove_empty_folders(folder, &gone);
    for name in &names {
        let from = fresh.join(name);
        let to = inside(folder, Path::new(name))?;
        if let Some(parent) = to.parent() {
            fs::create_dir_all(parent).map_err(io_message)?;
        }
        patiently(|| fs::rename(&from, &to)).map_err(io_message)?;
    }
    write_file(folder, REMOVER_EXE, remover)?;
    let list = names.join("\n") + "\n";
    write_file(folder, LIST, list.as_bytes())
}

/// Removes exactly what the list names, then the remover and the list, then the folders that are
/// empty now. Nothing else in the folder is deleted.
pub fn clear(folder: &Path) -> Result<(), String> {
    let names = read_list(folder)?;
    for name in &names {
        delete_listed(folder, name)?;
    }
    delete_listed(folder, REMOVER_EXE)?;
    delete_listed(folder, LIST)?;
    remove_empty_folders(folder, &names);
    // Only when it is empty now: this never deletes what is not ours.
    let _ = fs::remove_dir(folder);
    Ok(())
}

/// Deletes a folder with everything in it. Only for the old installer's own folder. What stays
/// behind is only untidy, so a failure is not reported.
pub fn delete_whole(folder: &Path) {
    if fs::symlink_metadata(folder).is_ok_and(|m| m.is_dir() && !is_link(&m)) {
        let _ = patiently(|| fs::remove_dir_all(folder));
    }
}

/// The folders the named files were in, deepest first. Each one goes only when it is empty now.
fn remove_empty_folders(folder: &Path, names: &[String]) {
    let mut dirs: Vec<PathBuf> = names
        .iter()
        .flat_map(|n| {
            Path::new(n)
                .ancestors()
                .skip(1)
                .map(Path::to_path_buf)
                .collect::<Vec<_>>()
        })
        .filter(|p| !p.as_os_str().is_empty())
        .collect();
    dirs.sort();
    dirs.dedup();
    dirs.sort_by_key(|d| std::cmp::Reverse(d.components().count()));
    for dir in dirs {
        let _ = fs::remove_dir(folder.join(dir));
    }
}

/// The size the app takes up, for Windows' list of installed apps.
pub fn installed_size(folder: &Path) -> u64 {
    let listed: u64 = read_list(folder)
        .unwrap_or_default()
        .iter()
        .filter_map(|n| fs::metadata(folder.join(n)).ok())
        .map(|m| m.len())
        .sum();
    listed
        + fs::metadata(folder.join(REMOVER_EXE))
            .map(|m| m.len())
            .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// An archive with the names exactly as given, so a bad name can be tested too.
    fn archive(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut tar = tar::Builder::new(Vec::new());
        for (name, data) in files {
            let mut h = tar::Header::new_gnu();
            h.as_old_mut().name[..name.len()].copy_from_slice(name.as_bytes());
            h.set_size(data.len() as u64);
            h.set_mode(0o644);
            h.set_entry_type(tar::EntryType::Regular);
            h.set_cksum();
            tar.append(&h, *data).unwrap();
        }
        zstd::encode_all(&tar.into_inner().unwrap()[..], 3).unwrap()
    }

    fn scratch(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("vt-setup-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn update_removes_files_the_new_version_no_longer_has() {
        let dir = scratch("update");
        let folder = dir.join("VibeThing");
        let v1 = archive(&[
            ("VibeThing.exe", b"one"),
            ("a.txt", b"a1"),
            ("b.txt", b"b1"),
            ("res/c.txt", b"c1"),
        ]);
        place_from(&folder, &v1, b"remover").unwrap();
        let v2 = archive(&[
            ("VibeThing.exe", b"two"),
            ("a.txt", b"a2"),
            ("res/d.txt", b"d2"),
        ]);
        place_from(&folder, &v2, b"remover").unwrap();
        assert_eq!(fs::read(folder.join("a.txt")).unwrap(), b"a2");
        assert_eq!(fs::read(folder.join("VibeThing.exe")).unwrap(), b"two");
        assert!(
            !folder.join("b.txt").exists(),
            "a file the new version lacks goes"
        );
        assert!(
            !folder.join("res/c.txt").exists(),
            "a nested file the new version lacks goes"
        );
        assert!(
            folder.join("res").is_dir(),
            "a folder that still has files stays"
        );
        assert!(folder.join("res/d.txt").exists());
        assert!(!folder.join(NEW_DIR).exists(), "the unpacking folder goes");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn foreign_files_survive_update_and_uninstall() {
        let dir = scratch("foreign");
        let folder = dir.join("Games");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("saves.txt"), b"mine").unwrap();
        place_from(
            &folder,
            &archive(&[("VibeThing.exe", b"one"), ("res/x.txt", b"x")]),
            b"remover",
        )
        .unwrap();
        place_from(&folder, &archive(&[("VibeThing.exe", b"two")]), b"remover").unwrap();
        assert_eq!(fs::read(folder.join("saves.txt")).unwrap(), b"mine");
        clear(&folder).unwrap();
        assert!(folder.join("saves.txt").exists());
        assert!(!folder.join("VibeThing.exe").exists());
        assert!(!folder.join(REMOVER_EXE).exists());
        assert!(!folder.join(LIST).exists());
        assert!(!folder.join("res").exists(), "an emptied folder goes");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn clearing_an_empty_install_removes_its_folder() {
        let dir = scratch("empty");
        let folder = dir.join("VibeThing");
        place_from(
            &folder,
            &archive(&[("VibeThing.exe", b"one"), ("res/x.txt", b"x")]),
            b"remover",
        )
        .unwrap();
        clear(&folder).unwrap();
        assert!(!folder.exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_dotdot_path_in_the_archive_is_refused() {
        let dir = scratch("dotdot");
        let folder = dir.join("VibeThing");
        let bad = archive(&[("VibeThing.exe", b"one"), ("../escaped.txt", b"x")]);
        assert!(place_from(&folder, &bad, b"remover").is_err());
        assert!(
            !dir.join("escaped.txt").exists(),
            "nothing lands outside the folder"
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn an_absolute_path_in_the_archive_is_refused() {
        let dir = scratch("absolute");
        let folder = dir.join("VibeThing");
        let bad = archive(&[("/abs.txt", b"x")]);
        assert!(place_from(&folder, &bad, b"remover").is_err());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_failed_extraction_leaves_the_old_app_intact() {
        let dir = scratch("broken");
        let folder = dir.join("VibeThing");
        place_from(
            &folder,
            &archive(&[("VibeThing.exe", b"one"), ("a.txt", b"a1")]),
            b"remover",
        )
        .unwrap();
        assert!(place_from(&folder, b"this is not an archive", b"remover").is_err());
        assert_eq!(fs::read(folder.join("VibeThing.exe")).unwrap(), b"one");
        assert_eq!(fs::read(folder.join("a.txt")).unwrap(), b"a1");
        assert!(
            !folder.join(NEW_DIR).exists(),
            "the unpacking folder is cleaned up"
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_bad_line_in_the_list_deletes_nothing() {
        let dir = scratch("list");
        let folder = dir.join("VibeThing");
        place_from(&folder, &archive(&[("VibeThing.exe", b"one")]), b"remover").unwrap();
        fs::write(folder.join("outside.txt"), b"keep").unwrap();
        fs::write(folder.join(LIST), "VibeThing.exe\n../outside.txt\n").unwrap();
        assert!(clear(&folder).is_err());
        assert!(
            folder.join("VibeThing.exe").exists(),
            "not even the valid line is deleted"
        );
        assert!(folder.join("outside.txt").exists());
        assert!(place_from(&folder, &archive(&[("VibeThing.exe", b"two")]), b"remover").is_err());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_picked_parent_gets_the_apps_name() {
        assert_eq!(app_folder("/x/Apps".into()), Path::new("/x/Apps/VibeThing"));
        assert_eq!(app_folder("/x/vibething".into()), Path::new("/x/vibething"));
        assert!(same_folder(Path::new("/x/Apps/"), Path::new("/X/apps")));
    }

    #[test]
    fn safe_relative_refuses_what_could_escape() {
        for bad in [
            "",
            "/etc/x",
            "../x",
            "a/../../x",
            "C:x",
            "a\\b",
            "a//b",
            "a/./b",
            "a/",
        ] {
            assert!(safe_relative(bad).is_err(), "{bad} should be refused");
        }
        assert_eq!(
            safe_relative("res/app.asar").unwrap(),
            Path::new("res").join("app.asar")
        );
    }
}
