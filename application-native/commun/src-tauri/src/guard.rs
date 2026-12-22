//! Verrou « un compte par session » : avant d'enregistrer quoi que ce soit, on lit sur Odin à qui appartient la connexion (adresse
//! @etu.uca.fr, sinon numéro étudiant). Un compte différent de celui de la session est refusé et rien n'est écrit : jamais les notes
//! d'une personne dans la session d'une autre. Même règle que AccountGuard.kt (Android) et accountRefusal (extension, background.js).
//! Seul un identifiant public (adresse étudiante) est retenu, dans `comptes.json` ; jamais de mot de passe ni de cookie.
use crate::state::MAIN_SESSION;
use std::collections::HashMap;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

fn is_local_part(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'%' | b'+' | b'-')
}

/// Identité lue dans le texte d'une page Odin : l'adresse @etu.uca.fr (en minuscules), sinon le numéro étudiant. Les pages contiennent
/// aussi les adresses des ENSEIGNANTS (@uca.fr) : seule une adresse d'étudiant compte.
pub fn identity(text: &str) -> Option<String> {
    let lower = text.to_lowercase();
    const DOMAIN: &str = "@etu.uca.fr";
    let mut from = 0;
    while let Some(rel) = lower[from..].find(DOMAIN) {
        let pos = from + rel;
        let bytes = lower.as_bytes();
        let mut start = pos;
        while start > 0 && is_local_part(bytes[start - 1]) {
            start -= 1;
        }
        if start < pos {
            return Some(lower[start..pos + DOMAIN.len()].to_string());
        }
        from = pos + DOMAIN.len();
    }
    const KEYS: [&str; 10] = [
        "n° étudiant", "n° d'étudiant", "n° d’étudiant", "n°étudiant", "n° etudiant",
        "numéro étudiant", "numero etudiant", "numéro d'étudiant", "numéro d’étudiant", "numero d'etudiant",
    ];
    for key in KEYS {
        if let Some(pos) = lower.find(key) {
            let digits: String = lower[pos + key.len()..]
                .chars()
                .skip_while(|c| *c == ':' || c.is_whitespace())
                .take_while(|c| c.is_ascii_digit())
                .collect();
            if (6..=10).contains(&digits.len()) {
                return Some(digits);
            }
        }
    }
    None
}

/// Message de refus, ou None si `id` peut être enregistré dans la session `session`. `owners` : session -> compte retenu.
pub fn refusal(owners: &HashMap<String, String>, session: &str, id: Option<&str>) -> Option<String> {
    let main = session == MAIN_SESSION;
    let Some(id) = id else {
        // Compte illisible : accepté seulement sur le principal tant qu'aucun compte n'est retenu (rien à mélanger). Dès qu'un
        // propriétaire est connu, y compris celui de cette session, on ne peut pas prouver que c'est le même : refus.
        return if !main || !owners.is_empty() {
            Some("Impossible de vérifier à qui appartient ce compte : rien n'a été modifié. Réessaie.".to_string())
        } else {
            None
        };
    };
    if let Some(own) = owners.get(session) {
        if own != id {
            return Some(format!("Ce n'est pas le compte de cette session ({own} attendu, {id} connecté) : rien n'a été modifié. Déconnecte-toi puis reconnecte-toi avec le bon compte."));
        }
    }
    let taken = if main {
        owners.iter().any(|(k, v)| k != session && v == id)
    } else {
        owners.get(MAIN_SESSION).map(|v| v == id).unwrap_or(false)
    };
    if taken {
        return Some(format!("Le compte connecté ({id}) est celui d'une autre session : rien n'a été modifié. Déconnecte-toi puis reconnecte-toi avec le bon compte."));
    }
    None
}

fn owners_path(app: &AppHandle) -> Option<PathBuf> {
    let base = crate::state::data_dir_override().or_else(|| app.path().app_data_dir().ok())?;
    Some(base.join("comptes.json"))
}

