/* Plusieurs comptes dans l'app web (PWA, iPhone, navigateur) : chaque compte garde ses données à part.
   Les données du compte actif restent dans les clés habituelles ; les autres sont rangées dans uca_profile_data_<id>.
   L'app web ne se connecte pas elle-même : on remplit chaque compte par import (lien, QR, fichier) depuis l'extension.
   Aucun mot de passe ni cookie n'est conservé. Même format que background.js de l'extension. */
(function (root) {
"use strict";
const KEYS = ["uca_events", "uca_last_sync", "uca_notes", "uca_grade_notes", "uca_absences", "uca_absences_sync", "uca_absence_track", "uca_notebook", "uca_notebook_colors",
  "uca_releve_notes", "uca_releve_notes_sync", "uca_notes_seen", "uca_notes_viewed", "uca_moodle", "uca_moodle_all", "uca_moodle_report", "uca_moodle_checkpoint",
  "uca_moodle_progress", "uca_notes_history", "uca_tasks", "uca_moodle_tasks_seen", "uca_absence_alert", "uca_edt_changes", "uca_activity", "uca_activity_seen",
  "uca_activity_dismissed", "uca_notif_targets", "uca_scales", "uca_class_events", "uca_class_diff", "uca_my_groups", "uca_class_sync", "uca_ade_url", "uca_scrape_issues",
  "uca_app_imported_at", "uca_app_exported_at", "uca_simulation"];
const MAX = 8;
const slot = (id) => "uca_profile_data_" + id;
const store = () => chrome.storage.local;
const clean = (n, fb) => String(n == null ? "" : n).replace(/\s+/g, " ").trim().slice(0, 40) || fb;

async function state() {
  const { uca_profiles, uca_active_profile } = await store().get(["uca_profiles", "uca_active_profile"]);
  let list = Array.isArray(uca_profiles) ? uca_profiles.filter((p) => p && typeof p.id === "string") : [];
  let active = uca_active_profile;
  if (!list.length) { list = [{ id: "p1", name: "Compte 1" }]; active = "p1"; await store().set({ uca_profiles: list, uca_active_profile: active }); }
  else if (!list.some((p) => p.id === active)) { active = list[0].id; await store().set({ uca_active_profile: active }); }
  return { list, active };
}
async function activate(id, list, from) {
  const data = await store().get(KEYS);
  await store().set({ [slot(from)]: data });
  const { [slot(id)]: saved } = await store().get(slot(id));
  await store().remove(KEYS);
  if (saved && typeof saved === "object") await store().set(saved);
  await store().remove(slot(id));
  await store().set({ uca_profiles: list, uca_active_profile: id });
}
async function api(msg) {
  const { list, active } = await state();
  const find = (id) => list.find((p) => p.id === id);
  switch (msg.action) {
    case "list": return { ok: true, list, active };
    case "add": {
      if (list.length >= MAX) return { ok: false, error: MAX + " comptes au maximum." };
      let n = 1; while (find("p" + n)) n++;
      const id = "p" + n, next = list.concat({ id, name: clean(msg.name, "Compte " + (list.length + 1)) });
      await activate(id, next, active);
      return { ok: true, list: next, active: id };
    }
    case "switch": {
      if (!find(msg.id) || msg.id === active) return { ok: false, error: "Compte introuvable." };
      await activate(msg.id, list, active);
      return { ok: true, list, active: msg.id };
    }
    case "rename": {
      if (!find(msg.id)) return { ok: false, error: "Compte introuvable." };
      const next = list.map((p) => p.id === msg.id ? { id: p.id, name: clean(msg.name, p.name) } : p);
      await store().set({ uca_profiles: next });
      return { ok: true, list: next, active };
    }
    case "delete": {
      if (!find(msg.id) || list.length < 2) return { ok: false, error: "Il faut garder au moins un compte." };
      const next = list.filter((p) => p.id !== msg.id);
      if (msg.id === active) {
        await activate(next[0].id, next, active);
        await store().remove(slot(active));
        return { ok: true, list: next, active: next[0].id };
      }
      await store().remove(slot(msg.id));
      await store().set({ uca_profiles: next });
      return { ok: true, list: next, active };
    }
    default: return { ok: false, error: "Action inconnue." };
  }
}
root.UCA_PROFILES = { KEYS, call: (msg) => api(msg).catch((e) => ({ ok: false, error: String((e && e.message) || e) })) };
})(typeof self !== "undefined" ? self : this);
