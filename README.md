# Startup-cold-email-tool

Cold email to Indian startup founders, ranked by what you actually have in common.
Static web app, no backend, no API keys, no cost to run.

Flow: add your CV → ranked founders with reasons → profile with sources → draft, edit, test-send to yourself → track.

## Run

```sh
python3 -m http.server 8000     # then open http://localhost:8000
```

Click **Try a sample CV** for a quick demo. Any static host works (GitHub Pages: serve the repo root).

## Layout

| Path | What it does |
|---|---|
| `index.html`, `style.css`, `app.js` | UI. Profile and outreach log live in `localStorage` |
| `match.js` | CV fact extraction, ranking, email drafting (pure functions) |
| `data/startups.json` | 36 startups, 78 founders, each background fact with its source |
| `data/email_checks.json` | Mail-server check per domain, role addresses published by the company |
| `pipeline/seeds.csv` | Hand-picked startups and why each is there |
| `pipeline/manual.json` | Sourced facts that Wikipedia/Wikidata lack |
| `pipeline/build.py` | Builds the database (Wikipedia + Wikidata APIs) |
| `pipeline/emails.py` | MX check, published addresses, optional SMTP mailbox probe |

## Rebuild the data (Python 3.10+, standard library only)

```sh
python3 pipeline/build.py
python3 pipeline/emails.py            # add --smtp on a machine with outbound port 25
```

## Test

```sh
node --test tests/*.mjs
```

## Safety

"Test send" opens your own mail client addressed to **your** email only. The tool never addresses a founder.
PDF parsing loads pdf.js from jsDelivr; the file itself stays in the browser.

Data: Wikipedia (CC BY-SA 4.0), Wikidata (CC0), and cited public pages.