pub fn read_owners_at(path: &std::path::Path) -> HashMap<String, String> {
    std::fs::read_to_string(path).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

pub fn write_owners_at(path: &std::path::Path, owners: &HashMap<String, String>) {
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    if owners.is_empty() {
        let _ = std::fs::remove_file(path);
        return;
    }
    let tmp = path.with_extension("json.tmp");
    if let Ok(text) = serde_json::to_string(owners) {
        if std::fs::write(&tmp, text).is_ok() {
            let _ = std::fs::rename(&tmp, path);
        }
    }
}

pub fn owners(app: &AppHandle) -> HashMap<String, String> {
    owners_path(app).map(|p| read_owners_at(&p)).unwrap_or_default()
}

pub fn set_owner(app: &AppHandle, session: &str, id: &str) {
    if let Some(p) = owners_path(app) {
        let mut o = read_owners_at(&p);
        o.insert(session.to_string(), id.to_string());
        write_owners_at(&p, &o);
    }
}

pub fn forget_owner(app: &AppHandle, session: &str) {
    if let Some(p) = owners_path(app) {
        let mut o = read_owners_at(&p);
        if o.remove(session).is_some() {
            write_owners_at(&p, &o);
        }
    }
}

pub fn swap_owners(app: &AppHandle, a: &str, b: &str) {
    if let Some(p) = owners_path(app) {
        let mut o = read_owners_at(&p);
        let va = o.remove(a);
        let vb = o.remove(b);
        if let Some(v) = vb { o.insert(a.to_string(), v); }
        if let Some(v) = va { o.insert(b.to_string(), v); }
        write_owners_at(&p, &o);
    }
}

/// Sessions disparues : le compte retenu pour elles est oublié.
pub fn forget_unknown_owners(app: &AppHandle, ids: &[String]) {
    if let Some(p) = owners_path(app) {
        let mut o = read_owners_at(&p);
        let before = o.len();
        o.retain(|k, _| ids.contains(k));
        if o.len() != before {
            write_owners_at(&p, &o);
        }
    }
}

/// Déconnexion : plus aucun compte retenu (la prochaine connexion peut être celle d'une autre personne).
pub fn clear_owners(app: &AppHandle) {
    if let Some(p) = owners_path(app) {
        let _ = std::fs::remove_file(p);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn owners(pairs: &[(&str, &str)]) -> HashMap<String, String> {
        pairs.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect()
    }

    #[test]
    fn adresse_etudiante() {
        assert_eq!(identity("DUPONT Jean\nAdresse mail : Jean.Dupont@etu.uca.fr").as_deref(), Some("jean.dupont@etu.uca.fr"));
    }

    #[test]
    fn adresse_enseignant_ignoree() {
        assert_eq!(identity("Enseignant : alice.martin@uca.fr"), None);
        assert_eq!(identity("alice.martin@uca.fr puis moi@etu.uca.fr").as_deref(), Some("moi@etu.uca.fr"));
    }

    #[test]
    fn domaine_sans_nom_ignore() {
        assert_eq!(identity("écrire à @etu.uca.fr"), None);
    }

    #[test]
    fn numero_etudiant() {
        assert_eq!(identity("N° étudiant : 22012345").as_deref(), Some("22012345"));
        assert_eq!(identity("Numéro d'étudiant 22012345 inscrit").as_deref(), Some("22012345"));
        assert_eq!(identity("N° étudiant : 123"), None);
    }

    #[test]
    fn rien_a_lire() {
        assert_eq!(identity("Bonjour, voici votre emploi du temps"), None);
    }

    #[test]
    fn le_principal_ne_recoit_jamais_un_ami() {
        let o = owners(&[("session_main", "moi@etu.uca.fr"), ("session_ami", "ami@etu.uca.fr")]);
        assert!(refusal(&o, "session_main", Some("ami@etu.uca.fr")).is_some());
    }

    #[test]
    fn un_ami_ne_recoit_jamais_le_principal() {
        let o = owners(&[("session_main", "moi@etu.uca.fr")]);
        assert!(refusal(&o, "session_ami", Some("moi@etu.uca.fr")).is_some());
    }

    #[test]
    fn principal_contamine_sans_proprietaire_refuse() {
        let o = owners(&[("session_ami", "ami@etu.uca.fr")]);
        assert!(refusal(&o, "session_main", Some("ami@etu.uca.fr")).is_some());
    }

    #[test]
    fn bon_compte_accepte() {
        let o = owners(&[("session_main", "moi@etu.uca.fr"), ("session_ami", "ami@etu.uca.fr")]);
        assert!(refusal(&o, "session_main", Some("moi@etu.uca.fr")).is_none());
        assert!(refusal(&o, "session_ami", Some("ami@etu.uca.fr")).is_none());
        assert!(refusal(&HashMap::new(), "session_main", Some("nouveau@etu.uca.fr")).is_none());
    }

    #[test]
    fn compte_change_dans_la_session_refuse() {
        let o = owners(&[("session_ami", "ami@etu.uca.fr")]);
        assert!(refusal(&o, "session_ami", Some("autre@etu.uca.fr")).is_some());
    }

    #[test]
    fn identite_illisible() {
        assert!(refusal(&HashMap::new(), "session_main", None).is_none());
        assert!(refusal(&owners(&[("session_main", "moi@etu.uca.fr")]), "session_main", None).is_some());
        assert!(refusal(&owners(&[("session_ami", "ami@etu.uca.fr")]), "session_main", None).is_some());
        assert!(refusal(&HashMap::new(), "session_ami", None).is_some());
    }

    #[test]
    fn fichier_des_comptes() {
        let d = std::env::temp_dir().join(format!("uca-comptes-{}", std::process::id()));
        let p = d.join("comptes.json");
        assert!(read_owners_at(&p).is_empty());
        write_owners_at(&p, &owners(&[("session_main", "moi@etu.uca.fr")]));
        assert_eq!(read_owners_at(&p).get("session_main").map(String::as_str), Some("moi@etu.uca.fr"));
        write_owners_at(&p, &HashMap::new());
        assert!(!p.exists());
        let _ = std::fs::remove_dir_all(&d);
    }
}
