import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "coeur"))

from uniformiser import convertir, ordonner, structurer


class TestUniformiser(unittest.TestCase):
    BRUT = "---\nmodel: haiku\nname: x\nskills:\n  - site-methode\ndescription: d\n---\nTu es x.\n\nÀ toi : y.\n\n- Fais.\n\nRends : z.\n"

    def test_ordre_et_sections(self):
        t = convertir(self.BRUT)
        self.assertTrue(t.startswith("---\nname: x\ndescription: d\nmodel: haiku\nskills:\n  - site-methode\n---\n\n## Rôle\n"))
        self.assertEqual([x for x in t.split("\n") if x.startswith("## ")], ["## Rôle", "## Méthode", "## Rendu"])
        self.assertIn("Rends : z.", t.split("## Rendu")[1])

    def test_idempotent(self):
        t = convertir(self.BRUT)
        self.assertEqual(convertir(t), t)

    def test_rendu_renvoie_au_skill_de_la_famille(self):
        sans = "---\nname: x\ndescription: d\nskills:\n  - site-methode\n---\nTu es x.\n\n- Fais.\n"
        self.assertIn("## Rendu\n\nSelon `site-methode`.", convertir(sans, ["site-methode"]))
        self.assertIn("## Rendu\n\nSelon la consigne reçue.", convertir(sans))

    def test_bloc_de_code_intact(self):
        code = "```text\na\n\n## pas un titre\n```"
        self.assertIn(code, structurer(f"Rôle.\n\n{code}\n\nRends ça.", []))

    def test_cle_inconnue_refusee(self):
        with self.assertRaises(ValueError):
            ordonner("name: x\nbizarre: 1")


if __name__ == "__main__":
    unittest.main()
