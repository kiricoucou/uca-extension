//! Sessions : le compte principal et ceux des amis. Chaque ami a son PROPRE stockage de navigateur (cookies, stockage local) :
//! sa connexion UCA ne touche jamais celle du compte principal, et inversement. Même principe que l'app Android (un profil
//! WebView par session, Sessions.kt) et que l'extension (un jeu de cookies par session, background.js).
//!
//! - Windows (WebView2 101+) et macOS 14+ : « profil » Tauri (`profile_identifier`), un identifiant de 16 octets dérivé du nom
//!   de la session, donc stable d'un lancement à l'autre.
//! - Linux : un dossier de données séparé par session (WebKitGTK).
//! - macOS avant 14 : impossible d'isoler les cookies. On le dit et on ne charge RIEN pour un ami (jamais de repli sur le
//!   compte principal).
//! Le compte principal garde le stockage de l'application, inchangé.
use crate::state::{AppState, MAIN_SESSION};
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

pub const UNSUPPORTED: &str = "Compte d'un ami : cette version du système ne sépare pas les connexions (macOS 14 ou plus, Windows 10 ou 11 à jour).";

/// « session_… » suivi de 1 à 40 caractères [A-Za-z0-9_] : même forme que core/sessions.js (jamais de chemin ni de caractère spécial).
pub fn valid_id(id: &str) -> bool {
    match id.strip_prefix("session_") {
        Some(rest) => !rest.is_empty() && rest.len() <= 40 && rest.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_'),
        None => false,
    }
}

/// Étiquette de la fenêtre de travail : « worker » pour le compte principal (comme avant), « worker-<session> » pour un ami.
pub fn worker_label(id: &str) -> String {
    if id == MAIN_SESSION { "worker".to_string() } else { format!("worker-{id}") }
}

/// Identifiant de profil (16 octets) dérivé du nom de la session : toujours le même pour une même session, différent d'une
/// session à l'autre. Deux empreintes FNV-1a de 64 bits (décalages différents), bits « UUID version 4 » posés.
pub fn profile_uuid(id: &str) -> [u8; 16] {
    fn fnv(seed: u64, text: &str) -> u64 {
        let mut h = seed;
        for b in text.bytes() {
            h ^= b as u64;
            h = h.wrapping_mul(0x0000_0100_0000_01b3);
        }
        h
    }
    let tagged = format!("uca-session:{id}");
    let a = fnv(0xcbf2_9ce4_8422_2325, &tagged);
    let b = fnv(0x8422_2325_cbf2_9ce4 ^ a.rotate_left(17), &tagged);
    let mut out = [0u8; 16];
    out[..8].copy_from_slice(&a.to_be_bytes());
    out[8..].copy_from_slice(&b.to_be_bytes());
    out[6] = (out[6] & 0x0f) | 0x40;
    out[8] = (out[8] & 0x3f) | 0x80;
    out
}

/// Profils (octets) qui n'appartiennent à aucune session connue : à supprimer. Le compte principal n'a pas de profil à lui.
pub fn orphan_profiles(existing: &[[u8; 16]], session_ids: &[String]) -> Vec<[u8; 16]> {
    let known: Vec<[u8; 16]> = session_ids.iter().filter(|id| valid_id(id) && id.as_str() != MAIN_SESSION).map(|id| profile_uuid(id)).collect();
    existing.iter().filter(|p| !known.contains(p)).copied().collect()
}

/// Dossiers de sessions (Linux) dont le nom n'est plus une session connue. Un nom qui n'a pas la forme d'une session n'est jamais touché.
#[cfg_attr(any(target_os = "windows", target_os = "macos"), allow(dead_code))]
pub fn orphan_dirs(names: &[String], session_ids: &[String]) -> Vec<String> {
    names.iter().filter(|n| valid_id(n) && n.as_str() != MAIN_SESSION && !session_ids.contains(n)).cloned().collect()
}

/// Dossier d'un profil WebView2 : « WV2Profile_ » + les 16 octets en hexadécimal minuscule (même nom que Tauri).
pub fn profile_dir_name(id: &[u8; 16]) -> String {
    let hex: String = id.iter().map(|b| format!("{b:02x}")).collect();
    format!("WV2Profile_{hex}")
}

pub fn parse_profile_dir(name: &str) -> Option<[u8; 16]> {
    let hex = name.strip_prefix("WV2Profile_")?;
    if hex.len() != 32 || !hex.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) {
        return None;
    }
    let mut out = [0u8; 16];
    for (i, o) in out.iter_mut().enumerate() {
        *o = u8::from_str_radix(&hex[i * 2..i * 2 + 2], 16).ok()?;
    }
    Some(out)
}

