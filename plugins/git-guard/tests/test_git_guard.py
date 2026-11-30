"""Cas du hook git-guard : python3 -m unittest discover -s plugins/git-guard/tests"""

import base64
import io
import json
import os
import shlex
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock

ICI = os.path.dirname(os.path.abspath(__file__))
HOOK = os.path.join(ICI, "..", "hooks", "claude.py")
sys.path[:0] = [os.path.join(ICI, "..", "hooks"), os.path.join(ICI, "..", "coeur")]

import claude as hook  # noqa: E402
import git_guard  # noqa: E402


# Comme Claude Code : rien n'impose l'UTF-8 à Python (sous Windows, il prendrait cp1252).
SANS_ENCODAGE_FORCE = {k: v for k, v in os.environ.items() if k not in ("PYTHONIOENCODING", "PYTHONUTF8", "GIT_GUARD_STRICT")}


class _Flux:
    """Faux stdin/stdout : le hook n'en lit et n'en écrit que le `.buffer` (octets)."""

    def __init__(self, octets=b""):
        self.buffer = io.BytesIO(octets)


def lancer_brut(entree: str, **env):
    """Appelle main() du hook comme Claude Code : JSON en UTF-8 sur stdin, sortie lue en UTF-8
    (octets invalides remplacés par U+FFFD). Rend (code de sortie, texte lu)."""
    stdin, stdout = _Flux(entree.encode("utf-8")), _Flux()
    # Environnement isolé, rendu intact à la sortie ; sys.stdin et sys.stdout aussi.
    with mock.patch.dict(os.environ, {**SANS_ENCODAGE_FORCE, **env}, clear=True):
        with mock.patch.object(sys, "stdin", stdin):
            with mock.patch.object(sys, "stdout", stdout):
                code = hook.main()
    return code, stdout.buffer.getvalue().decode("utf-8", "replace")


def lancer_processus(entree: str, **env):
    """Comme lancer_brut, mais dans un vrai processus Python (encodage par défaut du système)."""
    sortie = subprocess.run([sys.executable, HOOK], input=entree.encode("utf-8"), capture_output=True,
                            timeout=20, env={**SANS_ENCODAGE_FORCE, **env})
    return sortie.returncode, sortie.stdout.decode("utf-8", "replace")


def _decision(code, texte):
    """(code de sortie, décision ou None) d'après le texte rendu par le hook."""
    if not texte.strip():
        return code, None
    return code, json.loads(texte)["hookSpecificOutput"]["permissionDecision"]


def lancer(entree: str, **env):
    """Appelle le hook comme Claude Code : rend (code de sortie, décision ou None)."""
    return _decision(*lancer_brut(entree, **env))


def evenement(commande, cwd="", tool_name="Bash"):
    # Comme Claude Code : les caractères non ASCII arrivent tels quels, pas en \uXXXX.
    return json.dumps({"tool_name": tool_name, "tool_input": {"command": commande}, "cwd": cwd}, ensure_ascii=False)


class DepotTemporaire:
    """Un dépôt Git jetable sur une branche donnée, pour les push implicites."""

    def __init__(self, branche, prefixe=None):
        self.branche = branche
        self.prefixe = prefixe

    def __enter__(self):
        self.dossier = tempfile.TemporaryDirectory(prefix=self.prefixe)
        subprocess.run(["git", "init", "-q", "-b", self.branche, self.dossier.name], check=True)
        return self.dossier.name

    def __exit__(self, *exc):
        self.dossier.cleanup()


class CasDeLIssue(unittest.TestCase):
    """Les cas exigés par les critères d'acceptation, en appelant main() du hook."""

    def test_ask(self):
        for commande in ["git reset --hard", "git -C x clean -fd", "git checkout -- .", "git branch -D x"]:
            with self.subTest(commande=commande):
                self.assertEqual(lancer(evenement(commande)), (0, "ask"))

    def test_deny(self):
        for commande in ["git push --force", "git push origin +b", "git push origin main"]:
            with self.subTest(commande=commande):
                self.assertEqual(lancer(evenement(commande)), (0, "deny"))

    def test_aucune_decision(self):
        for commande in ["git status", "git log --oneline", "git fetch origin", "ls -la", "echo git push --force",
                         'git commit -m "x"', "git push origin feature/x", "git -C x rebase main"]:
            with self.subTest(commande=commande):
                self.assertEqual(lancer(evenement(commande)), (0, None))

    def test_rebase_puis_tests_sans_demande(self):
        # La commande qui arrêtait une session : rebase sur la base, puis les tests du lot.
        commande = ('cd /c/Git/Depot/.claude/worktrees/lot && git rebase origin/dev 2>&1 | tail -3'
                    ' && git log --oneline -2 && cd client && node --test test/a.test.mjs test/b.test.mjs 2>&1'
                    ' | grep -E "(tests|pass|fail|skipped) [0-9]+|✕" | head -20')
        self.assertEqual(lancer(evenement(commande)), (0, None))

    def test_entree_invalide(self):
        for entree in ["", "pas du json", "[]", "null", json.dumps({"tool_name": "Bash"}),
                       json.dumps({"tool_name": "Bash", "tool_input": {"command": 42}}),
                       json.dumps({"tool_name": "Read", "tool_input": {"file_path": "x"}})]:
            with self.subTest(entree=entree):
                self.assertEqual(lancer(entree), (0, None))


