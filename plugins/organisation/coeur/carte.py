"""Écrit une page HTML autonome : agents et skills par domaine, avec leurs liens.

Usage : python3 carte.py --reglage organisation.json <sortie.html>
"""
import argparse
import json
import sys
from pathlib import Path

from controle import ReglageInvalide, charger, controle

MODELE = Path(__file__).with_name("carte.html")


def page(reglage, etat):
    domaines = [{"nom": d["nom"], "dossier": d.get("dossier") or "",
                 "agents": [a for a in etat["agents"] if a["domaine"] == d.get("agents")],
                 "skills": [s for s in etat["skills"] if s["domaine"] == d["nom"]]} for d in reglage["domaines"]]
    domaines = [d for d in domaines if d["agents"] or d["skills"]]
    donnees = {"titre": reglage.get("titre", "Organisation"), "domaines": domaines}
    return MODELE.read_text(encoding="utf-8").replace("/*DONNEES*/null", json.dumps(donnees, ensure_ascii=False).replace("</", "<\\/"))


def main(argv=None):
    for flux in (sys.stdout, sys.stderr):
        flux.reconfigure(encoding="utf-8")
    a = argparse.ArgumentParser(description="Écrit la carte des agents et des skills.")
    a.add_argument("--reglage", type=Path, required=True)
    a.add_argument("sortie", type=Path)
    o = a.parse_args(argv)
    try:
        reglage = charger(o.reglage)
        ecarts, etat = controle(reglage)
    except ReglageInvalide as e:
        print(e, file=sys.stderr)
        return 2
    o.sortie.write_text(page(reglage, etat), encoding="utf-8")
    print(f"{o.sortie} écrit ({len(ecarts)} écart(s) au contrôle)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
