"""Contrôle l'organisation commune des agents, des skills et des dossiers de domaine. Ne modifie rien.

Usage : python3 controle.py --reglage organisation.json [--json sortie.json]
Code 0 si tout est conforme, 1 s'il y a des écarts, 2 si le réglage est mauvais. Réglage : voir README.
PyYAML, s'il est installé, vérifie en plus que chaque en-tête est du YAML valide.
"""
import argparse
import json
import re
import sys
from pathlib import Path

from uniformiser import CLES, SECTIONS, champs, entete_et_corps

try:
    import yaml
except ImportError:
    yaml = None

SOUS_DOSSIERS = {"references", "scripts"}
SECTIONS_DOMAINE = ["## Où est quoi", "## Équipe", "## Règles"]
CLES_SKILL = ["name", "description", "user-invocable", "disable-model-invocation", "allowed-tools"]
# Un skill nommé dans `skills:` d'un agent est relu en entier à chaque lancement de cet agent : au-delà de ce
# poids (Ko du SKILL.md × agents qui le préchargent), ce qui ne sert pas à tous gagne à passer dans references/.
PRECHARGEMENT_KO = 100


class ReglageInvalide(ValueError):
    pass


def lire(p):
    return p.read_text(encoding="utf-8-sig").replace("\r\n", "\n")


def valeur(lignes):
    """Valeur d'une clé d'en-tête : texte (replié ou non) ou liste de noms."""
    tete, suite = lignes[0].split(":", 1)[1].strip(), [x.strip() for x in lignes[1:] if x.strip()]
    if tete in (">", ">-", "|", "|-"):
        return " ".join(suite)
    if not tete:
        return [x[1:].strip().strip("'\"") for x in suite if x.startswith("-")]
    if tete.startswith("[") and tete.endswith("]"):
        return [x.strip().strip("'\"") for x in tete[1:-1].split(",") if x.strip()]
    return " ".join([tete, *suite]).strip("'\"")


def liste(v):
    return [x.strip() for x in v.split(",") if x.strip()] if isinstance(v, str) else v or []


def verifier_yaml(entete):
    if yaml:
        try:
            yaml.safe_load(entete)
        except yaml.YAMLError as e:
            raise ValueError(f"en-tête YAML invalide : {str(e).splitlines()[0]}") from e


def charger(chemin):
    try:
        r = json.loads(chemin.read_text(encoding="utf-8-sig"))
        for d in r["domaines"]:
            d["nom"]
        configuration = Path(r.get("configuration", "~/.claude")).expanduser()
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as e:
        raise ReglageInvalide(f"réglage illisible ({chemin}) : {e!r}") from e
    if not configuration.is_dir():
        raise ReglageInvalide(f"dossier de configuration absent : {configuration}")
    return {**r, "configuration": configuration, "travail": Path(r["travail"]).expanduser() if r.get("travail") else None}


def domaine_skill(nom, domaines):
    """Le préfixe le plus long l'emporte."""
    trouves = [(len(p), d["nom"]) for d in domaines for p in d.get("prefixes", []) if nom.startswith(p)]
    return max(trouves)[1] if trouves else None


def controler_agents(r, ecarts):
    agents, dossiers = [], {d["agents"] for d in r["domaines"] if d.get("agents")}
    for p in sorted((r["configuration"] / "agents").rglob("*.md")):
        ici = f"agent {p.stem}"
        try:
            entete, corps = entete_et_corps(lire(p))
            blocs = champs(entete)
            verifier_yaml(entete)
        except ValueError as e:
            ecarts.append(f"{ici} : {e}")
            continue
        meta = {k: valeur(v) for k, v in blocs.items()}
        if list(blocs) != [c for c in CLES if c in blocs]:
            ecarts.append(f"{ici} : ordre des clés {list(blocs)}")
        titres = re.findall(r"^##? .*$", re.sub(r"^```.*?^```", "", corps, flags=re.S | re.M), re.M)
        if titres != SECTIONS:
            ecarts.append(f"{ici} : sections {titres}")
        if meta.get("name") != p.stem:
            ecarts.append(f"{ici} : name ≠ fichier")
        if p.parent.name not in dossiers:
            ecarts.append(f"{ici} : dossier {p.parent.name} inconnu")
        for k in ("description", "model", "effort"):
            if not meta.get(k):
                ecarts.append(f"{ici} : {k} absent")
        skills = liste(meta.get("skills"))
        for s in skills:
            if not (r["configuration"] / "skills" / s / "SKILL.md").is_file():
                ecarts.append(f"{ici} : skill {s} absent")
        agents.append({"nom": p.stem, "domaine": p.parent.name, "modele": meta.get("model"), "effort": meta.get("effort"),
                       "skills": skills, "role": " ".join(str(meta.get("description")).split())})
    return agents


