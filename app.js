import { SECTORS, extractFacts, rankPeople, draftEmail, followUp, emailCandidates } from "./match.js";

const STATUSES = ["Drafted", "Test sent", "Contacted", "Replied", "Meeting", "Closed"];
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const load = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const save = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const today = () => new Date().toLocaleDateString("en-CA");
const inDays = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString("en-CA");

let db = { companies: [] };
let checks = {};
let profile = load("profile", null);
let outreach = load("outreach", {});
let ranked = [];
let shown = 25;

const SAMPLE = `Asha Verma
asha.verma@example.com

Education
B.Tech Computer Science, Indian Institute of Technology Delhi, 2023 - 2027

Experience
Software Engineering Intern, Flipkart (2026)

Projects
Built a UPI expense tracker with React, Node.js and PostgreSQL

Skills
Python, TypeScript, React, Node.js, PostgreSQL, Docker, Machine Learning

Interests
Fintech, AI, space`;

// ---------- navigation ----------
function show(tab) {
  if (tab === "people" && !profile) tab = "background";
  for (const s of document.querySelectorAll("main section")) s.hidden = s.id !== tab;
  for (const b of document.querySelectorAll("nav button")) b.classList.toggle("active", b.dataset.tab === tab);
  if (tab === "people") renderPeople();
  if (tab === "tracker") renderTracker();
}

// ---------- background ----------
function fillForm(p) {
  const f = $("#profileForm");
  for (const k of ["name", "email", "headline", "role", "city", "project"]) if (p[k]) f.elements[k].value = p[k];
  f.elements.education.value = (p.education || []).join("\n");
  f.elements.companies.value = (p.companies || []).join("\n");
  f.elements.skills.value = (p.skills || []).join(", ");
  for (const box of f.querySelectorAll("#interests input")) box.checked = (p.interests || []).includes(box.value);
}

function readForm() {
  const f = $("#profileForm");
  const val = (k) => f.elements[k].value.trim();
  const split = (k, sep) => val(k).split(sep).map((s) => s.trim()).filter(Boolean);
  return {
    name: val("name"), email: val("email"), headline: val("headline"), role: val("role"), city: val("city"), project: val("project"),
    education: split("education", "\n"), companies: split("companies", "\n"), skills: split("skills", ","),
    interests: [...f.querySelectorAll("#interests input:checked")].map((b) => b.value),
  };
}

