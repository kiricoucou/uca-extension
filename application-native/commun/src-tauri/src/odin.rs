//! Emploi du temps, notes et absences Odin. Port direct de UcaSync.kt (app Android) / background.js
//! (extension) : seul le texte visible de la page est lu et envoyé à la fenêtre principale, qui
//! l'analyse avec le même code que l'extension et l'app Android (voir core/env.js).
use crate::state::AppState;
use crate::worker;
use serde_json::json;
use std::time::Duration;
use tauri::AppHandle;

const EDT_URL: &str = "https://odin.iut.uca.fr/etudiants/?p=edt";
const CAS_URL: &str = "https://ent.uca.fr/cas/login?service=https%3A%2F%2Fodin.iut.uca.fr%2Fportail%2F";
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

/// Navigue vers `url`. Si la session est encore valide, la page Odin est directement atteinte.
/// Si la page est redirigée vers le CAS (ent.uca.fr), la fenêtre de connexion s'ouvre pour que
/// l'utilisateur s'identifie (identifiants + 2FA Trustbuilder). Dès que la connexion aboutit et
/// revient sur odin.iut.uca.fr, la fenêtre se referme automatiquement et la navigation vers `url`
/// est complétée.
async fn reach_odin_page(app: &AppHandle, url: &str) -> Result<String, &'static str> {
    let win = worker::get_or_create(app, false).map_err(|_| "fenêtre indisponible")?;
    let landed = worker::navigate_and_wait(app, &win, url, Duration::from_secs(30))
        .await
        .ok_or("navigation sans réponse")?;
    let host = host_of(&landed);

    if host == "odin.iut.uca.fr" {
        return Ok(landed);
    }

    if host == "ent.uca.fr" {
        // Redirigé vers le CAS : affichage de la fenêtre et attente de la fin de connexion
        worker::wait_for_login(app, &win, Duration::from_secs(600), |u| {
            host_of(u) == "odin.iut.uca.fr"
        })
        .await?;

        // L'utilisateur est maintenant connecté sur Odin. On navigue vers la page cible demandée.
        let final_url = worker::navigate_and_wait(app, &win, url, Duration::from_secs(30))
            .await
            .ok_or("navigation finale sans réponse")?;
        return Ok(final_url);
    }

    Err("domaine inattendu")
}

async fn read_text(app: &AppHandle, ready: impl Fn(&str) -> bool) -> Option<String> {
    let win = worker::get_or_create(app, false).ok()?;
    let js = worker::extract_and_report_js();
    let raw = worker::poll_until(app, &win, &js, 35, Duration::from_millis(800), |raw| {
        serde_json::from_str::<String>(raw)
            .map(|t| is_maintenance(&t) || ready(&t))
            .unwrap_or(false)
    })
    .await?;
    serde_json::from_str::<String>(&raw).ok()
}

/// `mode` : "resync" (synchro en arrière-plan) ou "login" (l'utilisateur a explicitement demandé à se connecter).
#[tauri::command]
pub async fn request_sync(app: AppHandle, state: tauri::State<'_, AppState>, mode: String) -> Result<(), String> {
    let _guard = state.worker_busy.lock().await;

    if mode == "login" {
        // Demande explicite de connexion : on ouvre directement la page CAS pour l'utilisateur
        let win = worker::get_or_create(&app, true).map_err(|e| e.to_string())?;
        let _ = win.navigate(url::Url::parse(CAS_URL).map_err(|e| e.to_string())?);
        let login_res = worker::wait_for_login(&app, &win, Duration::from_secs(600), |u| {
            host_of(u) == "odin.iut.uca.fr"
        })
        .await;

        if let Err(e) = login_res {
            worker::deliver(&app, json!({ "type": "UCA_SESSION_STATE", "expired": true }));
            worker::deliver(&app, json!({ "type": "UCA_SYNC_RESULT", "ok": false, "error": format!("Connexion non aboutie ({e}).") }));
            return Ok(());
        }
    }

    match reach_odin_page(&app, EDT_URL).await {
        Err(e) if e.contains("annulée") || e.contains("dépassé") || e.contains("non terminée") => {
            worker::deliver(&app, json!({ "type": "UCA_SESSION_STATE", "expired": true }));
            worker::deliver(&app, json!({ "type": "UCA_SYNC_RESULT", "ok": false, "error": format!("Connexion Odin interrompue ({e}).") }));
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
