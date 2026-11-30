"""Résume le fichier de detail.py : par modèle, famille d'agents, projet, session, taille de contexte, nature, jour.

Usage : python3 resume.py <detail.json> [--famille PRÉFIXE]… [--projet TEXTE=NOM]…
"""
import json
import sys
from collections import defaultdict
from pathlib import Path

import journaux as j


def nature(r):
    """Coût d'une ligne par nature, aux tarifs courants : un ancien fichier reste exploitable."""
    pin, pout, pread = j.prix(r["model"])
    return {"lecture cache": r["read"] * pread / 1e6,
            "écriture cache": ((r["write"] - r["write1h"]) * 1.25 + r["write1h"] * 2.0) * pin / 1e6,
            "sortie (réflexion comprise)": r["out"] * pout / 1e6,
            "entrée non cachée": r["in"] * pin / 1e6}


def recalculer(rows):
    for r in rows:
        facteur = sum(nature(r).values()) / r["cost"] if r["cost"] else 1.0
        for k in r:
            if k == "cost" or k.startswith(("t:", "jour:")):
                r[k] *= facteur
    return rows


def famille(agent, prefixes):
    if not agent:
        return "(fil principal)"
    if agent.startswith("workflow"):
        return "workflow"
    nom = agent.split(" : ")[0]
    if nom.startswith("agent-"):
        return "(sans meta)"
    return next((p + "*" for p in prefixes if nom.startswith(p)), nom)


def projet(nom, regroupes):
    return next((r for texte, r in regroupes if texte in nom), nom)


def imprimer(rows, prefixes, regroupes):
    tot = sum(r["cost"] for r in rows)

    def table(titre, cle, n=14):
        agg = defaultdict(lambda: defaultdict(float))
        for r in rows:
            v = agg[cle(r)]
            for f in ("cost", "calls", "out", "read", "write"):
                v[f] += r[f]
            v["ctx_max"] = max(v["ctx_max"], r["ctx_max"])
        print(f"-- {titre}")
        for k, v in sorted(agg.items(), key=lambda kv: -kv[1]["cost"])[:n]:
            ctx = (v["read"] + v["write"]) / max(v["calls"], 1) / 1000
            print(f"  {v['cost']:7.0f} $ {j.part(v['cost'], tot):5.1f}%  {v['calls']:6.0f} appels  ctx moy {ctx:4.0f}k "
                  f"max {v['ctx_max'] / 1000:4.0f}k  sortie {v['out'] / 1e6:5.2f}M  {k}")

    def parts(d):
        return {k: f"{v:.0f} $ ({j.part(v, tot):.0f}%)" for k, v in sorted(d.items(), key=lambda kv: -kv[1])}

    table("par modèle", lambda r: r["model"])
    table("par famille d'agent x modèle", lambda r: (famille(r["agent"], prefixes), r["model"].replace("claude-", "")), 20)
    table("par projet", lambda r: projet(r["project"], regroupes), 8)
    table("par session", lambda r: (r["title"][:45], r["project"][-28:]))
    tranches, jours, natures = defaultdict(float), defaultdict(float), defaultdict(float)
    for r in rows:
        for k, v in nature(r).items():
            natures[k] += v
        for k, v in r.items():
            if k.startswith("t:"):
                tranches[k[2:]] += v
            if k.startswith("jour:"):
                jours[k[5:]] += v
    print("-- coût par taille de contexte de l'appel :", parts(tranches))
    print("-- coût par nature :", parts(natures))
    print("-- par jour local :", {k: round(v) for k, v in sorted(jours.items())})
    print("-- tokens (M) :", {f: round(sum(r[f] for r in rows) / 1e6, 1) for f in ("in", "out", "read", "write", "write1h")})


def main(argv=None):
    a = j.analyseur(__doc__, depuis=False)
    a.add_argument("detail", type=Path)
    a.add_argument("--famille", action="append", default=[], metavar="PRÉFIXE", help="compter ensemble les agents de ce préfixe")
    a.add_argument("--projet", action="append", default=[], metavar="TEXTE=NOM", help="compter ensemble les projets dont le nom contient TEXTE")
    o = a.parse_args(argv)
    if any("=" not in p for p in o.projet):
        a.error("--projet attend TEXTE=NOM")
    d = json.loads(o.detail.read_text(encoding="utf-8"))
    rows = recalculer(d["rows"])
    print("modèles sans tarif :", d["inconnus"])
    for w in ("prev", "cur"):
        lot = [r for r in rows if r["w"] == w]
        print(f"\n===== {w} : {sum(r['cost'] for r in lot):.0f} $ équiv., {sum(r['calls'] for r in lot):.0f} appels")
        imprimer(lot, o.famille, [p.split("=", 1) for p in o.projet])
    return 0


if __name__ == "__main__":
    sys.exit(main())
