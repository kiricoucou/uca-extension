//! Fenêtre de travail : un navigateur (caché pour une synchro silencieuse, visible pour une
//! connexion) qui charge les vraies pages ent.uca.fr / odin.iut.uca.fr / moodleAAAA.uca.fr.
//! Jamais de mot de passe lu ni stocké ici : la saisie et la double authentification restent
//! entièrement à l'utilisateur, dans cette fenêtre (même principe que l'app Android, voir
//! UcaSync.kt / UcaMoodle.kt, et l'extension, voir background.js).

use crate::state::AppState;
use std::time::Duration;
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tokio::sync::oneshot;

pub const WINDOW_LABEL: &str = "worker";

/// Lit l'innerText de la page ET de ses iframes (recherche de texte dans Odin) : même lecture
/// que EXTRACT_JS côté Android (UcaSync.kt) et que le pont de l'extension (background.js).
pub const EXTRACT_TEXT_JS: &str = r#"
(function () {
  function getDocText(doc) {
    if (!doc) return "";
    var res = doc.body ? doc.body.innerText : "";
    var frames = doc.querySelectorAll("iframe, frame");
    for (var i = 0; i < frames.length; i++) {
      try {
        var fdoc = frames[i].contentDocument || (frames[i].contentWindow && frames[i].contentWindow.document);
        if (fdoc) res += "\n" + getDocText(fdoc);
      } catch (e) {}
    }
    return res;
  }
  return getDocText(document);
})()
"#;

/// Vrai si une demande explicite (connexion, déconnexion) a été faite depuis que la tâche de génération `gen` a démarré.
pub fn is_cancelled(app: &AppHandle, gen: u64) -> bool {
    app.try_state::<AppState>().map(|s| s.gen() != gen).unwrap_or(false)
}

pub fn get_or_create(app: &AppHandle, visible: bool) -> tauri::Result<WebviewWindow> {
    if let Some(w) = app.get_webview_window(WINDOW_LABEL) {
        if visible {
            let _ = w.show();
            let _ = w.set_focus();
        } else {
            let _ = w.hide();
        }
        return Ok(w);
    }
    let app_for_load = app.clone();
    let mut builder = WebviewWindowBuilder::new(
        app,
        WINDOW_LABEL,
        WebviewUrl::External(url::Url::parse("about:blank").unwrap()),
    )
    .title("Connexion UCA")
    .visible(visible)
    .inner_size(460.0, 780.0)
    .on_navigation({
        let app_for_nav = app.clone();
        move |url| {
        // La fenêtre de connexion n'a pas de barre d'adresse : elle n'affiche que l'université (et la fédération d'identité
        // RENATER), en https. Un autre site s'ouvre dans le navigateur, où son adresse est visible.
        if url.scheme() == "about" { return true; }
        let host = url.host_str().unwrap_or("").to_ascii_lowercase();
        let trusted = url.scheme() == "https" && ["uca.fr", "renater.fr"].iter().any(|d| host == *d || host.ends_with(&format!(".{d}")));
        if !trusted && crate::session::is_allowed_external(url.as_str()) {
            let _ = tauri_plugin_opener::OpenerExt::opener(&app_for_nav).open_url(url.to_string(), None::<&str>);
        }
        trusted
    }})
    .on_page_load(move |_window, payload| {
        if matches!(payload.event(), PageLoadEvent::Finished) {
            let url_str = payload.url().to_string();
            if let Some(state) = app_for_load.try_state::<AppState>() {
                if let Some(tx) = state.take_page_finished() {
                    let _ = tx.send(url_str.clone());
                }
                let _ = state.nav_broadcast.send(url_str);
            }
        }
    });
    if let Some(dir) = crate::state::data_dir_override() {
        builder = builder.data_directory(dir.join("webview"));
    }
    let win = builder.build()?;

    let win_for_close = win.clone();
    let app_for_close = app.clone();
    win.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            let _ = win_for_close.hide();
            if let Some(state) = app_for_close.try_state::<AppState>() {
                let _ = state.nav_broadcast.send("__CLOSED__".to_string());
            }
        }
    });

    Ok(win)
}

/// Commande appelée par le JS injecté (eval_and_wait) une fois son travail terminé.
#[tauri::command]
pub fn scrape_result(state: tauri::State<AppState>, value: String) {
    if let Some(tx) = state.take_scrape_result() {
        let _ = tx.send(value);
    }
}

/// Navigue la fenêtre de travail vers `url` et attend la fin du chargement (ou le délai donné).
/// Renvoie l'adresse réellement atteinte (après une éventuelle redirection du CAS).
pub async fn navigate_and_wait(
    app: &AppHandle,
    win: &WebviewWindow,
    url: &str,
    timeout: Duration,
) -> Option<String> {
    let (tx, rx) = oneshot::channel();
    if let Some(state) = app.try_state::<AppState>() {
        state.set_page_finished_waiter(tx);
    }
    if win.navigate(url::Url::parse(url).ok()?).is_err() {
        return None;
    }
    tokio::time::timeout(timeout, rx).await.ok()?.ok()
}

