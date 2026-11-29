//! Garde des données (comme UserBackup.kt côté Android) : une copie du stockage de l'app dans un
//! fichier de l'application elle-même (jamais partagé), remise en place si le stockage de la
//! page est vide ou illisible au démarrage (voir core/env.js, restoreIfNeeded/scheduleBackup).
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

fn backup_path(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_data_dir().ok()?;
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir.join("garde-des-donnees.json"))
}

#[tauri::command]
pub fn save_backup(app: AppHandle, json: String) {
    if let Some(path) = backup_path(&app) {
        let _ = std::fs::write(path, json);
    }
}

#[tauri::command]
pub fn load_backup(app: AppHandle) -> Option<String> {
    backup_path(&app).and_then(|p| std::fs::read_to_string(p).ok())
}
