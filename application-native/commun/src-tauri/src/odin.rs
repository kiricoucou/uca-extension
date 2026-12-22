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
const ODIN_HOME: &str = "https://odin.iut.uca.fr/etudiants/";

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
/// Si la page est redirigée vers le CAS (ent.uca.fr) : en synchro silencieuse (`interactive` faux, ce qui est le cas à
/// chaque ouverture de l'application), AUCUNE fenêtre ne s'ouvre, on signale seulement que la session a expiré (comme
/// l'extension en arrière-plan et l'application Android) ; sur demande explicite (`interactive` vrai), la fenêtre de
/// connexion s'ouvre pour que la personne s'identifie (identifiants + double authentification). Dès que la connexion
/// aboutit et revient sur odin.iut.uca.fr, la fenêtre se referme automatiquement et la navigation vers `url` est complétée.
async fn reach_odin_page(app: &AppHandle, url: &str, interactive: bool, gen: u64) -> Result<String, &'static str> {
    let win = worker::get_or_create(app, false).map_err(|_| "fenêtre indisponible")?;
    let landed = worker::navigate_and_wait(app, &win, url, Duration::from_secs(30))
        .await
        .ok_or("navigation sans réponse")?;
    let host = host_of(&landed);

    if host == "odin.iut.uca.fr" {
        return Ok(landed);
    }

    if host == "ent.uca.fr" {
        if !interactive {
            return Err("session expirée");
        }
        // Redirigé vers le CAS : affichage de la fenêtre et attente de la fin de connexion
        worker::wait_for_login(app, &win, Duration::from_secs(600), gen, |u| {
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

async fn read_text(app: &AppHandle, gen: u64, ready: impl Fn(&str) -> bool) -> Option<String> {
    read_text_tries(app, gen, 25, Duration::from_millis(800), ready).await
}

async fn read_text_tries(app: &AppHandle, gen: u64, tries: u32, delay: Duration, ready: impl Fn(&str) -> bool) -> Option<String> {
    let win = worker::get_or_create(app, false).ok()?;
    let js = worker::extract_and_report_js();
    let raw = worker::poll_until(app, &win, &js, tries, delay, gen, |raw| {
        serde_json::from_str::<String>(raw)
            .map(|t| is_maintenance(&t) || ready(&t))
            .unwrap_or(false)
    })
    .await?;
    serde_json::from_str::<String>(&raw).ok()
}

/// Verrou « un compte par session » (guard.rs) : lit sur Odin à qui appartient la connexion de CETTE session. Renvoie le message de
/// refus (rien ne doit alors être livré à la page), ou None ; le compte est retenu comme propriétaire de la session si tout va bien.
async fn account_refusal(app: &AppHandle, gen: u64, session: &str) -> Option<String> {
    let owners = crate::guard::owners(app);
    let id = if reach_odin_page(app, ODIN_HOME, false, gen).await.is_ok() {
        read_text_tries(app, gen, 10, Duration::from_millis(500), |t| crate::guard::identity(t).is_some())
            .await
            .and_then(|t| crate::guard::identity(&t))
    } else {
        None
    };
    let refusal = crate::guard::refusal(&owners, session, id.as_deref());
    if refusal.is_none() {
        if let Some(id) = &id {
            crate::guard::set_owner(app, session, id);
        }
    }
    refusal
}

/// `mode` : "resync" (synchro en arrière-plan) ou "login" (l'utilisateur a explicitement demandé à se connecter).
#[tauri::command]
pub async fn request_sync(app: AppHandle, state: tauri::State<'_, AppState>, mode: String, session: Option<String>) -> Result<(), String> {
    if let Some(s) = &session {
        crate::sessions::activate(&app, &state, s);
    }
    if mode == "login" {
        state.cancel_all();   // une demande explicite passe avant toute synchro de fond en cours
    }
    crate::state::dlog(&format!("request_sync({mode}) demandé"));
    let _guard = state.worker_busy.lock().await;
    let gen = state.gen();
    let session = state.active_session();
    crate::state::dlog(&format!("request_sync({mode}) verrou pris, gen={gen}, session={session}"));
    if session != crate::state::MAIN_SESSION && !crate::sessions::supported() {
        // Jamais de repli sur le compte principal pour un ami.
        worker::deliver(&app, json!({ "type": "UCA_SYNC_RESULT", "ok": false, "error": crate::sessions::UNSUPPORTED }));
        return Ok(());
    }

    if mode == "login" {
        // Demande explicite de connexion (autre personne, session expirée) : on ferme d'abord toute connexion
        // gardée par la fenêtre de travail, sinon le CAS reconnecterait en silence la personne d'avant
        // au lieu d'afficher le formulaire (même correction que dans l'extension, background.js).
        let cleared = crate::session::clear_worker_session(&app, true);
        crate::state::dlog(&format!("cookies effacés : {cleared:?}"));
        // Demande explicite de connexion : on ouvre directement la page CAS pour l'utilisateur
        let win = worker::get_or_create(&app, true).map_err(|e| e.to_string())?;
        let _ = win.navigate(url::Url::parse(CAS_URL).map_err(|e| e.to_string())?);
        crate::state::dlog("fenêtre de connexion affichée, navigation vers le CAS");
        let login_res = worker::wait_for_login(&app, &win, Duration::from_secs(600), gen, |u| {
            host_of(u) == "odin.iut.uca.fr"
        })
        .await;

        if let Err(e) = login_res {
            if worker::is_cancelled(&app, gen) {
                return Ok(());   // remplacée par une demande plus récente : elle s'occupe de tout
            }
            worker::deliver(&app, json!({ "type": "UCA_SESSION_STATE", "expired": true }));
            worker::deliver(&app, json!({ "type": "UCA_SYNC_RESULT", "ok": false, "error": format!("Connexion non aboutie ({e}).") }));
            return Ok(());
        }
    }

    let reached = reach_odin_page(&app, EDT_URL, mode == "login", gen).await;
    if worker::is_cancelled(&app, gen) {
        return Ok(());
    }
    match reached {
        Err("session expirée") => {
            worker::deliver(&app, json!({ "type": "UCA_SESSION_STATE", "expired": true }));
            worker::deliver(&app, json!({ "type": "UCA_SYNC_RESULT", "ok": false, "silent": true, "error": "Session ENT expirée : clique sur « Me reconnecter » pour la rouvrir." }));
        }
        Err(e) if e.contains("annulée") || e.contains("dépassé") || e.contains("non terminée") => {
            worker::deliver(&app, json!({ "type": "UCA_SESSION_STATE", "expired": true }));
            worker::deliver(&app, json!({ "type": "UCA_SYNC_RESULT", "ok": false, "error": format!("Connexion Odin interrompue ({e}).") }));
        }
        Err(e) => {
            worker::deliver(&app, json!({ "type": "UCA_SYNC_RESULT", "ok": false, "error": format!("Odin injoignable ({e}).") }));
        }
        Ok(_) => {
            // Le compte est vérifié AVANT toute lecture et toute livraison (emploi du temps, absences, notes), y compris
            // quand la page de l'emploi du temps est vide ou en maintenance.
            let refus = account_refusal(&app, gen, &session).await;
            if worker::is_cancelled(&app, gen) {
                return Ok(());
            }
            if let Some(refus) = refus {
                // Mauvais compte pour cette session : rien n'est livré.
                worker::deliver(&app, json!({ "type": "UCA_SYNC_RESULT", "ok": false, "error": refus }));
                return Ok(());
            }
            // account_refusal a quitté la page de l'emploi du temps : on y revient.
            let back = reach_odin_page(&app, EDT_URL, false, gen).await;
            if worker::is_cancelled(&app, gen) {
                return Ok(());
            }
            if let Err(e) = back {
                worker::deliver(&app, json!({ "type": "UCA_SYNC_RESULT", "ok": false, "error": format!("Odin injoignable ({e}).") }));
                return Ok(());
            }
            let text = read_text(&app, gen, looks_like_schedule).await.unwrap_or_default();
            if worker::is_cancelled(&app, gen) {
                return Ok(());
            }
            if is_maintenance(&text) {
                worker::deliver(&app, json!({ "type": "UCA_SYNC_RESULT", "ok": false, "error": "Site Odin en maintenance. Réessaie plus tard." }));
            } else if !looks_like_schedule(&text) {
                worker::deliver(&app, json!({ "type": "UCA_SYNC_RESULT", "ok": false, "error": "Odin temporairement indisponible ou aucun emploi du temps pour ton groupe." }));
            } else {
                worker::deliver(&app, json!({ "type": "UCA_SESSION_STATE", "expired": false }));
                worker::deliver(&app, json!({ "type": "UCA_SYNC_RESULT", "ok": true, "text": text, "silent": true }));
            }
            sync_absences_and_notes(&app, gen).await;
        }
    }
    Ok(())
}

async fn sync_absences_and_notes(app: &AppHandle, gen: u64) {
    if reach_odin_page(app, ABSENCES_URL, false, gen).await.is_ok() {
        if let Some(text) = read_text(app, gen, looks_like_absences).await {
            if !worker::is_cancelled(app, gen) && !is_maintenance(&text) {
                worker::deliver(app, json!({ "type": "UCA_ABSENCES_RESULT", "ok": true, "text": text, "sync": chrono::Local::now().to_rfc3339() }));
            }
        }
    }
    if worker::is_cancelled(app, gen) {
        return;
    }
    if reach_odin_page(app, NOTES_URL, false, gen).await.is_ok() {
        if let Some(text) = read_text(app, gen, looks_like_notes).await {
            if !worker::is_cancelled(app, gen) && !is_maintenance(&text) {
                worker::deliver(app, json!({ "type": "UCA_NOTES_RESULT", "ok": true, "text": text, "sync": chrono::Local::now().to_rfc3339() }));
            }
        }
    }
}
