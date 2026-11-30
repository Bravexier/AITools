"""python3 -m unittest discover -s plugins/consommation/tests"""
import contextlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from datetime import timedelta
from pathlib import Path
from unittest import mock

RACINE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RACINE / "coeur"))

import base  # noqa: E402
import detail  # noqa: E402
import journaux as j  # noqa: E402
import profil  # noqa: E402
import reecritures  # noqa: E402
import resume  # noqa: E402
import semaine  # noqa: E402

T0 = j.lire_date("2026-01-08T16:00:00Z")
OPUS = "claude-opus-5-5"
M = 1_000_000


def reponse(mid, minutes, modele=OPUS, **usage):
    t = (T0 + timedelta(minutes=minutes)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    return {"type": "assistant", "timestamp": t, "message": {"id": mid, "model": modele, "usage": usage}}


class Base(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.d = Path(d.name)
        for nom, valeur in (("PROJECTS", self.d / "projects"), ("SESSIONS_META", self.d / "meta")):
            p = mock.patch.object(j, nom, valeur)
            p.start()
            self.addCleanup(p.stop)
        j.SANS_TARIF.clear()

    def poser(self, rel, *lignes):
        f = self.d / rel
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text("".join((x if isinstance(x, str) else json.dumps(x)) + "\n" for x in lignes), encoding="utf-8")
        return f

    def jeu(self):
        self.poser("projects/p/s1.jsonl",
                   reponse("a", -60, output_tokens=M),
                   reponse("b", 0, output_tokens=1), "{ligne coupée \"usage\" \"assistant\"",
                   reponse("b", 1, output_tokens=2 * M),
                   reponse("c", 2, "<synthetic>", output_tokens=M),
                   reponse("z", 60 * 24 * 8, output_tokens=M))
        self.poser("projects/p/s1/subagents/agent-1.jsonl", reponse("b", 1, output_tokens=2 * M), reponse("d", 45, cache_creation_input_tokens=M))
        self.poser("projects/p/s1/subagents/agent-1.meta.json", {"agentType": "site-x", "description": "lire"})
        self.poser("meta/x/local_1.json", {"cliSessionId": "s1", "title": "Mon titre", "cwd": "/w"})

    def sortie(self, module, *args):
        b = io.TextIOWrapper(io.BytesIO(), encoding="cp1252", write_through=True)
        with contextlib.redirect_stdout(b), mock.patch.object(sys, "stderr", io.TextIOWrapper(io.BytesIO())):
            code = module.main([str(a) for a in args])
        return code, b.buffer.getvalue().decode("utf-8").replace(os.linesep, chr(10))


class Cout(Base):
    def test_lecture_ecriture_5_min_et_1_h(self):
        for usage, attendu in (({"input_tokens": M}, 4), ({"output_tokens": M}, 20), ({"cache_read_input_tokens": M}, 0.2),
                               ({"cache_creation_input_tokens": M}, 5),
                               ({"cache_creation_input_tokens": M, "cache_creation": {"ephemeral_1h_input_tokens": M}}, 8),
                               ({"cache_creation_input_tokens": None, "output_tokens": None}, 0)):
            with self.subTest(usage=usage):
                self.assertAlmostEqual(j.cost(OPUS, usage), attendu)

    def test_modele_inconnu_signale_au_prix_par_defaut(self):
        self.assertEqual(j.cost("claude-inconnu-9", {"output_tokens": M}), 20)
        self.assertEqual(dict(j.SANS_TARIF), {"claude-inconnu-9": 1})

    def test_tarifs_complets(self):
        self.assertIn(j.DEFAULT_MODEL, j.PRICES)
        self.assertTrue(all(len(p) == 3 and p[2] < p[0] < p[1] for p in j.PRICES.values()))


class Journaux(Base):
    def test_doublons_lignes_coupees_et_reponses_synthetiques(self):
        self.jeu()
        appels = list(j.iter_calls(T0 - timedelta(days=30)))
        self.assertEqual(sorted(c["u"].get("output_tokens", 0) for c in appels), [0, M, M, 2 * M])
        self.assertEqual({c["agent"] for c in appels}, {None, "site-x : lire"})
        self.assertEqual({(c["project"], c["root"]) for c in appels}, {("p", "s1")})

    def test_fichier_a_la_racine_et_dossier_absent(self):
        self.assertEqual(list(j.iter_calls(T0)), [])
        self.poser("projects/perdu.jsonl", reponse("a", 0, output_tokens=1))
        self.assertEqual(list(j.iter_calls(T0)), [])

    def test_fiche_de_session_abimee(self):
        self.jeu()
        self.poser("meta/x/local_2.json", "[")
        self.poser("meta/x/local_3.json", "[]")
        self.assertEqual(list(j.load_titles()), ["s1"])

    def test_date_sans_fuseau_en_utc(self):
        self.assertEqual(j.lire_date("2026-01-08T16:00"), T0)


class Mesures(Base):
    def test_semaine(self):
        self.jeu()
        f = self.d / "s.json"
        code, texte = self.sortie(semaine, T0.isoformat(), f)
        r = json.loads(f.read_text(encoding="utf-8"))
        self.assertEqual((code, r["totals"]["prev"]["cost"], r["totals"]["cur"]["cost"]), (0, 20, 45))
        self.assertEqual([(a["agent"], a["cost"]) for a in r["agents"]["cur"]], [("(fil principal)", 40), ("site-x : lire", 5)])
        self.assertIn("Mon titre", texte)

    def test_detail_puis_resume(self):
        self.jeu()
        f = self.d / "d.json"
        self.assertEqual(self.sortie(detail, T0.isoformat(), f)[0], 0)
        code, texte = self.sortie(resume, f, "--famille", "site-", "--projet", "p=Projet")
        self.assertEqual(code, 0)
        for morceau in ("cur : 45 $", "prev : 20 $", "('site-*', 'opus-5-5')", "  Projet\n"):
            self.assertIn(morceau, texte)

    def test_resume_recalcule_aux_tarifs_courants(self):
        r = {"model": OPUS, "in": 0, "out": M, "read": 0, "write": 0, "write1h": 0, "cost": 10, "t:<100k": 10, "jour:01-08": 10}
        self.assertEqual([resume.recalculer([r])[0][k] for k in ("cost", "t:<100k", "jour:01-08")], [20, 20, 20])

    def test_reecriture_seulement_apres_une_attente_et_un_grand_contexte(self):
        self.poser("projects/p/s.jsonl", reponse("a", 0, cache_creation_input_tokens=100_000), reponse("b", 30, cache_creation_input_tokens=100_000),
                   reponse("c", 31, cache_creation_input_tokens=10_000, cache_read_input_tokens=100_000), reponse("d", 40, cache_creation_input_tokens=40_000))
        _, groupes, pires = reecritures.mesurer(T0)
        self.assertEqual([p[1:3] for p in pires], [(100_000, 1800)])
        self.assertIn(("fil principal", "opus-5-5", "5 min-1 h", "5 min"), groupes)

    def test_profil(self):
        self.jeu()
        code, texte = self.sortie(profil, "s1")
        self.assertEqual(code, 0)
        self.assertIn("site-x : lire | None", texte)
        self.assertEqual(self.sortie(profil, "absente")[0], 2)

    def test_profil_compte_les_outils(self):
        self.jeu()
        self.poser("projects/p/s1/subagents/agent-1.prefix.json", {"state": {"toolNames": ["Read", "Grep"]}})
        agents, tranches = profil.profiler(self.d / "projects/p/s1.jsonl", T0)
        self.assertEqual([(a["outils"], a["cache"], a["ctx_max"]) for a in agents], [(2, "5m", M)])
        self.assertTrue(all(h.minute in (0, 30) for h in tranches))

    def test_sans_aucun_journal(self):
        for module, args in ((semaine, ()), (detail, (self.d / "d.json",)), (resume, (self.d / "d.json",)), (reecritures, ())):
            with self.subTest(module=module.__name__):
                self.assertEqual(self.sortie(module, *args)[0], 0)


class BaseDeSession(Base):
    LIGNES = ({"type": "attachment", "attachment": {"type": "skill_listing", "content": "x" * 400}},
              {"type": "api-request-shape", "shape": {"system": [{"text": "s" * 300}], "tools": [{"name": "mcp__lourd__a", "description": "d" * 200}]}},
              {"type": "user", "message": {"role": "user", "content": "bonjour"}},
              {"type": "attachment", "attachment": {"type": "deferred_tools_delta", "names": ["Autre"]}},
              {"type": "assistant", "message": {"usage": {"input_tokens": 10, "cache_creation_input_tokens": 990}}},
              {"type": "user", "message": {"content": "y" * 5000}})

    def test_console_cp1252(self):
        f = self.poser("s.jsonl", *self.LIGNES)
        r = subprocess.run([sys.executable, str(RACINE / "coeur/base.py"), str(f)], capture_output=True, timeout=20,
                           env={**os.environ, "PYTHONIOENCODING": "cp1252", "PYTHONUTF8": "0"})
        self.assertEqual(r.returncode, 0, r.stderr.decode("utf-8", "replace"))
        self.assertIn("base = 1.0 k", r.stdout.decode("utf-8"))
        self.assertIn("≈", r.stdout.decode("utf-8"))

    def test_outils_retires(self):
        f = self.poser("s.jsonl", *self.LIGNES)
        for retires, morceau in (({"mcp__lourd": "Lourd"}, "chargés ['Lourd']"), ({"Autre": "Autre"}, "différé ['Autre']"), ({"X": "x"}, "retirés : OK")):
            self.poser("r.json", retires)
            self.assertIn(morceau, self.sortie(base, f, "--retires", self.d / "r.json")[1])

    def test_sans_journal_ou_sans_reponse(self):
        self.assertEqual(self.sortie(base, "absente")[0], 1)
        self.assertEqual(self.sortie(base, self.d / "absent.jsonl")[0], 1)
        self.assertEqual(self.sortie(base, self.poser("s.jsonl", self.LIGNES[0]))[0], 1)


class Plugin(unittest.TestCase):
    def test_manifestes_d_accord(self):
        a, b = (json.loads((RACINE / c).read_text(encoding="utf-8")) for c in ("plugin.json", ".claude-plugin/plugin.json"))
        self.assertEqual(a, b)


if __name__ == "__main__":
    unittest.main()
