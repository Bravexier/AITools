"""Gardien des coûts : vise 99 % de la jauge hebdomadaire juste avant le reset (jeudi 16:00 UTC).

  gardien.py hook                          évènement de hook Claude Code sur stdin
  gardien.py releve <sd> [fable] [euros]   enregistre une jauge lue par get_usage
  gardien.py etat                          affiche palier, jauge et reset

Essai à blanc tant que GARDIEN_ACTIF ne vaut pas 1 ; GARDIEN_DISABLED=1 coupe tout. Aucun réseau. Toute panne
laisse passer. Le texte des messages n'est jamais écrit. Réglages par variables d'environnement : voir le README.
"""
import glob
import json
import os
import re
import sys
from collections import namedtuple
from datetime import datetime, timedelta, timezone
from pathlib import Path

UTC = timezone.utc
CIBLE, SEMAINE_H, ARRET = 99.0, 168.0, 99.0
SEUIL_ECONOME, SEUIL_SERRE, SEUIL_LEST, SORTIE = 5.0, 15.0, -10.0, 2.0
VIEILLE_MIN, RYTHME_H, PROLONGE_H = 90, 6, 3
MAX_ECONOME, OUBLI_H = 2, 2


def _liste(texte, sep):
    return tuple(x.strip().replace("\\", "/").rstrip("/").lower() for x in (texte or "").split(sep) if x.strip())


def trouver_historique(env):
    """Historique de jauge tenu par l'application de bureau (Windows) ; GARDIEN_HISTORIQUE l'impose."""
    if env.get("GARDIEN_HISTORIQUE"):
        return Path(env["GARDIEN_HISTORIQUE"])
    trouves = glob.glob(os.path.join(env.get("LOCALAPPDATA", ""), "Claude-Data", "*", "plan-usage-history.json"))
    return Path(max(trouves, key=os.path.getmtime)) if trouves else Path("plan-usage-history.json-introuvable")