async function readPdf(file) {
  // pdf.js is loaded only when a PDF is chosen; the file itself never leaves the browser.
  const base = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/";
  const pdfjs = await import(base + "pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.mjs";
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  let text = "";
  for (let i = 1; i <= doc.numPages; i++) {
    const { items } = await (await doc.getPage(i)).getTextContent();
    for (const item of items) text += item.str + (item.hasEOL ? "\n" : "");
    text += "\n";
  }
  return text;
}

function runExtract() {
  const text = $("#cvText").value;
  if (!text.trim()) { $("#cvStatus").textContent = "Add some CV text first."; return; }
  const employers = [...new Set(db.companies.flatMap((c) => [c.name, ...c.founders.flatMap((f) => f.work.map((w) => w.name))]))];
  const facts = extractFacts(text, employers);
  fillForm(facts);
  $("#cvStatus").textContent = `Found ${facts.education.length} college(s), ${facts.companies.length} company(ies), ${facts.skills.length} skill(s). Check them on the form.`;
}

// ---------- people ----------
function renderPeople() {
  ranked = rankPeople(profile, db.companies);
  const q = $("#search").value.toLowerCase();
  const sector = $("#sectorFilter").value;
  const commonOnly = $("#commonOnly").checked;
  const rows = ranked.filter((p) =>
    (!q || `${p.founder.name} ${p.company.name}`.toLowerCase().includes(q)) &&
    (!sector || p.company.sector === sector) &&
    (!commonOnly || p.reasons.some((r) => r.type === "education" || r.type === "work")));
  $("#dbNote").textContent = `${db.companies.length} startups and ${ranked.length} founders, built ${db.built}. ${db.licence}.`;
  $("#peopleList").innerHTML = rows.slice(0, shown).map((p) => `
    <article class="card person">
      <div class="score" title="Match score (co-founders of a company already listed rank slightly lower)">${p.rankScore}</div>
      <div class="who">
        <b>${esc(p.founder.name)}</b> · Founder, ${esc(p.company.name)}
        <div class="muted">${esc([p.company.sector, p.company.city].filter(Boolean).join(" · "))}</div>
        <div class="chips">${p.reasons.map((r) => `<span class="chip reason">${esc(r.label)}</span>`).join("") || `<span class="muted">On the shortlist: ${esc(p.company.why)}</span>`}</div>
      </div>
      <button data-profile="${esc(p.id)}">Profile</button>
      <button class="primary" data-compose="${esc(p.id)}">${outreach[p.id] ? "Open draft" : "Write email"}</button>
    </article>`).join("") || `<p class="muted">Nobody matches these filters.</p>`;
  $("#more").hidden = rows.length <= shown;
}

const personById = (id) => rankPeople(profile, db.companies).find((p) => p.id === id);

function openPanel(html) {
  $("#panelBody").innerHTML = html;
  if (!$("#panel").open) $("#panel").showModal();
}

const factList = (facts) => facts.length
  ? facts.map((f) => `<div>${esc(f.name)}<blockquote>${esc(f.evidence)} — <a href="${esc(f.source)}" target="_blank" rel="noopener">source</a></blockquote></div>`).join("")
  : `<p class="muted">Not found in the sources. We do not guess.</p>`;

function emailBlock(p) {
  const c = checks[p.company.domain] || {};
  const status = c.mx === undefined ? "domain not checked" : c.mx.length ? "domain accepts mail" : "no mail server";
  return `<p><span class="tag ${c.mx?.length ? "good" : ""}">${status}</span> <span class="tag">address unverified</span></p>
    <p class="muted">Founders move on. Confirm this person is still at the company before contacting them.</p>
    <p class="muted">Likely patterns: ${emailCandidates(p.founder.name, p.company.domain).slice(0, 3).map(esc).join(", ")}</p>
    ${c.published?.length ? `<p class="muted">Published on the company site: ${c.published.map(esc).join(", ")}</p>` : ""}`;
}

function showProfile(id) {
  const p = personById(id);
  const co = p.company;
  openPanel(`
    <div class="row"><h1 style="margin-right:auto">${esc(p.founder.name)}</h1><button data-close>Close</button></div>
    <p>Founder, <a href="https://${esc(co.domain)}" target="_blank" rel="noopener">${esc(co.name)}</a> · ${esc([co.sector, co.city, co.founded && `founded ${co.founded}`].filter(Boolean).join(" · "))}</p>
    <h3>Education</h3>${factList(p.founder.education)}
    <h3>Past experience</h3>${factList(p.founder.work)}
    <h3>About ${esc(co.name)}</h3><p>${esc(co.summary)} <a href="${esc(co.source)}" target="_blank" rel="noopener">source</a></p>
    <p class="muted">Why it is on the list: ${esc(co.why)}.</p>
    <h3>Co-founders</h3><p>${esc(co.founders.map((f) => f.name).join(", "))}</p>
    <h3>Email</h3>${emailBlock(p)}
    <button class="primary" data-compose="${esc(p.id)}">Write email</button>`);
}

// ---------- compose ----------
function record(p, changes) {
  outreach[p.id] = {
    name: p.founder.name, company: p.company.name, status: "Drafted", followUp: "", note: "",
    ...outreach[p.id], ...changes, updated: today(),
  };
  save("outreach", outreach);
}

function compose(id, isFollowUp = false) {
  const p = personById(id);
  const saved = outreach[id];
  const draft = isFollowUp ? followUp(profile, p) : saved?.body ? saved : draftEmail(profile, p);
  openPanel(`
    <div class="row"><h2 style="margin:0 auto 0 0">${isFollowUp ? "Follow-up" : "Email"} to ${esc(p.founder.name)}, ${esc(p.company.name)}</h2><button data-close>Close</button></div>
    <p class="notice"><b>Test mode.</b> Sending opens your mail app with <b>${esc(profile.email)}</b> as the only recipient. This tool never addresses a founder.</p>
    <label>Subject<input id="subject" value="${esc(draft.subject)}"></label>
    <label>Message <span id="words"></span><textarea id="body" rows="14">${esc(draft.body)}</textarea></label>
    <h3>Facts behind this draft</h3>
    <ul>${p.reasons.map((r) => `<li>${esc(r.label)}${r.evidence ? ` (<a href="${esc(r.evidence.source)}" target="_blank" rel="noopener">source</a>)` : " (from your profile)"}</li>`).join("") || "<li>No common ground found, so the draft claims none.</li>"}</ul>
    <div class="row">
      <a class="button primary" id="gmail" target="_blank" rel="noopener" data-sent="${esc(p.id)}">Test send with Gmail</a>
      <a class="button" id="mailto" data-sent="${esc(p.id)}">Test send with mail app</a>
      <button data-save="${esc(p.id)}">Save draft</button>
      ${isFollowUp ? "" : `<button data-regen="${esc(p.id)}">Rewrite from facts</button>`}
    </div>
    <p id="composeStatus" class="muted" role="status"></p>`);
  const sync = () => {
    const subject = `[TEST for ${p.founder.name}] ${$("#subject").value}`;
    const body = $("#body").value;
    const e = encodeURIComponent;
    $("#gmail").href = `https://mail.google.com/mail/?view=cm&fs=1&to=${e(profile.email)}&su=${e(subject)}&body=${e(body)}`;
    $("#mailto").href = `mailto:${e(profile.email)}?subject=${e(subject)}&body=${e(body)}`;
    $("#words").textContent = `(${body.split(/\s+/).filter(Boolean).length} words)`;
  };
  $("#subject").oninput = $("#body").oninput = sync;
  sync();
}

const currentDraft = () => ({ subject: $("#subject").value, body: $("#body").value });

// ---------- tracker ----------
function renderTracker() {
  const rows = Object.entries(outreach);
  $("#stats").innerHTML = STATUSES.map((s) => `<div class="card stat"><b>${rows.filter(([, r]) => r.status === s).length}</b>${s}</div>`).join("");
  $("#trackTable").innerHTML = rows.length ? `
    <tr><th>Person</th><th>Status</th><th>Follow up on</th><th>What happened</th><th></th></tr>
    ${rows.map(([id, r]) => `<tr data-id="${esc(id)}">
      <td><b>${esc(r.name)}</b><br><span class="muted">${esc(r.company)} · updated ${esc(r.updated)}</span></td>
      <td><select data-field="status">${STATUSES.map((s) => `<option ${s === r.status ? "selected" : ""}>${s}</option>`).join("")}</select></td>
      <td><input type="date" data-field="followUp" value="${esc(r.followUp)}">${r.followUp && r.followUp <= today() && !["Replied", "Meeting", "Closed"].includes(r.status) ? `<br><span class="tag">due</span>` : ""}</td>
      <td><input data-field="note" value="${esc(r.note)}" placeholder="Add a note"></td>
      <td><button data-compose="${esc(id)}">Draft</button> <button data-follow="${esc(id)}">Follow-up</button> <button data-remove="${esc(id)}" title="Remove">✕</button></td>
    </tr>`).join("")}` : `<tr><td class="muted">Nothing yet. Write an email from the People tab.</td></tr>`;
}

function exportCsv() {
  // Prefix formula characters so a spreadsheet treats cells as text.
  const cell = (v) => `"${String(v ?? "").replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
  const cols = ["name", "company", "status", "followUp", "note", "updated", "subject"];
  const csv = [cols.join(","), ...Object.values(outreach).map((r) => cols.map((c) => cell(r[c])).join(","))].join("\n");
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([csv], { type: "text/csv" })), download: "outreach.csv" });
  a.click();
  URL.revokeObjectURL(a.href);
}

// ---------- events ----------
document.addEventListener("click", (event) => {
  const el = event.target.closest("button, a[data-sent]");
  if (!el) return;
  const d = el.dataset;
  if (d.tab) show(d.tab);
  else if ("close" in d) $("#panel").close();
  else if (d.profile) showProfile(d.profile);
  else if (d.compose) compose(d.compose);
  else if (d.follow) compose(d.follow, true);
  else if (d.save) { record(personById(d.save), currentDraft()); $("#composeStatus").textContent = "Saved."; }
  else if (d.regen) { const fresh = draftEmail(profile, personById(d.regen)); $("#subject").value = fresh.subject; $("#body").value = fresh.body; $("#body").dispatchEvent(new Event("input")); }
  else if (d.sent) {
    // the link opens the mail app; we log the attempt
    const status = outreach[d.sent]?.status;
    record(personById(d.sent), { ...currentDraft(), status: !status || status === "Drafted" ? "Test sent" : status, followUp: outreach[d.sent]?.followUp || inDays(5) });
    $("#composeStatus").textContent = "Mail app opened. Press send there. Logged in Outreach.";
  } else if (d.remove) { delete outreach[d.remove]; save("outreach", outreach); renderTracker(); }
});

$("#panel").addEventListener("close", () => { if (!$("#people").hidden) renderPeople(); if (!$("#tracker").hidden) renderTracker(); });
$("#trackTable").addEventListener("change", (e) => {
  const id = e.target.closest("tr").dataset.id;
  outreach[id][e.target.dataset.field] = e.target.value;
  outreach[id].updated = today();
  save("outreach", outreach);
  renderTracker();
});
$("#profileForm").addEventListener("submit", (e) => {
  e.preventDefault();
  profile = readForm();
  save("profile", profile);
  shown = 25;
  show("people");
});
$("#cvFile").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  $("#cvStatus").textContent = "Reading…";
  try {
    $("#cvText").value = file.name.toLowerCase().endsWith(".pdf") ? await readPdf(file) : await file.text();
    runExtract();
  } catch (err) {
    $("#cvStatus").textContent = `Could not read that file (${err.message}). Paste the text instead.`;
  }
});
$("#extract").addEventListener("click", runExtract);
$("#sample").addEventListener("click", () => {
  $("#cvText").value = SAMPLE;
  runExtract();
  const f = $("#profileForm");
  f.elements.headline.value = "a computer science student";
  f.elements.role.value = "full-stack engineering";
  f.elements.city.value = "Bengaluru";
  f.elements.project.value = "I built a UPI expense tracker with React and PostgreSQL";
});
for (const id of ["search", "sectorFilter", "commonOnly"]) $("#" + id).addEventListener("input", () => { shown = 25; renderPeople(); });
$("#more").addEventListener("click", () => { shown += 25; renderPeople(); });
$("#exportCsv").addEventListener("click", exportCsv);

// ---------- start ----------
$("#interests").innerHTML = Object.keys(SECTORS).map((s) => `<label class="chip"><input type="checkbox" value="${esc(s)}">${esc(s)}</label>`).join("");
try {
  db = await (await fetch("data/startups.json")).json();
  checks = await fetch("data/email_checks.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
} catch {
  $("#cvStatus").textContent = "Could not load the startup database. Serve this folder over HTTP: python3 -m http.server";
}
$("#sectorFilter").innerHTML = `<option value="">All sectors</option>` + [...new Set(db.companies.map((c) => c.sector))].sort().map((s) => `<option>${esc(s)}</option>`).join("");
if (profile) fillForm(profile);
show(profile ? "people" : "background");
