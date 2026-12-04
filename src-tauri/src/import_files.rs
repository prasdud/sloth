use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;

const MAX_IMPORT_BYTES: u64 = 8 * 1024 * 1024;
const MARKDOWN_EXTENSIONS: [&str; 3] = ["md", "markdown", "mdown"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextFile {
    pub path: String,
    pub name: String,
    pub contents: Option<String>,
    pub error: Option<String>,
}

/// Reads Markdown files from the paths the user picked, expanding folders.
/// Reading happens in Rust; parsing Markdown into a document stays in the
/// frontend, where the schema lives. One bad file never fails the batch.
pub fn collect_markdown_files(inputs: &[String]) -> Vec<TextFile> {
    let mut files = Vec::new();

    for input in inputs {
        let path = PathBuf::from(input);
        if path.is_dir() {
            let mut found = Vec::new();
            walk(&path, &mut found);
            found.sort();
            for candidate in found {
                files.push(read_one(&candidate));
            }
        } else {
            files.push(read_one(&path));
        }
    }

    files
}

fn walk(directory: &Path, found: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(directory) else {
        return;
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            walk(&path, found);
        } else if is_markdown(&path) {
            found.push(path);
        }
    }
}

fn is_markdown(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| {
            MARKDOWN_EXTENSIONS
                .iter()
                .any(|candidate| candidate.eq_ignore_ascii_case(extension))
        })
        .unwrap_or(false)
}

fn read_one(path: &Path) -> TextFile {
    let name = path
        .file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or("Untitled")
        .to_string();
    let path_string = path.display().to_string();

    if !is_markdown(path) {
        return TextFile {
            path: path_string,
            name,
            contents: None,
            error: Some("not a Markdown file".to_string()),
        };
    }

    match fs::metadata(path) {
        Ok(metadata) if metadata.len() > MAX_IMPORT_BYTES => TextFile {
            path: path_string,
            name,
            contents: None,
            error: Some("file is larger than 8 MB".to_string()),
        },
        Ok(_) => match fs::read_to_string(path) {
            Ok(contents) => TextFile {
                path: path_string,
                name,
                contents: Some(contents),
                error: None,
            },
            Err(error) => TextFile {
                path: path_string,
                name,
                contents: None,
                error: Some(error.to_string()),
            },
        },
        Err(error) => TextFile {
            path: path_string,
            name,
            contents: None,
            error: Some(error.to_string()),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn collects_markdown_recursively_and_reports_misses() {
        let dir = tempfile::tempdir().expect("temp dir");
        fs::write(dir.path().join("root.md"), "# Root").expect("write");
        fs::write(dir.path().join("notes.txt"), "ignored").expect("write");
        fs::create_dir_all(dir.path().join("nested")).expect("mkdir");
        fs::write(dir.path().join("nested/deep.markdown"), "deep").expect("write");

        let files = collect_markdown_files(&[dir.path().display().to_string()]);

        assert_eq!(files.len(), 2, "only Markdown files are collected");
        assert!(files.iter().all(|file| file.error.is_none()));
        assert!(files.iter().any(|file| file.name == "deep"));

        let missing = collect_markdown_files(&["/nope/missing.md".to_string()]);
        assert_eq!(missing.len(), 1);
        assert!(missing[0].error.is_some());
    }

    #[test]
    fn rejects_non_markdown_inputs() {
        let dir = tempfile::tempdir().expect("temp dir");
        let path = dir.path().join("image.png");
        fs::write(&path, "binary").expect("write");

        let files = collect_markdown_files(&[path.display().to_string()]);
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].error.as_deref(), Some("not a Markdown file"));
    }
}
