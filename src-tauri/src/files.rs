//! Files for the page (src/files-tauri.ts).
//!
//! Rust shows the dialogs and touches the disk. The page gets an id for each
//! file the person picked, never a path, so it can read or write only those.
//!
//!   page                         shell
//!   pick_save_path(name) ──────► dialog ──► remember path ──► { id, name }
//!   write_file(id, bytes) ─────► path of id ──► write

use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError};

use serde::{Deserialize, Serialize};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

// Raw bytes fill the whole message body, so the id rides in a header.
const FILE_ID_HEADER: &str = "x-file-id";

const ERR_NOT_PICKED: &str = "That file was not chosen in a dialog.";
const ERR_NO_FILE_ID: &str = "The file id is missing.";
const ERR_NOT_BYTES: &str = "The file content did not arrive as bytes.";
const UNNAMED: &str = "untitled";

/// The files the person picked this session. A file's id is its place here.
#[derive(Default)]
pub(crate) struct PickedFiles(Mutex<Vec<PathBuf>>);

/// What the page learns about a picked file.
#[derive(Serialize)]
pub(crate) struct PickedFile {
    id: usize,
    name: String,
}

/// The kinds of file a dialog offers. Extensions have no dot: "board".
#[derive(Deserialize)]
pub(crate) struct FileFilter {
    description: String,
    extensions: Vec<String>,
}

impl PickedFiles {
    fn paths(&self) -> MutexGuard<'_, Vec<PathBuf>> {
        // A panic elsewhere leaves the list whole, so a poisoned lock is still good.
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn remember(&self, path: PathBuf) -> PickedFile {
        let name = path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_else(|| UNNAMED.to_string());

        let mut paths = self.paths();
        paths.push(path);

        PickedFile { id: paths.len() - 1, name }
    }

    fn path_of(&self, id: usize) -> Result<PathBuf, String> {
        self.paths().get(id).cloned().ok_or_else(|| ERR_NOT_PICKED.to_string())
    }

    fn read(&self, id: usize) -> Result<Vec<u8>, String> {
        fs::read(self.path_of(id)?).map_err(|error| error.to_string())
    }

    fn write(&self, id: usize, bytes: &[u8]) -> Result<(), String> {
        fs::write(self.path_of(id)?, bytes).map_err(|error| error.to_string())
    }
}

fn extensions(filter: &FileFilter) -> Vec<&str> {
    filter.extensions.iter().map(String::as_str).collect()
}

fn file_id(request: &Request<'_>) -> Result<usize, String> {
    request
        .headers()
        .get(FILE_ID_HEADER)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse().ok())
        .ok_or_else(|| ERR_NO_FILE_ID.to_string())
}

/// Show the open dialog. Resolves with nothing when the person cancelled.
// Async, because a blocking dialog must not run on the main thread.
#[tauri::command]
pub(crate) async fn pick_open_file(
    app: AppHandle,
    files: State<'_, PickedFiles>,
    filter: FileFilter,
) -> Result<Option<PickedFile>, String> {
    let picked = app
        .dialog()
        .file()
        .add_filter(&filter.description, &extensions(&filter))
        .blocking_pick_file();

    let Some(picked) = picked else {
        return Ok(None);
    };

    let path = picked.into_path().map_err(|error| error.to_string())?;
    Ok(Some(files.remember(path)))
}

/// Show the save dialog. Resolves with nothing when the person cancelled.
#[tauri::command]
pub(crate) async fn pick_save_path(
    app: AppHandle,
    files: State<'_, PickedFiles>,
    suggested_name: String,
    filter: FileFilter,
) -> Result<Option<PickedFile>, String> {
    let picked = app
        .dialog()
        .file()
        .set_file_name(&suggested_name)
        .add_filter(&filter.description, &extensions(&filter))
        .blocking_save_file();

    let Some(picked) = picked else {
        return Ok(None);
    };

    let path = picked.into_path().map_err(|error| error.to_string())?;
    Ok(Some(files.remember(path)))
}

/// The content of a picked file, as raw bytes.
#[tauri::command]
pub(crate) async fn read_file(files: State<'_, PickedFiles>, id: usize) -> Result<Response, String> {
    Ok(Response::new(files.read(id)?))
}

/// Write the message body to a picked file.
#[tauri::command]
pub(crate) fn write_file(request: Request<'_>, files: State<'_, PickedFiles>) -> Result<(), String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(ERR_NOT_BYTES.to_string());
    };

    files.write(file_id(&request)?, bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_file(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!("whiteboard-test-{}-{name}", std::process::id()))
    }

    #[test]
    fn a_picked_file_reads_back_what_was_written() {
        let files = PickedFiles::default();
        let path = temp_file("round-trip.board");
        let picked = files.remember(path.clone());

        files.write(picked.id, &[1, 2, 3]).unwrap();

        assert_eq!(picked.name, path.file_name().unwrap().to_string_lossy());
        assert_eq!(files.read(picked.id).unwrap(), vec![1, 2, 3]);
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn a_file_that_was_not_picked_is_refused() {
        let files = PickedFiles::default();

        assert_eq!(files.write(0, &[1]).unwrap_err(), ERR_NOT_PICKED);
        assert_eq!(files.read(0).unwrap_err(), ERR_NOT_PICKED);
    }

    #[test]
    fn each_picked_file_gets_its_own_id() {
        let files = PickedFiles::default();

        let first = files.remember(temp_file("a.board"));
        let second = files.remember(temp_file("b.board"));

        assert_ne!(first.id, second.id);
        assert_eq!(files.path_of(second.id).unwrap(), temp_file("b.board"));
    }
}
