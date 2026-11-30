"""Hook avant outil : n'accepte que les commandes shell données en arguments, au caractère près. Échoue fermé.

Usage : python3 seule_commande.py "<commande>" ["<commande>"…]
À mettre sur l'outil shell d'un agent qui n'a besoin que de quelques commandes. Évènement de Claude Code
(`tool_input`) ou de Copilot (`toolArgs`) ; un refus sort avec le code 2, que les deux respectent.
"""
import json
import sys


def commande_de(entree):
    """La commande de l'évènement, ou None s'il n'est pas lisible."""
    try:
        evenement = json.loads(entree)
        if "tool_input" in evenement and "toolArgs" in evenement:
            return None  # ambigu
        arguments = evenement["tool_input"] if "tool_input" in evenement else evenement["toolArgs"]
        if isinstance(arguments, str):
            arguments = json.loads(arguments)
        commande = arguments["command"]
    except (ValueError, KeyError, TypeError):
        return None
    return commande if isinstance(commande, str) else None


def permise(entree, commandes):
    commande = commande_de(entree)
    return commande is not None and commande.strip() in commandes


def main():
    for flux in (sys.stdout, sys.stderr):
        flux.reconfigure(encoding="utf-8")
    if not permise(sys.stdin.buffer.read().decode("utf-8-sig", "replace"), sys.argv[1:]):
        print("Refusé. Seules commandes permises : " + " | ".join(sys.argv[1:]), file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
