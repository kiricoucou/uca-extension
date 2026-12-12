/* « Me connecter à Moodle » dans l'extension : petite fenêtre par-dessus l'agenda, fermée une fois connecté.
   Seul le bloc de connexion de background.js est exécuté, avec un navigateur factice.
   Usage : node tests/moodle_connexion.js */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const source = fs.readFileSync(path.join(__dirname, "..", "background.js"), "utf8").replace(/\r\n/g, "\n");
const start = source.indexOf("const MOODLE_LOGIN_WAIT_MS");
const end = source.indexOf('if (!msg || msg.type !== "UCA_MOODLE_SYNC")');
const block = source.slice(start, source.lastIndexOf("chrome.runtime.onMessage.addListener", end));
const BASE = "https://moodle.example";
let passed = 0, total = 0;
function check(name, ok, detail) {
  total++;
  if (ok) passed++;
  console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : " — " + JSON.stringify(detail)));
}

function browser(withWindows) {
  const log = [], store = {}, listeners = {};
  let next = 1;
  const event = (name) => ({ addListener: (fn) => { listeners[name] = fn; } });
  const chrome = {
    storage: { local: {
      get: async (k) => ({ [k]: store[k] }),
      set: async (o) => { Object.assign(store, o); },
      remove: async (k) => { delete store[k]; } } },
    runtime: { onMessage: event("message") },
    tabs: {
      create: async (o) => { const id = next++; log.push(["tab", o.url]); return { id }; },
      remove: async (id) => { log.push(["close", id]); },
      onUpdated: event("updated"), onRemoved: event("removed") },
  };
  if (withWindows) chrome.windows = {
    create: async (o) => { const id = next++; log.push(["window", o.url, o.type, o.width, o.height]); return { id: 100 + id, tabs: [{ id }] }; },
    update: async (id, o) => { log.push(["focus", id, o.focused]); },
  };
  const context = {
    chrome, URL, Date, console, manualSync: false, moodleBases: () => [BASE], diag: async () => {},
    syncMoodleQuietly: async () => { log.push(["search"]); },
    // Ajoutés au bloc en 1.48.0 : session Moodle lue, verrou « Mise à jour obligatoire », compte secondaire.
    hasMoodleSession: async () => true, inStore: async (o) => o, updateLocked: false, isSecondaryProfile: async () => false, syncInProgress: false, verrouExemptTabs: new Set() };
  vm.createContext(context);
  vm.runInContext(block, context);
  const click = () => new Promise((resolve) => listeners.message({ type: "UCA_MOODLE_LOGIN" }, {}, resolve));
  const arrive = async (tabId, url) => { listeners.updated(tabId, { status: "complete" }, { url }); await new Promise((r) => setTimeout(r, 20)); };
  return { log, store, click, arrive };
}

(async () => {
  let b = browser(true);
  let answer = await b.click();
  check("PC : petite fenêtre par-dessus, même format que la synchronisation",
    answer.ok && JSON.stringify(b.log) === JSON.stringify([["window", BASE + "/login/index.php", "popup", 480, 700]]), b.log);
  await b.click();
  check("deuxième clic : la même fenêtre revient devant", b.log.length === 2 && b.log[1][0] === "focus", b.log);
  const tabId = b.store.uca_moodle_login.tabId;
  await b.arrive(tabId, BASE + "/login/index.php");
  check("page de connexion : la fenêtre reste ouverte", !b.log.some((l) => l[0] === "close"), b.log);
  await b.arrive(tabId, "https://autre.example/cas/login");
  check("passage par la connexion UCA : la fenêtre reste ouverte", !b.log.some((l) => l[0] === "close"), b.log);
  await b.arrive(tabId, BASE + "/my/");
  check("connecté : la fenêtre se ferme puis la recherche démarre",
    JSON.stringify(b.log.slice(2).map((l) => l[0])) === '["close","search"]' && !b.store.uca_moodle_login, b.log);

  b = browser(false);
  answer = await b.click();
  check("sans API de fenêtres (Firefox pour Android) : onglet", answer.ok && b.log[0][0] === "tab", b.log);
  await b.arrive(b.store.uca_moodle_login.tabId, BASE + "/my/");
  check("sans fenêtres : l'onglet reste ouvert et la recherche démarre",
    JSON.stringify(b.log.slice(1).map((l) => l[0])) === '["search"]', b.log);

  console.log(`\n${passed}/${total} vérifications OK`);
  process.exit(passed === total ? 0 : 1);
})();