class Encodage(unittest.TestCase):
    """Claude Code envoie et lit de l'UTF-8, même sous Windows où Python prend cp1252 par défaut."""

    def test_raison_lisible(self):
        # Cassé si le hook écrit dans l'encodage local : Claude Code lirait « push forc� interdit ».
        code, texte = lancer_processus(evenement("git push --force"))
        self.assertEqual(code, 0)
        self.assertIn("forcé", json.loads(texte)["hookSpecificOutput"]["permissionDecisionReason"])

    def test_push_implicite_depuis_un_dossier_accentue(self):
        # Cassé si le hook lit stdin dans l'encodage local : le cwd « …dépôt… » devient « …dÃ©pÃ´t… »,
        # git n'y trouve pas la branche courante et le push depuis main n'est plus refusé.
        with DepotTemporaire("main", prefixe="dépôt-") as depot:
            self.assertEqual(_decision(*lancer_processus(evenement("git push", depot))), (0, "deny"))


class Analyse(unittest.TestCase):
    def d(self, commande, cwd=""):
        decision = git_guard.decider(commande, cwd, strict=False)
        return decision[0] if decision else None

    def test_enchainements(self):
        self.assertEqual(self.d("git status && git reset --hard"), "ask")
        self.assertEqual(self.d("git status; git push -f origin x"), "deny")
        self.assertEqual(self.d("git log | head\ngit push origin develop"), "deny")
        self.assertEqual(self.d("cd a || git push origin release/1.2"), "deny")
        self.assertEqual(self.d("git add a && git push --force origin x"), "deny")
        self.assertEqual(self.d('bash -c "git push origin main"'), "deny")
        self.assertEqual(self.d("echo $(git push origin master)"), "deny")
        self.assertEqual(self.d("FOO=1 sudo git reset --hard"), "ask")
        self.assertEqual(self.d("/usr/bin/git reset --hard"), "ask")

    def test_options_globales(self):
        self.assertEqual(self.d("git -c user.name=x reset --hard"), "ask")
        self.assertEqual(self.d("git --no-pager -C sub log"), None)
        self.assertEqual(self.d("git --git-dir .git push origin support/2"), "deny")

    def test_push(self):
        self.assertEqual(self.d("git push --force-with-lease origin x"), "deny")
        self.assertEqual(self.d("git push -uf origin x"), "deny")
        self.assertEqual(self.d("git push --all origin"), "deny")
        self.assertEqual(self.d("git push --mirror"), "deny")
        self.assertEqual(self.d("git push origin HEAD:refs/heads/main"), "deny")
        self.assertEqual(self.d("git push origin --delete main"), "deny")
        self.assertEqual(self.d("git push origin :master"), "deny")
        self.assertEqual(self.d("git push -u origin feature/x"), None)
        self.assertEqual(self.d("git push origin mainline"), None)
        self.assertEqual(self.d('git commit -m "pas un push --force"'), None)

    def test_push_implicite(self):
        with DepotTemporaire("main") as depot:
            self.assertEqual(self.d("git push", depot), "deny")
            self.assertEqual(self.d("git push origin HEAD", depot), "deny")
        with DepotTemporaire("feature/x") as depot:
            self.assertEqual(self.d("git push", depot), None)

    def test_ecritures_courantes(self):
        # Aucune demande : une fenêtre par commande arrêtait les sessions sans rien protéger.
        for commande in ["git add f", "git commit -m x", "git commit --amend", "git rebase origin/dev",
                         "git rebase --continue", "git merge x", "git pull", "git cherry-pick a", "git revert a",
                         "git checkout x", "git checkout -b y", "git checkout --ours f", "git checkout -- f",
                         "git switch -c y", "git restore f", "git restore --staged .", "git reset --soft HEAD~1",
                         "git reset f", "git clean -nd", "git rm f", "git mv a b", "git stash", "git stash pop",
                         "git tag v1", "git tag -d v1", "git branch nouvelle", "git branch -d x", "git branch -m y",
                         "git config user.name x", "git config --unset a.b", "git config set a.b c",
                         "git remote add o url", "git remote set-url o url"]:
            with self.subTest(commande=commande):
                self.assertEqual(self.d(commande), None)

    def test_destructrices(self):
        for commande in ["git reset --hard", "git reset -q --hard origin/dev", "git clean -fd", "git clean -fdx",
                         "git checkout .", "git checkout -- .", "git checkout -q HEAD -- .", "git checkout -f x",
                         "git checkout --force", "git switch -f x", "git switch --discard-changes x",
                         "git restore .", "git restore --source HEAD~1 -- .", "git restore --staged --worktree .",
                         "git restore -SW :/", "git stash drop", "git stash clear", "git branch -D x",
                         "git branch -d -f x", "git branch --delete --force x"]:
            with self.subTest(commande=commande):
                self.assertEqual(self.d(commande), "ask")

    def test_consultations(self):
        for commande in ["git diff", "git diff --cached", "git show HEAD", "git stash list", "git stash show",
                         "git tag", "git tag -l 'v*'", "git branch", "git branch -a", "git branch --list 'f*'",
                         "git branch --show-current", "git config --get user.name", "git config user.name",
                         "git config --list", "git config get a.b", "git remote", "git remote -v",
                         "git remote get-url origin", "git rev-parse HEAD", "git blame f"]:
            with self.subTest(commande=commande):
                self.assertEqual(self.d(commande), None)

    def test_guillemets_non_fermes(self):
        self.assertEqual(self.d('git clean -fd "x'), "ask")
        self.assertEqual(self.d("git status '"), None)


