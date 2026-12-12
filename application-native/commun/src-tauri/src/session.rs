//! Déconnexion, informations sur l'application et ouverture de liens : les trois commandes que
//! `core/logout.js`, la page Compte et l'aide ont besoin côté natif (même rôle que
//! MainActivity.logout() côté Android et UCA_LOGOUT_REQUEST dans background.js côté extension).
//! Jamais de mot de passe ni de cookie lu ici : on ne fait que SUPPRIMER des cookies.
use crate::state::AppState;
use crate::worker;
use serde_json::json;
use tauri::{AppHandle, Manager};

/// Hôtes dont les cookies sont supprimés même quand on GARDE la connexion à l'ENT (déconnexion
/// « sans A2F ») : Odin et Moodle. Le cookie de l'ENT (ent.uca.fr, le CAS) reste : la prochaine
/// connexion se fait alors sans retaper de code, comme le mode « light » de l'extension.
fn is_app_session_host(domain: &str) -> bool {
    let d = domain.trim_start_matches('.').to_lowercase();
    d == "odin.iut.uca.fr" || (d.starts_with("moodle") && d.ends_with(".uca.fr"))
}

/// Efface la connexion de la fenêtre de travail, par ses COOKIES seulement. `full` : tous (ENT compris, donc mot de passe et
/// double authentification redemandés) ; sinon seulement ceux d'Odin et de Moodle.
/// Jamais `clear_all_browsing_data` : la fenêtre principale partage le même profil WebView2, et cet appel effacerait aussi
/// le stockage local de l'application (l'emploi du temps et les notes de la personne).
pub fn clear_worker_session(app: &AppHandle, full: bool) -> Result<(), String> {
    crate::state::dlog("clear_worker_session : début");
    let win = worker::get_or_create(app, false).map_err(|e| e.to_string())?;
    crate::state::dlog("clear_worker_session : fenêtre prête");
    let _ = win.hide();
    let cookies = win.cookies().map_err(|e| e.to_string())?;
    crate::state::dlog(&format!("clear_worker_session : {} cookies lus", cookies.len()));
    for c in cookies {
        if full || c.domain().map(is_app_session_host).unwrap_or(false) {
            let _ = win.delete_cookie(c);
        }
    }
    Ok(())
}

/// Appelé par `core/logout.js` (plateforme « android » = pont natif). `json` : { wipe, a2f }.
#[tauri::command]
pub async fn request_logout(app: AppHandle, state: tauri::State<'_, AppState>, json: String) -> Result<(), String> {
    state.cancel_all();   // une déconnexion interrompt toute synchro de fond en cours
    let _guard = state.worker_busy.lock().await;
    let v: serde_json::Value = serde_json::from_str(&json).unwrap_or_else(|_| json!({}));
    let wipe = v.get("wipe").and_then(|x| x.as_bool()).unwrap_or(false);
    let a2f = wipe || v.get("a2f").and_then(|x| x.as_bool()).unwrap_or(false);
    let _ = clear_worker_session(&app, a2f);
    // Les connexions des amis sont fermées aussi (leurs stockages supprimés) et le compte principal oublie à qui il appartenait :
    // la prochaine connexion peut être celle d'une autre personne. « Tout supprimer » oublie aussi les comptes des amis.
    crate::sessions::forget_all_friends(&app).await;
    crate::guard::forget_owner(&app, crate::state::MAIN_SESSION);
    if wipe {
        crate::guard::clear_owners(&app);
    }
    *state.moodle_checkpoint.lock().unwrap() = String::new();
    if wipe {
        // Plus rien de l'utilisateur sur le disque : la garde des données est supprimée aussi.
        crate::backup::delete_backup(&app);
    }
    // Avec « tout supprimer », la page efface elle-même ses données puis repart de zéro : un message de plus
    // la ferait réécrire une garde des données juste après l'effacement.
    if !wipe {
        worker::deliver(&app, json!({ "type": "UCA_SESSION_STATE", "expired": true }));
    }
    Ok(())
}

/// Informations affichées dans « À propos » : version, système, dossier des données.
#[tauri::command]
pub fn app_info(app: AppHandle) -> serde_json::Value {
    let dir = crate::state::data_dir_override().or_else(|| app.path().app_data_dir().ok()).map(|p| p.to_string_lossy().to_string()).unwrap_or_default();
    json!({
        "version": crate::CURRENT_VERSION,
        "os": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "dataDir": dir,
    })
}