fn known_path(app: &AppHandle) -> Option<PathBuf> {
    let base = crate::state::data_dir_override().or_else(|| app.path().app_data_dir().ok())?;
    Some(base.join("sessions.json"))
}

/// Dernière liste de sessions donnée par la page (mémorisée pour le lancement suivant).
fn save_known(app: &AppHandle, ids: &[String]) {
    if let Some(p) = known_path(app) {
        if let Some(dir) = p.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        if let Ok(text) = serde_json::to_string(ids) {
            let _ = std::fs::write(p, text);
        }
    }
}

fn load_known(app: &AppHandle) -> Option<Vec<String>> {
    let text = std::fs::read_to_string(known_path(app)?).ok()?;
    let ids: Vec<String> = serde_json::from_str(&text).ok()?;
    if ids.iter().any(|i| i == MAIN_SESSION) { Some(ids) } else { None }
}

/// Dossier des profils WebView2 : le dossier de test, sinon les données locales de l'application.
#[cfg(windows)]
fn webview2_browser_dir(app: &AppHandle) -> Option<PathBuf> {
    match crate::state::data_dir_override() {
        Some(d) => Some(d.join("webview").join("EBWebView")),
        None => app.path().app_local_data_dir().ok().map(|d| d.join("EBWebView")),
    }
}

/// AVANT l'ouverture de toute fenêtre : les stockages des sessions qui n'existent plus sont supprimés. Plus tard, WebView2 tient déjà
/// leurs fichiers et refuse (« Accès refusé »). Liste inconnue (premier lancement) : rien n'est supprimé.
pub fn startup_purge(app: &AppHandle) {
    let Some(ids) = load_known(app) else { return };
    #[cfg(windows)]
    {
        let Some(base) = webview2_browser_dir(app) else { return };
        let Ok(rd) = std::fs::read_dir(&base) else { return };
        let names: Vec<String> = rd.filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().to_string()).collect();
        let existing: Vec<[u8; 16]> = names.iter().filter_map(|n| parse_profile_dir(n)).collect();
        for p in orphan_profiles(&existing, &ids) {
            let ok = std::fs::remove_dir_all(base.join(profile_dir_name(&p))).is_ok();
            crate::state::dlog(&format!("démarrage : profil orphelin {}", if ok { "supprimé" } else { "non supprimé" }));
        }
    }
    #[cfg(target_os = "linux")]
    {
        if let Some(dir) = sessions_dir(app) {
            let names: Vec<String> = std::fs::read_dir(&dir).map(|rd| rd.filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().to_string()).collect()).unwrap_or_default();
            for n in orphan_dirs(&names, &ids) {
                let _ = std::fs::remove_dir_all(dir.join(&n));
            }
        }
    }
    #[cfg(not(any(windows, target_os = "linux")))]
    {
        let _ = ids;   // macOS : les stockages ne sont pas des dossiers ; purge_orphans (après le démarrage de la page)
    }
}

/// Cette machine sait-elle isoler les connexions ? (macOS : version 14 ou plus.)
pub fn supported() -> bool {
    #[cfg(target_os = "macos")]
    {
        macos_major().map(|v| v >= 14).unwrap_or(false)
    }
    #[cfg(not(target_os = "macos"))]
    {
        true
    }
}

#[cfg(target_os = "macos")]
fn macos_major() -> Option<u32> {
    let out = std::process::Command::new("sw_vers").arg("-productVersion").output().ok()?;
    String::from_utf8_lossy(&out.stdout).trim().split('.').next()?.parse().ok()
}

/// Dossier de données des sessions (Linux) : dans le dossier imposé par les tests, sinon dans les données locales de l'application.
#[cfg_attr(any(target_os = "windows", target_os = "macos"), allow(dead_code))]
pub fn sessions_dir(app: &AppHandle) -> Option<PathBuf> {
    let base = crate::state::data_dir_override().or_else(|| app.path().app_local_data_dir().ok())?;
    Some(base.join("sessions"))
}

/// La session affichée change : toute tâche en cours (lecture d'Odin, Moodle) est abandonnée et les fenêtres des autres
/// sessions sont cachées, pour qu'aucune ne livre ses données à la mauvaise session.
#[tauri::command]
pub fn set_active_session(app: AppHandle, state: tauri::State<'_, AppState>, id: String) {
    activate(&app, &state, &id);
}

