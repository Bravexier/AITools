"""Profil d'une session : démarrage de chaque sous-agent (outils, contexte, durée du cache), puis tranches de 30 min.

Usage : python3 profil.py <identifiant de session> [depuis]
"""
import json
import sys
from collections import defaultdict
from datetime import datetime, timezone

import journaux as j


def lire_json(chemin):
    try:
        return json.loads(chemin.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def appels(journal):
    return sorted(j.appels(journal).values(), key=lambda c: c[0])


def profiler(journal, depuis):
    """Rend (une ligne par sous-agent actif, tranches de 30 min {début: cumuls})."""
    agents, tranches = [], defaultdict(lambda: defaultdict(float))
    for p in [journal] + sorted((journal.parent / journal.stem / "subagents").glob("*.jsonl")):
        tous = appels(p)
        lot = [c for c in tous if c[0] >= depuis]
        for t, modele, u in lot:
            local = t.astimezone()
            b, n = tranches[local.replace(minute=local.minute // 30 * 30, second=0, microsecond=0)], j.tokens(u)
            b["calls"] += 1
            b["cost"] += j.cost(modele, u)
            for k in ("ctx", "out", "write"):
                b[k] += n[k]
        if p == journal or not lot:
            continue
        outils = (lire_json(p.with_name(p.stem + ".prefix.json")).get("state") or {}).get("toolNames")
        ctx = [j.tokens(u)["ctx"] for _, _, u in lot]
        caches = [c[2].get("cache_creation") or {} for c in tous]
        heure, cinq = (sum(x.get(k) or 0 for x in caches) for k in ("ephemeral_1h_input_tokens", "ephemeral_5m_input_tokens"))
        agents.append({"debut": tous[0][0], "agent": j.agent_label(p), "outils": None if outils is None else len(outils),
                       "premier": j.tokens(tous[0][2])["ctx"], "cache": "1h" if heure > cinq else "5m", "calls": len(lot),
                       "ctx_moy": sum(ctx) / len(ctx), "ctx_max": max(ctx), "cost": sum(j.cost(m, u) for _, m, u in lot)})
    return agents, tranches


def main(argv=None):
    a = j.analyseur(__doc__, depuis=False)
    a.add_argument("session")
    a.add_argument("depuis", nargs="?", type=j.type_date, default=datetime.fromtimestamp(0, timezone.utc))
    o = a.parse_args(argv)
    journal = next(j.PROJECTS.glob(f"*/{o.session}.jsonl"), None)
    if journal is None:
        print(f"aucun journal pour la session {o.session}", file=sys.stderr)
        return 2
    agents, tranches = profiler(journal, o.depuis)
    print("démarrage | agent | outils | contexte 1er appel | cache | appels | ctx moy | ctx max | $/appel | $")
    for x in agents:
        print(f"{x['debut'].astimezone():%d/%m %H:%M} | {x['agent'][:58]} | {x['outils']} | {x['premier']/1e3:.0f}k | {x['cache']} | {x['calls']} | "
              f"{x['ctx_moy']/1e3:.0f}k | {x['ctx_max']/1e3:.0f}k | {x['cost']/x['calls']:.3f} | {x['cost']:.1f}")
    print("\ntranche | appels | $ | $/appel | ctx moy | sortie/appel | écriture/appel")
    for h in sorted(tranches):
        b = tranches[h]
        n = b["calls"]
        print(f"{h:%d/%m %H:%M} | {n:.0f} | {b['cost']:.1f} | {b['cost']/n:.3f} | {b['ctx']/n/1e3:.0f}k | {b['out']/n:.0f} | {b['write']/n/1e3:.1f}k")
    j.alerte_tarifs()
    return 0


if __name__ == "__main__":
    sys.exit(main())
