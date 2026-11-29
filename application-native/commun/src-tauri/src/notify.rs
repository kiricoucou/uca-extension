//! Notifications système (changement d'emploi du temps, absence, nouvelle note Moodle) — mêmes
//! occasions que l'app Android (notifyChanges/notifyMoodle de core/env.js), via une vraie
//! notification de l'OS plutôt qu'une bannière dans la page.
use tauri::AppHandle;
use tauri_plugin_notification::NotificationExt;

#[tauri::command]
pub fn notify_changes(app: AppHandle, json: String) {
    let items: Vec<serde_json::Value> = serde_json::from_str(&json).unwrap_or_default();
    for it in items {
        let title = it.get("title").and_then(|v| v.as_str()).unwrap_or("Emploi du temps UCA");
        let text = it.get("text").and_then(|v| v.as_str()).unwrap_or("");
        let _ = app.notification().builder().title(title).body(text).show();
    }
}

#[tauri::command]
pub fn notify_moodle(app: AppHandle, count: i64) {
    if count <= 0 {
        return;
    }
    let title = if count > 1 { format!("{count} notes Moodle à valider") } else { "Nouvelle note Moodle à valider".to_string() };
    let _ = app
        .notification()
        .builder()
        .title(title)
        .body("Ouvre la fenêtre Notes de l'agenda pour la valider ou la refuser.")
        .show();
}
