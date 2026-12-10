import argparse
from collections import Counter
from contextlib import closing
import json
from pathlib import Path
import re
import sqlite3
import xml.etree.ElementTree as ET

def nouns(value):
    if isinstance(value, dict):
        if value.get("label") == "NNG" and isinstance(value.get("form"), str):
            yield value["form"]
        for child in value.values():
            yield from nouns(child)
    elif isinstance(value, list):
        for child in value:
            yield from nouns(child)

def build(source, corpus, output):
    words = set()
    for path in sorted(source.rglob("*.xml")):
        # Parse only metadata and the lemma. The archived export contains
        # unescaped markup in some translations, which this importer never uses.
        content = path.read_text(encoding="utf-8-sig")
        for header in re.findall(r"<LexicalEntry\b[^>]*>(?:(?!</LexicalEntry>).)*?</Lemma>", content, re.DOTALL):
            entry = ET.fromstring(header + "</LexicalEntry>")
            if entry.find("./feat[@att='partOfSpeech'][@val='명사']") is None:
                continue
            lemma = entry.find("./Lemma/feat[@att='writtenForm']")
            if lemma is not None and re.fullmatch("[가-힣]{2,20}", lemma.get("val", "")):
                words.add(lemma.get("val"))
    if not words:
        raise ValueError("No KRDICT nouns found")
    frequencies = Counter()
    if corpus:
        for path in sorted(corpus.rglob("*.json")):
            frequencies.update(nouns(json.loads(path.read_text(encoding="utf-8-sig"))))
        if not words.intersection(frequencies):
            raise ValueError("No overlapping NNG entries in corpus")
    with closing(sqlite3.connect(output)) as db, db:
        db.executescript("DROP TABLE IF EXISTS words; CREATE TABLE words (word TEXT PRIMARY KEY, initial TEXT NOT NULL, frequency INTEGER NOT NULL) WITHOUT ROWID; CREATE INDEX initials ON words(initial);")
        db.executemany("INSERT INTO words VALUES (?, ?, ?)", ((w, w[0], frequencies[w]) for w in sorted(words)))
    print(f"{len(words)} words; {len(words.intersection(frequencies))} corpus matches")

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--approved-corpus", type=Path)
    args = parser.parse_args()
    build(args.source, args.approved_corpus, args.output)

