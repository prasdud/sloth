use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::{AppError, Result};
use crate::library::pages::Page;
use crate::library::Library;

pub const MANIFEST_FILE: &str = "manifest.json";
const MANIFEST_FORMAT: u32 = 1;
const MAX_FILENAME_CHARS: usize = 80;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportPage {
    pub id: String,
    pub title: String,
    pub parent_id: Option<String>,
    pub path: String,
    pub created_at: String,
    pub updated_at: String,
    pub rev: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportManifest {
    pub format: u32,
    pub exported_at: String,
    pub pages: Vec<ExportPage>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportSummary {
    pub pages: usize,
    pub destination: String,
    pub manifest_path: String,
}

/// Writes the whole library as a Markdown tree with frontmatter plus a
/// manifest. One-way: nothing in the library is modified.
pub fn export_library(library: &Library, destination: &Path) -> Result<ExportSummary> {
    export(library, destination, None)
}

/// Exports one page and its descendants only.
pub fn export_page(library: &Library, destination: &Path, page_id: &str) -> Result<ExportSummary> {
    export(library, destination, Some(page_id))
}

fn export(library: &Library, destination: &Path, root_page: Option<&str>) -> Result<ExportSummary> {
    fs::create_dir_all(destination).map_err(|error| AppError::LibraryIo {
        path: destination.display().to_string(),
        detail: error.to_string(),
    })?;

    let mut pages = library.pages().list_live()?;
    if let Some(root_id) = root_page {
        pages = retain_subtree(pages, root_id)?;
    }
    let mut children: HashMap<Option<String>, Vec<Page>> = HashMap::new();
    for page in pages {
        children
            .entry(page.parent_id.clone())
            .or_default()
            .push(page);
    }
    for siblings in children.values_mut() {
        siblings.sort_by(|a, b| a.position.cmp(&b.position));
    }

    let mut exporter = Exporter {
        destination,
        used_names: HashMap::new(),
        manifest: Vec::new(),
    };

    if let Some(roots) = children.get(&None).cloned() {
        for root in roots {
            exporter.walk(&root, destination, &children)?;
        }
    }

    let manifest = ExportManifest {
        format: MANIFEST_FORMAT,
        exported_at: crate::db::migrations::now_iso8601(),
        pages: exporter.manifest,
    };
    let manifest_path = destination.join(MANIFEST_FILE);
    let json = serde_json::to_string_pretty(&manifest)
        .map_err(|error| AppError::Library(error.to_string()))?;
    fs::write(&manifest_path, format!("{json}\n")).map_err(|error| AppError::LibraryIo {
        path: manifest_path.display().to_string(),
        detail: error.to_string(),
    })?;

    Ok(ExportSummary {
        pages: manifest.pages.len(),
        destination: destination.display().to_string(),
        manifest_path: manifest_path.display().to_string(),
    })
}

/// Keeps the requested page plus every live descendant.
fn retain_subtree(pages: Vec<Page>, root_id: &str) -> Result<Vec<Page>> {
    let mut keep: std::collections::HashSet<String> = std::collections::HashSet::new();
    keep.insert(root_id.to_string());

    // Walk down repeatedly until no new children are found. Depth is small and
    // the tree is acyclic by construction, so this converges quickly.
    loop {
        let mut added = false;
        for page in &pages {
            if let Some(parent) = page.parent_id.as_deref() {
                if keep.contains(parent) && !keep.contains(&page.id) {
                    keep.insert(page.id.clone());
                    added = true;
                }
            }
        }
        if !added {
            break;
        }
    }

    if !pages.iter().any(|page| page.id == root_id) {
        return Err(AppError::NotFound);
    }

    Ok(pages
        .into_iter()
        .filter(|page| keep.contains(&page.id))
        .collect())
}

struct Exporter<'a> {
    destination: &'a Path,
    used_names: HashMap<PathBuf, HashSet<String>>,
    manifest: Vec<ExportPage>,
}

impl Exporter<'_> {
    fn walk(
        &mut self,
        page: &Page,
        directory: &Path,
        children: &HashMap<Option<String>, Vec<Page>>,
    ) -> Result<()> {
        let name = self.reserve_name(directory, &sanitise(&page.title));
        let relative = relative_path(self.destination, directory, &name)?;
        let file = directory.join(format!("{name}.md"));

        fs::write(&file, render_page(page)).map_err(|error| AppError::LibraryIo {
            path: file.display().to_string(),
            detail: error.to_string(),
        })?;

        self.manifest.push(ExportPage {
            id: page.id.clone(),
            title: page.title.clone(),
            parent_id: page.parent_id.clone(),
            path: relative,
            created_at: page.created_at.clone(),
            updated_at: page.updated_at.clone(),
            rev: page.rev,
        });

        if let Some(descendants) = children.get(&Some(page.id.clone())) {
            let child_directory = directory.join(&name);
            fs::create_dir_all(&child_directory).map_err(|error| AppError::LibraryIo {
                path: child_directory.display().to_string(),
                detail: error.to_string(),
            })?;
            for child in descendants {
                self.walk(child, &child_directory, children)?;
            }
        }

        Ok(())
    }

    /// Reserves a base filename inside one directory, adding ` (2)`, ` (3)` on
    /// collision. macOS filesystems are case-insensitive by default, so
    /// comparisons are case-folded.
    fn reserve_name(&mut self, directory: &Path, desired: &str) -> String {
        let used = self.used_names.entry(directory.to_path_buf()).or_default();
        let mut candidate = desired.to_string();
        let mut suffix = 2;

        while used.contains(&candidate.to_lowercase()) {
            candidate = format!("{desired} ({suffix})");
            suffix += 1;
        }

        used.insert(candidate.to_lowercase());
        candidate
    }
}