class PushForceAvecBail(unittest.TestCase):
    """--force-with-lease : permis sur une branche née dans ce dépôt local (celle de l'agent), refusé partout ailleurs."""

    @classmethod
    def setUpClass(cls):
        cls.dossier = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.dossier.cleanup)
        cls.depot = os.path.join(cls.dossier.name, "local")
        distant = os.path.join(cls.dossier.name, "distant")
        cls.git(cls.dossier.name, "init", "-q", "-b", "dev", distant)
        cls.git(distant, "commit", "-q", "--allow-empty", "-m", "x")
        for branche in ("master", "develop", "release/1", "feature/autrui", "feature/autrui2", "feature/jamais-prise"):
            cls.git(distant, "branch", branche)
        cls.git(cls.dossier.name, "clone", "-q", distant, cls.depot)
        cls.git(cls.depot, "switch", "-q", "-c", "feature/a", "origin/dev")
        cls.git(cls.depot, "branch", "feature/avant")
        cls.git(cls.depot, "branch", "-m", "feature/avant", "feature/renommee")
        cls.git(cls.depot, "checkout", "-q", "feature/autrui")  # récupérée (suivi automatique)
        cls.git(cls.depot, "checkout", "-q", "-b", "feature/autrui2", "origin/feature/autrui2")  # récupérée (nommée)
        cls.git(cls.depot, "branch", "release/2", "origin/dev")  # protégée, même née ici
        cls.arbre = os.path.join(cls.dossier.name, "arbre")
        cls.git(cls.depot, "worktree", "add", "-q", "-b", "feature/worktree", cls.arbre, "origin/dev")
        cls.git(cls.depot, "switch", "-q", "dev")

    @staticmethod
    def git(dossier, *args):
        subprocess.run(["git", "-C", dossier, "-c", "user.name=x", "-c", "user.email=x@x", *args],
                       check=True, capture_output=True)

    def d(self, commande, cwd=None, shell="posix"):
        decision = git_guard.decider(commande, cwd or self.depot, shell, strict=False)
        return decision[0] if decision else None

    def verifier(self, commandes, attendu):
        for commande in commandes:
            with self.subTest(commande=commande):
                self.assertEqual(self.d(commande), attendu)

    def test_branche_nee_ici(self):
        self.verifier(["git push --force-with-lease origin feature/a", "git push -u --force-with-lease origin feature/a",
                       "git push origin feature/a --force-with-lease",
                       "git push --force-with-lease --force-if-includes origin feature/a",
                       "git push --force-with-lease=feature/a:abc123 origin feature/a",
                       "git push --force-with-lease origin feature/a:feature/a",
                       "git push --force-with-lease origin refs/heads/feature/a:refs/heads/feature/a",
                       "git push --force-with-lease origin feature/renommee",
                       "cd ailleurs && git fetch -q && rtk git push --force-with-lease origin feature/a",
                       "git push --force-with-lease origin feature/worktree"], None)
        self.assertIsNone(self.d("git push --force-with-lease origin feature/a", cwd=self.arbre), "depuis un autre worktree")
        self.assertIsNone(self.d(f"git -C '{self.arbre}' push --force-with-lease origin feature/worktree", cwd=self.dossier.name))
        self.assertIsNone(self.d("git push --force-with-lease origin feature/a", shell="powershell"))

    def test_branches_protegees(self):
        self.verifier(["git push --force-with-lease origin " + b
                       for b in ("dev", "main", "master", "develop", "release/1", "release/2", "support/1", "refs/heads/dev", "DEV",
                                 "feature/a:dev", "HEAD:master", "feature/a:refs/heads/dev")], "deny")

    def test_branche_d_autrui(self):
        self.verifier(["git push --force-with-lease origin " + b
                       for b in ("feature/autrui", "feature/autrui2", "feature/jamais-prise", "feature/inconnue",
                                 "feature/a:feature/autrui", "feature/a:feature/renommee")], "deny")

    def test_branche_non_nommee_ou_plusieurs(self):
        self.verifier(["git push --force-with-lease", "git push --force-with-lease origin",
                       "git push --force-with-lease origin HEAD", "git push --force-with-lease origin HEAD:feature/a",
                       "git push --force-with-lease origin feature/a feature/renommee",
                       "git push --force-with-lease origin $(git branch --show-current)",
                       "git push --force-with-lease --tags origin feature/a",
                       "git push --force-with-lease --tag origin feature/a", "git push --force-with-lease --forc origin feature/a",
                       "git push --force-with-lease --delete origin feature/a", "git push --force-with-lease origin :feature/a",
                       "git -c push.followTags=true push --force-with-lease origin feature/a",
                       "git push --force-with-lease --prune origin feature/a",
                       "git push --force-with-lease origin tag v1", "git push --force-with-lease origin 'feature/*'",
                       "git push --force-with-lease --all origin", "git push --force-with-lease --mirror origin"], "deny")

    def test_force_sans_bail_reste_refuse(self):
        self.verifier(["git push --force origin feature/a", "git push -f origin feature/a", "git push origin +feature/a",
                       "git push --force-with-lease --force origin feature/a",
                       "git push -f --force-with-lease origin feature/a",
                       "git push --force-with-lease origin +feature/a",
                       "git push --force-if-includes origin feature/a"], "deny")

    def test_hors_depot_et_reflog_absent(self):
        self.assertEqual(self.d("git push --force-with-lease origin feature/a", cwd=self.dossier.name), "deny")
        self.git(self.depot, "branch", "feature/sans-reflog", "origin/dev")
        self.git(self.depot, "reflog", "expire", "--expire=all", "refs/heads/feature/sans-reflog")
        self.assertEqual(self.d("git push --force-with-lease origin feature/sans-reflog"), "deny")

    def test_mode_strict_demande(self):
        self.assertEqual(git_guard.decider("git push --force-with-lease origin feature/a", self.depot, strict=True)[0], "ask")


