//! Emploi du temps, notes et absences Odin. Port direct de UcaSync.kt (app Android) / background.js
//! (extension) : seul le texte visible de la page est lu et envoyé à la fenêtre principale, qui
//! l'analyse avec le même code que l'extension et l'app Android (voir core/env.js).
use crate::state::AppState;
use crate::worker;
use serde_json::json;
use std::time::Duration;
use tauri::{AppHandle, Manager};

const EDT_URL: &str = "https://odin.iut.uca.fr/etudiants/?p=edt";
const NOTES_URL: &str = "https://odin.iut.uca.fr/etudiants/?p=notes";
const ABSENCES_URL: &str = "https://odin.iut.uca.fr/etudiants/?p=absences";

fn is_maintenance(text: &str) -> bool {
    let t = text.to_lowercase();
    t.contains("maintenance") || t.contains("indisponible") || t.contains("travaux")
}
fn looks_like_schedule(text: &str) -> bool {
    let t = text.to_lowercase();
    ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
        .iter()
        .any(|d| t.contains(d))
}
fn looks_like_notes(text: &str) -> bool {
    text.contains("Coeff") && text.contains("Maxi")
}
fn looks_like_absences(text: &str) -> bool {
    let t = text.to_lowercase();
    t.contains("nombre d") && t.contains("absence")
}

fn host_of(url: &str) -> String {
    url::Url::parse(url)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.to_string()))
        .unwrap_or_default()
}

/// Navigue vers `url`, en repassant par les pages intermédiaires du CAS (grâce accordée comme
/// côté Android : une session encore valable redirige toute seule) ; si une vraie page de
/// connexion apparaît, la fenêtre est montrée et on attend (longtemps : l'utilisateur se connecte
/// à son rythme, 2FA compris) la navigation suivante. Renvoie (texte_de_la_page, session_expirée).
async fn reach_odin_page(app: &AppHandle, url: &str) -> Result<String, &'static str> {
    let win = worker::get_or_create(app, false).map_err(|_| "fenêtre indisponible")?;
    let mut target = url.to_string();
    for _ in 0..6 {
        let landed = worker::navigate_and_wait(app, &win, &target, Duration::from_secs(30))
            .await
            .ok_or("navigation sans réponse")?;
        let host = host_of(&landed);
        if host == "odin.iut.uca.fr" {
            return Ok(landed);
        }
        if host == "ent.uca.fr" {
            let is_login = worker::eval_and_wait(
                app,
                &win,
                &format!(
                    "(function(){{ window.__TAURI__.core.invoke('scrape_result', {{ value: JSON.stringify({}) }}); }})();",
                    worker::IS_LOGIN_FORM_JS
                ),
                Duration::from_secs(10),
            )
            .await
            .and_then(|r| serde_json::from_str::<bool>(&r).ok())
            .unwrap_or(false);
            if is_login {
                // Vraie page de connexion : on montre la fenêtre et on attend que l'utilisateur
                // ait fini (2FA compris) — jusqu'à 10 minutes, comme une personne qui s'y attarde.
                let _ = win.show();
                let (tx, rx) = tokio::sync::oneshot::channel();
                if let Some(state) = app.try_state::<AppState>() {
                    state.set_page_finished_waiter(tx);
                }
                let landed2 = tokio::time::timeout(Duration::from_secs(600), rx)
                    .await
                    .ok()
                    .and_then(|r| r.ok());
                let _ = win.hide();
                match landed2 {
                    Some(u) => {
                        target = u;
                        continue;
                    }
                    None => return Err("connexion non terminée"),
                }
            }
            // Page intermédiaire du CAS (pas le formulaire) : une redirection automatique suit.
            target = landed;
            continue;
        }
        // Autre domaine inattendu : on retente l'adresse d'origine une fois.
        target = url.to_string();
    }
    Err("trop de redirections")
}

async fn read_text(app: &AppHandle, ready: impl Fn(&str) -> bool) -> Option<String> {
    let win = worker::get_or_create(app, false).ok()?;
    let js = worker::extract_and_report_js();
    let raw = worker::poll_until(app, &win, &js, 20, Duration::from_millis(700), |raw| {
        serde_json::from_str::<String>(raw)
            .map(|t| is_maintenance(&t) || ready(&t))
            .unwrap_or(false)
    })
    .await?;
    serde_json::from_str::<String>(&raw).ok()
}

/// `mode` : "resync" (synchro silencieuse habituelle) ou "login" (l'utilisateur a demandé à se
/// connecter) — traités ici de la même façon : la fenêtre ne se montre que si une vraie
/// connexion est nécessaire.
#[tauri::command]
pub async fn request_sync(app: AppHandle, state: tauri::State<'_, AppState>, mode: String) -> Result<(), String> {
    let _guard = state.worker_busy.lock().await;
    let _ = mode;
    match reach_odin_page(&app, EDT_URL).await {
        Err(e) if e == "connexion non terminée" => {
            worker::deliver(&app, json!({ "type": "UCA_SESSION_STATE", "expired": true }));
        }
        Err(e) => {
            worker::deliver(&app, json!({ "type": "UCA_SYNC_RESULT", "ok": false, "error": format!("Odin injoignable ({e}).") }));
        }
        Ok(_) => {
            let text = read_text(&app, looks_like_schedule).await.unwrap_or_default();
            if is_maintenance(&text) {
                worker::deliver(&app, json!({ "type": "UCA_SYNC_RESULT", "ok": false, "error": "Site Odin en maintenance. Réessaie plus tard." }));
            } else if !looks_like_schedule(&text) {
                worker::deliver(&app, json!({ "type": "UCA_SYNC_RESULT", "ok": false, "error": "Odin temporairement indisponible ou aucun emploi du temps pour ton groupe." }));
            } else {
                worker::deliver(&app, json!({ "type": "UCA_SESSION_STATE", "expired": false }));
                worker::deliver(&app, json!({ "type": "UCA_SYNC_RESULT", "ok": true, "text": text, "silent": true }));
            }
            sync_absences_and_notes(&app).await;
        }
    }
    Ok(())
}

async fn sync_absences_and_notes(app: &AppHandle) {
    if reach_odin_page(app, ABSENCES_URL).await.is_ok() {
        if let Some(text) = read_text(app, looks_like_absences).await {
            if !is_maintenance(&text) {
                worker::deliver(app, json!({ "type": "UCA_ABSENCES_RESULT", "ok": true, "text": text, "sync": chrono::Local::now().to_rfc3339() }));
            }
        }
    }
    if reach_odin_page(app, NOTES_URL).await.is_ok() {
        if let Some(text) = read_text(app, looks_like_notes).await {
            if !is_maintenance(&text) {
                worker::deliver(app, json!({ "type": "UCA_NOTES_RESULT", "ok": true, "text": text, "sync": chrono::Local::now().to_rfc3339() }));
            }
        }
    }
}
