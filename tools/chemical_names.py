"""Extract playable Korean name spellings from the KCS nomenclature tables."""
import argparse
import json
from pathlib import Path
import re

from bs4 import BeautifulSoup

# The web table predates these four entries in the society's 2021 PDF.
LATER_ELEMENTS = {113: ["니호늄"], 115: ["모스코븀"], 117: ["테네신"], 118: ["오가네손"]}

def spellings(cells):
    words = ("".join(name.split()) for cell in cells for name in cell.split("/"))
    return list(dict.fromkeys(word for word in words if re.fullmatch(r"[가-힣]{2,20}", word)))

def extract(html):
    elements, compounds = {}, {}
    for table in BeautifulSoup(html, "html.parser").find_all("table"):
        rows = [[cell.get_text(" ", strip=True) for cell in row.find_all(["td", "th"], recursive=False)]
                for row in table.find_all("tr")]
        if not rows:
            continue
        header, *body = rows
        if header[:2] == ["원자번호", "원소기호"]:
            for row in body:
                if len(row) >= 4 and row[0].isdigit():
                    elements[int(row[0])] = spellings(row[3:])
        elif header == ["한글 새이름", "한글 옛이름", "분자식"]:
            for row in body:
                if len(row) == 3:
                    compounds.setdefault(row[0], []).extend(spellings(row[:2]))
    for number, names in LATER_ELEMENTS.items():
        elements.setdefault(number, names)
    if set(elements) != set(range(1, 119)) or not compounds:
        raise ValueError("Unexpected KCS table structure")

    element_groups = [elements[number] for number in sorted(elements) if elements[number]]
    compound_groups = [list(dict.fromkeys(group)) for group in compounds.values() if group]
    groups = element_groups + compound_groups
    aliases = [name for group in groups for name in group]
    if len(set(aliases)) != len(aliases):
        raise ValueError("A spelling belongs to multiple substances")
    print(f"{len(element_groups)} elements, {len(compound_groups)} compounds, {len(aliases)} spellings")
    return groups

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("html", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    data = extract(args.html.read_text(encoding="utf-8-sig"))
    lines = [json.dumps(group, ensure_ascii=False) for group in data]
    args.output.write_text("[\n  " + ",\n  ".join(lines) + "\n]\n", encoding="utf-8")

