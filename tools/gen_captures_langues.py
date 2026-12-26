"""Traduit les captures du tutoriel (vraies fenêtres Windows et Chrome en français) : <langue>/img/<nom>.webp.

Chaque texte est effacé avec la couleur du fond voisin puis réécrit dans la langue, à la même place, taille et couleur. Les flèches et
cercles rouges sont gardés. Zones : i18n/captures-zones.json ({image: [[x, y, largeur, hauteur, texte français], …]}, relevées par OCR) ;
textes : i18n/captures.txt. Windows seulement (police Segoe UI).

Usage : python -I -X utf8 tools/gen_captures_langues.py [image …]
"""
import json
import os
import re
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
LANGS = ["en", "es", "uk"]
ONLY = os.environ.get("CAPTURES_LANGUES", "").split()   # pour un essai rapide dans une seule langue
FONTS = {"n": "C:/Windows/Fonts/segoeui.ttf", "s": "C:/Windows/Fonts/seguisb.ttf", "b": "C:/Windows/Fonts/segoeuib.ttf"}
LIGHT = 1.22   # à l'écran, le texte paraît plus gras que dessiné : mesuré sur les textes maigres de l'Explorateur
# Boutons et titres centrés ; les autres textes partent du même bord gauche que le français.
CENTERED = set("""Installateur Windows|Installateur macOS|Installateur Linux|Quitter|Suivant|Retour|Installer|Parcourir...|Annuler|Exécuter|Extraire|Sélectionner un dossier|Charger l'extension non empaquetée|Empaqueter l'extension|Activer|Ouvrir|Épingler Chrome|Non connecté|C'est fait|Se connecter|Service d'authentification|Première connexion ?|Mot de passe oublié ?|LUN|MAR|MER|JEU|VEN|Lun|Mar|Mer|Jeu|Ven|Liste|Jour|3 jours|5 jours|6 jours|Semaine|Mois|Semaine du lundi 9 nov au dimanche 15 nov|Session expirée.|Veuillez vous reconnecter|Ton emploi du temps, tes notes et tes absences de l'UCA sont|maintenant à un clic. Le projet est gratuit, sans pub, fait par un|étudiant, et il vit grâce à vous.|Merci d'avoir installé My UCA !|version installée|Bienvenue : premiers pas|Tutoriel en images|Comment l'ajouter ?|En cours|Télécharger l'ex...|Tout|Action requise""".split("|"))
RIGHT = {"Nom :", "Éditeur :", "Type :", "De :"}
# Texte justifié de la page de connexion : la largeur ne donne pas la taille, la dernière ligne (non étirée) la donne.
JUSTIFIED = {"Pour des raisons de sécurité, veuillez vous déconnecter", "et fermer votre navigateur lorsque vous avez fini"}
LAST = "daccéder aux services authentifiés."
SOMETIMES = {"Mettre à jour", "Aide"}
UP = 3   # texte dessiné trois fois plus grand puis réduit : bords nets


def table():
    t = {}
    for line in (ROOT / "i18n" / "captures.txt").read_text(encoding="utf-8").split("\n"):
        if line and not line.startswith("#"):
            fr, *tr = line.split("|")
            t[fr] = tr
    return t


def size_unit(fr, i):
    """« 22,5 Ko » -> « 22.5 KB »."""
    m = re.fullmatch(r"([\d ,]+) ([KM])o", fr)
    return m and (m[1].replace(",", ".") if i == 0 else m[1]) + " " + (m[2] + "B" if i < 2 else {"K": "КБ", "M": "МБ"}[m[2]])


def font(kind, size):
    return ImageFont.truetype(FONTS[kind], max(4, round(size)))


def ink(kind, text):
    b = font(kind, 200).getbbox(text)
    return b[2] - b[0], b


