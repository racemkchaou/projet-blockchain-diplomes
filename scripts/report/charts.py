"""Graphiques du rapport, tracés à partir de results/*.json. Usage : python scripts/report/charts.py"""
import json, pathlib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.ticker import FuncFormatter

ROOT = pathlib.Path(__file__).resolve().parents[2]
RES, OUT = ROOT / "results", ROOT / "docs" / "figures"
OUT.mkdir(parents=True, exist_ok=True)
load = lambda n: json.loads((RES / n).read_text(encoding="utf8"))
INK, SOFT, GRID, BLUE, ORANGE = "#191919", "#666666", "#e4e4e4", "#257de0", "#f47230"
plt.rcParams.update({"font.family": "Segoe UI", "font.size": 10, "text.color": INK, "axes.edgecolor": GRID, "axes.labelcolor": SOFT,
    "xtick.color": SOFT, "ytick.color": SOFT, "axes.spines.top": False, "axes.spines.right": False, "axes.spines.left": False,
    "axes.grid": True, "axes.grid.axis": "y", "grid.color": GRID, "grid.linewidth": .8, "axes.axisbelow": True, "svg.fonttype": "path"})
fr = FuncFormatter(lambda v, _: f"{v:,.0f}".replace(",", "\u202f"))
fmt = lambda v, d=0: f"{v:,.{d}f}".replace(",", "\u202f").replace(".", ",")
def save(fig, name): fig.tight_layout(); fig.savefig(OUT / name); plt.close(fig)

pow_, poa, gas = load("consensus-pow.json"), load("consensus-poa.json"), load("gas-poa.json")

# 1. Gas total : deux petits graphiques, car les échelles diffèrent d'un facteur 50
rows = [r for r in gas["rows"]]
n = [r["n"] for r in rows]
fig, ax = plt.subplots(figsize=(6.6, 3.3))
ax.plot(n, [r["individualTotal"] for r in rows], color=BLUE, lw=2, marker="o", ms=8, mec="white", mew=2, label="Émissions individuelles")
ax.plot(n, [r["batchTotal"] for r in rows], color=ORANGE, lw=2, marker="o", ms=8, mec="white", mew=2, label="Un lot (racine de Merkle)")
ax.annotate(fmt(rows[-1]["individualTotal"]), (n[-1], rows[-1]["individualTotal"]), xytext=(8, -3), textcoords="offset points")
ax.annotate(fmt(rows[-1]["batchTotal"]), (n[-1], rows[-1]["batchTotal"]), xytext=(8, -3), textcoords="offset points")
ax.set(xlabel="Nombre de diplômes de la promotion", ylabel="Gas consommé", xlim=(0, 118), ylim=(0, None)); ax.yaxis.set_major_formatter(fr); ax.legend(frameon=False, loc="upper left")
save(fig, "gas.svg")

# 2. Intervalles entre blocs : chaque point est une mesure
import random; random.seed(1)
fig, ax = plt.subplots(figsize=(6.6, 2.5))
for y, (d, c, name) in enumerate([(poa, ORANGE, "PoA (Clique)"), (pow_, BLUE, "PoW")]):
    v = d["raw"]["intervals"]
    ax.scatter(v, [y + random.uniform(-.17, .17) for _ in v], s=42, color=c, alpha=.75, ec="white", lw=1)
    m = d["blockTime"]["mean"]
    ax.plot([m, m], [y - .3, y + .3], color=INK, lw=2)
    ax.annotate(f"moyenne {fmt(m, 1)} s", (m, y + .33), ha="left", va="bottom", fontsize=9)
ax.set(yticks=[0, 1], yticklabels=["PoA (Clique)", "PoW"], xlabel="Secondes entre deux blocs consécutifs", ylim=(-.5, 1.65), xlim=(0, None))
ax.grid(axis="y", visible=False); ax.grid(axis="x", visible=True); ax.tick_params(axis="y", labelcolor=INK, length=0)
save(fig, "blocs.svg")

# 3. CPU par noeud
fig, ax = plt.subplots(figsize=(6.6, 2.9))
names = ["Université", "Ministère", "Vérificateur"]
for k, (d, c, name) in enumerate([(pow_, BLUE, "PoW"), (poa, ORANGE, "PoA (Clique)")]):
    x = [i + (k - .5) * .2 for i in range(3)]; m = [e["cpu"]["mean"] for e in d["cpu"]]
    ax.bar(x, m, .18, color=c, label=name)
    for xi, mi in zip(x, m): ax.annotate(fmt(mi, 1), (xi, mi), xytext=(0, 3), textcoords="offset points", ha="center", fontsize=9)
ax.set(xticks=range(3), xticklabels=names, ylabel="% d'un cœur logique", ylim=(0, 125)); ax.tick_params(axis="x", labelcolor=INK, length=0); ax.legend(frameon=False, ncol=2, loc="upper right")
save(fig, "cpu.svg")

# 4. Délais de confirmation
fig, ax = plt.subplots(figsize=(6.6, 2.5))
for y, (d, c) in enumerate([(poa, ORANGE), (pow_, BLUE)]):
    v = d["raw"]["delays"]; m = d["confirmation"]["mean"]
    ax.scatter(v, [y + random.uniform(-.14, .14) for _ in v], s=42, color=c, alpha=.75, ec="white", lw=1)
    ax.plot([m, m], [y - .3, y + .3], color=INK, lw=2)
    ax.annotate(f"moyenne {fmt(m, 1)} s", (m, y + .33), ha="left", va="bottom", fontsize=9)
ax.set(yticks=[0, 1], yticklabels=["PoA (Clique)", "PoW"], xlabel="Secondes entre l'envoi et le reçu lu sur le Vérificateur", ylim=(-.5, 1.65), xlim=(0, None))
ax.set_xticks(range(0, 21, 5))
ax.grid(axis="y", visible=False); ax.grid(axis="x", visible=True); ax.tick_params(axis="y", labelcolor=INK, length=0)
save(fig, "confirmation.svg")
print("Figures écrites dans", OUT)