class ModeStrict(unittest.TestCase):
    """GIT_GUARD_STRICT=1, pour un dépôt partagé : toute écriture Git est demandée."""

    def d(self, commande, shell="posix"):
        decision = git_guard.decider(commande, "", shell, strict=True)
        return decision[0] if decision else None

    def test_ecritures_demandees(self):
        for commande in ["git add f", "git commit -m x", "git rebase origin/dev", "git merge x", "git pull",
                         "git cherry-pick a", "git revert a", "git checkout x", "git switch -c y", "git restore f",
                         "git reset --soft HEAD~1", "git clean -nd", "git rm f", "git mv a b", "git stash",
                         "git stash pop", "git tag v1", "git tag -d v1", "git branch nouvelle", "git branch -d x",
                         "git config user.name x", "git config --unset a.b", "git config set a.b c",
                         "git remote add o url", "git remote set-url o url", "git push -u origin feature/x",
                         "git reset --hard", "git checkout -- ."]:
            with self.subTest(commande=commande):
                self.assertEqual(self.d(commande), "ask")

    def test_refus_et_lectures_inchanges(self):
        for commande in ["git push --force origin x", "git push origin main", "git add a && git push -f origin x"]:
            with self.subTest(commande=commande):
                self.assertEqual(self.d(commande), "deny")
        for commande in ["git status", "git log --oneline", "git diff", "git stash list", "git tag", "git branch -a",
                         "git config --get user.name", "git remote -v", "git fetch origin"]:
            with self.subTest(commande=commande):
                self.assertEqual(self.d(commande), None)

    def test_powershell(self):
        self.assertEqual(self.d("if ($true) { git commit -m x }", "powershell"), "ask")
        self.assertEqual(self.d("git commit -m 'x' ; git push --force", "powershell"), "deny")

    def test_variable_d_environnement(self):
        # Par main() : la variable seule change la décision d'une écriture courante.
        commit = evenement('git commit -m "x"')
        for valeur in ("1", " OUI "):
            with self.subTest(valeur=valeur):
                self.assertEqual(lancer(commit, GIT_GUARD_STRICT=valeur), (0, "ask"))
        self.assertEqual(lancer(commit, GIT_GUARD_STRICT="0"), (0, None))
        self.assertEqual(lancer(commit), (0, None))


# --- Outil PowerShell ---------------------------------------------------------

def b64(s):
    """Valeur de -EncodedCommand : base64 de l'UTF-16LE."""
    return base64.b64encode(s.encode("utf-16-le")).decode("ascii")


