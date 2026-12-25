// Hold labels that do not get forgotten (owner, 25 Dec 2026, on the 24 Dec CEO brief: "a hold label comes off by itself once the
// thing it was waiting for has happened, or it raises a flag after thirty minutes"). Reason: on 24 Dec a finished change still
// had its hold label on and everything behind it stood still for over two hours. Rules hold-v1, run by tools/auto_merge.mjs.
//
// A pull request says what its hold waits for on a line of its body:
//     Hold until: #1234 merged
//     Hold until: checks green
//     Hold until: 2026-12-26 08:00Z
// Join several with "and". The label comes off when every part has happened. NOTHING else ever takes it off: a line that names
// a person, an approval, a decision or wording, a line this cannot read in full, no line at all, or a body that says "do not
// merge" all wait for a person. Those, and a hold whose thing has not happened yet, raise one flag after FLAG_MIN minutes: a
// comment on the pull request and a message to the OSAP health channel. Drafts are in nobody's way and are not flagged.
export const FLAG_MIN = 30;
export const HOLD = /^(hold|on hold)$/i;
const LINE = /^[\s>*_-]*Hold until:[*_]*[ \t]*(.*)$/gim;
// Only for the words of the flag: a line this does not match but cannot be read in full (a name, say) is kept for a person just the same.
const PERSON = /\b(owner'?s?|he|she|they|his|her|approv\w*|decid\w*|decision|say-?so|sign-?off|wording|reads?|reviews?|answers?|picks?|chooses?|confirms?|go-?ahead|ok(ay)?s?|yes|ethics|legal|lawyer|attorney)\b/i;

/** What a body's hold waits for: { parts: [{ kind: "merged", n } | { kind: "checks" } | { kind: "time", at }], person, text }.
 *  person = why only a person can take it off, or null. */
export function parseHold(body, hard = false) {
  const lines = [...String(body || "").matchAll(LINE)].map((m) => m[1].replace(/[*_`]/g, "").trim());
  const text = lines.join("; ");
  if (hard) return { parts: [], person: 'its body says "do not merge"', text };
  if (!lines.length || lines.some((l) => !l)) return { parts: [], person: 'its body has no "Hold until:" line saying what it waits for', text };
  if (PERSON.test(text)) return { parts: [], person: "it waits for a person's decision", text };
  const parts = [];
  for (const raw of lines.flatMap((l) => l.split(/\s+and\s+|[;,]/i))) {
    const p = raw.trim().replace(/\.$/, "");
    let m;
    if ((m = /^(?:PR\s*)?#(\d+)(?: (?:is |has )?(?:been )?(?:merged|merges))?$/i.exec(p))) parts.push({ kind: "merged", n: +m[1] });
    else if (/^(?:its |the |all )?checks (?:are |turn )?(?:green|pass(?:ed)?)$/i.test(p)) parts.push({ kind: "checks" });
    else if ((m = /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d)\s?(?:Z|UTC)$/i.exec(p)) && !isNaN(Date.parse(m[1] + "T" + m[2] + "Z"))) parts.push({ kind: "time", at: Date.parse(m[1] + "T" + m[2] + "Z") });
    else return { parts: [], person: `"${p}" is not something the bot can check`, text };
  }
  return { parts, person: null, text };
}

/** facts: { now, heldMin, draft, flagged, checks: bool, merged(n): true | false | "closed" }.
 *  { act: "clear" | "flag" | "wait", why } */
export function holdAction(hold, facts) {
  const left = hold.person ? [hold.person] : hold.parts.map((p) => {
    if (p.kind === "merged") { const s = facts.merged(p.n); return s === true ? null : s === "closed" ? `#${p.n} was closed without merging` : `#${p.n} is not merged yet`; }
    if (p.kind === "checks") return facts.checks ? null : "its checks are not green yet";
    return facts.now >= p.at ? null : "it is not " + new Date(p.at).toISOString().slice(0, 16).replace("T", " ") + "Z yet";
  }).filter(Boolean);
  if (!hold.person && hold.parts.length && !left.length) return { act: "clear", why: hold.text };
  const why = left.join("; ");
  if (facts.draft || facts.flagged || facts.heldMin == null || facts.heldMin < FLAG_MIN) return { act: "wait", why };
  return { act: "flag", why };
}

export const flagMark = (labeledAt) => `<!-- hold-flag ${labeledAt} -->`;

/** One pass over the held pull requests. gh = { api, pages, checksGreen(pr), tell(title, text, url) }; hard(body) = "do not merge" notes. */
export async function watchHolds(prs, { api, pages, checksGreen, tell, hard, repo, dry, now = Date.now(), log = console.log }) {
  let failed = 0;
  for (const pr of prs) {
    const label = (pr.labels || []).find((l) => HOLD.test(l.name));
    if (!label || pr.head?.repo?.full_name !== repo) continue;
    const hold = parseHold(pr.body, hard(pr.body));
    const events = await pages(`/issues/${pr.number}/events`);
    const at = events && events.filter((e) => e.event === "labeled" && HOLD.test(e.label?.name || "")).map((e) => e.created_at).sort().pop();
    const states = new Map();
    for (const p of hold.parts) if (p.kind === "merged") { const r = await api("/pulls/" + p.n); states.set(p.n, r.ok ? (r.json.merged ? true : r.json.state === "closed" ? "closed" : false) : false); }
    const facts = { now, heldMin: at ? (now - Date.parse(at)) / 6e4 : null, draft: pr.draft, merged: (n) => states.get(n), flagged: false,
      checks: hold.parts.some((p) => p.kind === "checks") ? await checksGreen(pr) : false };
    let a = holdAction(hold, facts);
    if (a.act === "flag") {
      const said = await pages(`/issues/${pr.number}/comments`);
      // when the comments cannot be read, say nothing this time instead of saying it twice
      if (!said || said.some((c) => String(c.body || "").includes(flagMark(at)))) a = { act: "wait", why: a.why };
    }
    if (a.act === "wait") { log(`#${pr.number} on hold: ${a.why}`); continue; }
    if (dry) { log(`#${pr.number} WOULD ${a.act === "clear" ? "TAKE THE HOLD OFF" : "RAISE A FLAG"}: ${a.why}`); continue; }
    if (a.act === "clear") {
      const r = await api(`/issues/${pr.number}/labels/${encodeURIComponent(label.name)}`, { method: "DELETE" });
      log(`#${pr.number} hold ${r.ok ? "taken off" : "NOT taken off, HTTP " + r.status}: ${a.why}`);
      if (!r.ok) { failed++; continue; }
      pr.labels = pr.labels.filter((l) => l !== label);
      await api(`/issues/${pr.number}/comments`, { method: "POST", body: JSON.stringify({ body: `The merge bot took the hold label off. It was waiting for: ${a.why}. That has happened.\n\n_Automatic: \`tools/hold_watch.mjs\`, rules hold-v1._` }) });
      continue;
    }
    const mins = Math.round(facts.heldMin), took = mins < 120 ? mins + " minutes" : mins < 2880 ? Math.round(mins / 60) + " hours" : Math.round(mins / 1440) + " days";
    const r = await api(`/issues/${pr.number}/comments`, { method: "POST", body: JSON.stringify({ body: `${flagMark(at)}\n**This has been on hold for ${took}.** ${a.why[0].toUpperCase() + a.why.slice(1)}.\n\nIf the reason is gone, take the label off. If it waits for something the bot can check, say so on a line of the description, such as \`Hold until: #1234 merged\`, and the label will come off by itself. A hold that waits for a person's decision never comes off by itself.\n\n_Automatic: \`tools/hold_watch.mjs\`, rules hold-v1. Said once for each time the label is put on._` }) });
    log(`#${pr.number} on hold ${took}, flag ${r.ok ? "raised" : "NOT raised, HTTP " + r.status}: ${a.why}`);
    if (!r.ok) { failed++; continue; }
    await tell(`OSAP: PR ${pr.number} on hold for ${took}`, `${pr.title}\n${a.why}`, pr.html_url);
  }
  return failed;
}