def controler_skills(r, agents, ecarts):
    racine, skills = r["configuration"] / "skills", []
    dossiers = [d for d in sorted(racine.iterdir()) if d.is_dir() and d.name not in r.get("ignores", [])] if racine.is_dir() else []
    for d in dossiers:
        ici, importe = f"skill {d.name}", d.name in r.get("importes", [])
        if not (d / "SKILL.md").is_file():
            ecarts.append(f"{ici} : SKILL.md absent")
            continue
        try:
            entete, corps = entete_et_corps(lire(d / "SKILL.md"))
            if not importe:
                cles = list(champs(entete))
                verifier_yaml(entete)
                if cles != [c for c in CLES_SKILL if c in cles]:
                    ecarts.append(f"{ici} : clés {cles}")
        except ValueError as e:
            ecarts.append(f"{ici} : {e}")
            continue
        if not importe:
            for x in sorted(d.iterdir()):
                if x.is_dir() and x.name not in SOUS_DOSSIERS or x.is_file() and x.name != "SKILL.md" and not x.name.startswith("LICENSE"):
                    ecarts.append(f"{ici} : {x.name} hors references/ ou scripts/")
            for rel in sorted(set(re.findall(r"(?<![\w/\\.-])((?:references|scripts)/[\w./-]+\.(?:md|py))", corps))):
                if not any((o / rel).is_file() for o in dossiers):
                    ecarts.append(f"{ici} : {rel} cité mais absent")
        dom = domaine_skill(d.name, r["domaines"])
        if dom is None:
            ecarts.append(f"{ici} : préfixe sans domaine")
        skills.append({"nom": d.name, "domaine": dom, "importe": importe, "agents": [a["nom"] for a in agents if d.name in a["skills"]]})
    return skills


def precharges(r, skills):
    """Skills préchargés dont le poids total (Ko × agents) atteint le seuil, du plus lourd au plus léger."""
    seuil, lourds = r.get("prechargement_ko", PRECHARGEMENT_KO), []
    for s in skills:
        fichier = r["configuration"] / "skills" / s["nom"] / "SKILL.md"
        ko = round(fichier.stat().st_size / 1024) if fichier.is_file() else 0
        if s["agents"] and ko * len(s["agents"]) >= seuil:
            lourds.append({"nom": s["nom"], "ko": ko, "agents": len(s["agents"]), "total_ko": ko * len(s["agents"])})
    return sorted(lourds, key=lambda x: -x["total_ko"])


def controler_dossiers(r, ecarts):
    """Dossiers de travail : CLAUDE.md, ses trois sections communes, et l'accord avec le tableau de l'index."""
    travail, vus = r["travail"], []
    if travail is None:
        return vus, []
    voulus = [d["dossier"] for d in r["domaines"] if d.get("dossier")]
    racines = [x for x in voulus if "/" not in x]
    if r.get("index"):
        index = travail / r["index"]
        table = re.findall(r"^\| .*?\| `([^`\\/]+)[\\/]` \|", lire(index), re.M) if index.is_file() else []
        table = [x for x in table if x not in r.get("hors_controle", [])]
        ecarts += [f"index : {x} absent du réglage" for x in table if x not in racines]
        ecarts += [f"index : {x} absent du tableau" for x in racines if x not in table]
        racines = [x for x in table if x in racines]
    for nom in [*racines, *(x for x in voulus if "/" in x)]:
        p = travail / nom / "CLAUDE.md"
        titres = re.findall(r"^## .*$", lire(p), re.M) if p.is_file() else []
        manque = [s for s in SECTIONS_DOMAINE if s not in titres]
        if manque:
            ecarts.append(f"domaine {nom} : sections absentes {manque}")
        elif titres[:3] != SECTIONS_DOMAINE:
            ecarts.append(f"domaine {nom} : les trois sections communes ne sont pas en tête")
        if nom in racines and (travail / nom).is_dir():
            vus.append({"nom": nom, "contenu": sorted(x.name for x in (travail / nom).iterdir() if x.is_dir() and not x.name.startswith("."))})
    hors = sorted(x.name for x in travail.iterdir() if x.is_dir() and not x.name.startswith(".") and x.name not in racines) if travail.is_dir() else []
    return vus, hors


def controle(r):
    ecarts = []
    agents = controler_agents(r, ecarts)
    skills = controler_skills(r, agents, ecarts)
    dossiers, hors = controler_dossiers(r, ecarts)
    return ecarts, {"agents": agents, "skills": skills, "domaines": dossiers, "hors_domaine": hors,
                    "precharges": precharges(r, skills)}


def main(argv=None):
    for flux in (sys.stdout, sys.stderr):
        flux.reconfigure(encoding="utf-8")
    a = argparse.ArgumentParser(description="Contrôle l'organisation des agents, des skills et des dossiers.")
    a.add_argument("--reglage", type=Path, required=True)
    a.add_argument("--json", type=Path)
    o = a.parse_args(argv)
    try:
        ecarts, etat = controle(charger(o.reglage))
    except ReglageInvalide as e:
        print(e, file=sys.stderr)
        return 2
    if o.json:
        o.json.write_text(json.dumps(etat, ensure_ascii=False), encoding="utf-8")
    print(f"{len(etat['agents'])} agents, {len(etat['skills'])} skills, {len(etat['domaines'])} domaines, {len(ecarts)} écart(s)")
    print("\n".join(ecarts))
    if etat["hors_domaine"]:
        print("Dossiers de travail hors domaine (information) :", ", ".join(etat["hors_domaine"]))
    if etat["precharges"]:
        print("Préchargements lourds (information) :", ", ".join(
            f"{p['nom']} {p['ko']} Ko × {p['agents']} agents = {p['total_ko']} Ko" for p in etat["precharges"]))
    return 1 if ecarts else 0


if __name__ == "__main__":
    sys.exit(main())
