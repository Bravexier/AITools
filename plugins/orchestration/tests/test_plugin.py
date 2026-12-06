"""Structure du plugin : agents, hooks, contexte. python3 -m unittest discover -s plugins/orchestration/tests"""

import json
import os
import re
import subprocess
import sys
import unittest

RACINE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUTILS_PERMIS = {
    "explorer": {"Read", "Grep", "Glob"},
    "implementer": {"Read", "Grep", "Glob", "Edit", "Write", "Bash"},
    "reviewer": {"Read", "Grep", "Glob", "Bash"},
    "tester": {"Read", "Grep", "Glob", "Bash"},
    "git-operator": {"Read", "Bash"},
}
# Sans `model` ni `effort`, un sous-agent hérite du modèle et de l'effort de la session, souvent Opus.
MODELE_EFFORT = {
    "explorer": ("sonnet", "medium"),
    "implementer": ("sonnet", "medium"),
    "reviewer": ("sonnet", "medium"),
    "tester": ("haiku", "medium"),
    "git-operator": ("haiku", "medium"),
}

# Sans fenêtre de compaction ni plafond de tours, un agent garde tout son contexte : un implementer est monté
# à 486 000 tokens en 147 appels. Haiku 5.5 coûte cinq fois plus au-delà de 100 000 tokens de prompt.
COMPACTION_TOURS = {
    "explorer": ("200000", "50"),
    "implementer": ("200000", "100"),
    "reviewer": ("200000", "50"),
    "tester": ("100000", "40"),
    "git-operator": ("100000", "25"),
}


def frontmatter(chemin):
    with open(chemin, encoding="utf-8") as f:
        texte = f.read()
    bloc = re.match(r"^---\n(.*?)\n---\n", texte, re.S).group(1)
    return dict(ligne.split(": ", 1) for ligne in bloc.splitlines() if ": " in ligne), texte


class Agents(unittest.TestCase):
    def test_outils_minimaux_sans_delegation(self):
        dossier = os.path.join(RACINE, "agents")
        noms = sorted(f[:-3] for f in os.listdir(dossier) if f.endswith(".md"))
        self.assertEqual(noms, sorted(OUTILS_PERMIS))
        for nom in noms:
            with self.subTest(agent=nom):
                champs, texte = frontmatter(os.path.join(dossier, nom + ".md"))
                self.assertEqual(champs["name"], nom)
                self.assertTrue(champs["description"])
                outils = {o.strip() for o in champs["tools"].split(",")}
                self.assertEqual(outils, OUTILS_PERMIS[nom])
                self.assertFalse(outils & {"Agent", "Task"})
                self.assertIn("Statut : terminé | partiel | bloqué", texte)
                self.assertIn("Suite :", texte)
                self.assertIn("bloqué — règle métier à confirmer", texte)

    def test_modele_et_effort_explicites(self):
        dossier = os.path.join(RACINE, "agents")
        noms = sorted(f[:-3] for f in os.listdir(dossier) if f.endswith(".md"))
        self.assertEqual(set(noms), set(MODELE_EFFORT))
        for nom in noms:
            with self.subTest(agent=nom):
                champs, _ = frontmatter(os.path.join(dossier, nom + ".md"))
                self.assertEqual((champs.get("model"), champs.get("effort")), MODELE_EFFORT[nom])

    def test_compaction_et_plafond_de_tours(self):
        dossier = os.path.join(RACINE, "agents")
        for nom, attendu in COMPACTION_TOURS.items():
            with self.subTest(agent=nom):
                champs, _ = frontmatter(os.path.join(dossier, nom + ".md"))
                self.assertEqual((champs.get("autoCompactWindow"), champs.get("maxTurns")), attendu)

    def test_format_de_la_consigne_prime(self):
        # Les prompts superpowers fixent leur propre rapport (DONE, BLOCKED…) : l'agent ne doit pas imposer le sien.
        for nom in OUTILS_PERMIS:
            with self.subTest(agent=nom):
                _, texte = frontmatter(os.path.join(RACINE, "agents", nom + ".md"))
                self.assertIn("Si la consigne fixe un format de rapport", texte)
                self.assertNotIn("Rapport (obligatoire)", texte)

    def test_implementer_peut_commiter_sans_pousser(self):
        _, texte = frontmatter(os.path.join(RACINE, "agents", "implementer.md"))
        self.assertIn("`git commit` local, rien d'autre (ni push", texte)

    def test_aucune_validation_de_plan_imposee(self):
        # Contredirait l'exécution continue de superpowers.
        for rel in ("context/orchestrateur.md", "skills/orchestration/SKILL.md"):
            with self.subTest(fichier=rel), open(os.path.join(RACINE, *rel.split("/")), encoding="utf-8") as f:
                texte = f.read()
                self.assertNotIn("même minime", texte)
                self.assertNotIn("validation du plan entier", texte)
                self.assertIn("superpowers", texte)


    def test_economie_de_jetons(self):
        # Leçons du 5 décembre 2026 : cache d'un sous-agent de 5 minutes, état d'un agent en arrière-plan.
        with open(os.path.join(RACINE, "context", "orchestrateur.md"), encoding="utf-8") as f:
            texte = f.read()
        self.assertIn("seulement dans les 5 minutes qui suivent son rapport", texte)
        self.assertIn("attends sa notification", texte)
        self.assertIn("pas de troisième", texte)


