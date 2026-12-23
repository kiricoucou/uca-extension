//! Mise à jour de l'application de bureau, même principe que l'extension et l'app Android :
//! on compare à version.json publié sur le site. Pas d'installation silencieuse : on prévient et
//! on ouvre la page de téléchargement (la personne garde la main, comme le bouton « Mettre à jour »
//! de l'extension ; la feuille « Nouvelle version disponible » est affichée par app/shell.js au démarrage). Tant que version.json ne porte pas `desktop_version`, l'application se
//! considère à jour (rien n'est annoncé pour une version qui n'existe pas encore).
use crate::CURRENT_VERSION;
use base64::Engine;
use ring::{digest, signature};
use serde_json::json;
use std::time::Duration;

const VERSION_URL: &str = "https://kiricoucou.github.io/uca-extension/version.json";
const SIGNATURE_URL: &str = "https://kiricoucou.github.io/uca-extension/version.json.sig";
/// Clé publique du projet (SPKI, la même que dans core/annonces.js).
const PUBLIC_KEY: &str = "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAonKu45jPQjfHM+Cd9QAjIvEnRkG3SJP1W88Ok0OLyWR7K7DlwVxBPxz1WhEeKrNWyVVf5blUe4+4iiU9gLVDo55T+k8oVp3x14sblS09oN7QE/dTKeGS3GfKF0oTYZAcAwlj6BQadjfyAhf98rimDdt8EdyCGzEO5+yyxVsCwIkBlzvbCPAZvzQWioIzY4hhuYGaYGNpqTnGWnb2BjGOWCsgEGJLFqWknSvkdHEmh+jZQBzGYGmXhetAeJHe4yAw5SaTsi92P9FwFJ46C1+ICnVI/7QnpBYp6pDJ93biCpOoiyICRTcnhTDKtV2gc3REw1paQAauM03nyHGo8b33UQIDAQAB";
pub const DOWNLOAD_PAGE: &str = "https://kiricoucou.github.io/uca-extension/telecharger/";

fn installer_field() -> &'static str {
    if cfg!(target_os = "windows") {
        "desktop_windows_url"
    } else if cfg!(target_os = "macos") {
        "desktop_macos_url"
    } else {
        "desktop_linux_url"
    }
}

/// « 1.2.10 » > « 1.2.9 » : comparaison numérique champ par champ (pas alphabétique).
pub fn is_newer(latest: &str, current: &str) -> bool {
    let parse = |s: &str| -> Vec<u64> { s.trim_start_matches('v').split('.').map(|p| p.trim().parse().unwrap_or(0)).collect() };
    let (a, b) = (parse(latest), parse(current));
    for i in 0..a.len().max(b.len()) {
        let (x, y) = (a.get(i).copied().unwrap_or(0), b.get(i).copied().unwrap_or(0));
        if x != y {
            return x > y;
        }
    }
    false
}

/// Une adresse de téléchargement n'est suivie que si elle est en https sur le site du projet ou GitHub.
pub fn is_trusted_download(raw: &str) -> bool {
    match url::Url::parse(raw) {
        Ok(u) if u.scheme() == "https" => {
            match u.host_str() {
                Some("kiricoucou.github.io") => u.path().starts_with("/uca-extension/"),
                Some("github.com") | Some("raw.githubusercontent.com") => u.path().starts_with("/kiricoucou/uca-extension/"),
                _ => false,
            }
        }
        _ => false,
    }
}

/// version.json signé par le projet (« UCA-VER-V1:<sha256> », contenu en fins de ligne LF) ?
fn is_signed(body: &[u8], signature: &str) -> bool {
    let b64 = &base64::engine::general_purpose::STANDARD;
    let (Ok(spki), Ok(sig)) = (b64.decode(PUBLIC_KEY), b64.decode(signature.trim())) else { return false };
    // ring attend la clé RSA seule : l'en-tête SPKI d'une clé de 2048 bits fait 24 octets.
    let Some(key) = spki.get(24..) else { return false };
    let lf: Vec<u8> = body.iter().copied().filter(|b| *b != b'\r').collect();
    let hex: String = digest::digest(&digest::SHA256, &lf).as_ref().iter().map(|b| format!("{b:02x}")).collect();
    signature::UnparsedPublicKey::new(&signature::RSA_PKCS1_2048_8192_SHA256, key).verify(format!("UCA-VER-V1:{hex}").as_bytes(), &sig).is_ok()
}

async fn fetch_info() -> Result<serde_json::Value, String> {
    let client = reqwest::Client::builder().timeout(Duration::from_secs(15)).build().map_err(|e| e.to_string())?;
    let offline = |_| "Site injoignable (es-tu connecté à Internet ?).".to_string();
    let unreadable = |_| "Réponse du site illisible.".to_string();
    let raw = client.get(VERSION_URL).send().await.map_err(offline)?.bytes().await.map_err(unreadable)?;
    let sig = client.get(SIGNATURE_URL).send().await.map_err(offline)?.text().await.map_err(unreadable)?;
    // Un version.json falsifié ne doit bloquer personne : sans signature du projet, il est ignoré.
    if !is_signed(&raw, &sig) {
        return Err("Informations de mise à jour non signées : ignorées.".to_string());
    }
    let body: serde_json::Value = serde_json::from_slice(&raw).map_err(|_| "Réponse du site illisible.".to_string())?;
    let latest = body.get("desktop_version").and_then(|v| v.as_str()).unwrap_or(CURRENT_VERSION).to_string();
    let url = body.get(installer_field()).and_then(|v| v.as_str()).filter(|u| is_trusted_download(u)).unwrap_or(DOWNLOAD_PAGE).to_string();
    Ok(json!({ "current": CURRENT_VERSION, "latest": latest, "available": is_newer(&latest, CURRENT_VERSION), "url": url }))
}

/// Appelée par la page Compte (« Rechercher une mise à jour »).
#[tauri::command]
pub async fn check_update() -> Result<serde_json::Value, String> {
    fetch_info().await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn versions() {
        assert!(is_newer("1.0.10", "1.0.9"));
        assert!(is_newer("v2.0", "1.9.9"));
        assert!(!is_newer("1.0.0", "1.0.0"));
        assert!(!is_newer("0.9", "1.0.0"));
    }
    #[test]
    fn version_signee() {
        let body = include_bytes!("../../../../version.json");
        let sig = include_str!("../../../../version.json.sig");
        assert!(is_signed(body, sig));
        let mut forged = body.to_vec();
        forged[10] ^= 1;
        assert!(!is_signed(&forged, sig));
        assert!(!is_signed(body, ""));
        // La signature des annonces ne vaut pas pour version.json.
        assert!(!is_signed(body, include_str!("../../../../annonces.json.sig")));
    }
    #[test]
    fn telechargements_sur() {
        assert!(is_trusted_download("https://kiricoucou.github.io/uca-extension/x.exe"));
        assert!(!is_trusted_download("http://kiricoucou.github.io/x.exe"));
        assert!(!is_trusted_download("https://evil.example/x.exe"));
        assert!(!is_trusted_download("https://kiricoucou.github.io.evil.example/x.exe"));
    }
}