def background(a, x0, y0, x1, y1):
    """Fond de la zone, ligne par ligne, lu entre les lettres : moitié gauche vers moitié droite (dégradés compris)."""
    z = a[y0:y1, x0:x1]
    q = (z // 12).astype(int)
    code = q[..., 0] * 1024 + q[..., 1] * 32 + q[..., 2]
    v, n = np.unique(code, return_counts=True)
    mode = np.median(z[code == v[n.argmax()]], axis=0)
    near = np.abs(z - mode).max(axis=2) < (26 if n.max() > z.shape[0] * z.shape[1] * 0.2 else 45)
    ring = ~near   # sans les pixels qui bordent les lettres : leur couleur est déjà mélangée
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (0, 2), (0, -2)):
        ring = ring | np.roll(~near, (dy, dx), (0, 1))
    near = near & ~ring if (near & ~ring).mean() > 0.12 else near
    n = min(10, max(2, z.shape[1] // 60))   # la zone est lue par tranches, puis lissée d'une tranche à l'autre
    edges = np.linspace(0, z.shape[1], n + 1).astype(int)
    cols = []
    for x, y in zip(edges[:-1], edges[1:]):
        rows = np.array([np.median(p[k], axis=0) if k.sum() > 3 else np.full(3, np.nan) for p, k in zip(z[:, x:y], near[:, x:y])])
        whole = np.nanmedian(rows, axis=0) if not np.isnan(rows).all() else mode
        cols.append(np.where(np.isnan(rows), whole, rows))
    cols, mid, at = np.stack(cols, axis=1), (edges[:-1] + edges[1:]) / 2, np.arange(z.shape[1])
    out = np.stack([[np.interp(at, mid, row[:, c]) for c in range(3)] for row in cols]).transpose(0, 2, 1)
    return out


def red(z):
    r, g, b = z[..., 0], z[..., 1], z[..., 2]
    m = (r > 150) & (r - g > 90) & (r - b > 70)
    n = m.copy()
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1)):
        n |= np.roll(m, (dy, dx), (0, 1))
    return n


def free(a, y0, y1, x, step, bg, limit):
    """Pixels libres (fond uni) à partir de la colonne x, dans le sens step."""
    n = 0
    while n < limit and 0 <= x + step * n < a.shape[1]:
        col = a[y0:y1, x + step * n]
        if (np.abs(col - bg).max(axis=1) > 26).mean() > 0.06:
            break
        n += 1
    return n


def translate(name, src, zones, tr, i):
    """Les textes passés derrière une fenêtre d'abord, puis tous les autres par-dessus."""
    im = Image.open(src).convert("RGB")
    a = np.asarray(im).astype(float)
    for pick in ([z for z in zones if len(z) > 5], [z for z in zones if len(z) == 5]):
        a = paint(im, a, pick, zones, tr, i)
    return Image.fromarray(a.clip(0, 255).astype("uint8"))


def uncover(o, x0, y0, x1, y1, hide):
    """Prolonge le fond du texte sous la fenêtre qui le couvre, pour lire la bonne couleur."""
    for hx, hy, hw, hh in hide:
        if y0 < hy < y1 and hy - y0 >= 4:
            o[hy - 1:y1, max(x0, hx - 1):min(x1, hx + hw)] = o[hy - 2, max(x0, hx - 1):min(x1, hx + hw)]
        elif x0 < hx < x1:
            o[y0:y1, hx - 1:x1] = o[y0:y1, hx - 2:hx - 1]


