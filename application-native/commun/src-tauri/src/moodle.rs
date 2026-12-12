//! Notes Moodle. Port direct de UcaMoodle.kt (app Android) : la fenêtre de travail charge la
//! vraie page Moodle (avec SA session, jamais partagée ni lue ailleurs), puis core/moodle.js,
//! core/moodle-scan.js et core/moodle-app.js (les mêmes fichiers que l'extension et l'app
//! Android) y sont injectés tels quels — c'est ENTIÈREMENT ce code JS, déjà éprouvé, qui pilote
//! la lecture cours par cours ; Rust se contente de l'y déposer et de lire sa progression.
use crate::state::AppState;
use crate::worker;
use chrono::Datelike;
use serde_json::json;
use std::time::Duration;
use tauri::{AppHandle, Manager};

// Mêmes fichiers que l'extension et l'app Android : lus au moment de la compilation dans dist/
// (voir package_frontend.py — à lancer avant `cargo build`, sinon ces fichiers n'existent pas).
const MOODLE_JS: &str = include_str!("../../dist/core/moodle.js");
const MOODLE_SCAN_JS: &str = include_str!("../../dist/core/moodle-scan.js");
const MOODLE_APP_JS: &str = include_str!("../../dist/core/moodle-app.js");

/// L'adresse change chaque année (rentrée en septembre) : année en cours, puis la suivante, puis
/// la précédente — même logique que UcaMoodle.bases() côté Android.
fn bases() -> Vec<String> {
    let now = chrono::Local::now();
    let start = if now.month() >= 8 { now.year() } else { now.year() - 1 };
    [start, start + 1, start - 1]
        .iter()
        .map(|y| format!("https://moodle{y}.uca.fr"))
        .collect()
}

fn host_of(url: &str) -> String {
    url::Url::parse(url).ok().and_then(|u| u.host_str().map(|h| h.to_string())).unwrap_or_default()
}

async fn search(app: &AppHandle, _manual: bool, gen: u64) -> serde_json::Value {
    let checkpoint = app
        .state::<AppState>()
        .moodle_checkpoint
        .lock()
        .unwrap()
        .clone();
    let mut had_session_issue = false;

    for base in bases() {
        let host = host_of(&base);
        let win = match worker::get_or_create(app, false) {
            Ok(w) => w,
            Err(_) => return json!({ "issue": "error", "detail": "fenêtre indisponible" }),
        };
        let url = format!("{base}/grade/report/overview/index.php");
        let landed = match worker::navigate_and_wait(app, &win, &url, Duration::from_secs(30)).await {
            Some(l) => l,
            None => continue, // base injoignable : on essaie l'année suivante
        };
        let landed_host = host_of(&landed);
        let on_moodle = landed_host == host && !landed.contains("/login/") && !landed.contains("/cas/");

        if !on_moodle {
            had_session_issue = true;
            // Renvoyé vers le CAS (ou formulaire de connexion) :
            // Sans session Moodle valide, on passe à l'année suivante
            continue;
        }

        // Domaine introuvable (ex. moodle2027 avant son ouverture) : le chargement « réussit » sur la page d'erreur du
        // moteur, à la même adresse. On vérifie que la page est vraiment Moodle avant d'y déposer le code de lecture,
        // sinon la recherche attendrait jusqu'à 10 minutes à 0 %. Une page d'erreur ne répond pas (pas de pont).
        let probe_js = r#"
(function(){
  try {
    var fn = (window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke)
      || (window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke);
    var moodle = (typeof M !== 'undefined' && M && M.cfg && M.cfg.wwwroot) || (document.body && /^page-/.test(document.body.id || ''));
    if (fn) { fn('scrape_result', { value: moodle ? 'moodle' : 'autre' }).catch(function(){}); }
  } catch(e) {}
})();
"#;
        let probe = worker::eval_and_wait(app, &win, probe_js, Duration::from_secs(8)).await;
        if probe.as_deref() != Some("moodle") {
            crate::state::dlog(&format!("moodle : {host} n'est pas une page Moodle ({probe:?}), année suivante"));
            continue;
        }

        // Page Moodle atteinte : on y dépose le code de lecture (checkpoint compris), puis on
        // attend qu'il ait terminé (window.__ucaMoodleJob.result), en suivant sa progression.
        let resume = if checkpoint.is_empty() { "null".to_string() } else { checkpoint.clone() };
        let inject = format!(
            "window.__ucaMoodleCheckpoint = {resume};\n{MOODLE_JS}\n{MOODLE_SCAN_JS}\n{MOODLE_APP_JS}"
        );
        if win.eval(&inject).is_err() {
            return json!({ "issue": "error", "detail": "injection impossible" });
        }
        let read_job_js = r#"
(function(){
  try {
    var fn = (window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke)
      || (window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke);
    if (fn) {
      fn('scrape_result', { value: JSON.stringify(window.__ucaMoodleJob || null) }).catch(function(){});
    }
  } catch(e) {}
})();
"#;
        let mut last_beat = String::new();
        let deadline = tokio::time::Instant::now() + Duration::from_secs(10 * 60);
        loop {
            if worker::is_cancelled(app, gen) {
                return json!({ "issue": "cancelled" });
            }
            if tokio::time::Instant::now() > deadline {
                return json!({ "issue": "error", "detail": "recherche trop longue" });
            }
            let raw = worker::eval_and_wait(app, &win, read_job_js, Duration::from_secs(10)).await;
            let job: Option<serde_json::Value> = raw.as_deref().and_then(|r| serde_json::from_str(r).ok());
            if let Some(job) = job {
                if let Some(result) = job.get("result") {
                    return result.clone();
                }
                if let Some(cp) = job.get("checkpoint") {
                    *app.state::<AppState>().moodle_checkpoint.lock().unwrap() = cp.to_string();
                }
                let beat = format!("{}/{}/{}", job.get("done").and_then(|v| v.as_i64()).unwrap_or(0), job.get("total").and_then(|v| v.as_i64()).unwrap_or(0), job.get("label").and_then(|v| v.as_str()).unwrap_or(""));
                if beat != last_beat {
                    last_beat = beat;
                    worker::deliver(app, json!({ "type": "UCA_MOODLE_PROGRESS", "phase": "cours",
                        "done": job.get("done"), "total": job.get("total"), "label": job.get("label") }));
                }
            }
            tokio::time::sleep(Duration::from_millis(600)).await;
        }
    }

    if had_session_issue {
        json!({ "issue": "session" })
    } else {
        json!({ "issue": "error", "detail": "Moodle injoignable" })
    }
}

