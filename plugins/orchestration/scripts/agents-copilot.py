#!/usr/bin/env python3
"""Génère les agents Copilot (copilot/agents/*.agent.md) depuis agents/*.md, seule source.

Usage : python3 agents-copilot.py [--verifier]   (--verifier : n'écrit rien, sort avec 1 si un fichier n'est pas à jour)

Copilot ne connaît ni les modèles ni `effort`, `maxTurns`, `autoCompactWindow` de Claude Code : ils sont retirés, l'agent
prend le modèle choisi dans Copilot. Le contrat que Claude Code précharge par `skills` est recopié dans le corps.
"""

import re
import sys
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
SORTIE = RACINE / "copilot" / "agents"
OUTILS = {"Read": "read", "Grep": "search", "Glob": "search", "Edit": "edit", "Write": "edit", "Bash": "execute"}
ENTETE = re.compile(r"^---\n(.*?)\n---\n+(.*)$", re.S)


def lire(chemin):
    return chemin.read_text(encoding="utf-8").replace("\r\n", "\n")


def decouper(texte):
    entete, corps = ENTETE.match(texte).groups()
    return dict(ligne.split(": ", 1) for ligne in entete.split("\n")), corps


def contrat():
    """Les règles communes du skill subagent-contract, sans son format de rapport (déjà dans chaque agent)."""
    corps = decouper(lire(RACINE / "skills" / "subagent-contract" / "SKILL.md"))[1]
    return re.search(r"^## Règles\n+(.*?)\n+^## ", corps, re.S | re.M).group(1)


def convertir(texte, regles):
    champs, corps = decouper(texte)
    outils = []
    for nom in champs["tools"].split(", "):
        if OUTILS[nom] not in outils:  # outil inconnu : KeyError, plutôt qu'un agent trop ouvert
            outils.append(OUTILS[nom])
    corps = corps.replace("Bash sert", "Le terminal sert")
    corps = corps.replace("\n## Rendu\n", f"\n## Règles communes\n\n{regles}\n\n## Rendu\n", 1)
    description = champs["description"].replace("'", "''")
    return (f"---\nname: orchestration-{champs['name']}\ndescription: '{description}'\n"
            f"tools: [{', '.join(repr(o) for o in outils)}]\n---\n\n{corps}")


def generer():
    regles = contrat()
    return {f"orchestration-{f.stem}.agent.md": convertir(lire(f), regles) for f in sorted((RACINE / "agents").glob("*.md"))}


def main():
    attendus = generer()
    presents = {f.name: lire(f) for f in SORTIE.glob("*.agent.md")}
    if "--verifier" in sys.argv[1:]:
        ecarts = sorted(n for n in attendus.keys() | presents.keys() if attendus.get(n) != presents.get(n))
        if ecarts:
            print("Agents Copilot à régénérer : " + ", ".join(ecarts))
        return 1 if ecarts else 0
    SORTIE.mkdir(parents=True, exist_ok=True)
    for nom in presents.keys() - attendus.keys():
        (SORTIE / nom).unlink()
    for nom, texte in attendus.items():
        (SORTIE / nom).write_bytes(texte.encode("utf-8"))
    print(f"{len(attendus)} agents écrits dans {SORTIE}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