fn relative_path(root: &Path, directory: &Path, name: &str) -> Result<String> {
    let relative = directory
        .strip_prefix(root)
        .unwrap_or(directory)
        .join(format!("{name}.md"));
    Ok(relative.display().to_string())
}

/// Cleans a title into something every macOS filesystem accepts.
pub fn sanitise(title: &str) -> String {
    let mut cleaned: String = title
        .chars()
        .map(|character| match character {
            '/' | '\\' | ':' | '\0' => '-',
            other if other.is_control() => ' ',
            other => other,
        })
        .collect();

    cleaned = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    cleaned = cleaned.trim_matches([' ', '.'].as_slice()).to_string();
    cleaned = cleaned.chars().take(MAX_FILENAME_CHARS).collect();

    if cleaned.is_empty() {
        return "Untitled".to_string();
    }

    // A leading dot would hide the file on macOS.
    if cleaned.starts_with('-') {
        cleaned.insert(0, '_');
    }
    cleaned
}

fn render_page(page: &Page) -> String {
    let body = page.markdown_cache.trim_end();
    let title = page.title.replace('\\', "\\\\").replace('"', "\\\"");

    if body.is_empty() {
        format!(
            "---\nid: {}\ntitle: \"{}\"\ncreated: {}\nupdated: {}\n---\n",
            page.id, title, page.created_at, page.updated_at
        )
    } else {
        format!(
            "---\nid: {}\ntitle: \"{}\"\ncreated: {}\nupdated: {}\n---\n\n{}\n",
            page.id, title, page.created_at, page.updated_at, body
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitises_hostile_titles() {
        assert_eq!(sanitise("Notes/2026: draft"), "Notes-2026- draft");
        assert_eq!(sanitise("   "), "Untitled");
        assert_eq!(sanitise("..hidden.."), "hidden");
        assert_eq!(sanitise("a\nb"), "a b");
        assert_eq!(
            sanitise(&"x".repeat(200)).chars().count(),
            MAX_FILENAME_CHARS
        );
    }
}
