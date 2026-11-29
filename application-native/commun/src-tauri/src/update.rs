//! Mise à jour automatique, même principe que l'extension et l'app Android (selfupdate.js /
//! LiveUpdate.kt) : à chaque démarrage, on compare à version.json publié sur le site. Inerte
//! tant que version.json ne porte pas encore les adresses de l'app de bureau (desktop_version /
//! desktop_windows_url / desktop_linux_url / desktop_macos_url) — rien n'est publié pour
//! l'instant (voir application-native/README.md).
use crate::CURRENT_VERSION;
use std::time::Duration;
use tauri::AppHandle;
use tauri_plugin_notification::NotificationExt;

const VERSION_URL: &str = "https://kiricoucou.github.io/uca-extension/version.json";

fn installer_field() -> &'static str {
    if cfg!(target_os = "windows") {
        "desktop_windows_url"
    } else if cfg!(target_os = "macos") {
        "desktop_macos_url"
    } else {
        "desktop_linux_url"
    }
}

pub fn check_in_background(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let _ = check_once(&app).await;
    });
}

async fn check_once(app: &AppHandle) -> Option<()> {
    let client = reqwest::Client::builder().timeout(Duration::from_secs(15)).build().ok()?;
    let body: serde_json::Value = client.get(VERSION_URL).send().await.ok()?.json().await.ok()?;
    let latest = body.get("desktop_version")?.as_str()?;
    if latest == CURRENT_VERSION {
        return None;
    }
    let _url = body.get(installer_field())?.as_str()?.to_string();
    // Pas d'installation silencieuse : on prévient seulement (même esprit que le bouton
    // « Mettre à jour » de l'extension/APK, qui laisse la main à la personne). Reste à faire :
    // un bouton dans l'app elle-même qui télécharge _url et relance l'installateur ; pour
    // l'instant, seule cette notification existe.
    let _ = app
        .notification()
        .builder()
        .title("Nouvelle version disponible")
        .body(format!("Version {latest} : ouvre le site pour la télécharger."))
        .show();
    Some(())
}
