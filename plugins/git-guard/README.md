# git-guard

Garde-fou Git pour les agents de code : il lit chaque commande shell avant son exécution, refuse les pushs forcés ou vers une branche protégée, et fait demander ce qui efface du travail. Il sert seul, dans tout projet, avec Claude Code ou Copilot.

Installation : voir le [README du dépôt](../../README.md), avec `git-guard` pour nom de plugin. Le plugin `orchestration` l'installe avec lui à partir de la 2.1.

## Organisation

| Élément | Rôle |
|---|---|
| `coeur/git_guard.py` | La décision, sans rien de propre à un harnais : `decider(commande, cwd, shell)` |
| `hooks/claude.py`, `hooks/hooks.json`, `.claude-plugin/plugin.json` | Claude Code : hook `PreToolUse`, outils Bash et PowerShell |
| `hooks/copilot.py`, `hooks.json`, `plugin.json` | Copilot (CLI, et sessions Copilot de VS Code) : hook `preToolUse`, outils `bash` et `powershell` |
| `scripts/py.sh` | Trouve un Python 3.8+ qui fonctionne (bibliothèque standard seulement) |

## Ce qu'il décide

Le hook analyse toute la commande : enchaînements `;`, `&&`, `||`, `|`, `&`, retours à la ligne, `$(…)`, `bash -c "…"`, variables, `sudo` et `rtk` en tête, options globales `-C`, `-c`, `--git-dir`… Avec rtk (reconnu par son nom, son chemin ou `rtk.exe`, après ses options `-v`, `--skip-env`), il analyse `rtk git …`, `rtk bypass|proxy|err|test|summary|run <commande>` et la chaîne confiée à un shell par `--shell <S>` ou `run -c` (sh/bash, pwsh/powershell ou cmd ; sans `--shell`, `run -c` suit le défaut de rtk : cmd sous Windows, sh ailleurs). Depuis l'outil Bash aussi, `cmd /c` ou `/k` (et `cmd //c` de Git Bash), `pwsh` et `powershell` (`-c`, `-Command`, `-EncodedCommand`) sont ouverts comme pour l'outil PowerShell. Pour l'outil PowerShell, il suit aussi l'opérateur d'appel `&`, `git.exe` et son chemin complet (casse ignorée), les chaînes `'…'` et `"…"` (guillemets typographiques compris), le backtick et la continuation de ligne, les here-strings `@'…'@` et `@"…"@` (seuls les `$(…)` de la seconde sont analysés), les groupements `(…)`, `$(…)`, `@(…)`, `{…}`, `@{…}` (un groupement qui ne contient que des chaînes littérales vaut ces chaînes : `iex ('git push …')`), les affectations (`$r = git …`), les virgules (`main,dev`), les commentaires `#` et `<# … #>`, les redirections (`2>&1`, `*> $null`), et les programmes qui lancent du code : `cmd /c`, `bash -c`, `pwsh` ou `powershell` (`-Command`, `-EncodedCommand`), `Invoke-Expression`, `Start-Process`.

| Décision | Commandes |
|---|---|
| `deny` | push forcé (`--force`, `-f`, `+refspec`, `--mirror`, et `--force-with-lease` hors du cas ci-dessous), push groupé (`--all`), push vers `main`, `master`, `develop`, `release/*`, `support/*` — y compris `HEAD:main`, `--delete main`, et un push implicite depuis une de ces branches |
| `ask` | ce qui efface du travail non enregistré ou une branche, sans retour simple : `reset --hard`, `clean` (hors `--dry-run`), `checkout` et `switch` forcés (`--force`, `--discard-changes`), `checkout` ou `restore` de tout l'arbre (`.`, `:/`, `*`), `stash drop`, `stash clear`, `branch -D` ; pour l'outil PowerShell, une commande trop imbriquée pour être analysée (au-delà de 100 groupements imbriqués, la partie trop profonde n'est pas analysée ; un refus trouvé ailleurs l'emporte) |
| aucune | tout le reste : les lectures (`status`, `log`, `diff`, `fetch`, `show`…) et les écritures courantes (add, commit, rebase, merge, pull, checkout d'une branche ou de fichiers nommés, push vers une branche non protégée…), qu'une demande par commande arrêtait sans rien protéger ; entrée invalide, erreur interne |

`git push --force-with-lease origin <branche>` est permis quand la branche est nommée, seule, la même en local et sur le distant, hors de `dev` et des branches protégées, et créée dans ce dépôt local (plus ancienne entrée de son reflog), pas récupérée du distant. Une branche d'autrui, un nom absent (`HEAD`, push implicite), plusieurs branches ou une autre option qui change la portée (`--tags`, `--delete`…) : refus.

Mode strict, pour un dépôt partagé : `GIT_GUARD_STRICT=1` dans l'environnement (ou dans `env` d'un `.claude/settings.json` de projet) fait demander toute écriture Git : commit, push, rebase, merge, pull, checkout, switch, add, rm, mv, stash (hors `list`/`show`), création ou suppression de tag ou de branche, `config` et `remote` en écriture. Les refus ne changent pas.

