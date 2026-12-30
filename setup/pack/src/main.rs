//! `vibething-pack <folder> <out.tar.zst>`: packs a folder for the installer. Files only, relative
//! forward-slash names, no permission bits, zstd level 19 on every core. Symbolic links, odd names
//! and anything else refused.
use std::fs::{self, File};
use std::io;
use std::path::{Component, Path, PathBuf};
use std::process::exit;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() != 3 {
        eprintln!("usage: vibething-pack <folder> <out.tar.zst>");
        exit(2);
    }
    match pack(Path::new(&args[1]), Path::new(&args[2])) {
        Ok((files, bytes)) => println!("packed {files} files ({bytes} bytes in) into {}", args[2]),
        Err(e) => {
            eprintln!("could not pack: {e}");
            exit(1);
        }
    }
}

fn refused(what: &Path) -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidData,
        format!("{} is not a plain file or folder", what.display()),
    )
}

/// Every file under the folder, with its name as the installer reads it.
fn collect(root: &Path, dir: &Path, out: &mut Vec<(PathBuf, String)>) -> io::Result<()> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        let path = entry.path();
        if kind.is_dir() {
            collect(root, &path, out)?;
        } else if kind.is_file() {
            let rel = path.strip_prefix(root).map_err(|_| refused(&path))?;
            let mut parts = Vec::new();
            for part in rel.components() {
                match part {
                    Component::Normal(s) => {
                        let s = s.to_str().ok_or_else(|| refused(&path))?;
                        if s.contains(['\\', ':']) {
                            return Err(refused(&path));
                        }
                        parts.push(s.to_string());
                    }
                    _ => return Err(refused(&path)),
                }
            }
            out.push((path, parts.join("/")));
        } else {
            return Err(refused(&path));
        }
    }
    Ok(())
}

fn pack(folder: &Path, out: &Path) -> io::Result<(usize, u64)> {
    let mut files = Vec::new();
    collect(folder, folder, &mut files)?;
    files.sort_by(|a, b| a.1.cmp(&b.1));
    let mut total = 0u64;
    let mut zst = zstd::Encoder::new(File::create(out)?, 19)?;
    let threads = std::thread::available_parallelism()
        .map(|n| n.get() as u32)
        .unwrap_or(1);
    zst.multithread(threads)?;
    let mut tar = tar::Builder::new(zst);
    for (path, name) in &files {
        let file = File::open(path)?;
        let len = file.metadata()?.len();
        total += len;
        let mut header = tar::Header::new_gnu();
        header.set_size(len);
        header.set_mode(0o644);
        header.set_mtime(0);
        header.set_entry_type(tar::EntryType::Regular);
        tar.append_data(&mut header, name, file)?;
    }
    tar.into_inner()?.finish()?;
    Ok((files.len(), total))
}