def paint(im, a, pick, zones, tr, i):
    shown = a.copy()
    orig = a.copy()
    for x, y, w, h, fr, *hide in pick:
        uncover(orig, max(0, x - 2), max(0, y - 3), min(im.width, x + w + 3), min(im.height, y + h + 4), hide)
    todo = []
    for x, y, w, h, fr, *hide in pick:   # hide : fenêtre posée devant le texte [x, y, largeur, hauteur]
        out = size_unit(fr, i) or tr[fr][i]
        clip = fr.startswith("~")
        text = fr.lstrip("~")
        if out == text:
            continue
        x0, y0, x1, y1 = max(0, x - 2), max(0, y - 3), min(im.width, x + w + 3), min(im.height, y + h + 4)
        bg = background(orig, x0, y0, x1, y1)
        zone = orig[y0:y1, x0:x1]
        dist = np.abs(zone - bg).max(axis=2)
        keep = red(zone) & (red(bg[None].reshape(bg.shape)) == False)   # noqa: E712
        d = np.where(keep, 0, dist)
        top = d >= max(30, np.percentile(d, 97) * 0.92)
        color = np.median(zone[top], axis=0) if top.any() else np.array([0, 0, 0])
        # Graisse : celle dont l'encre ressemble le plus à l'original, à largeur égale.
        cover = (d / max(1, np.abs(color - np.median(bg.reshape(-1, 3), axis=0)).max())).clip(0, 1).sum()
        best = None
        for kind in FONTS:
            size = 200 * w / max(1, ink(kind, text)[0])
            f = font(kind, size * UP)
            b = f.getbbox(text)
            t = Image.new("L", (b[2] + 4, b[3] + 4)); ImageDraw.Draw(t).text((0, 0), text, font=f, fill=255)
            c = np.asarray(t).sum() / 255 / UP ** 2 * LIGHT
            if best is None or abs(c - cover) < best[0]:
                best = (abs(c - cover), kind, size)
        kind, size = "n" if clip else best[1], min(best[2], h * 1.5)
        if text in JUSTIFIED:
            kind, size = "n", 200 * next(q[2] for q in zones if q[4] == LAST) / ink("n", LAST)[0]
        flat = np.median(bg.reshape(-1, 3), axis=0)
        r = free(orig, y0 + 1, y1 - 1, x1, 1, flat, 700)
        left = free(orig, y0 + 1, y1 - 1, x0 - 1, -1, flat, 400)
        todo.append((x0, y0, x1, y1, bg, keep, text, out, clip, color, kind, size, r, left, x, y, w, h, hide))
    for t in todo:
        x0, y0, x1, y1, bg, keep = t[:6]
        a[y0:y1, x0:x1] = np.where(keep[..., None], orig[y0:y1, x0:x1], bg)
    boxes = [(t[0], t[1], t[2], t[3]) for t in todo]
    for x0, y0, x1, y1, bg, keep, text, out, clip, color, kind, size, r, left, x, y, w, h, hide in todo:
        for bx0, by0, bx1, by1 in boxes:   # ne pas déborder sur le texte voisin de la même ligne
            if bx0 >= x1 - 2 and by0 < y1 - 3 and by1 > y0 + 3:
                r = min(r, max(0, bx0 - x1 - 6))
        center = text in CENTERED or (text in SOMETIMES and abs(left - r) < 6)
        right = text in RIGHT
        room = w + (max(0, left - 8) if right else 2 * min(left, r) - 14 if center else 0 if clip else max(0, r - 8))
        room = max(room, w)
        need, size0 = size * ink(kind, out)[0] / 200, size
        if not clip and need > room:
            size = max(size * room / need, size * 0.72)
        f = font(kind, size * UP)
        ref = f.getbbox(text)
        b = f.getbbox(out)
        layer = Image.new("L", (b[2] - b[0] + 6 * UP, round(size * UP * 1.6)))
        base = f.getmetrics()[0]
        ImageDraw.Draw(layer).text((-b[0] + UP, 0), out, font=f, fill=255)
        tw, th = layer.width / UP, layer.height / UP
        real = (b[2] - b[0]) / UP
        if not clip and real > room:
            tw *= room / real; real = room
        layer = layer.resize((max(1, round(tw)), max(1, round(th))), Image.LANCZOS)
        # Ligne de base : le haut de l'encre du texte français tombe en haut de sa zone.
        full = font(kind, (size0 if text in JUSTIFIED else best_size(kind, text, w, h)) * UP)
        top = y - full.getbbox(text)[1] / UP + (full.getmetrics()[0] - base) / UP
        px = x + w / 2 - real / 2 if center else x + w - real if right else x
        px, py = round(px - 1), round(top)
        m = np.asarray(layer).astype(float) / 255
        if clip:
            m = m[:, :max(1, x1 - 1 - px)]
        sy, sx = max(0, -py), max(0, -px)
        ey, ex = min(m.shape[0], a.shape[0] - py), min(m.shape[1], a.shape[1] - px)
        m = m[sy:ey, sx:ex, None]
        spot = a[py + sy:py + ey, px + sx:px + ex]
        hold = red(orig[py + sy:py + ey, px + sx:px + ex])[..., None] & (not red(color[None, None])[0, 0]) & (red(bg).mean() < 0.5)
        a[py + sy:py + ey, px + sx:px + ex] = np.where(hold, spot, spot * (1 - m) + color * m)
        for hx, hy, hw, hh in hide:
            X0, Y0 = max(hx, min(x0, px) - 4), max(hy, min(y0, py) - 4)
            X1, Y1 = min(hx + hw, max(x1, px + ex) + 4), min(hy + hh, max(y1, py + ey) + 4)
            if X1 > X0 and Y1 > Y0:
                a[Y0:Y1, X0:X1] = shown[Y0:Y1, X0:X1]
    return a


def best_size(kind, text, w, h):
    return min(200 * w / max(1, ink(kind, text)[0]), h * 1.5)


def job(arg):
    name, zones = arg
    tr = table()
    src = ROOT / "aide-install" / "img" / f"{name}.webp"
    src = src if src.exists() else ROOT / "extension" / "tuto" / f"{name}.webp"
    for i, lang in enumerate(LANGS):
        if ONLY and lang not in ONLY:
            continue
        d = ROOT / lang / "img"
        d.mkdir(parents=True, exist_ok=True)
        translate(name, src, zones, tr, i).save(d / f"{name}.webp", quality=82, method=4)
    return name


def main():
    zones = json.loads((ROOT / "i18n" / "captures-zones.json").read_text(encoding="utf-8"))
    want = sys.argv[1:] or list(zones)
    with ProcessPoolExecutor(min(6, os.cpu_count() or 2)) as ex:
        for n in ex.map(job, [(n, zones[n]) for n in want]):
            print("OK  ", n)


if __name__ == "__main__":
    main()
