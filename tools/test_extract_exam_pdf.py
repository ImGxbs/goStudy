#!/usr/bin/env python3
"""Tests for tools/extract-exam-pdf.py (no Docling/PyMuPDF required).

Run: python3 -m unittest tools.test_extract_exam_pdf
 or: python3 tools/test_extract_exam_pdf.py
"""
import importlib.util
import tempfile
import unittest
from pathlib import Path

_spec = importlib.util.spec_from_file_location(
    "extract_exam_pdf", Path(__file__).with_name("extract-exam-pdf.py"))
mod = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(mod)


class ProvenanceTest(unittest.TestCase):
    def test_official_label(self):
        self.assertEqual(
            mod.provenance(True, None, "ETEC", 2025, None)["label"], "Oficial")

    def test_unofficial_marked_and_requires_source(self):
        self.assertEqual(
            mod.provenance(False, "Blog X", None, None, None)["label"],
            "Não oficial · Blog X")
        with self.assertRaises(ValueError):
            mod.provenance(False, None, None, None, None)


class ParseTest(unittest.TestCase):
    def test_incomplete_rejected_not_guessed(self):
        blocks = [{"id": "b0", "type": "text", "page": 1, "bbox": None,
                   "text": "Questão 1 - Só uma?\na) sim"}]
        questions, rejected = mod.parse_questions(blocks)
        self.assertEqual(questions, [])
        self.assertEqual(rejected[0]["reason"], "alternatives-incomplete")

    def test_answer_never_emitted(self):
        clean, removed = mod.strip_answer_leaks("stem\nAlternativa correta: b")
        self.assertEqual((clean, removed), ("stem", 1))


class DoclingMockTest(unittest.TestCase):
    def test_mocked_docling_dict(self):
        self.assertEqual(mod.self_test(), 0)


class FixtureTest(unittest.TestCase):
    def test_synthetic_fixture_is_a_pdf(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = mod.make_fixture(Path(tmp) / "fixture.pdf")
            self.assertTrue(path.read_bytes().startswith(b"%PDF-"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
