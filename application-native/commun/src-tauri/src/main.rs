// Point d'entrée. Fenêtre principale = app/shell.html, la même page que l'app téléphone (PWA) et
// le site : mêmes onglets (Accueil, Études, Agenda, Lieux, Compte), mêmes designs. Le pont natif
// (window.AndroidUCA, voir bridge.js) utilise exactement le contrat déjà prévu par core/env.js
// pour l'app Android : rien à changer côté web pour que tout marche. Voir application-native/README.md.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod backup;
mod moodle;
mod notify;
mod odin;
mod state;
mod update;
mod worker;

use state::AppState;

pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");

const BRIDGE_JS: &str = include_str!("bridge.js");

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            worker::scrape_result,
            backup::save_backup,
            backup::load_backup,
            odin::request_sync,
            moodle::request_moodle,
            moodle::request_moodle_login,
            moodle::set_moodle_checkpoint,
            notify::notify_changes,
            notify::notify_moodle,
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            let backup_json = backup::load_backup(handle.clone());
            let backup_literal = match backup_json {
                Some(s) => format!("JSON.parse({})", serde_json::to_string(&s).unwrap()),
                None => "null".to_string(),
            };
            let init_script = format!("window.__ucaBackupCache = {backup_literal};\n{BRIDGE_JS}");

            // Fenêtre créée ici (et pas déclarée dans tauri.conf.json) : c'est le seul moyen d'y
            // ajouter le script d'initialisation (le pont window.AndroidUCA) avant que la page
            // ne s'exécute, pour les deux cadres (la page principale ET l'iframe de l'agenda —
            // WebView2 injecte un initialization_script dans toutes les frames, par défaut).
            let handle_for_links = handle.clone();
            tauri::WebviewWindowBuilder::new(&handle, "main", tauri::WebviewUrl::App("app/shell.html".into()))
                .title("Emploi du temps UCA")
                .inner_size(1280.0, 860.0)
                .min_inner_size(760.0, 560.0)
                .visible(true)
                .initialization_script(init_script.as_str())
                .on_new_window(move |url, _| {
                    // Ouvre les liens externes (ex: vers le site web ou la doc) dans le navigateur par défaut
                    let _ = tauri_plugin_opener::OpenerExt::opener(&handle_for_links)
                        .open_url(url.to_string(), None::<&str>);
                    tauri::webview::NewWindowResponse::Deny
                })
                .build()?;

            update::check_in_background(handle);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("erreur au lancement de l'application");
}