/// Applique le changement de session. Appelé aussi par chaque demande (synchro, Moodle) qui annonce sa session : les commandes ne
/// sont pas ordonnées entre elles, la demande ne doit donc jamais partir avant que sa session soit la session active.
pub fn activate(app: &AppHandle, state: &AppState, id: &str) {
    if id != MAIN_SESSION && !valid_id(id) {
        return;
    }
    if state.set_active_session(id) {
        state.cancel_all();
        for (label, win) in app.webview_windows() {
            if label.starts_with("worker") && label != worker_label(id) {
                let _ = win.hide();
            }
        }
        crate::state::dlog(&format!("session affichée : {id}"));
    }
}

/// La page envoie la liste des sessions qui existent : les stockages des sessions disparues sont supprimés (rattrape une
/// suppression qui n'avait pas pu se faire, par exemple fenêtre encore ouverte). Liste vide ou sans le compte principal : on ne supprime rien.
#[tauri::command]
pub async fn sync_session_ids(app: AppHandle, state: tauri::State<'_, AppState>, json: String) -> Result<(), String> {
    let ids: Vec<String> = serde_json::from_str(&json).unwrap_or_default();
    crate::state::dlog(&format!("sync_session_ids : {} sessions", ids.len()));
    if ids.is_empty() || !ids.iter().any(|i| i == MAIN_SESSION) {
        return Ok(());
    }
    let shown = state.active_session();
    save_known(&app, &ids);
    crate::guard::forget_unknown_owners(&app, &ids);
    purge_orphans(&app, &ids, &shown).await;
    Ok(())
}

async fn purge_orphans(app: &AppHandle, ids: &[String], shown: &str) {
    #[cfg(any(target_os = "windows", target_os = "macos"))]
    {
        if !supported() {
            return;
        }
        crate::state::dlog("purge : lecture des profils");
        let existing = match app.fetch_profile_identifiers().await {
            Ok(list) => list,
            Err(e) => {
                crate::state::dlog(&format!("liste des profils illisible : {e}"));
                return;
            }
        };
        // Le profil de la session affichée n'est jamais supprimé (fenêtre ouverte).
        let keep = if shown != MAIN_SESSION { Some(profile_uuid(shown)) } else { None };
        let orphans = orphan_profiles(&existing, ids);
        crate::state::dlog(&format!("profils : {} existants, {} orphelins", existing.len(), orphans.len()));
        for p in orphans {
            if Some(p) == keep {
                continue;
            }
            // Au lancement, les fichiers du profil peuvent rester tenus un instant par l'exécution précédente : quelques essais.
            let mut last = String::new();
            let mut done = false;
            for _ in 0..6 {
                match app.remove_profile(p).await {
                    Ok(()) => { done = true; break; }
                    Err(e) => last = e.to_string(),
                }
                tokio::time::sleep(std::time::Duration::from_secs(1)).await;
            }
            crate::state::dlog(&if done { "profil orphelin supprimé".to_string() } else { format!("profil orphelin non supprimé : {last}") });
        }
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let _ = shown;
        if let Some(dir) = sessions_dir(app) {
            let names: Vec<String> = std::fs::read_dir(&dir).map(|rd| rd.filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().to_string()).collect()).unwrap_or_default();
            for n in orphan_dirs(&names, ids) {
                let _ = std::fs::remove_dir_all(dir.join(&n));
            }
        }
    }
}

/// Ferme la fenêtre de travail d'une session et supprime son stockage (cookies compris).
pub async fn drop_session_store(app: &AppHandle, id: &str) {
    if id == MAIN_SESSION || !valid_id(id) {
        return;
    }
    if let Some(w) = app.get_webview_window(&worker_label(id)) {
        let _ = w.destroy();
    }
    #[cfg(any(target_os = "windows", target_os = "macos"))]
    {
        if supported() {
            // Un profil se supprime quand plus aucune fenêtre ne l'utilise : quelques essais, le temps que la fermeture aboutisse.
            for _ in 0..10 {
                if app.remove_profile(profile_uuid(id)).await.is_ok() {
                    break;
                }
                tokio::time::sleep(std::time::Duration::from_millis(300)).await;
            }
        }
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        if let Some(dir) = sessions_dir(app) {
            for _ in 0..10 {
                if std::fs::remove_dir_all(dir.join(id)).is_ok() || !dir.join(id).exists() {
                    break;
                }
                tokio::time::sleep(std::time::Duration::from_millis(300)).await;
            }
        }
    }
}

