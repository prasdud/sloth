import { Channel, invoke } from "@tauri-apps/api/core";

/** IPC contract. Every payload here maps 1:1 to a Rust serde struct. */

export interface AppInfo {
  name: string;
  version: string;
  tauriVersion: string;
  platform: string;
  arch: string;
}

export interface LibraryHealth {
  ok: boolean;
  libraryPath: string;
  databasePath: string;
  schemaVersion: number;
  journalMode: string;
  readOnly: boolean;
  message: string | null;
}

export interface LibraryState {
  active: string | null;
  defaultDir: string | null;
  recent: string[];
  health: LibraryHealth | null;
  error: string | null;
}

export interface PageSummary {
  id: string;
  parentId: string | null;
  position: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface Page extends PageSummary {
  docJson: string;
  markdownCache: string;
  rev: number;
}

export interface SaveResult {
  rev: number;
  updatedAt: string;
}

export interface SearchHit {
  pageId: string;
  title: string;
  excerpt: string;
}

export interface ImportPageRequest {
  id?: string | null;
  parentId?: string | null;
  title: string;
  docJson: string;
  markdown: string;
}

export interface ImportPageResult {
  pageId: string;
  title: string;
  usedImportedId: boolean;
}

export interface LibraryInspection {
  path: string;
  exists: boolean;
  isDirectory: boolean;
  hasDatabase: boolean;
  isEmpty: boolean;
}

export interface TextFile {
  path: string;
  name: string;
  contents: string | null;
  error: string | null;
}

export interface ExportSummary {
  pages: number;
  destination: string;
  manifestPath: string;
}

export type MoveRelation = "before" | "after" | "inside";
export type DeleteStrategy = "move_children_up" | "delete_subtree";

/**
 * Typed wrappers around Tauri commands. Nothing else in the frontend should
 * call `invoke` directly: this keeps command names and payload shapes in one
 * place, and keeps SQL, URLs, and keys out of the webview.
 */
export const api = {
  appInfo: (): Promise<AppInfo> => invoke("app_info"),

  libraryState: (): Promise<LibraryState> => invoke("library_state"),
  libraryHealth: (): Promise<LibraryHealth> => invoke("library_health"),
  libraryOpen: (path: string, create = false): Promise<LibraryHealth> =>
    invoke("library_open", { path, create }),
  libraryExport: (destination: string, pageId?: string): Promise<ExportSummary> =>
    invoke("library_export", { destination, pageId: pageId ?? null }),
  libraryInspect: (path: string): Promise<LibraryInspection> =>
    invoke("library_inspect", { path }),

  pagesList: (): Promise<PageSummary[]> => invoke("pages_list"),
  pagesTrash: (): Promise<PageSummary[]> => invoke("pages_trash"),
  pageGet: (id: string): Promise<Page> => invoke("page_get", { id }),
  pageCreate: (parentId: string | null, title: string): Promise<Page> =>
    invoke("page_create", { parentId, title }),
  pageRename: (id: string, title: string): Promise<Page> =>
    invoke("page_rename", { id, title }),
  pageSave: (
    id: string,
    expectedRev: number,
    docJson: string,
    markdown: string,
  ): Promise<SaveResult> => invoke("page_save", { id, expectedRev, docJson, markdown }),
  pageDuplicate: (id: string): Promise<Page> => invoke("page_duplicate", { id }),
  pageMove: (id: string, relation: MoveRelation, targetId: string): Promise<Page> =>
    invoke("page_move", { request: { id, relation, targetId } }),
  pageDelete: (id: string, strategy: DeleteStrategy): Promise<string[]> =>
    invoke("page_delete", { id, strategy }),
  pageRestore: (id: string): Promise<Page> => invoke("page_restore", { id }),
  pagePurge: (id: string): Promise<void> => invoke("page_purge", { id }),
  pageImport: (request: ImportPageRequest): Promise<ImportPageResult> =>
    invoke("page_import", { request }),
  readImportFiles: (paths: string[]): Promise<TextFile[]> =>
    invoke("read_import_files", { paths }),

  pagesSearch: (query: string, limit = 20): Promise<SearchHit[]> =>
    invoke("pages_search", { query, limit }),

  versionsList: (pageId: string, limit = 100): Promise<VersionSummary[]> =>
    invoke("versions_list", { pageId, limit }),
  versionGet: (id: string): Promise<VersionDetail> => invoke("version_get", { id }),
  versionCreate: (
    pageId: string,
    source?: "manual" | "ai_apply",
  ): Promise<VersionSummary> =>
    invoke("version_create", { pageId, source: source ?? null }),
  versionRestore: (id: string): Promise<Page> => invoke("version_restore", { id }),
  versionDiff: (pageId: string, versionId: string): Promise<BlockDiff> =>
    invoke("version_diff", { pageId, versionId }),

  backupNow: (): Promise<BackupFile[]> => invoke("backup_now"),
  backupEnsure: (): Promise<BackupFile[] | null> => invoke("backup_ensure"),
  backupList: (): Promise<BackupFile[]> => invoke("backup_list"),
  backupLatest: (): Promise<BackupFile | null> => invoke("backup_latest"),
  backupRestore: (path: string): Promise<RestoreResult> =>
    invoke("backup_restore", { path }),

  cutsCreate: (
    pageId: string,
    blocks: string[],
    sourceVersion?: string,
  ): Promise<CutBlock[]> =>
    invoke("cuts_create", { pageId, blocks, sourceVersion: sourceVersion ?? null }),
  cutsList: (pageId: string): Promise<CutBlock[]> => invoke("cuts_list", { pageId }),
  cutRestore: (id: string): Promise<CutBlock> => invoke("cut_restore", { id }),
  cutsExport: (pageId: string, destination: string): Promise<string> =>
    invoke("cuts_export", { pageId, destination }),

  annotationsList: (pageId: string): Promise<Annotation[]> =>
    invoke("annotations_list", { pageId }),
  annotationsReplace: (pageId: string, comments: NewComment[]): Promise<Annotation[]> =>
    invoke("annotations_replace", { pageId, comments }),
  annotationsReanchor: (pageId: string, updates: AnchorUpdate[]): Promise<Annotation[]> =>
    invoke("annotations_reanchor", { pageId, updates }),
  annotationSetStatus: (id: string, status: AnnotationStatus): Promise<Annotation> =>
    invoke("annotation_set_status", { id, status }),
  flagsReplace: (pageId: string, flags: NewFlag[]): Promise<Annotation[]> =>
    invoke("flags_replace", { pageId, flags }),

  settingsGet: (key: string): Promise<string | null> => invoke("settings_get", { key }),
  settingsSet: (key: string, value: string): Promise<void> =>
    invoke("settings_set", { key, value }),
};

export type Api = typeof api;

export type AnnotationRole = "inaccurate" | "off_topic" | "needs_source" | "weak_claim";
export type AnnotationStatus = "open" | "resolved" | "dismissed" | "orphaned";

export interface Annotation {
  id: string;
  pageId: string;
  blockId: string;
  kind: "comment" | "flag";
  role: AnnotationRole;
  reason: string;
  quote: string;
  prefix: string;
  suffix: string;
  status: AnnotationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface NewFlag {
  blockId: string;
  role: "core_thesis" | "go_deeper" | "tangent" | "unverified";
  reason: string;
}

export interface AnchorUpdate {
  id: string;
  blockId: string;
  prefix: string;
  suffix: string;
}

export interface NewComment {
  blockId: string;
  role: AnnotationRole;
  reason: string;
  quote?: string;
  prefix?: string;
  suffix?: string;
}

export interface BackupFile {
  name: string;
  path: string;
  kind: "database" | "export";
  date: string;
  sizeBytes: number;
}

export interface RestoreResult {
  safetyPath: string;
  library: string;
}

export interface CutBlock {
  id: string;
  pageId: string;
  blockJson: string;
  createdAt: string;
  text: string;
}

export interface VersionSummary {
  id: string;
  source: "autosave" | "manual" | "ai_apply" | "restore" | "import";
  createdAt: string;
  sizeBytes: number;
}

export interface VersionDetail extends VersionSummary {
  pageId: string;
  docJson: string;
  markdownCache: string;
}

export interface BlockDiff {
  added: number;
  removed: number;
}

export interface AiKeyStatus {
  configured: boolean;
}

export interface AiSettings {
  provider: string;
  baseUrl: string;
  model: string;
  keyConfigured: boolean;
}

export interface PromptSettings {
  text: string;
  isDefault: boolean;
}

export interface Prompts {
  review: PromptSettings;
  refactor: PromptSettings;
}

export interface ChatRequest {
  system: string;
  payload: string;
}

export type AiEvent =
  | { type: "started" }
  | { type: "line"; line: string }
  | { type: "finished" }
  | { type: "failed"; code: string; message: string }
  | { type: "cancelled" };

export const ai = {
  keyStatus: (): Promise<AiKeyStatus> => invoke("ai_key_status"),
  setKey: (key: string): Promise<AiKeyStatus> => invoke("ai_set_key", { key }),
  deleteKey: (): Promise<AiKeyStatus> => invoke("ai_delete_key"),
  checkKey: (): Promise<void> => invoke("ai_check_key"),
  settings: (): Promise<AiSettings> => invoke("ai_settings_get"),
  saveSettings: (baseUrl: string, model: string): Promise<AiSettings> =>
    invoke("ai_settings_set", { baseUrl, model }),
  cancel: (): Promise<void> => invoke("ai_cancel"),

  /** Runs a streamed completion; every outcome arrives through `onEvent`. */
  stream: (request: ChatRequest, onEvent: (event: AiEvent) => void): Promise<void> => {
    const channel = new Channel<AiEvent>();
    channel.onmessage = onEvent;
    return invoke("ai_stream", { request, onEvent: channel });
  },

  prompts: (): Promise<Prompts> => invoke("prompts_get"),
  setPrompt: (kind: "review" | "refactor", text: string): Promise<Prompts> =>
    invoke("prompt_set", { kind, text }),
  resetPrompt: (kind: "review" | "refactor"): Promise<Prompts> =>
    invoke("prompt_reset", { kind }),
};