SEPARATEURS = [
    ("git status; git push --force origin x", "deny"),
    ("git log --oneline | Select-Object -First 3", None),
    ("git status\ngit reset --hard", "ask"),
    ("git fetch && git push origin main", "deny"),
    ("git status || git push --force", "deny"),
    ("git push --force origin x &", "deny"),
    ("git push `\n  --force origin x", "deny"),                     # continuation
    ("git add .; if ($?) { git push origin main }", "deny"),
    ("git push --% --force origin x", "deny"),
    ("git log --% --format=%H", None),
]
APPELS = [
    ("& git push --force", "deny"),
    ("& 'C:\\Program Files\\Git\\cmd\\git.exe' push --force", "deny"),
    ('& "C:\\Program Files\\Git\\cmd\\git.exe" reset --hard', "ask"),
    ("C:\\Git\\cmd\\git.exe push origin main", "deny"),
    ("GIT.EXE push --force", "deny"),
    ("Git reset --hard", "ask"),
    ("git -C C:\\x\\depot push origin main", "deny"),
]
GUILLEMETS = [
    ("git commit -m 'C''est fait ; git push --force'", None),
    ('git commit -m "a `" ; git push --force"', None),
    ('git commit -m "a "" ; git push --force"', None),
    ('git commit -m "ne pas faire git push --force, c\'est interdit"', None),
    ('git commit -m "x" ; git push --force', "deny"),
    ('git commit -m "$(git push --force)"', "deny"),
    ('git commit -m "`$(git push --force)"', None),
    ("git commit -m 'pas $(git push --force)'", None),
    ("Write-Host a`; git push --force", None),
    ("Write-Host `' ; git push --force", "deny"),
    ('git reset --hard "x', "ask"),                                       # non fermée
    ("Write-Host 'a ; git push --force", "deny"),                      # non fermée : prudence
]
HERE_STRINGS = [
    ("git commit -m @'\nCorrige l'état ; git push --force origin main\n'@", None),
    ("git commit -m @'\n$(git push --force)\n'@", None),
    ('git commit -m @"\nTitre\ngit push --force\n"@', None),
    ('git commit -m @"\n$(git push --force)\n"@', "deny"),
    ("$m = @'\nx ; git push --force\n'@\ngit commit -m $m", None),
    ("git commit -m @'\nTitre\n  '@\ngit push --force", "deny"),      # fermeture tolérée : prudence
]
GROUPES = [
    ("$(git push --force)", "deny"),
    ("@(git push origin main)", "deny"),
    ("(git push --force)", "deny"),
    ("[void](git push origin main)", "deny"),
    ("Invoke-Command { git push --force }", "deny"),
    ("if ($true) { git reset --hard }", "ask"),
    ("1..3 | ForEach-Object { git push origin main }", "deny"),
    ("if (git diff --quiet) { 'propre' } else { git stash clear }", "ask"),
    ("git push origin $(git branch --show-current) --force", "deny"),
    ("git push origin +$(git branch --show-current)", "deny"),
    ("git push -u origin (git branch --show-current)", None),         # branche calculée : inconnue
    ("git push origin feature/x,main", "deny"),                        # virgule
]
AFFECTATIONS = [
    ("$r = git push --force", "deny"),
    ("$null = git reset --hard", "ask"),
    ("$r=git push --force", "deny"),
]
COMMENTAIRES = [
    ("# Pousser l'état\ngit push --force", "deny"),
    ("# l'état\ngit push --force\n# c'est tout", "deny"),
    ("<# l'état #> git push --force", "deny"),
    ("git status # c'est propre", None),
    ("git status # git push --force", "deny"),                         # prudence : commentaire analysé
]
IMBRIQUEES = [
    ('cmd /c "git push --force"', "deny"),
    ('cmd.exe /C "cd C:\\x && C:\\Git\\cmd\\git.exe push origin main"', "deny"),
    ("cmd /c echo git push --force", None),
    ('bash -c "git push --force"', "deny"),
    ("& 'C:\\Program Files\\Git\\bin\\bash.exe' -c 'git push origin main'", "deny"),
    ('pwsh -NoProfile -Command "git push --force"', "deny"),
    ('powershell.exe -c "Set-Location C:\\x; git reset --hard"', "ask"),
    ("powershell -NoProfile -EncodedCommand " + b64("git push origin main"), "deny"),
    ("pwsh -enc " + b64("git status"), None),
    ('pwsh -c "Write-Output \'git push --force\'"', None),
    ('Invoke-Expression "git push --force"', "deny"),
    ("iex 'git reset --hard'", "ask"),
    ("Invoke-Expression -Command 'git status'", None),
    ("Start-Process git -ArgumentList 'push','--force' -NoNewWindow -Wait", "deny"),
    ('Start-Process -FilePath \'C:\\Program Files\\Git\\cmd\\git.exe\' -ArgumentList "push origin main"', "deny"),
    ("Start-Process git 'reset --hard'", "ask"),
    ("Start-Process git -ArgumentList '-C','x','status'", None),
]
LECTURES = [
    ("git status", None), ("git log --oneline", None),
    ('Write-Output "git push --force"', None), ("Write-Host 'git push --force'", None),
    ("echo git push --force", None), ("git log --oneline | Select-String 'push --force'", None),
]
COLLES = [  # `(` ou `{` collé à la fin d'un mot : un argument à part, comme dans PowerShell
    ("git push origin main(1)", "deny"),
    ("git push --force(1) origin x", "deny"),
    ("git push origin main{x}", "deny"),
    ("git push origin main(1)(2)", "deny"),
]
LITTERAUX = [  # groupement qui ne contient que des chaînes littérales : il vaut ces chaînes
    ("iex ('git push origin main')", "deny"),
    ('Invoke-Expression ("git push --force")', "deny"),
    ("git push origin ('main')", "deny"),
    ("Start-Process git -ArgumentList @('push','--force')", "deny"),
    ('git push origin ("$b")', None),
]
CRLF = [  # backtick puis CRLF : PowerShell 5.1 coupe l'instruction, PowerShell 7 peut continuer la ligne
    ("echo a`\r\ngit push origin main", "deny"),
    ("git push`\r\n--force origin x", "deny"),
]


