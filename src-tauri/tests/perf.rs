//! Release-mode data-path benchmarks.
//! Run with: cargo test --release --test perf -- --ignored --nocapture

use std::time::Instant;

use sloth_note_lib::library::Library;

fn words(prefix: &str, count: usize) -> String {
    (0..count)
        .map(|index| format!("{prefix}{index}"))
        .collect::<Vec<_>>()
        .join(" ")
}

fn document(paragraphs: usize, words_per_paragraph: usize, tag: &str) -> (String, String) {
    let mut markdown = String::new();
    let mut blocks = Vec::new();
    for index in 0..paragraphs {
        let text = words(&format!("{tag}p{index}w"), words_per_paragraph);
        markdown.push_str(&text);
        markdown.push_str("\n\n");
        blocks.push(format!(
            r#"{{"type":"paragraph","attrs":{{"blockId":"block-{tag}-{index}"}},"content":[{{"type":"text","text":"{text}"}}]}}"#
        ));
    }
    let doc_json = format!(r#"{{"type":"doc","content":[{}]}}"#, blocks.join(","));
    (doc_json, markdown.trim().to_string())
}

fn median(mut samples: Vec<f64>) -> f64 {
    samples.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let mid = samples.len() / 2;
    if samples.len().is_multiple_of(2) {
        (samples[mid - 1] + samples[mid]) / 2.0
    } else {
        samples[mid]
    }
}

fn ms(started: Instant) -> f64 {
    started.elapsed().as_secs_f64() * 1000.0
}

fn dir_size_bytes(path: &std::path::Path) -> u64 {
    let mut total = 0;
    let mut stack = vec![path.to_path_buf()];
    while let Some(current) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&current) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                stack.push(path);
            } else if let Ok(meta) = path.metadata() {
                total += meta.len();
            }
        }
    }
    total
}

