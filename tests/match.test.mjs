import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { extractFacts, sameOrg, rankPeople, draftEmail, emailCandidates, hasTerm } from "../match.js";

const fact = (name) => ({ name, evidence: "e", source: "https://example.org" });
const companies = [
  { name: "Alpha", sector: "Fintech", city: "Bangalore", founded: 2021,
    founders: [{ name: "Ravi Kumar", education: [fact("Indian Institute of Technology Delhi")], work: [] }] },
  { name: "Beta", sector: "Space", city: "Chennai", founded: 2015,
    founders: [{ name: "Meera Nair", education: [], work: [] }] },
];
const cv = `Asha Verma
asha@example.com
Education
B.Tech CSE, IIT Delhi, 2023 - 2027
Experience
Software Engineering Intern, Flipkart (2026)
Skills
Python, C++, React`;

test("extracts facts from a CV", () => {
  const f = extractFacts(cv);
  assert.equal(f.name, "Asha Verma");
  assert.equal(f.email, "asha@example.com");
  assert.deepEqual(f.education, ["IIT Delhi"]);
  assert.deepEqual(f.companies, ["Flipkart"]);
  assert.deepEqual(f.skills, ["Python", "C++", "React"]);
  assert.ok(!f.interests.includes("Edtech"), "an Education heading is not an interest");
});

test("short terms do not match inside words", () => {
  assert.equal(hasTerm("I maintain things", "ai"), false);
  assert.equal(hasTerm("Java and C++", "C"), false);
});

test("institution aliases match, different campuses do not", () => {
  assert.ok(sameOrg("IIT Delhi", "Indian Institute of Technology, Delhi"));
  assert.ok(sameOrg("BITS Pilani", "Birla Institute of Technology and Science, Pilani"));
  assert.ok(sameOrg("IIM Bangalore", "Indian Institute of Management, Bengaluru"));
  assert.ok(!sameOrg("IIT Delhi", "IIT Bombay"));
});

const profile = { ...extractFacts(cv), interests: ["Fintech"], city: "Bengaluru", role: "backend", headline: "", project: "" };

test("common ground ranks first and is explained", () => {
  const [top, second] = rankPeople(profile, companies);
  assert.equal(top.company.name, "Alpha");
  assert.deepEqual(top.reasons.map((r) => r.type), ["education", "sector", "city"]);
  assert.equal(second.reasons.length, 0);
});

test("drafts claim common ground only when there is some", () => {
  const [top, second] = rankPeople(profile, companies);
  assert.match(draftEmail(profile, top).body, /IIT Delhi in common/);
  const cold = draftEmail(profile, second).body;
  assert.doesNotMatch(cold, /in common|IIT|alum/);
  assert.ok(cold.split(/\s+/).length < 100);
});

test("email candidates", () => {
  assert.deepEqual(emailCandidates("Ravi Kumar", "a.in").slice(0, 2), ["ravi@a.in", "ravi.kumar@a.in"]);
  assert.deepEqual(emailCandidates("Ravi", "a.in"), ["ravi@a.in"]);
});

test("database is well formed", () => {
  const db = JSON.parse(readFileSync(new URL("../data/startups.json", import.meta.url)));
  assert.ok(db.companies.length >= 30);
  for (const c of db.companies) {
    assert.ok(c.name && c.domain && c.sector && c.source && c.founders.length, c.name);
    for (const f of c.founders) for (const x of [...f.education, ...f.work]) assert.ok(x.source && x.evidence, f.name);
  }
});
