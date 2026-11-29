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

async fn search(app: &AppHandle, manual: bool) -> serde_json::Value {
    let checkpoint = app
        .state::<AppState>()
        .moodle_checkpoint
        .lock()
        .unwrap()
        .clone();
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
        if landed_host != host {
            // Renvoyé vers le CAS (ou une autre page) : sans connexion manuelle, on laisse tomber
            // cette base (elle redirigerait toute seule si la session était valable).
            if !manual {
                continue;
            }
            // Recherche manuelle : grâce de quelques secondes pour une redirection automatique.
            tokio::time::sleep(Duration::from_secs(4)).await;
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
        let read_job_js = "(function(){ window.__TAURI__.core.invoke('scrape_result', { value: JSON.stringify(window.__ucaMoodleJob || null) }); })();";
        let mut last_beat = String::new();
        let deadline = tokio::time::Instant::now() + Duration::from_secs(10 * 60);
        loop {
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
    json!({ "issue": "error", "detail": "Moodle injoignable" })
}

#[tauri::command]
pub async fn request_moodle(app: AppHandle, state: tauri::State<'_, AppState>, manual: bool) -> Result<(), String> {
    let _guard = state.worker_busy.lock().await;
    let result = search(&app, manual).await;
    let mut payload = serde_json::Map::new();
    payload.insert("type".into(), json!("UCA_MOODLE_RESULT"));
    if let serde_json::Value::Object(r) = result {
        for (k, v) in r {
            payload.insert(k, v);
        }
    }
    worker::deliver(&app, serde_json::Value::Object(payload));
    Ok(())
}

/// Montre la fenêtre sur la page de connexion Moodle ; une fois la session obtenue (navigation
/// vers un domaine moodleAAAA.uca.fr), la fenêtre principale est prévenue et relance elle-même
/// la recherche (voir core/env.js, UCA_MOODLE_LOGIN_DONE).
#[tauri::command]
pub async fn request_moodle_login(app: AppHandle, state: tauri::State<'_, AppState>) -> Result<(), String> {
    let _guard = state.worker_busy.lock().await;
    let win = worker::get_or_create(&app, true).map_err(|e| e.to_string())?;
    let _ = win.show();
    let url = format!("{}/login/index.php", bases()[0]);
    let mut target = url;
    for _ in 0..8 {
        let landed = match worker::navigate_and_wait(&app, &win, &target, Duration::from_secs(600)).await {
            Some(l) => l,
            None => break,
        };
        let host = host_of(&landed);
        if host.starts_with("moodle") && host.ends_with(".uca.fr") {
            let _ = win.hide();
            worker::deliver(&app, json!({ "type": "UCA_MOODLE_LOGIN_DONE" }));
            return Ok(());
        }
        target = landed;
    }
    let _ = win.hide();
    Ok(())
}

#[tauri::command]
pub fn set_moodle_checkpoint(state: tauri::State<AppState>, json: String) {
    *state.moodle_checkpoint.lock().unwrap() = json;
}