#[tauri::command]
pub async fn request_moodle(app: AppHandle, state: tauri::State<'_, AppState>, manual: bool, session: Option<String>) -> Result<(), String> {
    if let Some(s) = &session {
        crate::sessions::activate(&app, &state, s);
    }
    let _guard = state.worker_busy.lock().await;
    let gen = state.gen();
    let result = search(&app, manual, gen).await;
    if result.get("issue").and_then(|v| v.as_str()) == Some("cancelled") {
        return Ok(());   // interrompue par une demande plus récente (connexion, déconnexion) : rien à annoncer
    }
    let mut payload = serde_json::Map::new();
    if let serde_json::Value::Object(r) = result {
        for (k, v) in r {
            payload.insert(k, v);
        }
    }
    payload.insert("type".into(), json!("UCA_MOODLE_RESULT"));   // après la fusion : la page lue ne choisit jamais le type du message
    worker::deliver(&app, serde_json::Value::Object(payload));
    Ok(())
}

/// Montre la fenêtre sur la page de connexion Moodle ; une fois la session obtenue (navigation
/// vers un domaine moodleAAAA.uca.fr hors login/cas), la fenêtre principale est prévenue et relance elle-même
/// la recherche (voir core/env.js, UCA_MOODLE_LOGIN_DONE).
#[tauri::command]
pub async fn request_moodle_login(app: AppHandle, state: tauri::State<'_, AppState>, session: Option<String>) -> Result<(), String> {
    if let Some(s) = &session {
        crate::sessions::activate(&app, &state, s);
    }
    state.cancel_all();
    let _guard = state.worker_busy.lock().await;
    let gen = state.gen();
    let win = worker::get_or_create(&app, true).map_err(|e| e.to_string())?;
    let url = format!("{}/login/index.php", bases()[0]);
    let _ = win.navigate(url::Url::parse(&url).map_err(|e| e.to_string())?);

    let success = worker::wait_for_login(&app, &win, Duration::from_secs(600), gen, |u| {
        let host = host_of(u);
        host.starts_with("moodle") && host.ends_with(".uca.fr") && !u.contains("/login/") && !u.contains("/cas/")
    })
    .await;

    match success {
        Ok(_) => {
            worker::deliver(&app, json!({ "type": "UCA_MOODLE_LOGIN_DONE" }));
            Ok(())
        }
        Err(e) => {
            if worker::is_cancelled(&app, gen) {
                return Ok(());
            }
            worker::deliver(&app, json!({ "type": "UCA_MOODLE_RESULT", "issue": "session", "detail": e }));
            Ok(())
        }
    }
}

#[tauri::command]
pub fn set_moodle_checkpoint(state: tauri::State<AppState>, json: String) {
    // Recopié tel quel dans un script exécuté sur Moodle : seulement du JSON valide, réécrit par serde (jamais du code).
    let clean = if json.len() <= 2_000_000 { serde_json::from_str::<serde_json::Value>(&json).ok().map(|v| v.to_string()) } else { None };
    *state.moodle_checkpoint.lock().unwrap() = clean.unwrap_or_default();
}