#[test]
#[ignore]
fn measure_data_paths() {
    let dir = tempfile::tempdir().expect("temp dir");
    let library = Library::open(dir.path().join("library")).expect("open library");
    let pages = library.pages();
    let empty_db_kb = std::fs::metadata(library.paths().database())
        .map(|meta| meta.len() as f64 / 1024.0)
        .unwrap_or(0.0);
    println!("empty_db_kb={empty_db_kb}");

    // 5k-word page: autosave and read.
    let (doc5k, md5k) = document(50, 100, "big");
    let page = pages.create(None, "Big page").expect("create big page");
    pages
        .save(&page.id, page.rev, &doc5k, &md5k)
        .expect("initial save");
    let mut rev = page.rev + 1;
    let mut saves = Vec::new();
    for _ in 0..20 {
        let started = Instant::now();
        let result = pages.save(&page.id, rev, &doc5k, &md5k).expect("save");
        saves.push(ms(started));
        rev = result.rev;
    }
    let mut gets = Vec::new();
    for _ in 0..50 {
        let started = Instant::now();
        let loaded = pages.get(&page.id).expect("get");
        assert_eq!(loaded.rev, rev);
        gets.push(ms(started));
    }
    let save_sorted = {
        let mut s = saves.clone();
        s.sort_by(|a, b| a.partial_cmp(b).unwrap());
        s
    };
    let save_p95 = save_sorted[(save_sorted.len() as f64 * 0.95) as usize];
    println!(
        "page_save_5k_ms median={:.3} max={:.3} p95={:.3}",
        median(saves),
        save_sorted.last().unwrap(),
        save_p95
    );
    println!("page_get_5k_ms median={:.3}", median(gets));

    // Version snapshot and restore.
    let versions = library.versions();
    let mut create_samples = Vec::new();
    let mut last_version_id = String::new();
    for _ in 0..5 {
        let started = Instant::now();
        let version = versions
            .create(&page.id, &doc5k, &md5k, "manual")
            .expect("create version");
        create_samples.push(ms(started));
        last_version_id = version.id;
    }
    let started = Instant::now();
    versions.restore(&last_version_id).expect("restore version");
    println!(
        "version_create_5k_ms median={:.3} version_restore_5k_ms={:.3}",
        median(create_samples),
        ms(started)
    );

    // Duplicate a 5k-word page.
    let started = Instant::now();
    let duplicate = pages.duplicate(&page.id).expect("duplicate");
    println!(
        "duplicate_5k_page_ms={:.3} id={}",
        ms(started),
        duplicate.id
    );

    // 100-page library.
    let (smalldoc, smallmd) = document(2, 20, "small");
    let mut page_ids = Vec::new();
    let started = Instant::now();
    for index in 0..100 {
        let created = pages
            .import(None, None, &format!("Page {index}"), &smalldoc, &smallmd)
            .expect("import page");
        page_ids.push(created.0.id);
    }
    println!("seed_100_pages_ms={:.2}", ms(started));

    let mut list_samples = Vec::new();
    for _ in 0..10 {
        let started = Instant::now();
        let live = pages.list_live().expect("list");
        assert!(live.len() >= 100);
        list_samples.push(ms(started));
    }
    let mut children_samples = Vec::new();
    for _ in 0..10 {
        let started = Instant::now();
        let roots = pages.children(None).expect("children");
        assert!(roots.len() >= 100);
        children_samples.push(ms(started));
    }
    let mut search_samples = Vec::new();
    for index in 0..20 {
        let started = Instant::now();
        let hits = pages
            .search(&format!("smallp0w{}", index), 20)
            .expect("search");
        let _ = hits.len();
        search_samples.push(ms(started));
    }
    let db_kb = std::fs::metadata(library.paths().database())
        .map(|meta| meta.len() as f64 / 1024.0)
        .unwrap_or(0.0);
    println!(
        "list_100_ms median={:.3} children_100_ms median={:.3} search_100_ms median={:.3} db_after_100_kb={db_kb:.1}",
        median(list_samples),
        median(children_samples),
        median(search_samples)
    );

    let started = Instant::now();
    library.db().integrity_check().expect("integrity check");
    println!("integrity_check_100_ms={:.3}", ms(started));

    let export_dir = dir.path().join("export");
    let started = Instant::now();
    let exported = sloth_note_lib::export::export_library(&library, &export_dir).expect("export");
    println!(
        "export_100_pages_ms={:.2} pages={} bytes={}",
        ms(started),
        exported.pages,
        dir_size_bytes(&export_dir)
    );

    let started = Instant::now();
    let backup = sloth_note_lib::backup::create_daily(&library).expect("backup");
    let backup_bytes: u64 = backup.iter().map(|file| file.size_bytes as u64).sum();
    println!(
        "backup_100_pages_ms={:.2} files={} bytes={}",
        ms(started),
        backup.len(),
        backup_bytes
    );

    // 1,000-page library scaling.
    let scale_dir = tempfile::tempdir().expect("scale dir");
    let scale = Library::open(scale_dir.path().join("library")).expect("open scale");
    let started = Instant::now();
    for index in 0..1000 {
        scale
            .pages()
            .create(None, &format!("Page {index}"))
            .expect("create");
    }
    println!("seed_1000_pages_ms={:.2}", ms(started));
    let started = Instant::now();
    let live = scale.pages().list_live().expect("list");
    assert_eq!(live.len(), 1000);
    println!("list_1000_ms={:.3}", ms(started));
    let started = Instant::now();
    let _ = scale.pages().children(None).expect("children");
    println!("children_1000_ms={:.3}", ms(started));
    let mut search_1000 = Vec::new();
    for _ in 0..20 {
        let started = Instant::now();
        let _ = scale.pages().search("Page 500", 20).expect("search");
        search_1000.push(ms(started));
    }
    println!("search_1000_ms median={:.3}", median(search_1000));
    let scale_kb = std::fs::metadata(scale.paths().database())
        .map(|meta| meta.len() as f64 / 1024.0)
        .unwrap_or(0.0);
    println!("db_after_1000_kb={scale_kb:.1}");

    // Import back the 100 pages into a fresh library.
    let import_dir = tempfile::tempdir().expect("import dir");
    let import_lib = Library::open(import_dir.path().join("library")).expect("open import");
    let started = Instant::now();
    for index in 0..100 {
        import_lib
            .pages()
            .import(
                None,
                None,
                &format!("Imported {index}"),
                &smalldoc,
                &smallmd,
            )
            .expect("import");
    }
    println!("import_100_pages_ms={:.2}", ms(started));
}
