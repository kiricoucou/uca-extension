//! Garde des données (comme UserBackup.kt côté Android) : une copie du stockage de l'app dans un
//! fichier de l'application elle-même (jamais partagé), remise en place si le stockage de la
//! page est vide ou illisible au démarrage (voir core/env.js, restoreIfNeeded/scheduleBackup).
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

fn backup_path(app: &AppHandle) -> Option<PathBuf> {
    let dir = crate::state::data_dir_override().or_else(|| app.path().app_data_dir().ok())?;
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir.join("garde-des-donnees.json"))
}

#[tauri::command]
pub fn save_backup(app: AppHandle, json: String) {
    if let Some(path) = backup_path(&app) {
        let _ = std::fs::write(&path, json);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
            if let Some(dir) = path.parent() { let _ = std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700)); }
        }
    }
}

#[tauri::command]
pub fn load_backup(app: AppHandle) -> Option<String> {
    backup_path(&app).and_then(|p| std::fs::read_to_string(p).ok())
}

/// Supprime la copie (« Tout supprimer » dans la déconnexion).
pub fn delete_backup(app: &AppHandle) {
    if let Some(path) = backup_path(app) {
        let _ = std::fs::remove_file(path);
    }
}
