"""python3 -m unittest discover -s plugins/organisation/tests"""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RACINE / "coeur"))

import carte  # noqa: E402
import controle  # noqa: E402
import seule_commande  # noqa: E402

AGENT = "---\nname: site-x\ndescription: >-\n  Fait\n  ceci.\nmodel: haiku\neffort: low\nskills:\n  - site-methode\n---\n\n## Rôle\n\nr\n\n## Méthode\n\nm\n\n## Rendu\n\nz\n"
SKILL = "---\nname: site-methode\ndescription: d\n---\n\nVoir `references/a.md`.\n"
DOMAINE = "# Site\n\n## Où est quoi\n\n## Équipe\n\n## Règles\n"


class Base(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.d = Path(d.name)
        self.poser("conf/agents/site/site-x.md", AGENT)
        self.poser("conf/skills/site-methode/SKILL.md", SKILL)
        self.poser("conf/skills/site-methode/references/a.md", "a")
        self.poser("travail/CLAUDE.md", "| Domaine | Dossier | x |\n|---|---|---|\n| Le site | `Site\\` | y |\n")
        self.poser("travail/Site/CLAUDE.md", DOMAINE)
        (self.d / "travail/Site/sorties").mkdir()
        self.reglage = {"configuration": str(self.d / "conf"), "travail": str(self.d / "travail"), "index": "CLAUDE.md",
                        "domaines": [{"nom": "Site", "agents": "site", "prefixes": ["site-"], "dossier": "Site"}]}

    def poser(self, rel, texte):
        (self.d / rel).parent.mkdir(parents=True, exist_ok=True)
        (self.d / rel).write_bytes(texte.encode("utf-8"))

    def charger(self):
        self.poser("r.json", json.dumps(self.reglage))
        return controle.charger(self.d / "r.json")

    def ecarts(self):
        return controle.controle(self.charger())[0]


class Conforme(Base):
    def test_aucun_ecart_et_etat_complet(self):
        ecarts, etat = controle.controle(self.charger())
        self.assertEqual(ecarts, [])
        self.assertEqual(etat["agents"], [{"nom": "site-x", "domaine": "site", "modele": "haiku", "effort": "low",
                                           "skills": ["site-methode"], "role": "Fait ceci."}])
        self.assertEqual(etat["skills"], [{"nom": "site-methode", "domaine": "Site", "importe": False, "agents": ["site-x"]}])
        self.assertEqual(etat["domaines"], [{"nom": "Site", "contenu": ["sorties"]}])

    def test_fins_de_ligne_windows(self):
        self.poser("conf/agents/site/site-x.md", AGENT.replace("\n", "\r\n"))
        self.assertEqual(self.ecarts(), [])

    def test_formes_de_liste(self):
        for forme in ("skills: site-methode", "skills: [site-methode]", "skills:\n  - 'site-methode'"):
            with self.subTest(forme=forme):
                self.poser("conf/agents/site/site-x.md", AGENT.replace("skills:\n  - site-methode", forme))
                self.assertEqual(self.ecarts(), [])

    def test_sans_dossier_de_travail(self):
        del self.reglage["travail"], self.reglage["domaines"][0]["dossier"]
        self.assertEqual(self.ecarts(), [])


class Ecarts(Base):
    def attendu(self, morceau):
        ecarts = self.ecarts()
        self.assertTrue(any(morceau in e for e in ecarts), ecarts)

    def test_agent(self):
        for remplace, morceau in ((("model: haiku\n", ""), "model absent"), (("name: site-x", "name: autre"), "name ≠ fichier"),
                                  (("## Rendu", "## Sortie"), "sections"), (("  - site-methode", "  - site-absent"), "skill site-absent absent"),
                                  (("model: haiku\neffort: low", "effort: low\nmodel: haiku"), "ordre des clés"),
                                  (("---\nname", "name"), "pas d'en-tête")):
            with self.subTest(morceau=morceau):
                self.poser("conf/agents/site/site-x.md", AGENT.replace(*remplace, 1))
                self.attendu(morceau)

    def test_agent_dans_un_dossier_inconnu(self):
        self.poser("conf/agents/vrac/site-y.md", AGENT.replace("site-x", "site-y"))
        self.attendu("dossier vrac inconnu")

    def test_skill(self):
        self.poser("conf/skills/autre/SKILL.md", "---\nname: autre\ndescription: d\n---\nVoir `scripts/b.py`.\n")
        self.poser("conf/skills/autre/notes.txt", "x")
        self.poser("conf/skills/site-vide/x.txt", "x")
        for morceau in ("préfixe sans domaine", "scripts/b.py cité mais absent", "notes.txt hors references/", "skill site-vide : SKILL.md absent"):
            self.attendu(morceau)

    def test_skill_sans_entete_n_arrete_pas_le_controle(self):
        self.poser("conf/skills/site-casse/SKILL.md", "rien")
        self.attendu("skill site-casse : pas d'en-tête")

    def test_skill_importe_garde_sa_forme(self):
        self.poser("conf/skills/site-importe/SKILL.md", "---\nname: x\nversion: 1\n---\n")
        self.poser("conf/skills/site-importe/notes.txt", "x")
        self.reglage["importes"] = ["site-importe"]
        self.assertEqual(self.ecarts(), [])

    def test_domaine(self):
        self.poser("travail/Site/CLAUDE.md", "## Autre\n" + DOMAINE)
        self.attendu("ne sont pas en tête")
        self.poser("travail/Site/CLAUDE.md", "# Site\n")
        self.attendu("sections absentes")

    def test_index_et_reglage_d_accord(self):
        self.reglage["domaines"].append({"nom": "Nouveau", "dossier": "Nouveau"})
        self.attendu("Nouveau absent du tableau")
        self.reglage["domaines"] = [{"nom": "Site", "agents": "site", "prefixes": ["site-"]}]
        self.attendu("Site absent du réglage")

    def test_prefixe_le_plus_long(self):
        d = [{"nom": "A", "prefixes": ["site-"]}, {"nom": "B", "prefixes": ["site-admin-"]}]
        self.assertEqual([controle.domaine_skill(n, d) for n in ("site-x", "site-admin-x", "y")], ["A", "B", None])


class Reglage(Base):
    def test_mauvais_reglage_code_2(self):
        for texte in ("pas du json", "{}", '{"domaines": [{}]}', json.dumps({"domaines": [], "configuration": str(self.d / "absent")})):
            with self.subTest(texte=texte):
                self.poser("r.json", texte)
                sortie = subprocess.run([sys.executable, str(RACINE / "coeur/controle.py"), "--reglage", str(self.d / "r.json")],
                                        capture_output=True, timeout=20)
                self.assertEqual(sortie.returncode, 2, sortie.stderr)
                self.assertNotIn(b"Traceback", sortie.stderr)

    def test_exemple_lisible(self):
        r = json.loads((RACINE / "organisation.exemple.json").read_text(encoding="utf-8"))
        self.assertTrue(all(d["nom"] for d in r["domaines"]))


class Carte(Base):
    def test_page_et_texte_inoffensif(self):
        self.poser("conf/agents/site/site-x.md", AGENT.replace("Fait", "</script><b>Fait"))
        self.reglage["domaines"].append({"nom": "Domaine vide"})
        r = self.charger()
        page = carte.page(r, controle.controle(r)[1])
        self.assertNotIn("</script><b>", page)
        self.assertNotIn("Domaine vide", page)
        self.assertNotIn("/*DONNEES*/", page)
        self.assertIn("site-methode", page)


class SeuleCommande(unittest.TestCase):
    def test_permises(self):
        for e in ({"tool_input": {"command": " git status "}}, {"toolArgs": {"command": "git status"}}, {"toolArgs": json.dumps({"command": "git status"})}):
            self.assertTrue(seule_commande.permise(json.dumps(e), ["git status"]), e)

    def test_refusees(self):
        for e in ("", "x", "[]", "null", "{}", '{"tool_input": null}', '{"tool_input": {"command": 3}}', '{"toolArgs": "x"}',
                  '{"tool_input": {"command": "git status; rm x"}}', '{"tool_input": {"command": "git  status"}}',
                  '{"tool_input": {"command": "git status"}, "toolArgs": {"command": "rm x"}}'):
            self.assertFalse(seule_commande.permise(e, ["git status"]), e)

    def test_code_de_sortie(self):
        for commande, code in (("git status", 0), ("git push", 2)):
            s = subprocess.run([sys.executable, str(RACINE / "coeur/seule_commande.py"), "git status"], timeout=20, capture_output=True,
                               input=json.dumps({"tool_input": {"command": commande}}).encode())
            self.assertEqual(s.returncode, code)


class Plugin(unittest.TestCase):
    def test_manifestes_d_accord(self):
        a, b = (json.loads((RACINE / c).read_text(encoding="utf-8")) for c in ("plugin.json", ".claude-plugin/plugin.json"))
        self.assertEqual(a, b)


if __name__ == "__main__":
    unittest.main()


class Prechargement(Base):
    """Un skill préchargé est relu par chaque agent qui le nomme : le gros skill de beaucoup d'agents est signalé."""

    def poser_agents(self, nombre):
        for i in range(nombre):
            self.poser(f"conf/agents/site/site-a{i}.md", AGENT.replace("name: site-x", f"name: site-a{i}"))

    def test_skill_lourd_et_partage_signale_sans_ecart(self):
        self.poser("conf/skills/site-methode/SKILL.md", SKILL + "x" * 30 * 1024)
        self.poser_agents(3)  # avec site-x : 4 agents × 30 Ko ≥ 100 Ko
        ecarts, etat = controle.controle(self.charger())
        self.assertEqual(ecarts, [])
        self.assertEqual([(p["nom"], p["agents"]) for p in etat["precharges"]], [("site-methode", 4)])
        self.assertEqual(etat["precharges"][0]["ko"], 30)
        sortie = self.lancer()
        self.assertIn("Préchargements lourds (information) : site-methode 30 Ko × 4 agents = 120 Ko", sortie)

    def test_sous_le_seuil_ou_seuil_regle(self):
        self.poser("conf/skills/site-methode/SKILL.md", SKILL + "x" * 30 * 1024)
        self.poser_agents(2)  # 3 × 30 Ko = 90 Ko
        self.assertEqual(controle.controle(self.charger())[1]["precharges"], [])
        self.reglage["prechargement_ko"] = 80
        self.assertEqual(len(controle.controle(self.charger())[1]["precharges"]), 1)

    def lancer(self):
        self.poser("r.json", json.dumps(self.reglage))
        r = subprocess.run([sys.executable, str(RACINE / "coeur/controle.py"), "--reglage", str(self.d / "r.json")],
                           capture_output=True, text=True, encoding="utf-8")
        return r.stdout
