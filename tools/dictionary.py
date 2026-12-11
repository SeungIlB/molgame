import argparse
from collections import Counter
from contextlib import closing
import json
from pathlib import Path
import re
import sqlite3
import xml.etree.ElementTree as ET
from technical_words import normalize_headword

def nouns(value):
    if isinstance(value, dict):
        if value.get("label") == "NNG" and isinstance(value.get("form"), str):
            yield value["form"]
        for child in value.values():
            yield from nouns(child)
    elif isinstance(value, list):
        for child in value:
            yield from nouns(child)

def standard_nouns(source):
    words = set()
    for path in sorted(source.glob("*.xml")):
        for _, entry in ET.iterparse(path, events=("end",)):
            if entry.tag != "item":
                continue
            info = entry.find("word_info")
            if info is not None and info.findtext("word_unit") == "단어":
                word = normalize_headword(info.findtext("word", ""))
                if re.fullmatch(r"[가-힣]{2,20}", word):
                    for sense in info.findall("./pos_info[pos='명사']/comm_pattern_info/sense_info"):
                        categories = {category.text for category in sense.findall("./cat_info/cat")}
                        if not categories - {"없음", None}:
                            words.add(word)
                            break
            entry.clear()
    if not words:
        raise ValueError("No general Standard Korean Dictionary nouns found")
    return words

def build(source, corpus, output, standard_source=None):
    words = set()
    for path in sorted(source.rglob("*.xml")):
        if standard_source and path.is_relative_to(standard_source):
            continue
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
    starter_words = words.copy()
    if standard_source:
        words.update(standard_nouns(standard_source))
    frequencies = Counter()
    if corpus:
        for path in sorted(corpus.rglob("*.json")):
            frequencies.update(nouns(json.loads(path.read_text(encoding="utf-8-sig"))))
        if not words.intersection(frequencies):
            raise ValueError("No overlapping NNG entries in corpus")
    with closing(sqlite3.connect(output)) as db, db:
        db.executescript("""
            DROP TABLE IF EXISTS words;
            CREATE TABLE words (
                word TEXT PRIMARY KEY, initial TEXT NOT NULL,
                frequency INTEGER NOT NULL, starter INTEGER NOT NULL
            ) WITHOUT ROWID;
            CREATE INDEX initials ON words(initial);
            CREATE INDEX starters ON words(frequency DESC, word) WHERE starter = 1;
        """)
        db.executemany("INSERT INTO words VALUES (?, ?, ?, ?)",
                       ((w, w[0], frequencies[w], w in starter_words) for w in sorted(words)))
    print(f"{len(words)} words; {len(words.intersection(frequencies))} corpus matches")

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--approved-corpus", type=Path)
    parser.add_argument("--standard-source", type=Path)
    args = parser.parse_args()
    build(args.source, args.approved_corpus, args.output, args.standard_source)