/// Seuls les liens web (https, http) et les adresses mail s'ouvrent depuis l'application : une page ne
/// peut pas faire lancer n'importe quoi au système (pas de file://, de ms-*:, de javascript:, de .exe...).
pub fn is_allowed_external(raw: &str) -> bool {
    let Ok(u) = url::Url::parse(raw) else { return false };
    if !matches!(u.scheme(), "https" | "http" | "mailto") {
        return false;
    }
    // Les pages de l'application elle-même (tauri.localhost) n'ont pas d'adresse utilisable dans un navigateur.
    !matches!(u.host_str(), Some("tauri.localhost") | Some("localhost") | Some("127.0.0.1") | Some("[::1]"))
}

/// Ouvre un lien dans le navigateur par défaut (aide, GitHub, ENT, Moodle, messagerie…).
#[tauri::command]
pub fn open_external(app: AppHandle, url: String) -> Result<(), String> {
    if !is_allowed_external(&url) {
        return Err("lien refusé".into());
    }
    // Compte d'un ami : le lien de l'université s'ouvre avec SA connexion (le navigateur par défaut ouvrirait le compte principal).
    if worker::open_in_active_session(&app, &url) {
        return Ok(());
    }
    tauri_plugin_opener::OpenerExt::opener(&app).open_url(url, None::<&str>).map_err(|e| e.to_string())
}

/// `dossier/nom`, ou `dossier/nom (1).ext`, `(2)`… si le fichier existe déjà : un téléchargement n'écrase jamais rien.
/// Le nom est nettoyé (aucun chemin, aucun caractère interdit sous Windows).
pub fn unique_path(dir: &std::path::Path, name: &str) -> std::path::PathBuf {
    let clean: String = name
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("telechargement")
        .chars()
        .map(|c| if c.is_control() || "<>:\"|?*".contains(c) { '_' } else { c })
        .collect();
    let clean = if clean.trim_matches([' ', '.']).is_empty() { "telechargement".to_string() } else { clean };
    let (stem, ext) = match clean.rfind('.') {
        Some(i) if i > 0 => (clean[..i].to_string(), clean[i..].to_string()),
        _ => (clean.clone(), String::new()),
    };
    let mut p = dir.join(&clean);
    let mut n = 1;
    while p.exists() {
        p = dir.join(format!("{stem} ({n}){ext}"));
        n += 1;
    }
    p
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hotes_de_session() {
        assert!(is_app_session_host(".odin.iut.uca.fr"));
        assert!(is_app_session_host("moodle2026.uca.fr"));
        assert!(!is_app_session_host("ent.uca.fr"));
        assert!(!is_app_session_host("example.com"));
    }
    #[test]
    fn noms_de_telechargement() {
        let d = std::env::temp_dir().join(format!("uca-unique-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        assert_eq!(unique_path(&d, "../../evil.ics").file_name().unwrap(), "evil.ics");
        assert_eq!(unique_path(&d, "a:b?.ics").file_name().unwrap(), "a_b_.ics");
        std::fs::write(d.join("x.ics"), "1").unwrap();
        assert_eq!(unique_path(&d, "x.ics").file_name().unwrap(), "x (1).ics");
        std::fs::write(d.join("x (1).ics"), "1").unwrap();
        assert_eq!(unique_path(&d, "x.ics").file_name().unwrap(), "x (2).ics");
        assert_eq!(unique_path(&d, "...").file_name().unwrap(), "telechargement");
        let _ = std::fs::remove_dir_all(&d);
    }
    #[test]
    fn liens_externes() {
        assert!(is_allowed_external("https://github.com/kiricoucou/uca-extension"));
        assert!(is_allowed_external("mailto:a@b.fr"));
        assert!(!is_allowed_external("file:///C:/Windows/system32/calc.exe"));
        assert!(!is_allowed_external("ms-msdt:/id"));
        assert!(!is_allowed_external("javascript:alert(1)"));
        assert!(!is_allowed_external("http://tauri.localhost/aide.html"));
    }
}
