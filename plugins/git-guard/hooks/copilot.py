#!/usr/bin/env python3
"""Hook preToolUse de Copilot (CLI, et sessions Copilot de VS Code), au-dessus de coeur/git_guard.py.

Entrée documentée : toolName (`bash` ou `powershell`), toolArgs, cwd. Le champ de toolArgs qui porte la commande ne
l'est pas : `command` est attendu, dans un objet ou dans un texte JSON. Copilot refuse l'outil si le hook échoue :
le code de sortie est donc toujours 0, et une entrée inconnue ne produit aucune décision.
"""

import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "coeur"))

import git_guard  # noqa: E402

SHELLS = {"bash": "posix", "powershell": "powershell"}


def main() -> int:
    try:
        evenement = json.loads(sys.stdin.buffer.read().decode("utf-8-sig") or "null")
        outil = evenement.get("toolName") if isinstance(evenement, dict) else None
        if not isinstance(outil, str) or outil.lower() not in SHELLS:
            return 0
        entree = evenement.get("toolArgs")
        if isinstance(entree, str):
            entree = json.loads(entree)
        commande = entree.get("command") if isinstance(entree, dict) else None
        if not isinstance(commande, str) or not commande.strip():
            return 0
        cwd = evenement.get("cwd") if isinstance(evenement.get("cwd"), str) else ""
        decision = git_guard.decider(commande, cwd, SHELLS[outil.lower()])
        if decision is None:
            return 0
        genre, raison = decision
        sys.stdout.buffer.write(json.dumps({
            "permissionDecision": genre,
            "permissionDecisionReason": f"git-guard : {raison}.",
        }, ensure_ascii=False).encode("utf-8"))
    except Exception:  # Erreur interne : aucune décision.
        return 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