class PowerShell(unittest.TestCase):
    """Découpage PowerShell et programmes reconnus : decider(commande, cwd, shell="powershell")."""

    def d(self, commande, cwd=""):
        decision = git_guard.decider(commande, cwd, shell="powershell", strict=False)
        return decision[0] if decision else None

    def verifier(self, cas):
        for commande, attendu in cas:
            with self.subTest(commande=commande):
                self.assertEqual(self.d(commande), attendu)

    def test_separateurs(self):
        self.verifier(SEPARATEURS)

    def test_appels(self):
        self.verifier(APPELS)

    def test_guillemets(self):
        self.verifier(GUILLEMETS)

    def test_here_strings(self):
        self.verifier(HERE_STRINGS)

    def test_groupes(self):
        self.verifier(GROUPES)

    def test_affectations(self):
        self.verifier(AFFECTATIONS)

    def test_commentaires(self):
        self.verifier(COMMENTAIRES)

    def test_imbriquees(self):
        self.verifier(IMBRIQUEES)

    def test_lectures(self):
        self.verifier(LECTURES)

    def test_guillemets_typographiques(self):
        # Le vrai analyseur de PowerShell les traite comme ' et " (vérifié avec Parser::ParseInput).
        self.verifier([("Write-Host 'a\u2019 ; git push --force ; \u2019b'", "deny"),
                       ("git commit -m \u201ca ; git push --force\u201d", None)])

    def test_redirections(self):
        # Une redirection n'est pas un argument de git : elle ne change pas la décision.
        with DepotTemporaire("main") as depot:
            self.assertEqual(self.d("git push", depot), "deny")
            self.assertEqual(self.d("git push 2>&1", depot), "deny")
            self.assertEqual(git_guard.decider("git push origin *> $null", depot, shell="powershell"),
                             git_guard.decider("git push origin", depot))
            self.assertEqual(self.d("git push --force origin x 2>&1 | Out-String", depot), "deny")

    def test_segments(self):
        # Même forme que segments() : commandes simples, mots sans guillemets, échappements appliqués.
        s = git_guard.segments_powershell
        self.assertEqual(s("git status; git push origin feature/x,main"),
                         [["git", "status"], ["git", "push", "origin", "feature/x", "main"]])
        self.assertEqual(s("git commit -m 'C''est' \"a `\" b\" a`;b"),
                         [["git", "commit", "-m", "C'est", 'a " b', "a;b"]])
        self.assertEqual(s("git push `\n  --force origin x 2>&1 *> $null"), [["git", "push", "--force", "origin", "x"]])
        self.assertEqual(s("$r=git push"), [["$r", "=", "git", "push"], ["git", "push"]])
        # Comme le vrai analyseur : backtick dans un mot, here-string aux fins de ligne CRLF.
        self.assertEqual(s("git commit -m a` b @'\r\nTitre\r\n'@"), [["git", "commit", "-m", "a b", "Titre"]])

    def test_cmd_recoit_les_guillemets_de_powershell(self):
        # PowerShell entoure de guillemets un argument qui contient un blanc : cmd ne le découpe pas.
        self.verifier([('cmd /c echo "a & git push --force"', None), ('cmd /c "echo a & git push --force"', "deny")])

    def test_guillemet_final_non_ferme(self):
        # Le guillemet seul ne laisse pas de mot vide : le push reste implicite, refusé depuis main.
        with DepotTemporaire("main") as depot:
            self.assertEqual(self.d('git push origin "', depot), "deny")

    def test_groupement_colle_a_un_mot(self):
        # Comme le vrai analyseur : `(` ou `{` finit le mot ; `$(` y reste ; `main@(1)` donne `main@` puis `(1)`.
        self.verifier(COLLES)
        calcul = git_guard.VALEUR_CALCULEE
        self.assertEqual(git_guard.segments_powershell("x main@(1) +$(a)"),
                         [["1"], ["a"], ["x", "main@", calcul, "+" + calcul]])

    def test_groupement_de_chaines_litterales(self):
        self.verifier(LITTERAUX)
        self.assertEqual(git_guard.segments_powershell("x ('a', \"b\") @(@'\nc\n'@) $('d')e y$('f','g')"),
                         [["x", "a", "b", "c", "d", "e", "yf g"]])

    def test_imbrication_profonde(self):
        # Au-delà de PROFONDEUR_MAX, la partie trop profonde n'est pas analysée : elle demande confirmation,
        # sans exception ; la décision la plus sévère l'emporte.
        trop_profond = ("ask", "commande trop imbriquée pour être analysée")
        for ouvrant in ("$(", "(", "{"):
            with self.subTest(ouvrant=ouvrant):
                debut = time.perf_counter()
                self.assertEqual(git_guard.decider(ouvrant * 600, "", shell="powershell"), trop_profond)
                self.assertEqual(self.d("git push --force; " + ouvrant * 600), "deny")
                self.assertLess(time.perf_counter() - debut, 1)
        self.assertEqual(self.d("(" * 600 + ")" * 600 + "; git push --force"), "deny")
        self.assertEqual(self.d("(" * 600 + "git status" + ")" * 600), "ask")
        self.assertEqual(self.d("(" * 50 + "git status" + ")" * 50), None)

    def test_backtick_crlf_deux_lectures(self):
        self.verifier(CRLF)

    def test_here_strings_non_fermees_en_temps_lineaire(self):
        for entete in ("@'\n", '@"\n'):
            with self.subTest(entete=entete):
                debut = time.perf_counter()
                self.assertEqual(self.d(entete * 10000 + "git push --force"), "deny")
                self.assertLess(time.perf_counter() - debut, 1)


