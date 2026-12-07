#!/usr/bin/env python3
"""Build data/startups.json from seeds.csv.

Sources: Wikipedia API (CC BY-SA 4.0) and Wikidata API (CC0). Standard library only.
Every founder background fact keeps the sentence or property it came from.
"""
import csv, hashlib, json, re, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "pipeline" / ".cache"
UA = "startup-outreach-research/0.1 (student project; python-urllib)"
WP = "https://en.wikipedia.org/w/api.php"
WD = "https://www.wikidata.org/w/api.php"


def api(base, **params):
    url = base + "?" + urllib.parse.urlencode({**params, "format": "json"})
    path = CACHE / (hashlib.sha1(url.encode()).hexdigest() + ".json")
    if path.exists():
        return json.loads(path.read_text())
    for attempt in range(6):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            data = json.load(urllib.request.urlopen(req, timeout=30))
            break
        except urllib.error.HTTPError as e:
            if e.code != 429 or attempt == 5:
                raise
            wait = int(e.headers.get("Retry-After") or 30)
            print(f"rate limited, waiting {wait}s", flush=True)
            time.sleep(wait + 1)
    CACHE.mkdir(exist_ok=True)
    path.write_text(json.dumps(data))
    time.sleep(3)
    return data


def page(title):
    q = api(WP, action="query", titles=title, redirects=1, prop="revisions|extracts|pageprops",
            rvprop="content", rvslots="main", explaintext=1)
    p = next(iter(q["query"]["pages"].values()))
    if "missing" in p:
        return None
    return {"title": p["title"], "wikitext": p["revisions"][0]["slots"]["main"]["*"],
            "text": p.get("extract", ""), "qid": p.get("pageprops", {}).get("wikibase_item")}


def infobox(wikitext):
    """Return {field: raw value} for the first infobox, respecting nested templates."""
    start = wikitext.lower().find("{{infobox")
    if start < 0:
        return {}
    depth, i, parts, buf = 0, start, [], ""
    while i < len(wikitext):
        two = wikitext[i:i + 2]
        if two in ("{{", "[["):
            depth += 1; buf += two; i += 2
        elif two in ("}}", "]]"):
            depth -= 1; buf += two; i += 2
            if depth == 0:
                break
        elif wikitext[i] == "|" and depth == 1:
            parts.append(buf); buf = ""; i += 1
        else:
            buf += wikitext[i]; i += 1
    parts.append(buf.removesuffix("}}"))
    fields = {}
    for part in parts[1:]:
        key, sep, value = part.partition("=")
        if sep:
            fields[key.strip().lower()] = value.strip()
    return fields


def plain_list(value):
    """Turn an infobox value (lists, links, refs) into clean strings."""
    value = re.sub(r"<ref[^>]*/>|<ref.*?</ref>|<!--.*?-->", "", value, flags=re.S)
    value = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]*)\]\]", r"\1", value)
    value = re.sub(r"(?i)\{\{\s*(?:unbulleted list|ubl|plain ?list|flatlist|hlist)\s*\|?", "\n", value)
    value = re.sub(r"(?i)<br\s*/?>|\{\{\s*break\s*\}\}", "\n", value)
    value = re.sub(r"\{\{[^{}]*\}\}", "", value).replace("}}", "").replace("{{", "")
    out = []
    for item in re.split(r"[\n*|•;]|,\s*|\s+and\s+|\s+&\s+", value):
        item = re.sub(r"\([^)]*\)|'{2,}|<[^>]+>", "", item).strip(" .:")
        if item and "=" not in item:
            out.append(item)
    return out


def sentences(text):
    text = re.sub(r"==+[^=]+==+", " ", text)
    return [s.strip() for s in re.split(r"(?<=[a-z0-9\)])\.\s+(?=[A-Z])|\n+", text) if s.strip()]


