#!/usr/bin/env python3
"""Hook PreToolUse de Claude Code (outils Bash et PowerShell), au-dessus de coeur/git_guard.py.

Une entrée invalide ou une erreur interne ne produit aucune décision : jamais de blocage involontaire.
"""

import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "coeur"))

import git_guard  # noqa: E402

SHELLS = {"Bash": "posix", "PowerShell": "powershell"}


def main() -> int:
    try:
        # Claude Code envoie et lit de l'UTF-8 ; sous Windows, Python prendrait cp1252.
        evenement = json.loads(sys.stdin.buffer.read().decode("utf-8") or "null")
        if not isinstance(evenement, dict) or evenement.get("tool_name") not in SHELLS:
            return 0
        entree = evenement.get("tool_input")
        commande = entree.get("command") if isinstance(entree, dict) else None
        if not isinstance(commande, str) or not commande.strip():
            return 0
        cwd = evenement.get("cwd") if isinstance(evenement.get("cwd"), str) else ""
        decision = git_guard.decider(commande, cwd, SHELLS[evenement["tool_name"]])
        if decision is None:
            return 0
        genre, raison = decision
        sys.stdout.buffer.write(json.dumps({
            "hookSpecificOutput": {
                "hookEventName": "PreToolUse",
                "permissionDecision": genre,
                "permissionDecisionReason": f"git-guard : {raison}.",
            }
        }, ensure_ascii=False).encode("utf-8"))
    except Exception:  # Erreur interne : aucune décision.
        return 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
