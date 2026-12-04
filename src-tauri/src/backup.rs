use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::error::{AppError, Result};
use crate::library::Library;

pub const DB_PREFIX: &str = "sloth-note-";
pub const EXPORT_PREFIX: &str = "export-";
pub const KEEP_DAILY: usize = 7;
pub const KEEP_WEEKLY: usize = 4;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupFile {
    pub name: String,
    pub path: String,
    pub kind: String,
    pub date: String,
    pub size_bytes: i64,
}

/// Creates today's pair of backups if they are missing. Returns what was
/// written, or `None` when today already has a database backup.
pub fn ensure_daily(library: &Library) -> Result<Option<Vec<BackupFile>>> {
    let today = today();
    let database = library
        .paths()
        .backups()
        .join(format!("{DB_PREFIX}{today}.db"));

    if database.is_file() {
        return Ok(None);
    }

    create_daily(library).map(Some)
}

pub fn create_daily(library: &Library) -> Result<Vec<BackupFile>> {
    let dir = library.paths().backups();
    fs::create_dir_all(&dir).map_err(|error| AppError::LibraryIo {
        path: dir.display().to_string(),
        detail: error.to_string(),
    })?;

    let today = today();
    let database = dir.join(format!("{DB_PREFIX}{today}.db"));
    if !database.is_file() {
        // SQLite's online backup API, so a running app can copy safely.
        library.db().backup_to(&database)?;
    }

    let export = dir.join(format!("{EXPORT_PREFIX}{today}.zip"));
    if !export.is_file() {
        write_export_zip(library, &export)?;
    }

    prune(library)?;
    list(library)
}

pub fn list(library: &Library) -> Result<Vec<BackupFile>> {
    let dir = library.paths().backups();
    let mut backups = Vec::new();

    let Ok(entries) = fs::read_dir(&dir) else {
        return Ok(backups);
    };

    for entry in entries.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|value| value.to_str()) else {
            continue;
        };

        let (kind, date) = if name.starts_with(DB_PREFIX) && name.ends_with(".db") {
            ("database", &name[DB_PREFIX.len()..name.len() - 3])
        } else if name.starts_with(EXPORT_PREFIX) && name.ends_with(".zip") {
            ("export", &name[EXPORT_PREFIX.len()..name.len() - 4])
        } else {
            continue;
        };

        backups.push(BackupFile {
            name: name.to_string(),
            path: path.display().to_string(),
            kind: kind.to_string(),
            date: date.to_string(),
            size_bytes: entry.metadata().map(|meta| meta.len() as i64).unwrap_or(0),
        });
    }

    backups.sort_by(|a, b| b.date.cmp(&a.date).then_with(|| b.name.cmp(&a.name)));
    Ok(backups)
}

pub fn latest(library: &Library) -> Result<Option<BackupFile>> {
    Ok(list(library)?
        .into_iter()
        .find(|backup| backup.kind == "database"))
}

/// Retention: the newest seven daily database backups, plus the newest backup of
/// each of the last four ISO weeks beyond that. Exports follow the same window.
pub fn prune(library: &Library) -> Result<usize> {
    let backups = list(library)?;
    let mut keep: Vec<String> = Vec::new();
    let mut removed = 0usize;

    for kind in ["database", "export"] {
        let mut dated: Vec<&BackupFile> = backups
            .iter()
            .filter(|backup| backup.kind == kind)
            .collect();

        for backup in dated.iter().take(KEEP_DAILY) {
            keep.push(backup.name.clone());
        }

        let mut weeks: Vec<String> = Vec::new();
        for backup in dated.drain(..).skip(KEEP_DAILY) {
            let week = iso_week(&backup.date);
            if weeks.len() < KEEP_WEEKLY && !weeks.contains(&week) {
                weeks.push(week.clone());
                keep.push(backup.name.clone());
            }
        }
    }

    for backup in &backups {
        if !keep.contains(&backup.name) {
            fs::remove_file(&backup.path).map_err(|error| AppError::LibraryIo {
                path: backup.path.clone(),
                detail: error.to_string(),
            })?;
            removed += 1;
        }
    }

    Ok(removed)
}