class ProcessusPowerShell(unittest.TestCase):
    """L'outil PowerShell de Claude Code, par main() du hook."""

    def test_decisions(self):
        for commande, attendu in [("git push --force", "deny"),
                                  ("git reset --hard", "ask"),
                                  ("git commit -m @'\nTitre : git push --force\n'@", None),
                                  ("git status", None)]:
            with self.subTest(commande=commande):
                self.assertEqual(lancer(evenement(commande, tool_name="PowerShell")), (0, attendu))

    def test_entree_invalide(self):
        self.assertEqual(lancer(json.dumps({"tool_name": "PowerShell", "tool_input": {"command": 42}})), (0, None))

    def test_autre_outil_ignore(self):
        self.assertEqual(lancer(evenement("git push --force", tool_name="Terminal")), (0, None))

    def test_push_implicite_depuis_un_dossier_accentue(self):
        with DepotTemporaire("main", prefixe="dépôt-") as depot:
            self.assertEqual(_decision(*lancer_processus(evenement("git push", depot, tool_name="PowerShell"))),
                             (0, "deny"))

    def test_commande_trop_imbriquee(self):
        code, texte = lancer_brut(evenement("$(" * 600, tool_name="PowerShell"))
        sortie = json.loads(texte or "{}").get("hookSpecificOutput", {})
        self.assertEqual((code, sortie.get("permissionDecision"), sortie.get("permissionDecisionReason")),
                         (0, "ask", "git-guard : commande trop imbriquée pour être analysée."))


# --- rtk et lanceurs de shell depuis l'outil Bash --------------------------------

def decision(commande, shell="posix", strict=False, cwd=""):
    """Décision seule (ask, deny ou None) de decider()."""
    d = git_guard.decider(commande, cwd, shell=shell, strict=strict)
    return d[0] if d else None


COMMANDES_GIT = [  # (commande, décision hors mode strict)
    ("git push --force", "deny"), ("git push origin main", "deny"), ("git push -f origin feature/x", "deny"),
    ("git push origin +feature/x", "deny"), ("git push --mirror", "deny"),
    ("git reset --hard", "ask"), ("git clean -fd", "ask"), ("git branch -D x", "ask"), ("git stash drop", "ask"),
    ("git commit -m x", None), ("git push origin feature/x", None), ("git status", None),
]


class Rtk(unittest.TestCase):
    """rtk est transparent : `rtk <outil> …` et `rtk <lanceur> … <commande>` valent la commande lancée."""

    def verifier(self, cas, shell="posix"):
        for commande, attendu in cas:
            with self.subTest(commande=commande, shell=shell):
                self.assertEqual(decision(commande, shell), attendu)

    def test_equivalence_avec_la_commande_nue(self):
        for commande, attendu in COMMANDES_GIT:
            with self.subTest(commande=commande, attendu=attendu):
                self.assertEqual(decision(commande), attendu)
            for shell in ("posix", "powershell"):
                for strict in (False, True):
                    with self.subTest(commande=commande, shell=shell, strict=strict):
                        self.assertEqual(decision("rtk " + commande, shell, strict), decision(commande, shell, strict))

    def test_attendu_explicite_derriere_rtk(self):
        for commande, attendu in COMMANDES_GIT:
            for shell in ("posix", "powershell"):
                with self.subTest(commande=commande, shell=shell):
                    self.assertEqual(decision("rtk " + commande, shell), attendu)

    def test_options_et_nom(self):
        self.verifier([("rtk -v git push --force", "deny"), ("rtk -vv --skip-env git push --force", "deny"),
                       ("rtk.exe git push --force", "deny"),
                       ("/c/Users/x/rtk.exe git push --force", "deny")])
        self.verifier([("rtk -v git push --force", "deny"), ("rtk -vv --skip-env git push --force", "deny"),
                       ("rtk.exe git push --force", "deny"),
                       ("C:\\outils\\rtk.exe git push --force", "deny")], "powershell")

    def test_sous_commandes_qui_lancent(self):
        cas = [("rtk %s git push --force" % sc, "deny") for sc in ("bypass", "proxy", "err", "test", "summary", "run")]
        cas += [("rtk run -- git push --force", "deny"), ("rtk err --skip-env git push --force", "deny"),
                ("rtk bypass -- git push --force", "deny")]
        self.verifier(cas)
        self.verifier(cas, "powershell")

    def test_chaine_confiee_a_un_shell(self):
        cas = [('rtk err --shell bash "git push --force"', "deny"),
               ('rtk run --shell bash -c "git push --force"', "deny"),
               ('rtk run -c "git push --force" --shell pwsh', "deny"),
               ('rtk run --shell cmd -c "git push origin main"', "deny"),
               ('rtk run -c "git push --force"', "deny"),
               ('rtk summary --shell=sh "git push --force"', "deny"),
               ('rtk test --shell powershell "git reset --hard"', "ask"),
               ('rtk run --command "git push --force"', "deny"),
               ('rtk run -c "git status"', None)]
        self.verifier(cas)
        self.verifier(cas, "powershell")

    def test_cascade(self):
        self.verifier([("sudo rtk git push --force", "deny"), ("env A=1 rtk git push --force", "deny"),
                       ("A=1 rtk git push --force", "deny"), ("cd x && rtk git push --force", "deny"),
                       ("rtk git add . && rtk git push --force", "deny"),
                       ('bash -c "rtk git push --force"', "deny"), ("rtk bypass sudo git push --force", "deny")])

    def test_rtk_qui_ne_lance_rien(self):
        for commande in ["rtk gain", "rtk ls", 'rtk rewrite "git push --force"', "rtk --help", "rtk ls -la"]:
            for shell in ("posix", "powershell"):
                with self.subTest(commande=commande, shell=shell):
                    self.assertEqual(decision(commande, shell), None)

    def test_temoins_inchanges(self):
        for commande in ["echo rtk git push --force", "rtk ls", "rtk gain"]:
            with self.subTest(commande=commande):
                self.assertEqual(decision(commande), None)

    def test_shell_par_defaut_de_run_c(self):
        # Sans --shell, rtk run -c utilise cmd sous Windows (le `;` n'y sépare rien : echo affiche le reste), sh ailleurs.
        attendu = None if os.name == "nt" else "deny"
        for shell in ("posix", "powershell"):
            with self.subTest(shell=shell):
                self.assertEqual(decision('rtk run -c "echo x; git push --force"', shell), attendu)

    def test_imbrication_et_terminaison(self):
        cas = [("rtk rtk git push --force", "deny"), ("rtk run --shell=rtk --command=x", None),
               ('rtk run --shell rtk -c "git push --force"', None)]
        for shell in ("posix", "powershell"):
            for commande, attendu in cas:
                with self.subTest(commande=commande, shell=shell):
                    self.assertEqual(decision(commande, shell), attendu)

    def test_bout_en_bout(self):
        # Un seul sous-processus (~0,3 s) ; l'outil PowerShell est couvert par decider() ci-dessus.
        self.assertEqual(_decision(*lancer_processus(evenement("rtk git push --force"))), (0, "deny"))