class Copilot(unittest.TestCase):
    """Le côté Copilot du plugin : agents générés, manifeste à part."""

    def agents(self):
        dossier = os.path.join(RACINE, "copilot", "agents")
        for nom in sorted(os.listdir(dossier)):
            with open(os.path.join(dossier, nom), encoding="utf-8") as f:
                yield nom, f.read()

    def test_agents_a_jour(self):
        sortie = subprocess.run([sys.executable, os.path.join(RACINE, "scripts", "agents-copilot.py"), "--verifier"],
                                capture_output=True, text=True, encoding="utf-8", timeout=20, env={**os.environ, "PYTHONUTF8": "1"})
        self.assertEqual((sortie.returncode, sortie.stdout), (0, ""))

    def test_outils_equivalents_sans_delegation(self):
        # Sans `tools`, Copilot donne tous les outils ; `agent` permettrait de déléguer.
        attendus = {"explorer": "['read', 'search']", "implementer": "['read', 'search', 'edit', 'execute']",
                    "reviewer": "['read', 'search', 'execute']", "tester": "['read', 'search', 'execute']",
                    "git-operator": "['read', 'execute']"}
        vus = {}
        for nom, texte in self.agents():
            entete = re.match(r"^---\n(.*?)\n---\n", texte, re.S).group(1)
            champs = dict(ligne.split(": ", 1) for ligne in entete.splitlines())
            self.assertEqual(set(champs), {"name", "description", "tools"}, nom)
            self.assertEqual(nom, champs["name"] + ".agent.md")
            vus[champs["name"][len("orchestration-"):]] = champs["tools"]
        self.assertEqual(vus, attendus)

    def test_contrat_recopie_et_taille(self):
        for nom, texte in self.agents():
            with self.subTest(agent=nom):
                self.assertLess(len(texte), 30000)  # limite documentée de Copilot
                self.assertIn("**Le brief borne tout.**", texte)
                self.assertIn("Statut : terminé | partiel | bloqué", texte)
                self.assertNotIn("Bash", texte)

    def test_manifeste(self):
        lus = []
        for chemin in (("plugin.json",), (".claude-plugin", "plugin.json")):
            with open(os.path.join(RACINE, *chemin), encoding="utf-8") as f:
                lus.append(json.load(f))
        copilot, claude = lus
        self.assertEqual((copilot["name"], copilot["version"]), (claude["name"], claude["version"]))
        for champ in ("agents", "skills", "hooks"):
            self.assertTrue(os.path.exists(os.path.join(RACINE, copilot[champ])), champ)
        # Sans ce fichier vide, Copilot chargerait hooks/hooks.json, écrit pour Claude Code.
        with open(os.path.join(RACINE, copilot["hooks"]), encoding="utf-8") as f:
            self.assertEqual(json.load(f)["hooks"], {})


