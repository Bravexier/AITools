"""Base d'une session : tokens envoyés au premier appel, et d'où ils viennent.

Usage : python3 base.py [identifiant de session | chemin.jsonl] [--retires retires.json]
Sans session : la session principale la plus récemment créée. Répartition estimée au prorata des caractères.
retires.json : {"préfixe d'outil": "nom affiché"}, les outils qui ne doivent plus être dans le contexte.
"""
import json
import sys
import time
from pathlib import Path

import journaux as j


def trouver(session):
    if session and session.endswith(".jsonl"):
        return Path(session) if Path(session).is_file() else None
    # Création, pas modification : une session encore active serait sinon toujours choisie.
    return max(j.PROJECTS.glob(f"*/{session or '*'}.jsonl"), key=lambda p: p.stat().st_ctime, default=None)


def lire(journal):
    """Rend (caractères par origine, [(caractères, outil)], usage du premier appel, texte des outils différés)."""
    origines, outils, usage, differes = {}, [], None, ""
    with journal.open(encoding="utf-8", errors="replace") as fh:
        for line in fh:
            if not differes and '"deferred_tools_delta"' in line:
                differes = line
            try:
                o = json.loads(line)
            except ValueError:
                continue
            t = o.get("type")
            if t == "attachment" and usage is None:
                a = o.get("attachment") or {}
                if a.get("type") != "prompt_snapshot":  # copie du prompt système, déjà compté
                    k = "joint:" + a.get("type", "?")
                    origines[k] = origines.get(k, 0) + len(json.dumps(a, ensure_ascii=False))
            elif t == "api-request-shape" and not outils:
                forme = o.get("shape") or {}
                origines["système"] = sum(len(b.get("text", "")) for b in forme.get("system", []))
                outils = [(len(json.dumps(x, ensure_ascii=False)), x.get("name", "?")) for x in forme.get("tools", [])]
                origines["outils (schémas)"] = sum(n for n, _ in outils)
            elif t == "user" and usage is None and not o.get("isMeta"):
                origines["message"] = origines.get("message", 0) + len(json.dumps(o.get("message", {}), ensure_ascii=False))
            elif t == "assistant" and usage is None:
                usage = (o.get("message") or {}).get("usage")
            if usage and differes:
                break
    return origines, outils, usage, differes


def main(argv=None):
    a = j.analyseur(__doc__, depuis=False)
    a.add_argument("session", nargs="?")
    a.add_argument("--retires", type=Path)
    o = a.parse_args(argv)
    journal = trouver(o.session)
    if journal is None:
        print(f"ÉCHEC : aucun journal pour {o.session or 'la session récente'}", file=sys.stderr)
        return 1
    origines, outils, usage, differes = lire(journal)
    if not usage:
        print(f"ÉCHEC : pas encore de réponse dans {journal}", file=sys.stderr)
        return 1
    total, chars = j.tokens(usage)["ctx"], sum(origines.values()) or 1
    print(f"{journal.name} (créée le {time.strftime('%d/%m %H:%M', time.localtime(journal.stat().st_ctime))}) : "
          f"base = {total / 1000:.1f} k tokens au 1er appel")
    for k, v in sorted(origines.items(), key=lambda x: -x[1])[:8]:
        print(f"  {k:<32} ≈ {total * v / chars / 1000:5.1f} k")
    if outils:
        lourds = ", ".join(f"{n} {s * total / chars / 1000:.1f}k" for s, n in sorted(outils, reverse=True)[:5])
        print(f"  {len(outils)} outils chargés ; les plus lourds : {lourds}")
    if o.retires:
        retires = json.loads(o.retires.read_text(encoding="utf-8"))
        charges = {nom for p, nom in retires.items() for _, n in outils if n.startswith(p)}
        listes = {nom for p, nom in retires.items() if f'"{p}' in differes} - charges
        if charges or listes:
            print(f"  retirés : ÉCHEC, chargés {sorted(charges) or '-'} ; listés en différé {sorted(listes) or '-'}")
        else:
            print("  retirés : OK, aucun n'est dans le contexte")
    return 0


if __name__ == "__main__":
    sys.exit(main())
