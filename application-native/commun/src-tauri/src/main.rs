// Point d'entrée. Fenêtre principale = app/shell.html, la même page que l'app téléphone (PWA) et
// le site : mêmes onglets (Accueil, Études, Agenda, Lieux, Compte), mêmes designs. Le pont natif
// (window.AndroidUCA, voir bridge.js) utilise exactement le contrat déjà prévu par core/env.js
// pour l'app Android : rien à changer côté web pour que tout marche. Voir application-native/README.md.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod backup;
mod moodle;
mod notify;
mod odin;
mod guard;
mod session;
mod sessions;
mod state;
mod update;
mod worker;

use state::AppState;
use tauri::Manager;

pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");

const BRIDGE_JS: &str = include_str!("bridge.js");

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        // Une seule fenêtre à la fois : relancer l'application ramène la fenêtre existante au premier
        // plan (deux instances se disputeraient la garde des données et la fenêtre de connexion).
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .manage(AppState::default())
        // Fermer la fenêtre principale quitte l'application : sinon les fenêtres de lecture cachées (une par session) la gardaient en
        // vie, invisible, avec ses processus de navigateur et ses fichiers verrouillés.
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let tauri::WindowEvent::CloseRequested { .. } = event {
                    window.app_handle().exit(0);
                }
            }
        })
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
            session::request_logout,
            session::app_info,
            session::open_external,
            sessions::set_active_session,
            sessions::sync_session_ids,
            sessions::forget_session,
            sessions::promote_session,
            update::check_update,
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            // Avant toute fenêtre : les stockages des sessions disparues (suppression qui n'avait pas pu se faire) sont supprimés.
            sessions::startup_purge(&handle);
            let backup_json = backup::load_backup(handle.clone());
            // Gardée telle quelle, en texte : core/env.js attend une chaîne JSON (comme UcaBridge.loadBackup sur Android)
            // et la lit lui-même ; un objet déjà décodé y serait refusé et la garde ne serait jamais restaurée.
            let backup_literal = match backup_json {
                Some(s) => serde_json::to_string(&s).unwrap(),
                None => "null".to_string(),
            };
            // Injecté dans tous les cadres (l'agenda s'affiche dans un cadre de app/shell.html), mais seulement dans les pages
            // de l'application elle-même : un cadre d'une autre origine ne reçoit ni le pont ni la garde des données.
            // Origine des pages de l'app : http(s)://tauri.localhost (Windows), tauri://localhost (Linux, macOS).
            let init_script = format!(
                "if (/^(https?:\\/\\/tauri\\.localhost|tauri:\\/\\/localhost)$/.test(window.location.origin)) {{\nwindow.__ucaBackupCache = {backup_literal};\nwindow.__ucaSessionsSupported = {};\n{BRIDGE_JS}\n}}",
                sessions::supported()
            );

            // Fenêtre créée ici (et pas déclarée dans tauri.conf.json) : c'est le seul moyen d'y
            // ajouter le script d'initialisation (le pont window.AndroidUCA) avant que la page
            // ne s'exécute, pour les deux cadres (la page principale ET l'iframe de l'agenda).
            // initialization_script seul ne vise que la page principale sous Linux et macOS : d'où « for_all_frames ».
            let handle_for_links = handle.clone();
            let handle_for_nav = handle.clone();
            let handle_for_dl = handle.clone();
            let mut builder = tauri::WebviewWindowBuilder::new(&handle, "main", tauri::WebviewUrl::App("app/shell.html".into()))
                .title("Emploi du temps UCA")
                .inner_size(1280.0, 860.0)
                .min_inner_size(760.0, 560.0)
                .visible(true)
                .initialization_script_for_all_frames(init_script.as_str())
                .on_new_window(move |url, _| {
                    // Lien externe (target="_blank", window.open) : navigateur par défaut, jamais une nouvelle fenêtre.
                    // Compte d'un ami : un lien de l'université s'ouvre dans l'application avec SA connexion.
                    if worker::open_in_active_session(&handle_for_links, url.as_str()) {
                        return tauri::webview::NewWindowResponse::Deny;
                    }
                    if session::is_allowed_external(url.as_str()) {
                        let _ = tauri_plugin_opener::OpenerExt::opener(&handle_for_links).open_url(url.to_string(), None::<&str>);
                    }
                    tauri::webview::NewWindowResponse::Deny
                })
                .on_navigation(move |url| {
                    // La fenêtre principale ne quitte jamais les pages de l'application : un lien vers un site
                    // externe s'ouvre dans le navigateur par défaut, et la page reste là où elle est.
                    let local = matches!(url.scheme(), "tauri" | "about" | "blob" | "data")
                        || url.host_str().map(|h| h == "tauri.localhost" || (cfg!(debug_assertions) && (h == "localhost" || h == "127.0.0.1"))).unwrap_or(false);
                    if local {
                        return true;
                    }
                    if worker::open_in_active_session(&handle_for_nav, url.as_str()) {
                        return false;
                    }
                    if session::is_allowed_external(url.as_str()) {
                        let _ = tauri_plugin_opener::OpenerExt::opener(&handle_for_nav).open_url(url.to_string(), None::<&str>);
                    }
                    false
                })
                .on_download(move |_webview, event| {
                    // Exports (.ics, .ucasync, sauvegardes) : enregistrés dans Téléchargements (sans jamais écraser un
                    // fichier existant) ; la personne est prévenue à la fin.
                    match event {
                        tauri::webview::DownloadEvent::Requested { destination, .. } => {
                            if let Ok(dir) = handle_for_dl.path().download_dir() {
                                let name = destination.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "telechargement".to_string());
                                *destination = session::unique_path(&dir, &name);
                            }
                        }
                        tauri::webview::DownloadEvent::Finished { path, success, .. } => {
                            if success {
                                let name = path.as_ref().and_then(|p| p.file_name()).map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
                                let _ = tauri_plugin_notification::NotificationExt::notification(&handle_for_dl)
                                    .builder()
                                    .title("Fichier enregistré")
                                    .body(format!("{name} est dans ton dossier Téléchargements."))
                                    .show();
                            }
                        }
                        _ => {}
                    }
                    true
                });
            if let Some(dir) = state::data_dir_override() {
                builder = builder.data_directory(dir.join("webview"));
            }
            builder.build()?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("erreur au lancement de l'application");
}
