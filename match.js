// Pure logic: CV fact extraction, ranking, email drafting. No DOM, so `node --test` can run it.

export const SKILLS = [
  "Python", "JavaScript", "TypeScript", "Java", "C++", "Go", "Rust", "SQL", "React", "Next.js", "Node.js",
  "FastAPI", "Django", "Flask", "Express", "PostgreSQL", "MongoDB", "Redis", "Kafka", "Docker", "Kubernetes",
  "AWS", "GCP", "Azure", "Linux", "Git", "Machine Learning", "Deep Learning", "PyTorch", "TensorFlow", "NLP",
  "LLM", "Computer Vision", "Data Analysis", "Android", "Flutter", "React Native", "Swift", "Kotlin", "Figma",
  "Product Management", "Marketing", "Sales", "Embedded Systems", "Robotics", "CAD", "MATLAB", "DevOps",
];

// sector -> words that signal interest in it
export const SECTORS = {
  "AI": ["ai", "machine learning", "deep learning", "llm", "nlp", "computer vision", "pytorch", "tensorflow"],
  "Fintech": ["fintech", "payments", "banking", "trading", "investing", "finance"],
  "Insurtech": ["insurance", "insurtech"],
  "Developer tools": ["developer tools", "open source", "devops", "kubernetes", "api"],
  "SaaS": ["saas", "b2b software", "enterprise software"],
  "Space": ["space", "satellite", "rocket", "aerospace", "propulsion"],
  "EV": ["electric vehicle", "ev", "automotive", "battery"],
  "Robotics": ["robotics", "robot", "automation", "embedded"],
  "Healthtech": ["health", "healthtech", "medical", "biotech", "fitness"],
  "Edtech": ["edtech", "teaching", "learning platform"],
  "Careers": ["hiring", "careers", "recruiting", "jobs"],
  "Consumer": ["consumer", "d2c", "brand", "retail"],
  "E-commerce": ["e-commerce", "ecommerce", "marketplace"],
  "Quick commerce": ["quick commerce", "delivery", "logistics"],
  "B2B commerce": ["b2b", "supply chain", "procurement"],
  "Manufacturing": ["manufacturing", "hardware", "cad"],
  "Logistics": ["logistics", "supply chain", "shipping"],
  "Mobility": ["mobility", "transport", "ride"],
  "Agritech": ["agriculture", "agritech", "farming"],
  "Gaming": ["gaming", "games", "esports"],
  "Social": ["social media", "content", "creator"],
};

const COLLEGE_LINE = /\b(IIT|NIT|IIIT|IIM|BITS|ISB|University|Institute of|College|Vidyapeeth)\b/;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Whole-term match that still works for "C++" and "Next.js".
export const hasTerm = (text, term) =>
  new RegExp(`(^|[^a-z0-9+#])${escapeRe(term.toLowerCase())}($|[^a-z0-9+#])`).test(text.toLowerCase());

const unique = (xs) => [...new Set(xs.filter(Boolean))];

/** One key per institution or employer, so "IIT Delhi" equals "Indian Institute of Technology, Delhi". */
export function orgKey(name) {
  return name.toLowerCase()
    .replace(/indian institute of information technology/g, "iiit")
    .replace(/indian institute of technology/g, "iit")
    .replace(/indian institute of management/g, "iim")
    .replace(/national institute of technology/g, "nit")
    .replace(/bengaluru/g, "bangalore")
    .replace(/birla institute of technology (and|&) science(,? pilani)?/g, "bits pilani")
    .replace(/\b(pvt|private|ltd|limited|inc|llp|technologies)\b/g, "")
    .replace(/[^a-z0-9]/g, "");
}

export function sameOrg(a, b) {
  const x = orgKey(a), y = orgKey(b);
  return x.length > 1 && x === y;
}

