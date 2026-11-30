"""Lecture des journaux locaux de Claude Code et coût de chaque appel.

Source : ~/.claude/projects/**/*.jsonl (champ message.usage des réponses). Rien n'est modifié ni envoyé.
Coût en équivalent API, d'après tarifs.json : un poids relatif, la limite d'un forfait n'est pas en dollars.
"""
import argparse
import json
import os
import sys
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

PROJECTS = Path(os.environ.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude") / "projects"
SESSIONS_META = None  # dossier des fiches de session de l'app de bureau ; None : cherché aux emplacements connus

_TARIFS = json.loads(Path(__file__).with_name("tarifs.json").read_text(encoding="utf-8"))
PRICES = {modele: tuple(prix) for modele, prix in _TARIFS["modeles"].items()}  # $/MTok : entrée, sortie, lecture cache
DEFAULT_MODEL = _TARIFS["defaut"]
SANS_TARIF = defaultdict(int)  # modèles absents de PRICES, comptés au prix de DEFAULT_MODEL : nombre d'appels


def prix(model):
    return PRICES.get(model, PRICES[DEFAULT_MODEL])


def tokens(u):
    """Les compteurs d'un appel ; `ctx` est tout ce qui a été envoyé, `write1h` la part de `write` gardée une heure."""
    cc = u.get("cache_creation") or {}
    w1h = cc.get("ephemeral_1h_input_tokens") or 0
    w5m = cc.get("ephemeral_5m_input_tokens") or 0
    entree, lu, ecrit = (u.get(k) or 0 for k in ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"))
    if w1h + w5m == 0:
        w5m = ecrit
    return {"in": entree, "out": u.get("output_tokens") or 0, "read": lu, "write": ecrit, "write1h": w1h, "write5m": w5m,
            "ctx": entree + lu + ecrit}


def cost(model, u):
    if model not in PRICES:
        SANS_TARIF[model] += 1
    pin, pout, pread = prix(model)
    t = tokens(u)
    # Écriture du cache : 1,25 fois (5 min) ou 2 fois (1 h) le prix d'entrée.
    return (t["in"] * pin + t["out"] * pout + t["read"] * pread + t["write5m"] * pin * 1.25 + t["write1h"] * pin * 2.0) / 1e6


def dossiers_sessions():
    if SESSIONS_META is not None:
        return [SESSIONS_META]
    bases = [Path.home() / "Library/Application Support/Claude", Path.home() / ".config/Claude"]
    if os.environ.get("APPDATA"):
        bases.append(Path(os.environ["APPDATA"]) / "Claude")
    if os.environ.get("LOCALAPPDATA"):
        bases += sorted((Path(os.environ["LOCALAPPDATA"]) / "Claude-Data").glob("*"))
    return [d for d in (b / "claude-code-sessions" for b in bases) if d.is_dir()]


def load_titles():
    """Titre, dossier, effort et modèle des sessions de l'app de bureau, par identifiant de journal."""
    titles = {}
    for dossier in dossiers_sessions():
        for f in dossier.rglob("local_*.json"):
            try:
                d = json.loads(f.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            if isinstance(d, dict) and d.get("cliSessionId"):
                titles[d["cliSessionId"]] = {"title": d.get("title") or "?", "cwd": d.get("cwd"), "effort": d.get("effort"),
                                             "model": d.get("model"), "local_id": d.get("sessionId")}
    return titles


def agent_label(jsonl):
    """Libellé du sous-agent à partir du .meta.json voisin, ou du nom de workflow."""
    label = None
    try:
        m = json.loads(jsonl.with_name(jsonl.stem + ".meta.json").read_text(encoding="utf-8"))
        label = f"{m.get('agentType', '?')} : {m.get('description', '')}"
    except (OSError, ValueError):
        pass
    if "workflows" in jsonl.parts:
        label = f"workflow {jsonl.parts[jsonl.parts.index('workflows') + 1]}" + (f" / {label}" if label else "")
    return label or jsonl.stem


def appels(journal):
    """Les appels d'un journal : {message.id: (date, modèle, usage)}, la dernière ligne d'une réponse l'emportant."""
    derniers = {}
    with journal.open(encoding="utf-8", errors="replace") as fh:
        for line in fh:
            if '"usage"' not in line or '"assistant"' not in line:
                continue
            try:
                o = json.loads(line)
            except ValueError:
                continue
            msg = o.get("message") or {}
            if o.get("type") == "assistant" and msg.get("usage") and msg.get("id"):
                derniers[msg["id"]] = (o.get("timestamp"), msg.get("model"), msg["usage"])
    return {mid: (lire_date(ts), model, u) for mid, (ts, model, u) in derniers.items() if ts and model != "<synthetic>"}


def iter_calls(since):
    """Rend un appel API par message.id (dédoublonné), avec session racine et agent."""
    files = [p for p in PROJECTS.rglob("*.jsonl") if p.name != "journal.jsonl" and len(p.relative_to(PROJECTS).parts) > 1]
    files = [(p.stat().st_mtime, p) for p in files]
    seen = set()
    for _, p in sorted((x for x in files if x[0] >= since.timestamp()), key=lambda x: x[0]):
        rel = p.relative_to(PROJECTS).parts
        agent = None if len(rel) == 2 else agent_label(p)
        for mid, (t, model, u) in appels(p).items():
            if mid not in seen:
                seen.add(mid)
                yield {"t": t, "model": model, "u": u, "project": rel[0], "root": Path(rel[1]).stem, "agent": agent}


def lire_date(texte):
    t = datetime.fromisoformat(texte.replace("Z", "+00:00"))
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)


def type_date(texte):
    try:
        return lire_date(texte)
    except ValueError:
        raise argparse.ArgumentTypeError(f"date ISO attendue (2026-01-31T16:00Z), reçu : {texte}")


def analyseur(doc, depuis=True):
    """Analyseur d'arguments commun ; sort en UTF-8, la console Windows en cp1252 ferait planter l'affichage."""
    for flux in (sys.stdout, sys.stderr):
        flux.reconfigure(encoding="utf-8")
    a = argparse.ArgumentParser(description=doc, formatter_class=argparse.RawDescriptionHelpFormatter)
    if depuis:
        a.add_argument("depuis", nargs="?", type=type_date, default=datetime.now(timezone.utc) - timedelta(days=7),
                       help="début de la période, ISO (UTC sans fuseau) ; par défaut il y a 7 jours")
    return a


def part(valeur, total):
    return 100 * valeur / total if total else 0.0


def alerte_tarifs():
    if SANS_TARIF:
        print(f"\nATTENTION : modèles sans tarif, comptés au prix de {DEFAULT_MODEL} : {dict(SANS_TARIF)}")