class LanceursDepuisBash(unittest.TestCase):
    """Depuis l'outil Bash, pwsh, powershell et cmd sont analysés comme en mode PowerShell."""

    def verifier(self, cas):
        for commande, attendu in cas:
            with self.subTest(commande=commande):
                self.assertEqual(decision(commande), attendu)

    def test_powershell_et_pwsh(self):
        self.verifier([
            ('pwsh -c "git push --force"', "deny"),
            ('pwsh -NoProfile -Command "git push origin main"', "deny"),
            ('powershell -Command "git push --force"', "deny"),
            ('powershell.exe -NoProfile -NonInteractive -Command "git push --force"', "deny"),
            ('/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe -Command "git push --force"', "deny"),
            ('pwsh -c "git reset --hard"', "ask"),
            ('pwsh -c "git status"', None),
            ("pwsh -File script.ps1", None),
            ("pwsh -c", None),
        ])

    def test_commande_encodee(self):
        code = b64("git push --force")
        self.verifier([("pwsh -EncodedCommand " + code, "deny"), ("pwsh -ec " + code, "deny"),
                       ("pwsh -e " + code, "deny"), ("pwsh -e " + b64("git status"), None)])

    def test_cmd(self):
        self.verifier([
            ('cmd /c "git push origin main"', "deny"),
            ("cmd.exe /c git push --force", "deny"),
            ('cmd /C "git push --force"', "deny"),
            ('cmd /s /c "git push --force"', "deny"),
            ('cmd /c "cd repo && git push --force"', "deny"),
            ('cmd //c "git push origin main"', "deny"),
            ('cmd //k "git push --force"', "deny"),
            ("cmd /c dir", None),
        ])

    def test_imbrications(self):
        self.verifier([
            ("bash -c 'pwsh -c \"git push --force\"'", "deny"),
            ("pwsh -c \"cmd /c 'git push --force'\"", "deny"),
            ('ls && powershell -Command "git push --force"', "deny"),
            ('sudo pwsh -c "git push --force"', "deny"),
        ])

    def test_parite_avec_le_mode_powershell(self):
        tables = [SEPARATEURS, APPELS, GUILLEMETS, HERE_STRINGS, GROUPES, AFFECTATIONS, COMMENTAIRES, IMBRIQUEES,
                  LECTURES, COLLES, LITTERAUX]
        for table in tables:
            for script, _ in table:
                with self.subTest(script=script):
                    self.assertEqual(decision("pwsh -c " + shlex.quote(script), "posix"),
                                     decision(script, "powershell"))

    def test_temoins_inchanges(self):
        for commande in ['echo pwsh -c "git push --force"', 'grep -r "cmd /c" .', 'git commit -m "pwsh -c"',
                         'echo cmd /c "git push --force"']:
            with self.subTest(commande=commande):
                self.assertEqual(decision(commande), None)

    def test_bout_en_bout(self):
        # Un seul sous-processus ; cmd est couvert par decider() dans test_cmd.
        self.assertEqual(_decision(*lancer_processus(evenement('pwsh -c "git push --force"'))), (0, "deny"))


if __name__ == "__main__":
    unittest.main()