/// Replaces the live database with a backup, keeping a safety copy of whatever
/// was there first. The caller must close the library before calling this.
pub fn restore(library_dir: &Path, backup_path: &Path) -> Result<PathBuf> {
    if !backup_path.is_file() {
        return Err(AppError::NotFound);
    }

    let database = library_dir.join(crate::db::DATABASE_FILE);
    let backups = library_dir.join("backups");
    fs::create_dir_all(&backups).map_err(|error| AppError::LibraryIo {
        path: backups.display().to_string(),
        detail: error.to_string(),
    })?;

    let safety = backups.join(format!(
        "sloth-note-pre-restore-{}.db",
        chrono::Local::now().format("%Y-%m-%d-%H%M%S")
    ));

    if database.is_file() {
        fs::copy(&database, &safety).map_err(|error| AppError::LibraryIo {
            path: safety.display().to_string(),
            detail: error.to_string(),
        })?;
    }

    for suffix in ["-wal", "-shm"] {
        let sidecar = PathBuf::from(format!("{}{suffix}", database.display()));
        let _ = fs::remove_file(sidecar);
    }

    fs::copy(backup_path, &database).map_err(|error| AppError::LibraryIo {
        path: database.display().to_string(),
        detail: error.to_string(),
    })?;

    Ok(safety)
}

fn write_export_zip(library: &Library, destination: &Path) -> Result<()> {
    let staging = std::env::temp_dir().join(format!("sloth-export-{}", uuid::Uuid::now_v7()));
    fs::create_dir_all(&staging).map_err(|error| AppError::LibraryIo {
        path: staging.display().to_string(),
        detail: error.to_string(),
    })?;

    crate::export::export_library(library, &staging)?;

    let file = fs::File::create(destination).map_err(|error| AppError::LibraryIo {
        path: destination.display().to_string(),
        detail: error.to_string(),
    })?;
    let mut zip = zip::ZipWriter::new(file);
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);

    let mut stack = vec![staging.clone()];
    while let Some(directory) = stack.pop() {
        for entry in fs::read_dir(&directory).map_err(|error| AppError::LibraryIo {
            path: directory.display().to_string(),
            detail: error.to_string(),
        })? {
            let entry = entry.map_err(|error| AppError::Library(error.to_string()))?;
            let path = entry.path();
            if path.is_dir() {
                stack.push(path);
                continue;
            }

            let relative = path
                .strip_prefix(&staging)
                .unwrap_or(&path)
                .display()
                .to_string();
            zip.start_file(relative, options)
                .map_err(|error| AppError::Library(error.to_string()))?;
            let contents = fs::read(&path).map_err(|error| AppError::Library(error.to_string()))?;
            zip.write_all(&contents)
                .map_err(|error| AppError::Library(error.to_string()))?;
        }
    }

    zip.finish()
        .map_err(|error| AppError::Library(error.to_string()))?;
    let _ = fs::remove_dir_all(staging);
    Ok(())
}

fn today() -> String {
    chrono::Local::now().format("%Y-%m-%d").to_string()
}

/// ISO week label used for the weekly retention slots; a stable key per week.
fn iso_week(date: &str) -> String {
    use chrono::Datelike;

    let parsed = chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d").ok();
    match parsed {
        Some(date) => {
            let week = date.iso_week();
            format!("{}-W{:02}", week.year(), week.week())
        }
        None => date.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn iso_weeks_group_dates() {
        assert_eq!(iso_week("2026-12-01"), iso_week("2026-12-03"));
        assert_ne!(iso_week("2026-12-01"), iso_week("2026-11-01"));
        assert_eq!(iso_week("nonsense"), "nonsense");
    }
}
