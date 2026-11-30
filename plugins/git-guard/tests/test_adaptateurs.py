"""Adaptateur Copilot et déclarations : python3 -m unittest discover -s plugins/git-guard/tests"""

import json
import os
import re
import subprocess
import sys
import tempfile
import unittest

RACINE = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
SANS_ENCODAGE_FORCE = {k: v for k, v in os.environ.items() if k not in ("PYTHONIOENCODING", "PYTHONUTF8", "GIT_GUARD_STRICT")}


def lire_json(*chemin):
    with open(os.path.join(RACINE, *chemin), encoding="utf-8") as f:
        return json.load(f)


def copilot(entree, adaptateur="copilot.py"):
    """Lance l'adaptateur dans un vrai processus : (code, JSON rendu ou None)."""
    octets = entree if isinstance(entree, bytes) else json.dumps(entree, ensure_ascii=False).encode("utf-8")
    sortie = subprocess.run([sys.executable, os.path.join(RACINE, "hooks", adaptateur)], input=octets,
                            capture_output=True, timeout=20, env=SANS_ENCODAGE_FORCE)
    texte = sortie.stdout.decode("utf-8")
    return sortie.returncode, json.loads(texte) if texte else None


class Copilot(unittest.TestCase):
    def test_refus_au_premier_niveau(self):
        for args in ({"command": "git push --force"}, json.dumps({"command": "git push --force"})):
            with self.subTest(args=args):
                code, rendu = copilot({"toolName": "bash", "toolArgs": args, "cwd": ""})
                self.assertEqual((code, rendu["permissionDecision"]), (0, "deny"))
                self.assertIn("forcé", rendu["permissionDecisionReason"])
                self.assertNotIn("hookSpecificOutput", rendu)

    def test_demande_sous_powershell(self):
        code, rendu = copilot({"toolName": "powershell", "toolArgs": {"command": "& git.exe reset --hard"}, "cwd": ""})
        self.assertEqual((code, rendu["permissionDecision"]), (0, "ask"))

    def test_push_implicite_depuis_main(self):
        with tempfile.TemporaryDirectory() as depot:
            subprocess.run(["git", "init", "-q", "-b", "main", depot], check=True)
            code, rendu = copilot({"toolName": "bash", "toolArgs": {"command": "git push"}, "cwd": depot})
            self.assertEqual((code, rendu["permissionDecision"]), (0, "deny"))

    def test_aucune_decision_et_jamais_d_echec(self):
        # Un code non nul ferait refuser l'outil par Copilot.
        for entree in (b"", b"pas du json", b"[]", {"toolName": "bash"}, {"toolName": "bash", "toolArgs": "pas du json"},
                       {"toolName": "bash", "toolArgs": {"command": 42}}, {"toolName": 3, "toolArgs": {"command": "git push -f"}},
                       {"toolName": "edit", "toolArgs": {"command": "git push --force"}},
                       {"toolName": "bash", "toolArgs": {"command": "git status"}}):
            with self.subTest(entree=entree):
                self.assertEqual(copilot(entree), (0, None))


class Declarations(unittest.TestCase):
    def test_manifestes_d_accord(self):
        claude, cop = lire_json(".claude-plugin", "plugin.json"), lire_json("plugin.json")
        self.assertEqual(cop.pop("hooks"), "hooks.json")
        self.assertEqual(claude, cop)

    def test_fichiers_des_hooks_presents(self):
        textes = [json.dumps(lire_json(*c)) for c in (("hooks", "hooks.json"), ("hooks.json",))]
        chemins = re.findall(r"PLUGIN_ROOT\}/([\w./-]+)", " ".join(textes))
        self.assertEqual(set(chemins), {"scripts/py.sh", "hooks/claude.py", "hooks/copilot.py"})
        for chemin in chemins:
            self.assertTrue(os.path.exists(os.path.join(RACINE, chemin)), chemin)

    def test_copilot_sans_python_ne_refuse_pas_tout(self):
        hook = lire_json("hooks.json")["hooks"]["preToolUse"][0]
        for shell in ("bash", "powershell"):
            self.assertTrue(hook[shell].endswith("; exit 0"), shell)

    def test_coeur_sans_mot_de_harnais(self):
        with open(os.path.join(RACINE, "coeur", "git_guard.py"), encoding="utf-8") as f:
            texte = f.read()
        for mot in ("Claude", "Copilot", "tool_input", "hookSpecificOutput", "stdin"):
            self.assertNotIn(mot, texte)

    def test_lanceur_python(self):
        # Code sans apostrophes ni guillemets : le sh de Git pour Windows les retirerait.
        sortie = subprocess.run(["sh", os.path.join(RACINE, "scripts", "py.sh"), "-c", "print(42)"],
                                capture_output=True, text=True, timeout=20)
        self.assertEqual((sortie.returncode, sortie.stdout.strip()), (0, "42"))


if __name__ == "__main__":
    unittest.main()
