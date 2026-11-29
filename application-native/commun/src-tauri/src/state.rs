//! État partagé de l'application. Tout passe par une seule fenêtre de travail (navigateur caché
//! ou visible selon le besoin), utilisée une étape à la fois : `worker_busy` garantit qu'une
//! recherche Moodle et une synchro Odin, par exemple, ne se marchent jamais dessus.

use std::sync::Mutex;
use tokio::sync::{broadcast, oneshot, Mutex as AsyncMutex};

pub struct AppState {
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
}

impl Default for AppState {
    fn default() -> Self {
        let (nav_broadcast, _) = broadcast::channel(32);
        Self {
            worker_busy: AsyncMutex::new(()),
            page_finished: Mutex::new(None),
            nav_broadcast,
            scrape_result: Mutex::new(None),
            moodle_checkpoint: Mutex::new(String::new()),
        }
    }
}

impl AppState {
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
