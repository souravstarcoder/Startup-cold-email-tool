# Startup-cold-email-tool: methodology

## Approach

**The problem.** A job seeker can't easily tell which founder is worth writing to, or write something that is both personal and true. The product has to do three things well: find real common ground, show why each person is listed, and never invent a connection.

**What I built.** A web app covering the five screens in the brief: background (PDF or paste, then editable facts), ranked founders with reasons, a profile view with sources, a draft you edit and test-send to yourself, and an outreach tracker with follow-up dates and CSV export.

**From brief to product.** I treated truthfulness as the main constraint. Every claim in a draft comes from a field you confirmed or a fact with a source. That drove the other choices: a small sourced database over a large unsourced one, and templates over a language model.

[ADD: what you noticed when you signed up to Mapped and clicked through it, and what you did differently.]

## Data sourcing

**36 startups, 78 founders** in India or founded by Indian teams.

1. I started from a hand-picked list (`pipeline/seeds.csv`), each with a one-line reason I'd want to work there: hard engineering (payments, space, EV, developer tools), products used at scale, or closeness to careers and hiring.
2. `build.py` reads each company's Wikipedia article and Wikidata record through their public APIs, with rate limiting and caching.
3. Where those had nothing (for example Razorpay), I added facts by hand from news and institute pages, each with its URL (`manual.json`). I fetched the cited pages to check the facts appear, and replaced sources where they did not.

**What I did not use.** Y Combinator's directory would have been the richest source, but its terms prohibit scraping, so I left it out. No LinkedIn scraping.

**Coverage, honestly.** 22 of 78 founders have education data and 11 have a past employer. Where nothing is sourced, the app says so and claims no connection. Many seeds were dropped because they had no usable article.

**Bias.** Wikipedia coverage favours large, well-funded companies. Several (Meesho, Groww, Lenskart and others) are late-stage or listed, not early startups.

## Email-finding method

**Find.**
1. Take the company domain and check it has a mail server (MX lookup, free).
2. Collect role addresses the company publishes on its own site, where robots.txt allows.
3. Generate founder candidates in order of likelihood: `first@`, `first.last@`, `firstlast@`, `flast@`, `firstl@`.

**Verify.** `emails.py --smtp` asks the mail server whether the mailbox exists and disconnects before sending anything. It first tries a random address: if the server accepts that, the domain is catch-all and nothing can be concluded. Catch-all or unknown results would go to a paid verifier, and bounces would be recorded after real sends.

**Result on the real sample.** 36/36 domains accept mail (27 Google, 5 Microsoft, 1 Zoho, 3 other). 5 publish a role address. **No founder mailbox is verified:** outbound port 25 is blocked on my network, so the probe did not run. I have not measured a hit rate, and the app labels every founder address as unverified.

**Cost per 1,000 founders** (assuming about 3 candidate checks each, so 3,000 checks):

| Route | Estimate |
|---|---|
| Own SMTP probe on a small server with port 25 open | about US$5 for a month of server (assumed price; many hosts block port 25 until asked) |
| MillionVerifier, entry tier, about US$3.90 per 1,000 checks | about US$12 |
| Bouncer, about US$8 per 1,000 checks | about US$24 |

Vendor prices come from [third-party pricing guides](https://inboxpolicy.com/guides/email-verification-api-pricing) that disagree with each other; check the vendors' pages before relying on them. My plan: own probe first, paid verifier only for what it can't settle.

## Matching and personalisation

| Signal | Points |
|---|---|
| Same college | 40 |
| Same past employer | 30 |
| Sector you chose | 25 |
| Your skills fit the sector | up to 15 |
| Preferred city | 10 |
| Founded 2020 or later | 3 |

Each additional founder of a company already ranked drops 8 points, so one company does not fill the list. The weights are judgment calls, not fitted to reply data.

Institution names are normalised, so "IIT Delhi" matches "Indian Institute of Technology, Delhi" but not IIT Bombay.

**Keeping emails true.** Drafts are assembled from templates, about 70 words. The opening uses the strongest real signal, and with none the draft says only that the company is on your shortlist. The compose screen lists the facts behind the draft with source links. Tests check that a draft with no common ground claims none.

## Tools and AI used

- **Claude Code (Claude Sonnet 5.5):** wrote the code, the data pipeline, the tests and the first draft of this document; searched for and checked sources.
- **Free tools:** Wikipedia and Wikidata APIs, Google DNS-over-HTTPS, pdf.js, Python and Node standard libraries, Playwright with Chromium for the end-to-end check.
- **No AI model runs inside the product.**

[ADD: your own part — decisions you made, what you reviewed or changed.]

## Tech stack and architecture

```
seeds.csv + manual.json ─> build.py ──> startups.json ─┐
                           emails.py ─> email_checks.json ─┤
                                                           v
                    browser: app.js (UI) + match.js (logic) ─> your mail client
                                   localStorage (profile, outreach)
```

Plain HTML, CSS and JavaScript with no build step, plus Python scripts run offline. With 78 founders a server and database would add cost and nothing else. It also means your CV never leaves your browser. Sending goes through your own mail client, so there are no mail credentials to store and a person presses send.

## Costs

**Now: zero.** Static hosting on a free tier, no API keys, no model calls.

**At scale (estimates):** serving stays near free because matching runs in the browser. The costs are data: verification (table above), periodic re-checks as people move, and review time for facts. Accounts and sync would need a managed database, likely free at first and tens of dollars a month with real traffic.

## Limitations and trade-offs

- No founder email is verified yet.
- Common-ground data is thin: most founders have none.
- Founders may have left (BharatPe is one to check). There is no "still there" check.
- CV extraction is rule-based and misses unusual layouts; that is why the facts are editable. Scanned PDFs have no text to read.
- "Test sent" is logged when the mail app opens; the app can't tell whether you pressed send. Replies are logged by hand.
- No sign-in or sync: data lives in one browser.
- Cut: language-model rewriting. It would read better but could invent shared history.

## Beyond the product

- **Why now, not just who:** rank by a recent signal (funding, a launch, an open role) from company blogs and career pages. A timely reason beats a shared college.
- **Right person:** at larger companies, point to the hiring manager instead of the founder.
- **Proof of work:** attach a small, relevant artefact to each email instead of a CV.
- **Learn from replies:** connect the inbox with permission, detect replies and bounces, and fit the ranking weights to what actually gets answered.
- **Open-model polish with a guard:** let a local model improve the wording, and reject any output containing a name or number that is not in the facts.
- **Scale:** Postgres for companies, people and evidence; scheduled enrichment jobs; per-domain rate limits; opt-out and suppression lists from day one.
- **Direction as owner:** fewer, better emails. Cap daily sends and measure replies, not volume. Founders stop reading tools that spam them.