/// Session d'ami supprimée depuis la page : son stockage et le compte retenu pour elle disparaissent.
#[tauri::command]
pub async fn forget_session(app: AppHandle, state: tauri::State<'_, AppState>, id: String) -> Result<(), String> {
    if id == MAIN_SESSION || !valid_id(&id) || state.active_session() == id {
        return Ok(());
    }
    crate::guard::forget_owner(&app, &id);
    drop_session_store(&app, &id).await;
    Ok(())
}

#[tauri::command]
pub async fn promote_session(app: AppHandle, state: tauri::State<'_, AppState>, id: String) -> Result<(), String> {
    if id == MAIN_SESSION || !valid_id(&id) {
        return Ok(());
    }
    crate::guard::swap_owners(&app, MAIN_SESSION, &id);
    state.set_active_session(MAIN_SESSION);
    Ok(())
}

/// Déconnexion : tous les amis sont déconnectés (stockages supprimés).
pub async fn forget_all_friends(app: &AppHandle) {
    // 1. Les fenêtres des amis se ferment (un profil utilisé ne se supprime pas), chacune avec son stockage.
    let mut ids: Vec<String> = app.webview_windows().keys().filter_map(|l| l.strip_prefix("worker-").map(|s| s.to_string())).collect();
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        if let Some(dir) = sessions_dir(app) {
            if let Ok(rd) = std::fs::read_dir(&dir) {
                ids.extend(rd.filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().to_string()).filter(|n| valid_id(n)));
            }
        }
    }
    ids.sort();
    ids.dedup();
    for id in &ids {
        drop_session_store(app, id).await;
    }
    // 2. Tout profil d'ami resté (session dont la fenêtre n'était pas ouverte) est supprimé aussi.
    #[cfg(any(target_os = "windows", target_os = "macos"))]
    {
        if supported() {
            if let Ok(existing) = app.fetch_profile_identifiers().await {
                for p in existing {
                    let _ = app.remove_profile(p).await;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identifiants_de_session() {
        assert!(valid_id("session_1797010749583_g4ar"));
        assert!(valid_id("session_a"));
        assert!(!valid_id("session_"));
        assert!(!valid_id("session_../x"));
        assert!(!valid_id("main"));
        assert!(!valid_id(&format!("session_{}", "a".repeat(41))));
        assert!(valid_id(&format!("session_{}", "a".repeat(40))));
    }

    #[test]
    fn etiquettes_de_fenetre() {
        assert_eq!(worker_label(MAIN_SESSION), "worker");
        assert_eq!(worker_label("session_ami"), "worker-session_ami");
    }

    #[test]
    fn profil_stable_et_distinct() {
        assert_eq!(profile_uuid("session_ami"), profile_uuid("session_ami"));
        assert_ne!(profile_uuid("session_ami"), profile_uuid("session_ami2"));
        assert_ne!(profile_uuid("session_a"), profile_uuid("session_b"));
        let p = profile_uuid("session_ami");
        assert_eq!(p[6] >> 4, 4);
        assert_eq!(p[8] >> 6, 2);
    }

    #[test]
    fn profils_orphelins() {
        let a = profile_uuid("session_a");
        let b = profile_uuid("session_b");
        let ids = vec![MAIN_SESSION.to_string(), "session_a".to_string()];
        assert_eq!(orphan_profiles(&[a, b], &ids), vec![b]);
        assert_eq!(orphan_profiles(&[a], &ids), Vec::<[u8; 16]>::new());
        // sans aucun ami : tout profil est orphelin
        assert_eq!(orphan_profiles(&[a, b], &[MAIN_SESSION.to_string()]), vec![a, b]);
        // un nom invalide dans la liste n'identifie aucun profil
        assert_eq!(orphan_profiles(&[a], &["../x".to_string(), MAIN_SESSION.to_string()]), vec![a]);
    }

    #[test]
    fn nom_de_dossier_de_profil() {
        let p = profile_uuid("session_ami");
        let name = profile_dir_name(&p);
        assert!(name.starts_with("WV2Profile_") && name.len() == "WV2Profile_".len() + 32);
        assert_eq!(parse_profile_dir(&name), Some(p));
        assert_eq!(parse_profile_dir("Default"), None);
        assert_eq!(parse_profile_dir("WV2Profile_zz"), None);
        assert_eq!(parse_profile_dir("WV2Profile_4D454EC535B449D7B37462539761B6E0"), None);
    }

    #[test]
    fn dossiers_orphelins() {
        let names: Vec<String> = ["session_a", "session_b", "autre", "session_main", "x y"].iter().map(|s| s.to_string()).collect();
        let ids = vec![MAIN_SESSION.to_string(), "session_a".to_string()];
        assert_eq!(orphan_dirs(&names, &ids), vec!["session_b".to_string()]);
    }
}