export function extractFacts(text, knownEmployers = []) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const education = [];
  const companies = [];
  let section = "";
  for (const line of lines) {
    const heading = /^(education|experience|work experience|internships?|projects|skills|interests|achievements)\b[:\s]*$/i.exec(line);
    if (heading) { section = heading[1].toLowerCase(); continue; }
    if (COLLEGE_LINE.test(line) && !/^experience|intern/.test(section)) {
      // keep the institution, drop degree, dates and grades around it
      const part = line.split(/\s*(?:[|–—•\t]|\s-\s|,(?=\s*(?:19|20)\d\d))\s*/).find((p) => COLLEGE_LINE.test(p)) || line;
      const pieces = part.split(",").map((p) => p.trim());
      const i = pieces.findIndex((p) => COLLEGE_LINE.test(p));
      education.push(pieces[i].replace(/\s*\(?(19|20)\d\d.*$/, "").slice(0, 90));
    }
    // "Software Intern, Acme (2025)" or "Intern at Acme"
    const job = /\b(?:intern|engineer|developer|analyst|manager|associate|consultant|lead)\b[^,@|]*?(?:,| at | @ |\|)\s*([A-Z][\w.&' -]{1,40})/i.exec(line);
    if (job && !COLLEGE_LINE.test(job[1])) companies.push(job[1].replace(/\s+(19|20)\d\d.*$/, "").trim());
  }
  for (const e of knownEmployers) {
    if (lines.some((l) => hasTerm(l, e) && /intern|engineer|developer|analyst|manager|worked/i.test(l))) companies.push(e);
  }
  const skills = SKILLS.filter((s) => hasTerm(text, s));
  const interests = Object.keys(SECTORS).filter((s) => SECTORS[s].some((w) => hasTerm(text, w)));
  const email = /[\w.+-]+@[\w-]+\.[\w.]+/.exec(text)?.[0] || "";
  const name = lines[0] && /^[A-Za-z][A-Za-z .'-]{2,40}$/.test(lines[0]) ? lines[0] : "";
  return { name, email, education: unique(education), companies: unique(companies), skills, interests };
}

export function scorePerson(profile, company, founder) {
  const reasons = [];
  let score = 0;
  for (const edu of founder.education) {
    const mine = profile.education.find((e) => sameOrg(e, edu.name));
    if (mine) {
      const short = edu.name.length < mine.length ? edu.name : mine; // "IIT Delhi" reads better than the long form
      score += 40;
      reasons.push({ type: "education", label: `You both studied at ${short}`, value: short, evidence: edu });
      break;
    }
  }
  for (const job of founder.work) {
    const mine = profile.companies.find((c) => sameOrg(c, job.name));
    if (mine) {
      score += 30;
      reasons.push({ type: "work", label: `You both have ${mine} experience`, value: mine, evidence: job });
      break;
    }
  }
  if (profile.interests.includes(company.sector)) {
    score += 25;
    reasons.push({ type: "sector", label: `Works in ${company.sector}, one of your interests`, value: company.sector });
  }
  const overlap = profile.skills.filter((s) => (SECTORS[company.sector] || []).includes(s.toLowerCase()));
  if (overlap.length) {
    score += Math.min(15, overlap.length * 5);
    reasons.push({ type: "skills", label: `Your ${overlap.slice(0, 3).join(", ")} fits ${company.sector}`, value: overlap });
  }
  const city = (profile.city || "").trim();
  const alias = { bengaluru: "bangalore", gurugram: "gurgaon" };
  const canon = (c) => alias[c.toLowerCase()] || c.toLowerCase();
  if (city && company.city && canon(company.city) === canon(city)) {
    score += 10;
    reasons.push({ type: "city", label: `Based in ${company.city}, where you want to be`, value: company.city });
  }
  if (company.founded >= 2020) score += 3;
  return { score, reasons };
}

/** Rank every founder. A company's second and third founders are pushed down so the list stays varied. */
export function rankPeople(profile, companies) {
  const all = companies.flatMap((company) =>
    company.founders.map((founder) => ({
      id: `${company.name}::${founder.name}`, company, founder, ...scorePerson(profile, company, founder),
    })));
  all.sort((a, b) => b.score - a.score || a.company.name.localeCompare(b.company.name));
  const seen = {};
  for (const p of all) {
    const n = (seen[p.company.name] = (seen[p.company.name] || 0) + 1);
    p.rankScore = p.score - (n - 1) * 8;
  }
  return all.sort((a, b) => b.rankScore - a.rankScore || a.company.name.localeCompare(b.company.name));
}

const list = (xs) => xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`;

/**
 * Template-based on purpose: each sentence comes from a profile field or a sourced fact,
 * so the draft cannot invent shared history.
 */
export function draftEmail(profile, person) {
  const { company, founder, reasons } = person;
  const by = Object.fromEntries(reasons.map((r) => [r.type, r]));
  const first = founder.name.split(" ")[0];
  const role = profile.role || "software engineering";
  const name = profile.name || "[your name]";
  const intro = `I'm ${name}${profile.headline ? `, ${profile.headline}` : ""}.`;

  let hook, subject;
  if (by.education) {
    hook = `I noticed we have ${by.education.value} in common.`;
    subject = `${by.education.value} → ${company.name}: ${role}`;
  } else if (by.work) {
    hook = `I saw that you spent time at ${by.work.value}, and so did I.`;
    subject = `From one ${by.work.value} alum: ${role} at ${company.name}`;
  } else if (by.skills && !by.sector) {
    hook = `I've worked with ${list(by.skills.value.slice(0, 3))}, and ${company.name} works in ${company.sector}.`;
    subject = `${role} interested in ${company.name}`;
  } else if (by.sector) {
    hook = `${company.sector} is where I want to build, which is why I'm writing to you about ${company.name}.`;
    subject = `${role} interested in ${company.name}`;
  } else {
    hook = `${company.name} is on my shortlist of startups I'd like to work at.`;
    subject = `${role} interested in ${company.name}`;
  }

  const proof = [
    profile.project ? `Recently, ${profile.project.trim().replace(/^recently,?\s*/i, "").replace(/\.$/, "")}.` : "",
    profile.skills.length ? `I work mostly with ${list(profile.skills.slice(0, 3))}.` : "",
  ].filter(Boolean).join(" ");

  const body = [
    `Hi ${first},`,
    `${intro} ${hook}`,
    proof,
    `I'm looking for a ${role} role. Could you spare 15 minutes in the next two weeks, or point me to the right person on your team?`,
    `Thanks,\n${name}`,
  ].filter(Boolean).join("\n\n");

  return { subject, body };
}

export function followUp(profile, person) {
  return {
    subject: `Re: ${person.company.name}`,
    body: `Hi ${person.founder.name.split(" ")[0]},\n\nFollowing up on my note about a ${profile.role || "software engineering"} role at ${person.company.name}. If you're not the right person, who should I ask?\n\nThanks,\n${profile.name || "[your name]"}`,
  };
}

/** Candidate addresses, most common pattern first. These are guesses until verified. */
export function emailCandidates(fullName, domain) {
  const parts = fullName.toLowerCase().normalize("NFD").replace(/[^a-z ]/g, "").split(/\s+/).filter(Boolean);
  if (!parts.length) return [];
  const f = parts[0], l = parts.length > 1 ? parts.at(-1) : "";
  const locals = l ? [f, `${f}.${l}`, `${f}${l}`, `${f[0]}${l}`, `${f}${l[0]}`] : [f];
  return unique(locals).map((x) => `${x}@${domain}`);
}