COLLEGES = [
    r"IIT[ -](?:Bombay|Delhi|Madras|Kanpur|Kharagpur|Roorkee|Guwahati|Hyderabad|BHU|Dhanbad)",
    r"Indian Institute of Technology,? \(?(?:Bombay|Delhi|Madras|Kanpur|Kharagpur|Roorkee|Guwahati|Hyderabad|BHU)\)?",
    r"IIM[ -](?:Ahmedabad|Bangalore|Calcutta|Lucknow|Indore|Kozhikode)",
    r"Indian Institute of Management,? (?:Ahmedabad|Bangalore|Calcutta|Lucknow|Indore|Kozhikode)",
    r"BITS Pilani", r"Birla Institute of Technology and Science", r"NIT (?:Trichy|Warangal|Surathkal|Kurukshetra)",
    r"IIIT[ -](?:Hyderabad|Delhi|Allahabad|Bangalore)", r"Delhi Technological University", r"Delhi College of Engineering",
    r"Stanford University", r"Carnegie Mellon University", r"Indian School of Business",
]
EMPLOYERS = ["Flipkart", "Amazon", "Google", "Microsoft", "McKinsey", "ISRO", "Goldman Sachs", "PayPal",
             "InMobi", "Paytm", "Snapdeal", "Myntra", "Ola", "Uber", "Facebook", "Adobe", "Oracle",
             "Infosys", "Yahoo", "Morgan Stanley", "Boston Consulting Group", "Bain", "IBM", "Intel"]
CITIES = (r"Bengaluru|Bangalore|Mumbai|New Delhi|Delhi|Gurugram|Gurgaon|Noida|Hyderabad|Chennai|Pune|Kolkata|"
          r"Ahmedabad|Jaipur|San Francisco|San Mateo|San Jose|Palo Alto")
WORKED = r"(?i)\b(worked|working|employee[sd]?|former|previously|ex-|intern(?:ed)?|engineer at|stint)\b"
STUDIED = r"(?i)\b(alumn|graduat|studied|student|degree|batchmate|dropped out|dropout|pursu)\w*"


def founders_from_text(text):
    """Fallback for infoboxes with no founder field: '... founded in 2016 by A B, C D and E F ...'."""
    name = r"[A-Z][a-z]+(?: [A-Z]\.?)?(?: [A-Z][a-z]+){1,2}"
    m = re.search(rf"\b(?i:founded|co-founded|started)(?: (?i:in) [\w ]*?\d{{4}})? by ({name}(?:(?:, | and |, and ){name})*)",
                  text[:4000])
    return re.split(r", and |, | and ", m.group(1)) if m else []


def mentioned_facts(founder, others, text, url):
    """Colleges / employers from sentences that name only this founder, or say 'founders ... alumni'."""
    facts = {"education": [], "work": []}
    first, last = founder.split()[0], founder.split()[-1]
    for s in sentences(text):
        named = re.search(rf"\b{re.escape(founder)}\b", s) or (len(last) > 3 and re.search(rf"\b{re.escape(last)}\b", s))
        sole = named and not any(o != founder and (o in s or o.split()[-1] in s) for o in others)
        # "IIT Delhi graduates A and B", "former ISRO scientists A and B" apply to everyone named
        everyone = len(others) > 1 and all(o.split()[0] in s for o in others)
        shared = everyone and re.search(r"(?i)\b(alumni|graduates|batchmates|students)\b", s)
        team = everyone and re.search(r"(?i)\bformer [\w ]*?(scientists|engineers|employees)\b", s)
        if not (sole or shared or team):
            continue
        evidence = {"evidence": s[:300], "source": url}
        if (sole or shared) and re.search(STUDIED, s):
            for pat in COLLEGES:
                for m in re.finditer(pat, s):
                    facts["education"].append({"name": m.group(0), **evidence})
        if team or (sole and re.search(WORKED, s)):
            for e in EMPLOYERS:
                if re.search(rf"\b{e}\b", s):
                    facts["work"].append({"name": e, **evidence})
    return facts


def entities(qids):
    out = {}
    qids = sorted(set(qids))
    for i in range(0, len(qids), 50):
        r = api(WD, action="wbgetentities", ids="|".join(qids[i:i + 50]), props="labels|claims|sitelinks", languages="en")
        out.update(r.get("entities", {}))
    return out


def claim_ids(entity, prop):
    return [c["mainsnak"]["datavalue"]["value"]["id"] for c in entity.get("claims", {}).get(prop, [])
            if c["mainsnak"].get("datavalue") and c.get("rank") != "deprecated"]


def label(e):
    return e.get("labels", {}).get("en", {}).get("value")


def norm(name):
    return re.sub(r"[^a-z]", "", name.lower())


def dedupe(items):
    seen, out = set(), []
    for it in items:
        key = norm(it["name"].replace("Indian Institute of Technology", "IIT").replace("Indian Institute of Management", "IIM"))
        if key not in seen:
            seen.add(key); out.append(it)
    return out


