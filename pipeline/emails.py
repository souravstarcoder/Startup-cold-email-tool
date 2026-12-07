#!/usr/bin/env python3
"""Check each startup's email domain and test founder address guesses.

1. MX lookup (DNS over HTTPS, free): does the domain accept mail?
2. Role addresses the company publishes on its own site, only where robots.txt allows.
3. With --smtp: ask the mail server whether a mailbox exists (RCPT TO). No message is ever sent.
   Needs outbound port 25, which most home networks block; use a small VPS.

Writes data/email_checks.json. Founder results go to a git-ignored file, not the public repo.
"""
import argparse, json, re, smtplib, socket, urllib.parse, urllib.request, urllib.robotparser, uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
UA = "startup-outreach-research/0.1"
ROLE = {"hello", "hi", "careers", "career", "jobs", "hr", "contact", "info", "talent", "hiring", "founders", "team"}


def get(url, timeout=12, limit=1_500_000):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(limit).decode("utf-8", "replace")


def mx_hosts(domain):
    """Mail servers for a domain, best first. [] = none, None = lookup failed."""
    try:
        data = json.loads(get("https://dns.google/resolve?type=MX&name=" + urllib.parse.quote(domain)))
    except Exception:
        return None
    records = [a["data"].split() for a in data.get("Answer", []) if a.get("type") == 15]
    return [host.rstrip(".") for _, host in sorted(records, key=lambda r: int(r[0])) if host != "."]


def published_addresses(domain):
    """Role addresses (careers@, hello@ …) shown on the company's public pages."""
    robots = urllib.robotparser.RobotFileParser()
    try:
        robots.parse(get(f"https://{domain}/robots.txt").splitlines())
    except urllib.error.HTTPError as e:
        if e.code != 404:
            return []  # cannot read the rules, so do not crawl
        robots.parse([])
    except Exception:
        return []
    found = set()
    for path in ("/", "/contact", "/contact-us", "/careers"):
        url = f"https://{domain}{path}"
        if not robots.can_fetch(UA, url):
            continue
        try:
            html = get(url)
        except Exception:
            continue
        for local, host in re.findall(r"([A-Za-z0-9._%+-]+)@([A-Za-z0-9.-]+\.[a-z]{2,})", html):
            if host.lower() == domain and local.lower() in ROLE:
                found.add(f"{local.lower()}@{domain}")
    return sorted(found)


def candidates(name, domain):
    parts = re.sub(r"[^a-z ]", "", name.lower()).split()
    if not parts:
        return []
    f, l = parts[0], parts[-1] if len(parts) > 1 else ""
    locals_ = [f, f"{f}.{l}", f"{f}{l}", f"{f[0]}{l}", f"{f}{l[0]}"] if l else [f]
    return [f"{x}@{domain}" for x in dict.fromkeys(locals_)]


def rcpt(server, address):
    code, _ = server.rcpt(address)
    return code


def smtp_check(host, domain, addresses, sender):
    """Return {address: 'valid' | 'invalid' | 'unknown' | 'catch-all'}."""
    try:
        with smtplib.SMTP(host, 25, timeout=15) as s:
            s.ehlo()
            s.mail(sender)
            # A server that accepts a random mailbox accepts everything, so "250" proves nothing.
            if rcpt(s, f"{uuid.uuid4().hex}@{domain}") in (250, 251):
                return {a: "catch-all" for a in addresses}
            out = {}
            for a in addresses:
                code = rcpt(s, a)
                out[a] = "valid" if code in (250, 251) else "invalid" if code in (550, 551, 553) else "unknown"
                if out[a] == "valid":
                    break  # stop at the first hit: fewer probes
            return out
    except (OSError, smtplib.SMTPException):
        return {a: "unknown" for a in addresses}


def port25_open():
    try:
        socket.create_connection(("gmail-smtp-in.l.google.com", 25), 6).close()
        return True
    except OSError:
        return False


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--smtp", action="store_true", help="probe mailboxes (needs port 25)")
    ap.add_argument("--sender", default="verify@example.com", help="MAIL FROM; use a domain you control")
    args = ap.parse_args()
    companies = json.loads((ROOT / "data" / "startups.json").read_text())["companies"]

    def check(company):
        d = company["domain"]
        return d, {"mx": mx_hosts(d), "published": published_addresses(d)}

    with ThreadPoolExecutor(8) as pool:
        results = dict(pool.map(check, companies))
    results = {d: {k: v for k, v in r.items() if v is not None} for d, r in results.items()}
    (ROOT / "data" / "email_checks.json").write_text(json.dumps(results, indent=1))

    print(f"{len(results)} domains: {sum(bool(r.get('mx')) for r in results.values())} accept mail, "
          f"{sum(bool(r['published']) for r in results.values())} publish a role address")
    providers = {"Google": "google", "Microsoft": "outlook", "Zoho": "zoho"}
    for label, key in providers.items():
        print(f"  {label}: {sum(key in ' '.join(r.get('mx', [])).lower() for r in results.values())}")

    if not args.smtp:
        return
    if not port25_open():
        print("Outbound port 25 is blocked here. No mailboxes were checked.")
        return
    verified = {}
    for c in companies:
        hosts = results[c["domain"]].get("mx")
        for f in c["founders"] if hosts else []:
            verified[f"{f['name']} @ {c['name']}"] = smtp_check(hosts[0], c["domain"], candidates(f["name"], c["domain"]), args.sender)
    (ROOT / "data" / "founder_emails.local.json").write_text(json.dumps(verified, indent=1))
    hits = sum("valid" in v.values() for v in verified.values())
    print(f"{hits}/{len(verified)} founders have a mailbox the server confirmed")


if __name__ == "__main__":
    main()
