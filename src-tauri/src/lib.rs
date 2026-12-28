use std::{
    fs::{self, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{Manager, Runtime};
use tauri_plugin_dialog::DialogExt;

fn folder_config<R: Runtime>(app: &tauri::AppHandle<R>) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|error| error.to_string())?;
    fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    Ok(dir.join("backup-folder"))
}

#[tauri::command]
fn backup_folder(app: tauri::AppHandle) -> Result<Option<String>, String> {
    match fs::read_to_string(folder_config(&app)?) {
        Ok(path) => Ok(Some(path)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
async fn choose_backup_folder(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let selected = tauri::async_runtime::spawn_blocking({
        let app = app.clone();
        move || app.dialog().file().set_title("Choose automatic backup folder").blocking_pick_folder()
    }).await.map_err(|error| error.to_string())?;
    let Some(selected) = selected else { return Ok(None) };
    let path = selected.into_path().map_err(|error| error.to_string())?;
    let path = path.canonicalize().map_err(|error| error.to_string())?;
    if !path.is_dir() {
        return Err("The selected backup folder is not a directory.".into());
    }
    let text = path.to_str().ok_or("The backup folder path is not valid UTF-8.")?;
    fs::write(folder_config(&app)?, text).map_err(|error| error.to_string())?;
    Ok(Some(text.to_owned()))
}

fn write_backup(folder: &Path, contents: &str) -> Result<(), String> {
    let timestamp = SystemTime::now().duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?.as_nanos();
    let name = format!("itkdraw-auto-{timestamp:020}.json");
    let temporary = folder.join(format!(".{name}.tmp"));
    let destination = folder.join(&name);
    let mut file = OpenOptions::new().write(true).create_new(true).open(&temporary)
        .map_err(|error| error.to_string())?;
    let result = (|| -> Result<(), String> {
        file.write_all(contents.as_bytes()).map_err(|error| error.to_string())?;
        file.sync_all().map_err(|error| error.to_string())?;
        fs::hard_link(&temporary, &destination).map_err(|error| error.to_string())?;
        Ok(())
    })();
    if temporary.exists() {
        fs::remove_file(&temporary).map_err(|error| error.to_string())?;
    }
    result?;

    let mut backups = Vec::new();
    for entry in fs::read_dir(folder).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let name = entry.file_name();
        let name = name.to_string_lossy();
        let timestamp = name.strip_prefix("itkdraw-auto-").and_then(|name| name.strip_suffix(".json"));
        if timestamp.is_some_and(|value| value.len() == 20 && value.bytes().all(|byte| byte.is_ascii_digit()))
            && entry.file_type().map_err(|error| error.to_string())?.is_file()
        {
            backups.push(entry.path());
        }
    }
    backups.sort();
    let remove = backups.len().saturating_sub(20);
    for path in backups.iter().take(remove) {
        fs::remove_file(path).map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn write_automatic_backup(app: tauri::AppHandle, contents: String) -> Result<(), String> {
    let folder = backup_folder(app)?.ok_or("Choose a backup folder first.")?;
    tauri::async_runtime::spawn_blocking(move || write_backup(Path::new(&folder), &contents))
        .await.map_err(|error| error.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![backup_folder, choose_backup_folder, write_automatic_backup])
        .run(tauri::generate_context!())
        .expect("error while running ITKDraw Board");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backup_retains_twenty_without_touching_other_files() {
        let id = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let folder = std::env::temp_dir().join(format!("itkdraw-backup-test-{id}"));
        fs::create_dir(&folder).unwrap();
        fs::write(folder.join("other.json"), "keep").unwrap();
        for index in 0..25 {
            write_backup(&folder, &format!("backup {index}")).unwrap();
        }
        let entries = fs::read_dir(&folder).unwrap().map(|entry| entry.unwrap().path()).collect::<Vec<_>>();
        assert_eq!(entries.len(), 21);
        assert_eq!(fs::read_to_string(folder.join("other.json")).unwrap(), "keep");
        assert!(entries.iter().any(|entry| fs::read_to_string(entry).unwrap() == "backup 24"));
        for entry in entries {
            fs::remove_file(entry).unwrap();
        }
        fs::remove_dir(folder).unwrap();
    }

    #[test]
    fn backup_reports_missing_folder() {
        let id = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let folder = std::env::temp_dir().join(format!("itkdraw-missing-test-{id}"));
        assert!(write_backup(&folder, "{}").is_err());
    }
}