/// Attend qu'une navigation dans la fenêtre de travail satisfasse le prédicat `is_success`.
/// La fenêtre est affichée et mise au premier plan pour que l'utilisateur puisse saisir ses
/// identifiants et valider sa double authentification 2FA (Trustbuilder, Inwebo, etc.).
/// Si l'utilisateur ferme la fenêtre, la connexion est immédiatement annulée.
pub async fn wait_for_login(
    app: &AppHandle,
    win: &WebviewWindow,
    timeout: Duration,
    gen: u64,
    is_success: impl Fn(&str) -> bool,
) -> Result<String, &'static str> {
    let mut rx = match app.try_state::<AppState>() {
        Some(s) => s.nav_broadcast.subscribe(),
        None => return Err("état indisponible"),
    };
    let _ = win.show();
    let _ = win.set_focus();

    let deadline = tokio::time::Instant::now() + timeout;
    loop {
        if is_cancelled(app, gen) {
            return Err("interrompue par une nouvelle demande");
        }
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() {
            let _ = win.hide();
            return Err("délai de connexion dépassé");
        }
        // Tranches d'une demi-seconde : l'annulation est vue rapidement.
        match tokio::time::timeout(remaining.min(Duration::from_millis(500)), rx.recv()).await {
            Ok(Ok(url)) => {
                if url == "__CLOSED__" {
                    return Err("connexion annulée par l'utilisateur");
                }
                if is_success(&url) {
                    let _ = win.hide();
                    return Ok(url);
                }
                // Page intermédiaire (formulaire de saisie, étape 2FA, confirmation...) : on reste visible
            }
            Ok(Err(tokio::sync::broadcast::error::RecvError::Lagged(_))) => {
                continue;
            }
            Ok(Err(_)) => {
                let _ = win.hide();
                return Err("canal de navigation fermé");
            }
            Err(_) => continue,   // fin d'une tranche : on revérifie l'annulation et le délai en haut de boucle
        }
    }
}

/// Exécute `js` dans la fenêtre de travail ; `js` doit appeler, en tout dernier, `invoke`
/// (`window.__TAURI__.core.invoke("scrape_result", { value: ... })` ou équivalent interne)
/// avec son résultat (une chaîne — JSON déjà encodé si besoin). Renvoie ce résultat, ou rien si le délai est dépassé.
pub async fn eval_and_wait(app: &AppHandle, win: &WebviewWindow, js: &str, timeout: Duration) -> Option<String> {
    let (tx, rx) = oneshot::channel();
    if let Some(state) = app.try_state::<AppState>() {
        state.set_scrape_result_waiter(tx);
    }
    if win.eval(js).is_err() {
        return None;
    }
    tokio::time::timeout(timeout, rx).await.ok()?.ok()
}

/// Enchaîne : évalue `js`, réessaie après `delay` si le résultat ne satisfait pas `ready`,
/// jusqu'à `tries` fois (même stratégie que pollForSchedule/pollForNotes/pollForAbsences côté
/// Android : la page Odin affiche d'abord l'accueil puis remplace le contenu en AJAX).
pub async fn poll_until(
    app: &AppHandle,
    win: &WebviewWindow,
    js: &str,
    tries: u32,
    delay: Duration,
    gen: u64,
    ready: impl Fn(&str) -> bool,
) -> Option<String> {
    let mut last = None;
    for _ in 0..tries.max(1) {
        if is_cancelled(app, gen) {
            return None;
        }
        let r = eval_and_wait(app, win, js, Duration::from_secs(5)).await;
        if let Some(text) = &r {
            if ready(text) {
                return r;
            }
        }
        last = r;
        tokio::time::sleep(delay).await;
    }
    last
}

/// Message livré à la fenêtre principale, exactement comme le ferait l'app Android (deliver())
/// ou l'extension (background.js) : `window.postMessage({ source: "uca-extension", ... })`.
pub fn deliver(app: &AppHandle, payload: serde_json::Value) {
    if let Some(main) = app.get_webview_window("main") {
        let json = serde_json::to_string(&payload).unwrap_or_else(|_| "{}".to_string());
        let js = format!("window.__ucaDeliver && window.__ucaDeliver({json});");
        let _ = main.eval(js.as_str());
    }
}

/// Un eval dont le code lit le texte visible de la page courante (et ses iframes) et le renvoie
/// via la commande scrape_result, encodé en JSON (pour transporter correctement les retours à la
/// ligne, guillemets, etc.).
pub fn extract_and_report_js() -> String {
    format!(
        r#"(function(){{
  try {{
    var t = {EXTRACT_TEXT_JS};
    var fn = (window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke)
      || (window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke);
    if (fn) {{
      fn('scrape_result', {{ value: JSON.stringify(t) }}).catch(function(e){{
        console.error('[UCA] Erreur scrape_result:', e);
      }});
    }} else {{
      console.error('[UCA] invoke introuvable');
    }}
  }} catch(e) {{
    console.error('[UCA] Erreur extraction:', e);
  }}
}})();"#
    )
}
