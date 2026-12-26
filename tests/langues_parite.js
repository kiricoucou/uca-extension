/* Phrases de contrôle pour LangEngineTest (Android) : le moteur natif doit traduire comme core/lang.js.
   Usage : node tests/langues_parite.js  (écrit uca-lang-parite.tsv dans le dossier temporaire), puis gradlew testQaUnitTest. */
const fs = require("fs"), path = require("path"), os = require("os"), vm = require("vm");
const root = path.join(__dirname, "..");
const box = { self: {}, navigator: { language: "fr" }, chrome: {}, console };
vm.runInNewContext(fs.readFileSync(path.join(root, "core/lang.js"), "utf8"), box);
const L = box.self.UCA_LANG, out = [];
for (const l of ["en", "es", "uk"]) {
  const t = fs.readFileSync(path.join(root, `core/lang-${l}.js`), "utf8"), d = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1));
  L.add(l, d); const tr = L.make(l);
  Object.keys(d).forEach((k, i) => { let n = 0; const s = k.replace(/#/g, () => String([1, 3, 12, 5][(i + n++) % 4])).replace(/¤/g, () => ["R1.01", "Notes", "2", "lundi 9 novembre"][(i + n++) % 4]); if (!/[\t\n]/.test(s)) out.push([l, s, tr(s)].join("\t")); });
}
fs.writeFileSync(path.join(os.tmpdir(), "uca-lang-parite.tsv"), out.join("\n"));
console.log(out.length + " phrases");
