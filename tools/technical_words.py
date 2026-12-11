"""Build the optional specialist word index from Standard Korean Dictionary XML."""
import argparse
from collections import Counter
from contextlib import closing
from pathlib import Path
import re
import sqlite3
import unicodedata
import xml.etree.ElementTree as ET

EXCLUDED_FIELDS = {"없음", "인명", "지명", "책명", "고유명 일반"}

def normalize_headword(raw):
    word = unicodedata.normalize("NFC", raw)
    # The export appends two digits to distinguish homographs, e.g. 타당01.
    word = re.sub(r"(?<=[가-힣])[0-9]{2}$", "", word)
    return re.sub(r"[\s^-]", "", word)

def extract(directory):
    words = set()
    fields = Counter()
    for path in sorted(directory.glob("*.xml")):
        for _, entry in ET.iterparse(path, events=("end",)):
            if entry.tag != "item":
                continue
            info = entry.find("word_info")
            if info is not None:
                word = normalize_headword(info.findtext("word", ""))
                if re.fullmatch(r"[가-힣]{2,20}", word):
                    phrase = info.findtext("word_unit") == "구"
                    for pos in info.findall("pos_info"):
                        part_of_speech = pos.findtext("pos")
                        if part_of_speech != "명사" and not (phrase and part_of_speech == "품사 없음"):
                            continue
                        categories = {cat.text for cat in pos.findall(".//cat") if cat.text} - EXCLUDED_FIELDS
                        if categories:
                            words.add(word)
                            fields.update(categories)
            entry.clear()
    if not words:
        raise ValueError("No specialist dictionary entries found")
    return words, fields

def build(directory, output):
    words, fields = extract(directory)
    with closing(sqlite3.connect(output)) as db, db:
        db.executescript("DROP TABLE IF EXISTS words; CREATE TABLE words (word TEXT PRIMARY KEY, initial TEXT NOT NULL) WITHOUT ROWID; CREATE INDEX initials ON words(initial);")
        db.executemany("INSERT INTO words VALUES (?, ?)", ((word, word[0]) for word in sorted(words)))
    print(f"{len(words)} headwords across {len(fields)} fields")

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    build(args.source, args.output)