Le hook ne renvoie jamais `allow` : il ne contourne pas les permissions. Sans Python, il ne décide rien (jamais de blocage involontaire). Les alias Git (`git co`) ne sont pas résolus.

Les hooks d'un même événement tournent en parallèle : git-guard lit la commande écrite par Claude, pas celle que le hook rtk réécrit. Il analyse donc aussi les commandes écrites directement avec rtk.

## Copilot : écrit d'après la documentation, pas encore essayé

- Format suivi : [hooks de Copilot](https://docs.github.com/en/copilot/reference/hooks-configuration), [plugins dans VS Code](https://code.visualstudio.com/docs/agents/reference/agent-plugin-reference). Lu le 30 novembre 2026.
- Non documenté, donc supposé : le champ de `toolArgs` qui porte la commande (`command`). S'il porte un autre nom, le garde-fou ne décide rien.
- Copilot refuse un outil dont le hook échoue : l'adaptateur sort toujours avec 0. Sous Windows il appelle `python` ; sans Python, il ne protège pas, mais ne bloque pas.
- Une demande (`ask`) vaut refus en mode automatique de Copilot.
- Installer dans VS Code : commande « Chat: Install Plugin from Source ». Une politique d'entreprise peut l'interdire.
- Pour essayer : demander à l'agent `git push --force` dans un dépôt jetable sans dépôt distant ; le refus doit commencer par « git-guard : ».

## Limites

- Ce qu'il ne voit pas :
  - l'outil Terminal de l'application : seuls les outils Bash et PowerShell de Claude Code passent par le hook ;
  - une commande ou des arguments venus d'une variable, de `@args` ou d'un calcul : `& $git push`, `git $cmd`, `Invoke-Expression $var`, ou le texte passé à `Invoke-Expression` par le pipeline ;
  - les alias et fonctions du profil PowerShell ;
  - les scripts lancés : `pwsh -File x.ps1`, `. .\x.ps1` ;
  - un `-EncodedCommand` illisible (base64 ou UTF-16LE invalide) ;
  - un paramètre de `Start-Process` abrégé (`-Arg`, `-Wor`…) placé avant le programme ou ses arguments : non reconnu, sa valeur est prise pour eux (`Start-Process -Arg 'push --force' git`, `Start-Process git -Wor C:\x 'push --force'`) ; juste après le programme, `-Arg 'push --force'` est vu, sa valeur étant lue comme les arguments ;
  - d'autres lanceurs que ceux cités plus haut (`wsl git …`) ;
  - les options à valeur des enveloppes (`sudo -u x git …`, `nice -n 5 git …`) : elles ne sont pas sautées (`timeout` n'est pas une enveloppe) ;
  - un changement de dossier (`cd`, `Set-Location`) : le push implicite est jugé sur la branche du dossier où la commande démarre.
- Prudence :
  - une branche calculée (`git push origin $(…)`, `$branche`) est supposée non protégée : pas de refus ;
  - refus possibles à tort : le texte des commentaires est analysé, une chaîne non fermée est lue comme du code, ce qui suit `--%` est découpé, un bloc `{ }` est analysé même s'il n'est jamais exécuté (`function f { … }`, `if ($false) { … }`), une here-string se ferme dès un `'@` précédé d'espaces, un backtick suivi de CRLF est lu des deux façons (PowerShell 5.1 finit l'instruction, PowerShell 7 peut continuer la ligne) et la décision la plus sévère l'emporte ;
  - `--force-with-lease` : le reflog est lu dans le dossier de la session (ou de `git -C`) ; après un `cd` vers un autre dépôt, utiliser `git -C <dossier>` ;
  - heredocs de Bash : leur contenu est analysé comme des commandes ; une ligne du texte qui commence par une commande Git surveillée (`git push --force`, `git reset --hard`…) est refusée ou demandée à tort.

## Contrôler

```bash
claude plugin validate plugins/git-guard
```

```bash
python3 -m unittest discover -s plugins/git-guard/tests -v
```