class Hooks(unittest.TestCase):
    def test_declarations(self):
        with open(os.path.join(RACINE, "hooks", "hooks.json"), encoding="utf-8") as f:
            hooks = json.load(f)["hooks"]
        for evenement in ("SessionStart", "SubagentStart", "SubagentStop"):
            commande = hooks[evenement][0]["hooks"][0]["command"]
            for chemin in re.findall(r'\$\{CLAUDE_PLUGIN_ROOT\}/([^"]+)"', commande):
                self.assertTrue(os.path.exists(os.path.join(RACINE, chemin)), chemin)

    def test_garde_fou_git_en_dependance(self):
        # Sans la dépendance, une installation neuve (session cloud) n'aurait plus de garde-fou Git.
        with open(os.path.join(RACINE, ".claude-plugin", "plugin.json"), encoding="utf-8") as f:
            self.assertEqual(json.load(f)["dependencies"], ["git-guard"])
        with open(os.path.join(RACINE, "..", "..", ".claude-plugin", "marketplace.json"), encoding="utf-8") as f:
            self.assertIn("git-guard", [p["name"] for p in json.load(f)["plugins"]])
        self.assertFalse(os.path.exists(os.path.join(RACINE, "hooks", "git-guard.py")))

    def contexte(self, entree="", **env):
        # Le hook lit stdin (session_id) : on le fournit toujours, même vide.
        sortie = subprocess.run([sys.executable, os.path.join(RACINE, "hooks", "session-context.py")],
                                input=entree, capture_output=True, text=True, encoding="utf-8", timeout=20,
                                env={**os.environ, **env})
        return sortie.returncode, sortie.stdout

    def test_contexte_montre_la_session_dans_la_commande(self):
        code, texte = self.contexte(json.dumps({"session_id": "sess-a", "hook_event_name": "SessionStart"}),
                                    ORCHESTRATION_DISABLED="")
        self.assertEqual(code, 0)
        self.assertIn('task-state.py" --session sess-a`', texte)

    def test_contexte_sans_session_valide_reste_sans_option(self):
        for entree in ("", json.dumps({"session_id": "../x"})):
            with self.subTest(entree=entree):
                code, texte = self.contexte(entree, ORCHESTRATION_DISABLED="")
                self.assertEqual(code, 0)
                self.assertIn('task-state.py"`', texte)
                self.assertNotIn("--session", texte)

    def test_commande_task_status_cible_la_session(self):
        with open(os.path.join(RACINE, "commands", "task-status.md"), encoding="utf-8") as f:
            texte = f.read()
        self.assertIn('task-state.py" --session "${CLAUDE_SESSION_ID}" show`', texte)

    def test_contexte_de_session(self):
        code, texte = self.contexte(ORCHESTRATION_DISABLED="")
        self.assertEqual(code, 0)
        self.assertIn("La méthode vient de superpowers", texte)
        self.assertIn("jamais modifiée sans accord explicite", texte)
        self.assertNotIn("@RACINE@", texte)
        self.assertIn("/scripts/task-state.py", texte)

    def test_contexte_desactivable(self):
        self.assertEqual(self.contexte(ORCHESTRATION_DISABLED="1"), (0, ""))

    def test_lanceur_python(self):
        # Code sans apostrophes ni guillemets : sous Windows, le sh de Git relit la ligne de
        # commande et les retire (print('ok') y deviendrait print(ok)).
        sortie = subprocess.run(["sh", os.path.join(RACINE, "scripts", "py.sh"), "-c", "print(42)"],
                                capture_output=True, text=True, timeout=20)
        self.assertEqual((sortie.returncode, sortie.stdout.strip()), (0, "42"))


if __name__ == "__main__":
    unittest.main()
