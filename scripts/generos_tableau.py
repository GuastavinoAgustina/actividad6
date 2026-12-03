"""Genera CSVs por género para Tableau (gráfico de pendiente y dispersión).

Uso:
  python scripts/generos_tableau.py          -> base chica (data/games.js), archivos tableau/*.csv
  python scripts/generos_tableau.py grande   -> archive/backloggd_games.csv, archivos tableau/*_grande.csv
"""
import ast, csv, json, sys, statistics as st
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MIN_JUEGOS = 20
DESTACADOS = {"Visual Novel", "Adventure", "Shooter"}

GRANDE = len(sys.argv) > 1 and sys.argv[1] == "grande"
SUF = "_grande" if GRANDE else ""


def num(s):
    """'21K' -> 21000, '1.2M' -> 1200000."""
    s = str(s).strip()
    mult = {"K": 1_000, "M": 1_000_000}.get(s[-1:], 1)
    try:
        return int(round(float(s.rstrip("KM")) * mult))
    except ValueError:
        return None


def num_rating(s):
    try:
        return float(s)
    except ValueError:  # vacío o 'N/A'
        return None


def cargar_grande():
    juegos, vistos = [], set()
    with open(ROOT / "archive/backloggd_games.csv", encoding="utf-8", newline="") as fh:
        for r in csv.DictReader(fh):
            clave = (r["Title"], r["Release_Date"])
            if clave in vistos:  # la base trae filas repetidas
                continue
            vistos.add(clave)
            try:
                generos = list(dict.fromkeys(ast.literal_eval(r["Genres"])))
            except (ValueError, SyntaxError):
                generos = []
            juegos.append({"g": generos, "r": num_rating(r["Rating"]), "p": num(r["Plays"])})
    return juegos


if GRANDE:
    games = cargar_grande()
else:
    src = (ROOT / "data/games.js").read_text(encoding="utf-8")
    games = json.loads(src[src.index("["):src.rindex("]") + 1])

media_global = st.mean(g["r"] for g in games if g.get("r") is not None)
por_genero = defaultdict(list)
for g in games:
    for genero in g["g"]:
        por_genero[genero].append(g)

filas = []
for genero, js in por_genero.items():
    ratings = [g["r"] for g in js if g.get("r") is not None]
    filas.append({
        "genero": genero,
        "juegos": len(js),
        "juegos_con_rating": len(ratings),
        "jugadas_total": sum(g.get("p") or 0 for g in js),
        "rating_promedio": round(st.mean(ratings), 3) if ratings else None,
        "rating_mediana": round(st.median(ratings), 3) if ratings else None,
    })

# Se exige un mínimo de juegos CON rating para que el promedio sea confiable.
incl = [f for f in filas if f["juegos_con_rating"] >= MIN_JUEGOS]
n_incl = len(incl)
# Puesto 1 = el mayor. Empates se desempatan por cantidad de juegos.
for campo, clave in [("puesto_cantidad", lambda f: (-f["juegos"], f["genero"])),
                     ("puesto_jugadas", lambda f: (-f["jugadas_total"], f["genero"])),
                     ("puesto_rating", lambda f: (-f["rating_promedio"], -f["juegos"], f["genero"]))]:
    for i, f in enumerate(sorted(incl, key=clave), 1):
        f[campo] = i

for f in filas:
    f["incluido"] = "Sí" if f["juegos_con_rating"] >= MIN_JUEGOS else "No"
    f["destacado"] = "Sí" if f["genero"] in DESTACADOS else "No"
    if f["rating_promedio"] is None:
        f["diferencia_vs_media"] = f["sobre_la_media"] = f["etiqueta_rating"] = None
    else:
        f["diferencia_vs_media"] = round(f["rating_promedio"] - media_global, 3)
        f["sobre_la_media"] = "Sí" if f["diferencia_vs_media"] > 0 else "No"
        f["etiqueta_rating"] = f"{f['rating_promedio']:.2f}".replace(".", ",")
    f["cambio_de_puesto"] = (f["puesto_cantidad"] - f["puesto_rating"]) if "puesto_rating" in f else None
    c = f["cambio_de_puesto"]
    # Sube = mejor puesto en rating que en cantidad (en el slope la línea va hacia arriba).
    f["tendencia"] = None if c is None else ("Sube" if c > 0 else "Baja" if c < 0 else "Igual")
    f["media_global"] = round(media_global, 3)

cols = ["genero", "juegos", "juegos_con_rating", "jugadas_total", "rating_promedio", "rating_mediana",
        "media_global", "diferencia_vs_media", "sobre_la_media", "puesto_cantidad", "puesto_jugadas",
        "puesto_rating", "cambio_de_puesto", "tendencia", "incluido", "destacado", "etiqueta_rating"]
out = ROOT / "tableau"
out.mkdir(exist_ok=True)
with open(out / f"generos{SUF}.csv", "w", newline="", encoding="utf-8") as fh:
    w = csv.DictWriter(fh, fieldnames=cols)
    w.writeheader()
    for f in sorted(filas, key=lambda f: -f["juegos"]):
        w.writerow({c: f.get(c) for c in cols})

# Formato largo para el gráfico de pendiente: 2 filas por género (una por columna del slope).
with open(out / f"generos_pendiente{SUF}.csv", "w", newline="", encoding="utf-8") as fh:
    w = csv.writer(fh)
    w.writerow(["genero", "lado", "orden_lado", "puesto", "valor", "etiqueta", "rating_promedio",
                "juegos", "cambio_de_puesto", "tendencia", "destacado"])
    for f in sorted(incl, key=lambda f: f["puesto_cantidad"]):
        base = [f["rating_promedio"], f["juegos"], f["cambio_de_puesto"], f["tendencia"], f["destacado"]]
        w.writerow([f["genero"], "Más producidos", 1, f["puesto_cantidad"], f["juegos"],
                    f"{f['genero']} ({f['juegos']})"] + base)
        w.writerow([f["genero"], "Mejor valorados", 2, f["puesto_rating"], f["rating_promedio"],
                    f"{f['genero']} ({f['etiqueta_rating']})"] + base)

print(f"{len(games)} juegos, {len(filas)} géneros, {n_incl} incluidos, media global {media_global:.3f}")


# Variante del slope: columna izquierda ordenada por jugadas (mismas columnas que generos_pendiente.csv).
def fmt_jugadas(n):
    if n >= 1_000_000:
        return f"{n / 1_000_000:.1f} M".replace(".", ",")
    return f"{round(n / 1000)} mil"

with open(out / f"generos_pendiente_jugadas{SUF}.csv", "w", newline="", encoding="utf-8") as fh:
    w = csv.writer(fh)
    w.writerow(["genero", "lado", "orden_lado", "puesto", "valor", "etiqueta", "rating_promedio",
                "juegos", "jugadas_total", "cambio_de_puesto", "tendencia", "destacado"])
    for f in sorted(incl, key=lambda f: f["puesto_jugadas"]):
        c = f["puesto_jugadas"] - f["puesto_rating"]
        tend = "Sube" if c > 0 else "Baja" if c < 0 else "Igual"
        base = [f["rating_promedio"], f["juegos"], f["jugadas_total"], c, tend, f["destacado"]]
        w.writerow([f["genero"], "Más jugados", 1, f["puesto_jugadas"], f["jugadas_total"],
                    f"{f['genero']} ({fmt_jugadas(f['jugadas_total'])})"] + base)
        w.writerow([f["genero"], "Mejor valorados", 2, f["puesto_rating"], f["rating_promedio"],
                    f"{f['genero']} ({f['etiqueta_rating']})"] + base)
