// An analyst's decisions about the names OSAP finds in reports (assets/osap-entities.js). OSAP proposes; the analyst decides:
//   confirm   a suggested name (OSAP's own list does not hold it) is an entity
//   reject    a suggested name is not an entity: it is not offered again
//   merge     two names are the same entity: reports naming either are shown together. A reason is required. Nothing is ever
//             merged by OSAP itself, however alike two names look
//   revert    take the standing decision about a name back
// They belong to the account that made them and change only what that account sees: never the catalogue
// (data/entities/catalogue.json), never the index, never another account. The function passes in the signed-in account; an
// account id in a request is not read.
//
// One record per account in the Netlify Blobs store "osap-entities", key a/<hash of the account id>:
//   { schema, version, items: { <key>: { key, name, kind, status, into, version } }, log: [decision records], ops: [op ids] }
// The state and its decision record are saved in the same write, so one never exists without the other. A decision record has the
// actor, authority, target, action, reason, the item's status and version before and after, and when. A command carries an op id:
// the same op again changes nothing. Two tabs writing at once: the second reads again and retries.
export const SCHEMA = "osap-entity-decisions/1", DECISION = "osap-entity-decision/1";
export const MAX_ITEMS = 1000, MAX_LOG = 5000, MAX_REASON = 500, MAX_NAME = 80, OPS_KEPT = 300;
export const KINDS = ["person", "armed", "org", "place", "ship", "aircraft"], CMDS = ["confirm", "reject", "merge", "revert"];
const OP_ID = /^[A-Za-z0-9_-]{8,64}$/, CATALOGUE_ID = /^ent:(wd:Q\d{1,12}|ds:[a-z0-9-]{1,60})$/;
export class EntityError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (m) => new EntityError(400, m);
const txt = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

/** The key of a name an analyst decides on: a catalogue id, or own:<kind>:<name in lower case> for a suggested name. */
export function ownKey(kind, name) {
  if (!KINDS.includes(kind)) throw bad("Pick what kind of name it is.");
  const n = txt(name, MAX_NAME + 1);
  if (n.length < 3 || n.length > MAX_NAME || !/\p{L}/u.test(n)) throw bad("A name is 3 to " + MAX_NAME + " characters.");
  return "own:" + kind + ":" + n.toLowerCase();
}
function target(t) {
  if (!t || typeof t !== "object") throw bad("Say which name.");
  if (t.id != null) { const id = String(t.id); if (!CATALOGUE_ID.test(id)) throw bad("That is not an entity OSAP lists."); return { key: id, name: txt(t.name, MAX_NAME), kind: KINDS.includes(t.kind) ? t.kind : null }; }
  return { key: ownKey(t.kind, t.name), name: txt(t.name, MAX_NAME), kind: t.kind };
}
async function hash(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export const accountKey = async (uid) => "a/" + (await hash("osap-entities:" + uid));
const empty = () => ({ schema: SCHEMA, version: 0, items: {}, log: [], ops: [] });
const view = (d) => ({ schema: SCHEMA, version: d.version, items: Object.values(d.items) });

/** The account's standing decisions. */
export async function read(store, uid) { return view((await store.get(await accountKey(uid), { type: "json" })) || empty()); }
/** The account's decision records, newest first. */
export async function readLog(store, uid, limit = 100) {
  const d = (await store.get(await accountKey(uid), { type: "json" })) || empty();
  return d.log.slice(-Math.min(Math.max(1, limit | 0), 500)).reverse();
}
/** Delete my account: the decisions go with it. */
export async function forget(store, uid) { await store.delete(await accountKey(uid)); }

/** One command from the signed-in account. body: { cmd, op, target: { id } | { kind, name }, into?: { id } | { kind, name }, reason? } */
export async function run(store, uid, body, now = Date.now()) {
  if (!uid) throw new EntityError(401, "Sign in first.");
  if (!body || typeof body !== "object" || !CMDS.includes(body.cmd)) throw bad("That is not a request the app makes.");
  if (!OP_ID.test(String(body.op || ""))) throw bad("That is not a request the app makes.");
  const t = target(body.target), reason = txt(body.reason, MAX_REASON), cmd = body.cmd, k = await accountKey(uid);
  const into = cmd === "merge" ? target(body.into) : null;
  if (cmd === "merge" && !reason) throw bad("Say why they are the same.");
  if (cmd === "merge" && into.key === t.key) throw bad("That is the same name.");
  if ((cmd === "confirm" || cmd === "reject") && !t.key.startsWith("own:")) throw bad("OSAP's own list already holds that entity.");
  for (let i = 0; i < 5; i++) {
    const r = await store.getWithMetadata(k, { type: "json" }), d = r && r.data ? r.data : empty();
    if (d.ops.includes(body.op)) return { ...view(d), repeat: true };
    const was = d.items[t.key] || null, before = was ? was.status : "none", v = was ? was.version : 0;
    const tail = (x) => Object.values(d.items).some((o) => o.status === "merged" && o.into === x);
    let next = { confirm: "confirmed", reject: "rejected", merge: "merged", revert: "none" }[cmd];
    if (cmd === "revert" && before === "none") throw new EntityError(409, "There is no decision to take back.");
    if (cmd !== "revert" && before === next && (cmd !== "merge" || was.into === into.key)) throw new EntityError(409, "That is already decided.");
    // one step only: a name merged into another cannot itself take others in, so a merge is always readable at a glance
    if (cmd === "merge" && tail(t.key)) throw new EntityError(409, "Other names are already merged into " + t.name + ". Merge into it, or take those back first.");
    if (cmd === "merge" && (d.items[into.key] || {}).status === "merged") throw new EntityError(409, into.name + " is itself merged into another name. Pick that one.");
    if (cmd === "merge" && (d.items[into.key] || {}).status === "rejected") throw new EntityError(409, into.name + " is marked as not an entity. Take that back first.");
    if ((cmd === "reject" || cmd === "revert") && tail(t.key)) throw new EntityError(409, "Other names are merged into " + t.name + ". Take those back first.");
    if (!was && Object.keys(d.items).length >= MAX_ITEMS || d.log.length >= MAX_LOG) throw new EntityError(409, "This account's list of decisions is full.");
    const item = { key: t.key, name: t.name || (was && was.name) || "", kind: t.kind || (was && was.kind) || null, status: next, into: into ? into.key : null, into_name: into ? into.name : null, version: v + 1 };
    const rec = { schema: DECISION, actor: uid, authority: "analyst, own account", target: t.key, name: item.name, action: cmd, into: item.into, reason: reason || null,
      before: { status: before, into: was ? was.into : null, version: v }, after: { status: next, into: item.into, version: v + 1 }, at: new Date(now).toISOString(), op: body.op };
    const n = { schema: SCHEMA, version: d.version + 1, items: { ...d.items, [t.key]: item }, log: [...d.log, rec], ops: [...d.ops, body.op].slice(-OPS_KEPT) };
    const w = await store.setJSON(k, n, r ? { onlyIfMatch: r.etag } : { onlyIfNew: true });
    if (w && w.modified === false) continue;
    return { ...view(n), decision: rec };
  }
  throw new EntityError(503, "Another tab was saving at the same time. Try again.");
}
