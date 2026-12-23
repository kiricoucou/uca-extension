/* Vérifie, avec la clé publique embarquée, que annonces.json et version.json portent une signature valable : un fichier modifié
   sans être resigné serait ignoré par toutes les applications. Usage : node tests/signatures.js */
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const root = path.join(__dirname, "..");
const spki = fs.readFileSync(path.join(root, "core/annonces.js"), "utf8").match(/PUBLIC_KEY = "([A-Za-z0-9+/=]+)"/)[1];
const key = crypto.createPublicKey({ key: Buffer.from(spki, "base64"), format: "der", type: "spki" });
let bad = 0;
for (const [file, domain] of [["annonces.json", "UCA-ANN-V1:"], ["version.json", "UCA-VER-V1:"]]) {
  const lf = Buffer.from(fs.readFileSync(path.join(root, file)).filter((b) => b !== 13));
  const msg = domain + crypto.createHash("sha256").update(lf).digest("hex");
  let ok = false;
  try { ok = crypto.verify("RSA-SHA256", Buffer.from(msg), key, Buffer.from(fs.readFileSync(path.join(root, file + ".sig"), "utf8").trim(), "base64")); } catch (e) { /* signature absente */ }
  console.log((ok ? "PASS " : "FAIL ") + "signature de " + file);
  if (!ok) bad++;
}
process.exit(bad ? 1 : 0);
