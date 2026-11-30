"""Coût par modèle, session et sous-agent : les 7 jours qui suivent <depuis>, comparés aux 7 jours d'avant.

Usage : python3 semaine.py [depuis] [sortie.json]     (depuis : l'heure de la dernière remise à zéro du quota)
"""
import json
import sys
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

import journaux as j

CHAMPS = ("in", "out", "read", "write", "write1h", "ctx")


def mesurer(depuis):
    semaine = timedelta(days=7)
    titres = j.load_titles()
    sessions, agents, modeles = ({"prev": defaultdict(lambda: defaultdict(float)), "cur": defaultdict(lambda: defaultdict(float))}
                                 for _ in range(3))
    totaux = {"prev": defaultdict(float), "cur": defaultdict(float)}
    heures, projets = defaultdict(float), {}
    for c in j.iter_calls(depuis - semaine):
        if not depuis - semaine <= c["t"] < depuis + semaine:
            continue
        w = "cur" if c["t"] >= depuis else "prev"
        t = j.tokens(c["u"])
        cout = j.cost(c["model"], c["u"])
        if w == "cur":
            heures[c["t"].astimezone().replace(minute=0, second=0, microsecond=0)] += cout
        projets[c["root"]] = c["project"]
        for cible in (sessions[w][c["root"]], agents[w][(c["root"], c["agent"] or "(fil principal)")], modeles[w][c["model"]], totaux[w]):
            cible["cost"] += cout
            cible["calls"] += 1
            for k in CHAMPS:
                cible[k] += t[k]
            cible["ctx_max"] = max(cible["ctx_max"], t["ctx"])

    def lignes_sessions(w):
        rendu = []
        for root, d in sessions[w].items():
            m = titres.get(root, {})
            rendu.append({"root": root, "title": m.get("title", f"(hors app : {projets[root]})"), "cwd": m.get("cwd") or projets[root],
                          "effort": m.get("effort"), "local_id": m.get("local_id"), **d})
        return sorted(rendu, key=lambda r: -r["cost"])

    def lignes_agents(w):
        return sorted(({"root": r, "title": titres.get(r, {}).get("title", "?"), "agent": a, **d} for (r, a), d in agents[w].items()),
                      key=lambda r: -r["cost"])

    return {"reset_utc": depuis.isoformat(), "now": datetime.now(timezone.utc).isoformat(), "totals": totaux, "models": modeles,
            "sessions": {w: lignes_sessions(w) for w in totaux}, "agents": {w: lignes_agents(w) for w in totaux},
            "hours_cur": {h.strftime("%d/%m %Hh"): {"cost": v} for h, v in sorted(heures.items())}}


def imprimer(r):
    for w, titre in (("prev", "7 JOURS D'AVANT"), ("cur", "PÉRIODE")):
        t = r["totals"][w]
        print(f"\n=== {titre} : {t['cost']:.0f} $ équiv. API, {t['calls']:.0f} appels, "
              f"sortie {t['out']/1e6:.2f} M, lecture cache {t['read']/1e6:.0f} M, écriture cache {t['write']/1e6:.1f} M")
        for m, d in sorted(r["models"][w].items(), key=lambda kv: -kv[1]["cost"]):
            print(f"   modèle {m or '?':20s} {d['cost']:8.0f} $  {d['calls']:6.0f} appels")
        for s in r["sessions"][w][:12]:
            print(f"  {s['cost']:7.0f} $ {j.part(s['cost'], t['cost']):5.1f}%  {s['calls']:5.0f} appels  "
                  f"ctx moy {s['ctx']/s['calls']/1e3:5.0f}k max {s['ctx_max']/1e3:4.0f}k  {s['title'][:45]}  [{s['cwd']}] effort={s['effort']}")
        print("  -- sous-agents / fils --")
        for a in r["agents"][w][:20]:
            print(f"  {a['cost']:7.0f} $ {j.part(a['cost'], t['cost']):5.1f}%  {a['calls']:5.0f} appels  "
                  f"ctx moy {a['ctx']/a['calls']/1e3:5.0f}k  {a['title'][:28]} | {a['agent'][:70]}")
    print("\n=== Période, par heure locale ($) ===")
    for h, d in r["hours_cur"].items():
        print(f"  {h}  {d['cost']:7.0f}  " + "#" * int(d["cost"] / 10))
    j.alerte_tarifs()


def main(argv=None):
    a = j.analyseur(__doc__)
    a.add_argument("sortie", nargs="?", type=Path, help="fichier JSON où écrire toutes les lignes")
    o = a.parse_args(argv)
    r = mesurer(o.depuis)
    imprimer(r)
    if o.sortie:
        o.sortie.write_text(json.dumps(r, ensure_ascii=False, indent=1), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
