//! État partagé de l'application. Tout passe par une seule fenêtre de travail (navigateur caché
//! ou visible selon le besoin), utilisée une étape à la fois : `worker_busy` garantit qu'une
//! recherche Moodle et une synchro Odin, par exemple, ne se marchent jamais dessus.

use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tokio::sync::{broadcast, oneshot, Mutex as AsyncMutex};

/// Dossier de données imposé par la variable UCA_DESKTOP_DATA_DIR (tests automatisés : le vrai .exe est lancé sans jamais
/// toucher aux données de la personne qui l'utilise). Absente en usage normal : l'application utilise alors les dossiers de Windows.
pub fn data_dir_override() -> Option<PathBuf> {
    std::env::var_os("UCA_DESKTOP_DATA_DIR").map(PathBuf::from).filter(|p| !p.as_os_str().is_empty())
}

/// Journal de diagnostic : n'écrit que si UCA_DESKTOP_DEBUG est défini ET UCA_DESKTOP_DATA_DIR aussi (tests et dépannage ;
/// jamais en usage normal). Aucune donnée personnelle : seulement le nom des étapes.
pub fn dlog(msg: &str) {
    if std::env::var_os("UCA_DESKTOP_DEBUG").is_none() {
        return;
    }
    if let Some(dir) = data_dir_override() {
        use std::io::Write;
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("debug.log")) {
            let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
            let _ = writeln!(f, "{t} {msg}");
        }
    }
}

/// Session du compte principal : son stockage est celui de l'application (jamais déplacé ni copié).
pub const MAIN_SESSION: &str = "session_main";

pub struct AppState {
    /// Session affichée (compte principal ou ami, voir sessions.rs). Chaque ami a son PROPRE stockage de navigateur :
    /// ses cookies de connexion ne se mélangent jamais avec ceux du compte principal.
    pub active_session: Mutex<String>,
    /// Un seul flux à la fois utilise la fenêtre de travail (voir worker.rs).
    pub worker_busy: AsyncMutex<()>,
    /// Résolu quand la fenêtre de travail a fini de charger une page ponctuelle (voir worker.rs::navigate_and_wait).
    pub page_finished: Mutex<Option<oneshot::Sender<String>>>,
    /// Diffuse chaque fin de chargement de page et événement de fenêtre (ex: "__CLOSED__").
    pub nav_broadcast: broadcast::Sender<String>,
    /// Résolu quand une page injectée a renvoyé un résultat (texte extrait, job Moodle terminé...).
    pub scrape_result: Mutex<Option<oneshot::Sender<String>>>,
    /// Point de reprise d'une recherche Moodle interrompue (cours déjà lus) : mémorisé entre deux
    /// appels, comme `UcaMoodle.checkpoint` côté Android.
    pub moodle_checkpoint: Mutex<String>,
    /// Compteur d'annulation : une demande EXPLICITE de la personne (se connecter, se déconnecter) l'incrémente ; toute tâche
    /// de fond qui a démarré avant s'arrête alors à sa prochaine étape et rend la fenêtre de travail, au lieu de la garder
    /// jusqu'à plusieurs minutes (sinon le clic sur « Me reconnecter » resterait sans effet).
    pub cancel_gen: AtomicU64,
}

impl Default for AppState {
    fn default() -> Self {
        let (nav_broadcast, _) = broadcast::channel(32);
        Self {
            active_session: Mutex::new(MAIN_SESSION.to_string()),
            worker_busy: AsyncMutex::new(()),
            page_finished: Mutex::new(None),
            nav_broadcast,
            scrape_result: Mutex::new(None),
            moodle_checkpoint: Mutex::new(String::new()),
            cancel_gen: AtomicU64::new(0),
        }
    }
}

impl AppState {
    pub fn active_session(&self) -> String {
        self.active_session.lock().unwrap().clone()
    }
    /// Renvoie vrai si la session affichée a changé.
    pub fn set_active_session(&self, id: &str) -> bool {
        let mut cur = self.active_session.lock().unwrap();
        if *cur == id {
            return false;
        }
        *cur = id.to_string();
        true
    }
    pub fn cancel_all(&self) {
        self.cancel_gen.fetch_add(1, Ordering::SeqCst);
    }
    pub fn gen(&self) -> u64 {
        self.cancel_gen.load(Ordering::SeqCst)
    }
    pub fn take_page_finished(&self) -> Option<oneshot::Sender<String>> {
        self.page_finished.lock().unwrap().take()
    }
    pub fn set_page_finished_waiter(&self, tx: oneshot::Sender<String>) {
        *self.page_finished.lock().unwrap() = Some(tx);
    }
    pub fn take_scrape_result(&self) -> Option<oneshot::Sender<String>> {
        self.scrape_result.lock().unwrap().take()
    }
    pub fn set_scrape_result_waiter(&self, tx: oneshot::Sender<String>) {
        *self.scrape_result.lock().unwrap() = Some(tx);
    }
}
