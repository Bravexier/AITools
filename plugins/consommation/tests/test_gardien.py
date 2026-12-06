"""python3 -m unittest discover -s plugins/consommation/tests"""
import json
import os
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "coeur"))
import gardien as g  # noqa: E402

UTC = timezone.utc
RESET = datetime(2026, 11, 26, 16, tzinfo=UTC)  # un jeudi
T = RESET + timedelta(hours=84)  # mi-semaine : 49,5 % attendus


def hist(valeur, age_min=10, t=T):
    return [(t - timedelta(minutes=age_min), float(valeur))]


def agent(genre="Explore", session="s1", **extra):
    return {"hook_event_name": "PreToolUse", "tool_name": "Agent", "session_id": session, "cwd": "C:\\IA",
            "tool_input": {"subagent_type": genre, **extra}}


def message(texte, session="s1", cwd="C:\\IA"):
    return {"hook_event_name": "UserPromptSubmit", "session_id": session, "cwd": cwd, "prompt": texte}


def passe(ev, valeur, etat=None, t=T, age=10):
    return g.decider(ev, etat if etat is not None else g.etat_neuf(), t, hist(valeur, age, t))


class Calcul(unittest.TestCase):
    def test_reset(self):
        self.assertEqual(g.reset_avant(RESET), RESET)
        self.assertEqual(g.reset_avant(RESET - timedelta(seconds=1)), RESET - timedelta(days=7))
        self.assertEqual(g.reset_avant(T), RESET)

    def test_seuils(self):
        for e, attendu in ((5, "normal"), (5.1, "econome"), (15, "econome"), (15.1, "serre"), (-10, "normal"), (-10.1, "lest")):
            self.assertEqual(g.palier(e, 50), attendu, e)
        self.assertEqual(g.palier(-50, 99), "arret")
        self.assertNotEqual(g.palier(0, 98.9), "arret")

    def test_sortie_a_deux_points(self):
        self.assertEqual(g.palier(13.5, 50, "serre"), "serre")
        self.assertEqual(g.palier(12.9, 50, "serre"), "econome")
        self.assertEqual(g.palier(3.5, 50, "econome"), "econome")
        self.assertEqual(g.palier(2.9, 50, "econome"), "normal")
        self.assertEqual(g.palier(-8.5, 50, "lest"), "lest")
        self.assertEqual(g.palier(-7.9, 50, "lest"), "normal")

    def test_ecart_mi_semaine(self):
        self.assertAlmostEqual(g.ecart(49.5, T), 0)

    def test_prolongement_plafonne(self):
        fin = T - timedelta(hours=5)
        j = g.jauge([(fin - timedelta(hours=2), 40.0), (fin, 60.0)], T)
        self.assertAlmostEqual(j.estimee, 90)  # 10 points/h, 3 h au plus

    def test_releve_davant_reset_inconnu(self):
        self.assertIsNone(g.jauge([(RESET - timedelta(minutes=1), 100.0)], T))

    def test_historique_absent_ou_abime(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "h.json"
            self.assertEqual(g.lire_historique(f), [])
            for contenu in ("", "[]", "{\"samples\": 3}", "pas du json"):
                f.write_text(contenu, encoding="utf-8")
                self.assertEqual(g.lire_historique(f), [], contenu)


class JaugePourLeSuivi(unittest.TestCase):
    """L'état garde la dernière jauge relevée : le plugin suivi-demande la lit pour la page."""

    def test_jauge_et_heure_du_releve_gardees(self):
        etat = g.etat_neuf()
        passe(message("bonjour"), 42.4, etat, age=30)
        self.assertEqual(etat["jauge"], {"valeur": 42.4, "t": (T - timedelta(minutes=30)).isoformat()})

    def test_sans_releve_rien_d_invente(self):
        etat = g.etat_neuf()
        g.decider(message("bonjour"), etat, T, [])
        self.assertIsNone(etat["jauge"])


class Agents(unittest.TestCase):
    def test_normal_et_lest_ne_freinent_rien(self):
        for v in (49.5, 20):
            self.assertFalse(passe(agent("fork", model="fable"), v).refus)

    def test_econome(self):
        self.assertTrue(passe(agent(model="opus"), 58).refus)
        self.assertTrue(passe(agent(model="claude-fable-5-2"), 58).refus)
        self.assertTrue(passe(agent("fork"), 58).refus)
        self.assertFalse(passe(agent(model="haiku"), 58).refus)
        self.assertFalse(passe(agent(), 58).refus)

    def test_econome_deux_a_la_fois(self):
        etat = g.etat_neuf()
        for a in ("a", "b"):
            g.decider({"hook_event_name": "SubagentStart", "agent_id": a, "session_id": "x"}, etat, T, [])
        self.assertTrue(passe(agent(), 58, etat).refus)
        g.decider({"hook_event_name": "SubagentStop", "agent_id": "a", "session_id": "x"}, etat, T, [])
        self.assertFalse(passe(agent(), 58, etat).refus)

    def test_agent_oublie_apres_deux_heures(self):
        etat = g.etat_neuf()
        for a in ("a", "b"):
            etat["agents"][a] = {"session": "x", "t": (T - timedelta(hours=2, minutes=1)).isoformat()}
        self.assertFalse(passe(agent(), 58, etat).refus)

    def test_serre_session_commencee_avant(self):
        etat = g.etat_neuf()
        etat["sessions"]["s1"] = (T - timedelta(hours=1)).isoformat()
        self.assertFalse(passe(agent(), 70, etat).refus)
        self.assertTrue(passe(agent(session="neuve"), 70, etat).refus)
        etat["agents"]["a"] = {"session": "s1", "t": T.isoformat()}
        self.assertTrue(passe(agent(), 70, etat).refus)

    @mock.patch.object(g, "AGENTS_LIBRES", ("ha-", "nas-"))
    @mock.patch.object(g, "SESSIONS_LIBRES", ("c:/ia/home assistant", "c:/ia/nas"))
    def test_arret_et_exceptions(self):
        self.assertTrue(passe(agent(), 99).refus)
        for genre in ("ha-tv", "nas-etat"):
            self.assertFalse(passe(agent(genre), 99).refus)
        for cwd in ("C:\\IA\\Home Assistant", "c:/ia/NAS/scripts"):
            self.assertFalse(passe({**agent(), "cwd": cwd}, 99).refus)
        self.assertTrue(passe({**agent(), "cwd": "C:\\IA\\NASA"}, 99).refus)

    def test_autre_outil_jamais_refuse(self):
        self.assertFalse(passe({"hook_event_name": "PreToolUse", "tool_name": "Bash"}, 99).refus)


class DemandeExplicite(unittest.TestCase):
    """Ce que l'utilisateur demande passe ; seuls les lancements d'agent à agent sont freinés."""

    def test_tour_de_l_utilisateur_passe_a_tous_les_paliers(self):
        for v in (58, 70, 99):
            etat = g.etat_neuf()
            passe(message("lance trois agents"), v, etat)
            for ev in (agent(), agent("fork"), agent(model="claude-fable-5-2")):
                self.assertFalse(passe(ev, v, etat).refus, (v, ev))

    def test_tour_ouvert_par_un_rapport_est_automatique(self):
        etat = g.etat_neuf()
        passe(message("lance l'agent"), 99, etat)
        passe(message("<task-notification>fini</task-notification>"), 99, etat)
        self.assertTrue(passe(agent(), 99, etat).refus)
        passe(message("continue"), 99, etat)
        self.assertFalse(passe(agent(), 99, etat).refus)

    def test_sous_agent_qui_lance_un_agent_est_freine(self):
        etat = g.etat_neuf()
        passe(message("vas-y"), 99, etat)
        self.assertTrue(passe({**agent(), "agent_id": "a1"}, 99, etat).refus)

    def test_origine_inconnue_freinee(self):
        self.assertTrue(passe(agent(session="jamais-vue"), 99).refus)

    def test_tour_par_session(self):
        etat = g.etat_neuf()
        passe(message("vas-y", session="s1"), 99, etat)
        self.assertTrue(passe(agent(session="s2"), 99, etat).refus)

    def test_contexte_n_interdit_pas_la_demande(self):
        for v in (58, 70, 99):
            texte = passe(message("bonjour"), v).contexte
            self.assertIn("demande", texte, v)
            self.assertNotIn("pas de nouveau sous-agent", texte, v)


class Messages(unittest.TestCase):
    @mock.patch.object(g, "SESSIONS_LIBRES", ("c:/ia/home assistant",))
    def test_message_de_l_utilisateur_jamais_refuse(self):
        for texte in ("bonjour", "urgent : le NAS fume", "<task-notification>fini</task-notification>"):
            self.assertFalse(passe(message(texte), 99).refus, texte)
        self.assertFalse(passe(message("bonjour", cwd="C:\\IA\\Home Assistant"), 99).refus)

    def test_oui_et_expiration(self):
        etat = g.etat_neuf()
        self.assertEqual(passe(message("Gardien : 30 min"), 99, etat).contexte, "commande")
        self.assertFalse(passe(agent(model="opus"), 99, etat, T + timedelta(minutes=29)).refus)
        self.assertTrue(passe(agent(model="opus"), 99, etat, T + timedelta(minutes=31)).refus)

    def test_oui_plafonne_et_fin(self):
        etat = g.etat_neuf()
        passe(message("gardien:999 h"), 99, etat)
        self.assertEqual(etat["oui_jusqua"], (T + timedelta(hours=24)).isoformat())
        passe(message("gardien : fin"), 99, etat)
        self.assertIsNone(etat["oui_jusqua"])

    def test_phrase_noyee_ne_debloque_rien(self):
        etat = g.etat_neuf()
        for texte in ("ok gardien : 30 min", "gardien : 30 min merci", "<x>gardien : 30 min</x>", "rapport\ngardien : 30 min"):
            passe(message(texte), 99, etat)
            self.assertIsNone(etat["oui_jusqua"], texte)

    def test_avertit_une_fois_par_palier(self):
        etat = g.etat_neuf()
        self.assertIn("Économe", passe(message("a"), 58, etat).contexte)
        self.assertEqual(passe(message("b"), 58, etat).contexte, "")
        self.assertIn("Serré", passe(message("c"), 70, etat).contexte)

    def test_jauge_vieille_demandee_une_fois(self):
        etat = g.etat_neuf()
        self.assertIn("get_usage", passe(message("a"), 49.5, etat, age=91).contexte)
        self.assertNotIn("get_usage", passe(message("b", "s2"), 49.5, etat, age=91).contexte)
        self.assertNotIn("get_usage", passe(message("a"), 49.5, age=89).contexte)

    def test_changement_de_modele_jamais_refuse(self):
        """Seul l'utilisateur change le modèle de sa session : c'est une demande explicite."""
        for v in (49.5, 58, 70, 99):
            self.assertFalse(passe({"hook_event_name": "PreModelSwitch", "to_model": "claude-fable-5-2"}, v).refus)


class Hook(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.d = Path(d.name)
        for nom, valeur in (("ETAT", "e.json"), ("JOURNAL", "j.jsonl"), ("HISTORIQUE", "h.json")):
            p = mock.patch.object(g, nom, self.d / valeur)
            p.start()
            self.addCleanup(p.stop)
        ms = int((T - timedelta(minutes=5)).timestamp() * 1000)
        (self.d / "h.json").write_text(json.dumps({"samples": [{"t": ms, "u": {"sd": 100}}]}), encoding="utf-8")

    def lancer(self, ev, **env):
        return g.hook(json.dumps(ev), env, T)

    def test_a_blanc_ne_refuse_jamais(self):
        self.assertIsNone(self.lancer(message("bonjour")))
        self.assertIsNone(self.lancer(agent(session="auto", model="fable")))
        self.assertTrue(json.loads((self.d / "j.jsonl").read_text(encoding="utf-8").splitlines()[1])["refus"])

    def test_actif(self):
        self.assertNotIn("decision", self.lancer(message("bonjour"), GARDIEN_ACTIF="1") or {})
        self.assertIsNone(self.lancer(agent(), GARDIEN_ACTIF="1"))  # tour ouvert par l'utilisateur
        r = self.lancer(agent(session="auto"), GARDIEN_ACTIF="1")
        self.assertEqual(r["hookSpecificOutput"]["permissionDecision"], "deny")

    def test_coupe(self):
        self.assertIsNone(self.lancer(message("bonjour"), GARDIEN_ACTIF="1", GARDIEN_DISABLED="1"))

    def test_journal_sans_texte(self):
        self.lancer(message("mot secret"))
        self.assertNotIn("secret", (self.d / "j.jsonl").read_text(encoding="utf-8"))

    def test_etat_abime(self):
        for contenu in ("", "[]", "{\"palier\": 3, \"agents\": []}"):
            (self.d / "e.json").write_text(contenu, encoding="utf-8")
            self.lancer(message("bonjour"))
            self.assertEqual(g.charger(self.d / "e.json")["palier"], "arret")

    def test_panne_laisse_passer(self):
        import subprocess
        r = subprocess.run([sys.executable, g.__file__, "hook"], input=b"pas du json", capture_output=True)
        self.assertEqual(r.returncode, 0)
        self.assertNotIn(b"block", r.stdout)


if __name__ == "__main__":
    unittest.main()


class Reglages(unittest.TestCase):
    def setUp(self):
        self.addCleanup(g.regler, {})
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.d = Path(d.name)

    def test_dossier_par_defaut_et_impose(self):
        g.regler({"CLAUDE_CONFIG_DIR": str(self.d)})
        self.assertEqual(g.ETAT, self.d / "gardien" / "gardien.json")
        g.regler({"GARDIEN_DOSSIER": str(self.d / "x")})
        self.assertEqual(g.JOURNAL, self.d / "x" / "gardien_journal.jsonl")

    def test_exceptions(self):
        g.regler({"GARDIEN_SESSIONS_LIBRES": "C:\Maison\ ; D:/NAS", "GARDIEN_AGENTS_LIBRES": "HA-, nas-"})
        self.assertEqual(g.SESSIONS_LIBRES, ("c:/maison", "d:/nas"))
        self.assertTrue(g.session_libre("c:\maison\scripts"))
        self.assertFalse(passe(agent("ha-tv"), 99).refus)
        g.regler({})
        self.assertEqual((g.SESSIONS_LIBRES, g.AGENTS_LIBRES), ((), ()))
        self.assertTrue(passe(agent("ha-tv"), 99).refus)

    def test_historique(self):
        for compte, age in (("ancien", 100), ("recent", 0)):
            f = self.d / "Claude-Data" / compte / "plan-usage-history.json"
            f.parent.mkdir(parents=True)
            f.write_text("{}", encoding="utf-8")
            os.utime(f, (T.timestamp() - age, T.timestamp() - age))
        g.regler({"LOCALAPPDATA": str(self.d)})
        self.assertEqual(g.HISTORIQUE.parent.name, "recent")
        g.regler({"GARDIEN_HISTORIQUE": "h.json", "LOCALAPPDATA": str(self.d)})
        self.assertEqual(g.HISTORIQUE, Path("h.json"))
        g.regler({"LOCALAPPDATA": str(self.d / "vide")})
        self.assertEqual(g.lire_historique(), [])
