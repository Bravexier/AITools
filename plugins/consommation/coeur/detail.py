"""Détail en JSON : une ligne par fenêtre, projet, session, agent et modèle, avec tranches de contexte et jours.

Usage : python3 detail.py [depuis] <sortie.json>     puis : python3 resume.py <sortie.json>
"""
import json
import sys
from collections import defaultdict
from datetime import timedelta
from pathlib import Path

import journaux as j


def tranche(ctx):
    for lim, nom in ((100_000, "<100k"), (200_000, "100-200k"), (400_000, "200-400k"), (700_000, "400-700k")):
        if ctx < lim:
            return nom
    return ">700k"


def detailler(depuis):
    semaine = timedelta(days=7)
    rows = defaultdict(lambda: defaultdict(float))
    for c in j.iter_calls(depuis - semaine):
        if not depuis - semaine <= c["t"] < depuis + semaine:
            continue
        t = j.tokens(c["u"])
        cout = j.cost(c["model"], c["u"])
        r = rows[("cur" if c["t"] >= depuis else "prev", c["project"], c["root"], c["agent"] or "", c["model"] or "?")]
        r["calls"] += 1
        r["cost"] += cout
        for k in ("in", "out", "read", "write", "write1h"):
            r[k] += t[k]
        r["ctx_max"] = max(r["ctx_max"], t["ctx"])
        r["t:" + tranche(t["ctx"])] += cout
        r["jour:" + c["t"].astimezone().strftime("%m-%d")] += cout
    titres = j.load_titles()
    return [{"w": k[0], "project": k[1], "root": k[2], "agent": k[3], "model": k[4],
             "title": titres.get(k[2], {}).get("title", "?"), **v} for k, v in rows.items()]


def main(argv=None):
    a = j.analyseur(__doc__)
    a.add_argument("sortie", type=Path)
    o = a.parse_args(argv)
    rows = detailler(o.depuis)
    o.sortie.write_text(json.dumps({"rows": rows, "inconnus": j.SANS_TARIF}, ensure_ascii=False), encoding="utf-8")
    print(f"{len(rows)} lignes ; modèles sans tarif : {dict(j.SANS_TARIF)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
