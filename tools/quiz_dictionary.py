"""Build Korean consonant quiz clues from the Standard Korean Dictionary XML."""
import argparse
from contextlib import closing
from hashlib import sha256
from pathlib import Path
import re
import sqlite3
import xml.etree.ElementTree as ET

from technical_words import EXCLUDED_FIELDS, normalize_headword

TARGETS = {"easy": 6647, "normal": 6647, "hard": 6646}
HANGUL_WORD = re.compile(r"[가-힣]{2,10}")
CURATED_ANSWER = re.compile(r"""['"]([가-힣]+)['"]\s*\],""")
MAX_HINT_LENGTH = 75


def extract(source, familiar, reserved):
    clues = {}
    for path in sorted(source.glob("*.xml")):
        for _, entry in ET.iterparse(path, events=("end",)):
            if entry.tag != "item":
                continue
            info = entry.find("word_info")
            if info is not None and info.findtext("word_unit") == "단어":
                word = normalize_headword(info.findtext("word", ""))
                if HANGUL_WORD.fullmatch(word) and word not in reserved:
                    for sense in info.findall("./pos_info[pos='명사']/comm_pattern_info/sense_info"):
                        hint = " ".join(sense.findtext("definition", "").split())
                        if not 12 <= len(hint) <= MAX_HINT_LENGTH or word in hint.replace(" ", ""):
                            continue
                        if re.search(r"[<>※]|옛말|방언|북한어|잘못|비속|낮잡아|의 준말|의 본말", hint):
                            continue
                        fields = {cat.text for cat in sense.findall("./cat_info/cat") if cat.text}
                        if fields & (EXCLUDED_FIELDS - {"없음"}):
                            continue
                        specialty = bool(fields - {"없음"})
                        difficulty = "hard" if specialty else "easy" if word in familiar else "normal"
                        # Prefer an ordinary sense and a concise clue for a homograph.
                        rank = specialty, len(hint), hint
                        if word not in clues or rank < clues[word][0]:
                            clues[word] = (rank, difficulty, hint)
            entry.clear()
    return clues


def build(source, dictionary, curated, output):
    with closing(sqlite3.connect(dictionary)) as db:
        familiar = {word for (word,) in db.execute("SELECT word FROM words WHERE starter = 1")}
    reserved = set(CURATED_ANSWER.findall(curated.read_text(encoding="utf-8")))
    candidates = extract(source, familiar, reserved)
    rows = []
    seen_hints = set()
    for difficulty, target in TARGETS.items():
        selected = []
        words = (word for word, (_, level, _) in candidates.items() if level == difficulty)
        for word in sorted(words, key=lambda word: sha256(word.encode()).digest()):
            hint = candidates[word][2]
            if hint in seen_hints:
                continue
            seen_hints.add(hint)
            selected.append((difficulty, word, hint))
            if len(selected) == target:
                break
        if len(selected) != target:
            raise ValueError(f"{difficulty}: found {len(selected)} usable clues, expected {target}")
        rows.extend(selected)
    with closing(sqlite3.connect(output)) as db, db:
        db.executescript("""
            DROP TABLE IF EXISTS clues;
            CREATE TABLE clues (
                id INTEGER PRIMARY KEY, difficulty TEXT NOT NULL, answer TEXT UNIQUE NOT NULL, hint TEXT NOT NULL
            );
        """)
        db.executemany("INSERT INTO clues(difficulty, answer, hint) VALUES (?, ?, ?)", rows)
    print(f"{len(rows)} dictionary clues")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for name in ("source", "dictionary", "curated", "output"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    build(args.source, args.dictionary, args.curated, args.output)
