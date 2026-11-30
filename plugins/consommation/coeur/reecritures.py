"""Coût des réécritures complètes du cache : un contexte déjà grand, réécrit après une attente.

Un appel est une « réécriture » si ce n'est pas le premier du fil, que le contexte dépasse 50 k et que plus de la
moitié du contexte est écrite en cache au lieu d'être relue.
Usage : python3 reecritures.py [depuis]
"""
import sys
from collections import defaultdict

import journaux as j

NORMALES = "écritures normales"


def attente(s):
    for lim, nom in ((300, "<5 min"), (3600, "5 min-1 h"), (6 * 3600, "1-6 h")):
        if s < lim:
            return nom
    return ">6 h"


def mesurer(depuis):
    """Rend (coût total, groupes {clé: cost, n, tok}, réécritures une à une)."""
    precedent, total, pires = {}, 0.0, []
    groupes = defaultdict(lambda: defaultdict(float))
    for c in j.iter_calls(depuis):
        fil = (c["root"], c["agent"])
        ecart = (c["t"] - precedent[fil]).total_seconds() if fil in precedent else None
        precedent[fil] = c["t"]
        if c["t"] < depuis:
            continue
        total += j.cost(c["model"], c["u"])
        t = j.tokens(c["u"])
        cout = ((t["write"] - t["write1h"]) * 1.25 + t["write1h"] * 2.0) * j.prix(c["model"])[0] / 1e6
        genre = "sous-agent" if c["agent"] else "fil principal"
        modele = (c["model"] or "?").replace("claude-", "")
        if ecart is not None and t["ctx"] > 50_000 and t["write"] > 0.5 * t["ctx"]:
            cle = (genre, modele, attente(ecart), "1 h" if t["write1h"] else "5 min")
            pires.append((cout, t["write"], ecart, genre, modele, c["root"][:8], (c["agent"] or "")[:40]))
        else:
            cle = (NORMALES, genre, modele)
        groupes[cle]["cost"] += cout
        groupes[cle]["n"] += 1
        groupes[cle]["tok"] += t["write"]
    return total, groupes, sorted(pires, reverse=True)


def main(argv=None):
    o = j.analyseur(__doc__).parse_args(argv)
    total, groupes, pires = mesurer(o.depuis)
    reecrit = sum(v["cost"] for k, v in groupes.items() if k[0] != NORMALES)
    print(f"total de la période {total:.0f} $")
    print(f"réécritures complètes : {reecrit:.0f} $ ({j.part(reecrit, total):.0f} % de la période)")
    for k, v in sorted(groupes.items(), key=lambda kv: -kv[1]["cost"])[:30]:
        print(f"  {v['cost']:6.0f} $  {v['n']:6.0f} appels  {v['tok'] / 1e6:6.1f} M  {k}")
    print("pires réécritures :")
    for p in pires[:12]:
        print(f"  {p[0]:5.1f} $  {p[1] / 1000:4.0f}k  après {p[2] / 60:6.0f} min  {p[3:]}")
    j.alerte_tarifs()
    return 0


if __name__ == "__main__":
    sys.exit(main())
