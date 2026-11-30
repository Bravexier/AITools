"""Met les agents au format commun : ordre des clés d'en-tête et sections Rôle / Méthode / Rendu.

Usage : python3 uniformiser.py <dossier d'agents> [--ecrire] [--reglage organisation.json]
Ne réécrit aucune consigne : ajoute des titres et, quand une section n'a pas de texte propre, un renvoi au skill
préchargé. Refuse un fichier dont une ligne d'origine disparaîtrait. Sans --ecrire, rien n'est modifié.
"""
import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path

CLES = ["name", "description", "tools", "disallowedTools", "model", "effort", "maxTurns", "autoCompactWindow",
        "omitClaudeMd", "experimental", "skills", "hooks"]
SECTIONS = ["## Rôle", "## Méthode", "## Rendu"]


def entete_et_corps(texte):
    m = re.match(r"^---\n(.*?)\n---\n(.*)$", texte, re.S)
    if not m:
        raise ValueError("pas d'en-tête")
    return m.group(1), m.group(2)


def champs(entete):
    blocs, cle = {}, None
    for ligne in entete.split("\n"):
        m = re.match(r"^([A-Za-z][\w-]*):", ligne)
        if m:
            cle = m.group(1)
            if cle in blocs:
                raise ValueError(f"clé en double : {cle}")
            blocs[cle] = []
        if cle is None:
            raise ValueError("ligne hors clé")
        blocs[cle].append(ligne)
    return blocs


def ordonner(entete):
    blocs = champs(entete)
    inconnues = [c for c in blocs if c not in CLES]
    if inconnues:
        raise ValueError(f"clés inconnues : {inconnues}")
    return "\n".join("\n".join(blocs[c]) for c in CLES if c in blocs)


def skills_de(entete):
    bloc = champs(entete).get("skills", [])
    return re.findall(r"[a-z][a-z0-9-]+", " ".join(bloc)[len("skills:"):]) if bloc else []


def blocs_de(corps):
    """Paragraphes, sans couper un bloc de code."""
    out, courant, code = [], [], False
    for ligne in corps.strip("\n").split("\n"):
        if ligne.lstrip().startswith("```"):
            code = not code
        if not ligne.strip() and not code:
            if courant:
                out.append("\n".join(courant))
            courant = []
        else:
            courant.append(ligne)
    if courant:
        out.append("\n".join(courant))
    return out


def structurer(corps, skills, rendus=()):
    """`rendus` : skills qui portent le format de rendu d'une famille, quand l'agent n'en fixe pas lui-même."""
    if all(re.search(rf"^{re.escape(s)}$", corps, re.M) for s in SECTIONS):
        return corps
    b = blocs_de(corps)
    i_rendu = next((i for i, x in enumerate(b) if i and re.match(r"(Rends\b|## (Réponse|Rapport)$)", x.split("\n")[0])), len(b))
    role = [re.sub(r"^# (Carnet : .*)$", r"\1.", b[0])]
    i = 1
    while i < i_rendu and re.match(r"(À toi|Pas à toi)", b[i]):
        role.append(b[i])
        i += 1
    methode, rendu = b[i:i_rendu], b[i_rendu:]
    if rendu and re.match(r"## (Réponse|Rapport)$", rendu[0].split("\n")[0]):
        rendu[0] = "\n".join(rendu[0].split("\n")[1:])
        rendu = [x for x in rendu if x]
    methode = [re.sub(r"^## ", "### ", x) for x in methode]
    if not methode:
        methode = ["Selon " + ", ".join(f"`{s}`" for s in skills) + "." if skills else "Selon la consigne reçue."]
    if not rendu:
        s = next((s for s in rendus if s in skills), None)
        if any("Rends" in x for x in methode):
            rendu = ["Ce que la méthode dit de rendre" + (f", au format de `{s}`." if s else ".")]
        else:
            rendu = [f"Selon `{s}`." if s else "Selon la consigne reçue."]
    return "\n" + "\n\n".join([SECTIONS[0], *role, SECTIONS[1], *methode, SECTIONS[2], *rendu]) + "\n"


def normal(ligne):
    return re.sub(r"^#+ ", "", ligne.strip()).rstrip(".")


def convertir(texte, rendus=()):
    entete, corps = entete_et_corps(texte)
    neuf = f"---\n{ordonner(entete)}\n---\n{structurer(corps, skills_de(entete), rendus)}"
    avant = Counter(normal(x) for x in texte.split("\n") if x.strip())
    apres = Counter(normal(x) for x in neuf.split("\n") if x.strip())
    for titre in ("Réponse", "Rapport"):
        avant.pop(titre, None)
    if avant - apres:
        raise ValueError(f"lignes perdues : {list(avant - apres)[:3]}")
    return neuf


def main(argv=None):
    for flux in (sys.stdout, sys.stderr):
        flux.reconfigure(encoding="utf-8")
    a = argparse.ArgumentParser(description="Met les agents au format commun.")
    a.add_argument("dossier", type=Path)
    a.add_argument("--ecrire", action="store_true")
    a.add_argument("--reglage", type=Path)
    o = a.parse_args(argv)
    if not o.dossier.is_dir():
        a.error(f"{o.dossier} n'est pas un dossier")
    rendus = json.loads(o.reglage.read_text(encoding="utf-8-sig")).get("rendus", []) if o.reglage else []
    echecs, changes = [], 0
    for p in sorted(o.dossier.rglob("*.md")):
        brut = p.read_bytes().decode("utf-8")
        crlf = "\r\n" in brut
        texte = brut.replace("\r\n", "\n")
        try:
            neuf = convertir(texte, rendus)
        except ValueError as e:
            echecs.append(f"{p.name} : {e}")
            continue
        if neuf != texte:
            changes += 1
            if o.ecrire:
                p.write_bytes((neuf.replace("\n", "\r\n") if crlf else neuf).encode("utf-8"))
    print(f"{changes} agent(s) {'modifié(s)' if o.ecrire else 'à modifier'}, {len(echecs)} refus")
    print("\n".join(echecs))
    return 1 if echecs else 0


if __name__ == "__main__":
    sys.exit(main())