def regler(env):
    """Chemins et exceptions d'après l'environnement : appelé au lancement, avant toute décision."""
    global ETAT, JOURNAL, HISTORIQUE, SESSIONS_LIBRES, AGENTS_LIBRES
    config = Path(env.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude")
    dossier = Path(env.get("GARDIEN_DOSSIER") or config / "gardien")
    ETAT, JOURNAL = dossier / "gardien.json", dossier / "gardien_journal.jsonl"
    HISTORIQUE = trouver_historique(env)
    SESSIONS_LIBRES = _liste(env.get("GARDIEN_SESSIONS_LIBRES"), ";")
    AGENTS_LIBRES = _liste(env.get("GARDIEN_AGENTS_LIBRES"), ",")


ETAT = JOURNAL = HISTORIQUE = None
SESSIONS_LIBRES = AGENTS_LIBRES = ()
NOMS = {"lest": "Lest", "normal": "Normal", "econome": "Économe", "serre": "Serré", "arret": "Arrêt"}

Jauge = namedtuple("Jauge", "valeur age_min estimee")
Decision = namedtuple("Decision", "refus message contexte")  # refus : bool ; message : raison ; contexte : texte ajouté
RIEN = Decision(False, "", "")
OUI = re.compile(r"\s*gardien\s*:\s*(\d{1,4})\s*(min|h)\s*", re.I)
COMMANDE = re.compile(r"\s*gardien\s*:\s*(état|etat|fin)\s*", re.I)
URGENT = re.compile(r"\s*urgent\s*:", re.I)


# ---------- calcul ----------

def reset_avant(t):
    r = t.replace(hour=16, minute=0, second=0, microsecond=0) - timedelta(days=(t.weekday() - 3) % 7)
    return r if r <= t else r - timedelta(days=7)


def lire_historique(chemin=None):
    try:
        brut = json.loads(Path(chemin or HISTORIQUE).read_text(encoding="utf-8"))["samples"]
        return [(datetime.fromtimestamp(s["t"] / 1000, UTC), float(s["u"]["sd"])) for s in brut if "sd" in s["u"]]
    except (OSError, ValueError, KeyError, TypeError):
        return []


def jauge(releves, t):
    """Dernière jauge depuis le reset, et sa valeur prolongée au rythme des 6 dernières heures (3 h au plus)."""
    debut = reset_avant(t)
    L = sorted((d, v) for d, v in releves if debut <= d <= t)
    if not L:
        return None
    der_t, der_v = L[-1]
    age_h = (t - der_t).total_seconds() / 3600
    fenetre = [(d, v) for d, v in L if d >= der_t - timedelta(hours=RYTHME_H)]
    d0, v0 = fenetre[0]
    duree = (der_t - d0).total_seconds() / 3600
    rythme = max(0.0, (der_v - v0) / duree) if duree > 0 else 0.0
    return Jauge(der_v, age_h * 60, min(100.0, der_v + rythme * min(age_h, PROLONGE_H)))


def ecart(valeur, t):
    return valeur - CIBLE * ((t - reset_avant(t)).total_seconds() / 3600) / SEMAINE_H


def palier(e, estimee, precedent="normal"):
    if estimee >= ARRET:
        return "arret"
    serre = SEUIL_SERRE - (SORTIE if precedent == "serre" else 0)
    econome = SEUIL_ECONOME - (SORTIE if precedent in ("econome", "serre") else 0)
    lest = SEUIL_LEST + (SORTIE if precedent == "lest" else 0)
    if e > serre:
        return "serre"
    if e > econome:
        return "econome"
    return "lest" if e < lest else "normal"


# ---------- état ----------

def _date(x):
    return datetime.fromisoformat(x)


def etat_neuf():
    return {"palier": "normal", "depuis": None, "oui_jusqua": None, "demande_releve": None, "releves": [],
            "sessions": {}, "avertis": {}, "agents": {}, "jauge": None}


def charger(chemin=None):
    neuf = etat_neuf()
    try:
        lu = json.loads(Path(chemin or ETAT).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return neuf
    if not isinstance(lu, dict):
        return neuf
    return {k: lu[k] if k in lu and (v is None or isinstance(lu[k], type(v))) else v for k, v in neuf.items()}


def enregistrer(etat, chemin=None):
    chemin = Path(chemin or ETAT)
    chemin.parent.mkdir(parents=True, exist_ok=True)
    tmp = chemin.with_name(f"{chemin.name}.{os.getpid()}.tmp")
    tmp.write_text(json.dumps(etat, ensure_ascii=False, indent=1), encoding="utf-8")
    try:
        os.replace(tmp, chemin)
    except OSError:  # fichier tenu par une autre session : son écriture gagne
        tmp.unlink()


def nettoyer(etat, t):
    semaine = t - timedelta(days=8)
    etat["releves"] = [r for r in etat["releves"] if _date(r["t"]) > semaine]
    etat["sessions"] = {k: v for k, v in etat["sessions"].items() if _date(v) > semaine}
    etat["avertis"] = {k: v for k, v in etat["avertis"].items() if _date(v["t"]) > semaine}
    etat["agents"] = {k: v for k, v in etat["agents"].items() if _date(v["t"]) > t - timedelta(hours=OUBLI_H)}


def actualiser(etat, t, historique):
    """Recalcule le palier ; rend la jauge (ou None)."""
    releves = historique + [(_date(r["t"]), float(r["sd"])) for r in etat["releves"]]
    j = jauge(releves, t)
    # Dernière jauge relevée, lue par le plugin suivi-demande pour sa page.
    etat["jauge"] = {"valeur": round(j.valeur, 1), "t": (t - timedelta(minutes=j.age_min)).isoformat()} if j else None
    nouveau = palier(ecart(j.valeur, t), j.estimee, etat["palier"]) if j else "normal"
    if nouveau != etat["palier"] or not etat["depuis"]:
        etat["palier"], etat["depuis"] = nouveau, t.isoformat()
    return j


def oui_actif(etat, t):
    return bool(etat["oui_jusqua"]) and t < _date(etat["oui_jusqua"])


def resume(etat, j, t):
    reset = (reset_avant(t) + timedelta(days=7)).astimezone()
    texte = f"Gardien : palier {NOMS[etat['palier']]}"
    texte += (f", jauge {j.valeur:.0f} % (relevé d'il y a {j.age_min:.0f} min), écart {ecart(j.valeur, t):+.1f} points"
              if j else ", jauge inconnue")
    texte += f", reset le {reset:%d/%m à %H:%M}."
    if oui_actif(etat, t):
        texte += f" Freins levés jusqu'à {_date(etat['oui_jusqua']).astimezone():%H:%M}."
    der = etat["releves"][-1] if etat["releves"] else {}
    if der.get("fable") is not None:
        texte += f" Fable {der['fable']:.0f} % au dernier relevé."
    if der.get("euros") is not None:
        texte += f" Usage supplémentaire : {der['euros']:.2f} €."
    return texte


# ---------- décisions ----------

def session_libre(cwd):
    c = (cwd or "").replace("\\", "/").rstrip("/").lower()
    return any(c == s or c.startswith(s + "/") for s in SESSIONS_LIBRES)


def message_systeme(prompt):
    """Rapport d'agent ou évènement de l'application : commence par une balise."""
    return bool(re.match(r"\s*(\[Subagent|<[a-z][a-z0-9_-]*[ >])", prompt))


def decider_message(ev, etat, t, j):
    prompt = ev.get("prompt") or ""
    m = OUI.fullmatch(prompt)
    if m:
        minutes = min(int(m[1]) * (60 if m[2].lower() == "h" else 1), 24 * 60)
        etat["oui_jusqua"] = (t + timedelta(minutes=minutes)).isoformat()
        return Decision(True, resume(etat, j, t), "commande")
    m = COMMANDE.fullmatch(prompt)
    if m:
        if m[1].lower() == "fin":
            etat["oui_jusqua"] = None
        return Decision(True, resume(etat, j, t), "commande")
    sid = ev.get("session_id") or "?"
    etat["sessions"].setdefault(sid, t.isoformat())
    if oui_actif(etat, t) or session_libre(ev.get("cwd")) or message_systeme(prompt):
        return RIEN
    if etat["palier"] == "arret" and not URGENT.match(prompt):
        return Decision(True, resume(etat, j, t) + " Message refusé : tape « gardien : 30 min » pour lever les freins, "
                        "ou commence par « urgent : » pour ce seul message.", "")
    textes = []
    averti = etat["avertis"].get(sid, {})
    if etat["palier"] != "normal" and averti.get("palier") != etat["palier"]:
        etat["avertis"][sid] = {"palier": etat["palier"], "t": t.isoformat()}
        textes.append(resume(etat, j, t) + " " + {
            "lest": "Fable est permis. Rappelle à l'utilisateur les chantiers lourds en attente, sans les lancer.",
            "econome": "Limite les coûts sans nuire au résultat : 2 sous-agents à la fois, sans fork ni model opus/fable passé à "
                       "l'appel. Si cette session est sur Fable ou Opus, dis à l'utilisateur qu'un modèle moins cher suffit peut-être.",
            "serre": "Coûts au minimum : pas de nouveau sous-agent sauf pour finir un travail commencé (1 à la fois). Propose "
                     "de reporter les chantiers lourds au jeudi. Si cette session est sur Fable, dis-le à l'utilisateur.",
            "arret": "Réponds au plus court.",
        }[etat["palier"]])
    dem = etat["demande_releve"]
    if (j is None or j.age_min > VIEILLE_MIN) and (not dem or t - _date(dem) > timedelta(minutes=VIEILLE_MIN)):
        etat["demande_releve"] = t.isoformat()
        textes.append("Gardien : la jauge locale est vieille. Si l'outil get_usage existe, appelle-le une fois puis lance "
                      f"`python \"{Path(__file__).as_posix()}\" releve <% hebdo tous modèles> <% Fable> <euros dépensés>`.")
    return Decision(False, "", "\n".join(textes))


def decider_agent(ev, etat, t):
    p = ev.get("tool_input") or {}
    genre, modele = str(p.get("subagent_type") or ""), str(p.get("model") or "").lower()
    k = etat["palier"]
    if k in ("lest", "normal") or oui_actif(etat, t) or session_libre(ev.get("cwd")) or (bool(AGENTS_LIBRES) and genre.lower().startswith(AGENTS_LIBRES)):
        return RIEN
    tete = f"Gardien, palier {NOMS[k]} : "
    fin = " L'utilisateur peut lever les freins en tapant « gardien : 30 min »."
    if k == "arret":
        return Decision(True, tete + "pas de sous-agent. Termine sans, au plus court." + fin, "")
    if genre == "fork":
        return Decision(True, tete + "pas de fork. Relance avec un agent borné." + fin, "")
    if re.search(r"opus|fable", modele):
        return Decision(True, tete + "relance sans le paramètre model, la fiche de l'agent décide." + fin, "")
    sid = ev.get("session_id") or "?"
    actifs = list(etat["agents"].values())
    if k == "serre":
        debut = etat["sessions"].get(sid)
        if not debut or _date(debut) >= _date(etat["depuis"]):
            return Decision(True, tete + "pas de nouveau sous-agent. Fais-le toi-même au plus court ou propose de reporter "
                            "au jeudi." + fin, "")
        if any(a["session"] == sid for a in actifs):
            return Decision(True, tete + "un seul sous-agent à la fois : attends la fin du précédent." + fin, "")
    elif len(actifs) >= MAX_ECONOME:
        return Decision(True, tete + "déjà 2 sous-agents en cours : attends la fin de l'un d'eux." + fin, "")
    return RIEN


def decider_modele(ev, etat, t):
    texte = json.dumps({k: v for k, v in ev.items() if "model" in k.lower() and not re.search("old|from|previous|current", k, re.I)})
    if "fable" not in texte.lower() or etat["palier"] in ("lest", "normal") or oui_actif(etat, t) or session_libre(ev.get("cwd")):
        return RIEN
    return Decision(True, f"Gardien, palier {NOMS[etat['palier']]} : passage à Fable refusé. Tape « gardien : 30 min » pour "
                    "lever les freins.", "")


def suivre_agent(ev, etat, t):
    aid = ev.get("agent_id")
    if not aid:
        return
    if ev["hook_event_name"] == "SubagentStart":
        etat["agents"][aid] = {"session": ev.get("session_id") or "?", "t": t.isoformat()}
    else:
        etat["agents"].pop(aid, None)


def decider(ev, etat, t, historique):
    nettoyer(etat, t)
    nom = ev.get("hook_event_name")
    if nom in ("SubagentStart", "SubagentStop"):
        suivre_agent(ev, etat, t)
        return RIEN
    j = actualiser(etat, t, historique)
    if nom == "UserPromptSubmit":
        return decider_message(ev, etat, t, j)
    if nom == "PreToolUse" and ev.get("tool_name") in ("Agent", "Task"):
        return decider_agent(ev, etat, t)
    if nom == "PreModelSwitch":
        return decider_modele(ev, etat, t)
    return RIEN


# ---------- entrées et sorties ----------

def sortie(ev, d, actif):
    """JSON rendu à Claude Code. À blanc : aucun refus ni contexte, sauf les commandes `gardien :`."""
    nom = ev.get("hook_event_name")
    commande = d.contexte == "commande"
    if not actif and not commande:
        return None
    if d.refus:
        if nom == "PreToolUse":
            return {"hookSpecificOutput": {"hookEventName": nom, "permissionDecision": "deny",
                                           "permissionDecisionReason": d.message}}
        return {"decision": "block", "reason": d.message}
    if d.contexte and nom == "UserPromptSubmit":
        return {"hookSpecificOutput": {"hookEventName": nom, "additionalContext": d.contexte}}
    return None


def noter(ev, d, etat, t, actif, chemin=None):
    prompt = ev.get("prompt") or ""
    balise = re.match(r"\s*(<[a-z][a-z0-9_-]*|\[Subagent)", prompt)
    ligne = {"t": t.isoformat(), "evenement": ev.get("hook_event_name"), "palier": etat["palier"], "refus": d.refus,
             "actif": actif, "agent": (ev.get("tool_input") or {}).get("subagent_type"), "sous_agent": bool(ev.get("agent_id")),
             "forme": balise[1] if balise else None, "cles": sorted(ev)}
    chemin = Path(chemin or JOURNAL)
    chemin.parent.mkdir(parents=True, exist_ok=True)
    with open(chemin, "a", encoding="utf-8") as f:
        f.write(json.dumps(ligne, ensure_ascii=False) + "\n")


def hook(flux, env, t=None):
    if env.get("GARDIEN_DISABLED") == "1":
        return None
    t = t or datetime.now(UTC)
    ev = json.loads(flux)
    actif = env.get("GARDIEN_ACTIF") == "1"
    etat = charger()
    d = decider(ev, etat, t, lire_historique())
    enregistrer(etat)
    noter(ev, d, etat, t, actif)
    return sortie(ev, d, actif)


def main(args):
    for f in (sys.stdin, sys.stdout, sys.stderr):
        f.reconfigure(encoding="utf-8")
    regler(os.environ)
    if args == ["hook"]:
        try:
            r = hook(sys.stdin.read(), os.environ)
            if r:
                print(json.dumps(r, ensure_ascii=False))
        except Exception as e:  # une panne du gardien ne bloque jamais le travail
            print(json.dumps({"systemMessage": f"Gardien des coûts en panne, rien n'est freiné : {type(e).__name__}"}))
        return 0
    t = datetime.now(UTC)
    if args[:1] == ["releve"] and 2 <= len(args) <= 4:
        try:
            v = [float(x.replace(",", ".")) for x in args[1:]]
        except ValueError:
            print("valeurs numériques attendues", file=sys.stderr)
            return 2
        if not all(0 <= x <= 100 for x in v[:2]):
            print("pourcentages hors de 0-100", file=sys.stderr)
            return 2
        etat = charger()
        v += [None] * (3 - len(v))
        etat["releves"].append({"t": t.isoformat(), "sd": v[0], "fable": v[1], "euros": v[2]})
        etat["demande_releve"] = t.isoformat()
        nettoyer(etat, t)
        j = actualiser(etat, t, lire_historique())
        enregistrer(etat)
        print(resume(etat, j, t))
        return 0
    if args == ["etat"]:
        etat = charger()
        print(resume(etat, actualiser(etat, t, lire_historique()), t))
        return 0
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