def build_one(seed):
    p = page(seed["wiki_title"])
    if not p:
        return None, "no Wikipedia article"
    if not re.search(r"\bIndia", p["text"][:3000]):
        return None, "article does not look like an Indian company"
    box = infobox(p["wikitext"])
    url = "https://en.wikipedia.org/wiki/" + urllib.parse.quote(p["title"].replace(" ", "_"))
    names = plain_list(box.get("founders") or box.get("founder") or "")
    company = entities([p["qid"]]).get(p["qid"], {}) if p["qid"] else {}
    founder_qids = claim_ids(company, "P112")
    wd_founders = entities(founder_qids) if founder_qids else {}
    if not names:
        names = [label(e) for e in wd_founders.values() if label(e)]
    names = names or founders_from_text(p["text"])
    names = [n for n in dict.fromkeys(names) if 1 < len(n.split()) <= 4 and not re.search(r"\d", n)]
    if not names:
        return None, "no founder names found"

    # Education and employers from Wikidata, only for founders linked from this company.
    refs = [q for e in wd_founders.values() for prop in ("P69", "P108") for q in claim_ids(e, prop)]
    ref_entities = entities(refs) if refs else {}
    founders = []
    for name in names:
        facts = mentioned_facts(name, names, p["text"], url)
        wd = next((e for e in wd_founders.values() if label(e) and norm(label(e)) == norm(name)), None)
        if wd:
            src = "https://www.wikidata.org/wiki/" + wd["id"]
            for prop, key, verb in (("P69", "education", "educated at"), ("P108", "work", "employer")):
                for q in claim_ids(wd, prop):
                    n = label(ref_entities.get(q, {}))
                    if n and norm(n) != norm(seed["name"]):
                        facts[key].append({"name": n, "evidence": f"Wikidata: {verb} {n}", "source": src})
        founders.append({"name": name, "education": dedupe(facts["education"]), "work": dedupe(facts["work"])})

    city = plain_list(box.get("hq_location_city") or box.get("location_city") or box.get("headquarters")
                      or box.get("hq_location") or box.get("location") or "")
    # infoboxes mix buildings and states in; keep only recognised cities
    city = [m.group() for c in city if (m := re.search(CITIES, c))]
    year = re.search(r"(?:19|20)\d\d", box.get("founded") or box.get("foundation") or "")
    summary = " ".join(s.rstrip(".") + "." for s in sentences(p["text"])[:2])
    return {**{k: seed[k] for k in ("name", "domain", "sector", "why")},
            "city": city[0] if city else "", "founded": int(year.group()) if year else None,
            "summary": summary[:450], "source": url, "founders": founders}, None


def merge_manual(companies):
    """Add hand-checked companies and facts that Wikipedia/Wikidata lack. Each fact has a source URL."""
    manual = json.loads((ROOT / "pipeline" / "manual.json").read_text())
    have = {c["name"] for c in companies}
    for m in manual["companies"]:
        if m["name"] not in have:
            companies.append({**m, "founders": [{"name": n, "education": [], "work": []} for n in m["founders"]]})
    by_name = {(c["name"], f["name"]): f for c in companies for f in c["founders"]}
    for fact in manual["facts"]:
        founder = by_name.get((fact["company"], fact["founder"]))
        if founder is None:
            print("manual fact has no matching founder:", fact["company"], fact["founder"])
            continue
        key = fact["kind"]
        founder[key] = dedupe([{k: fact[k] for k in ("name", "evidence", "source")}] + founder[key])
    return sorted(companies, key=lambda c: c["name"].lower())


def main():
    seeds = list(csv.DictReader((ROOT / "pipeline" / "seeds.csv").open()))
    companies, skipped = [], []
    for seed in seeds:
        record, reason = build_one(seed)
        if record:
            companies.append(record)
        else:
            skipped.append(f"{seed['name']}: {reason}")
    companies = merge_manual(companies)
    added = {c["name"] for c in companies}
    skipped = [s for s in skipped if s.split(":")[0] not in added]
    out = {"built": time.strftime("%Y-%m-%d"), "licence": "Facts from Wikipedia (CC BY-SA 4.0) and Wikidata (CC0)",
           "companies": companies}
    (ROOT / "data" / "startups.json").write_text(json.dumps(out, indent=1, ensure_ascii=False))
    founders = [f for c in companies for f in c["founders"]]
    print(f"{len(companies)} companies, {len(founders)} founders, "
          f"{sum(bool(f['education']) for f in founders)} with education, {sum(bool(f['work']) for f in founders)} with past employers")
    print("skipped:", *skipped, sep="\n  ")


if __name__ == "__main__":
    main()
