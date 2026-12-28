// Which of the news files this run is about to push are older than the ones already on the branch.
//   node tools/keep_newer.mjs <their ref> <our ref>    prints one path a line; used by tools/push_rebase.sh after the replay
// The full refresh and the news lane both build the news files, and a full run commits up to 25 minutes after it built them. With
// "theirs" the last push won: on 28 Dec 2026 at 11:59Z, 13:41Z and 14:34Z a full run put news of up to 21 minutes earlier back over the
// news lane's, one of them two minutes after it. A file says when it was built ("asof"), so the newer build stays.
// Only files built from the news as a whole; stores that gather records (captures, claims, history) are left to the replay.
import { execFileSync } from "node:child_process";

export const NEWS = /^data\/live\/(?:(?:breaking|stories|news|news-index|topics|et|figmove|homeabroad|since|spikes|trail-day)\.js|figmove-state\.json|(?:stories|news|layerfeed)\/.+\.js)$/;
// the search index's day files carry no time of their own: they go with news-index.js
const IX = "data/live/news-index.js", DAY = /^data\/live\/news-index\/.+\.js$/;
/** a file's build time in ms, from the first "asof" in its head; NaN when it has none (a sealed file, say) */
export const asofOf = (head) => { const m = /"asof":"(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d)/.exec(head || ""); return m ? Date.parse(m[1] + "T" + m[2] + "Z") : NaN; };

const git = (args, input) => execFileSync("git", args, { input, maxBuffer: 2 ** 30, stdio: ["pipe", "pipe", "inherit"] });
/** the first bytes of each "<ref>:<path>", in order ("" when missing) */
function heads(specs) {
  const out = git(["cat-file", "--batch"], specs.join("\n") + "\n"), res = [];
  for (let i = 0; res.length < specs.length;) {
    const nl = out.indexOf(10, i), h = out.toString("utf8", i, nl);
    if (/ missing$/.test(h)) { res.push(""); i = nl + 1; continue; }
    const n = +h.split(" ").pop();
    res.push(out.toString("utf8", nl + 1, nl + 1 + Math.min(n, 2000))); i = nl + 1 + n + 1;
  }
  return res;
}
export function older(theirs, ours) {
  const all = git(["diff", "--name-only", "--no-renames", "--diff-filter=M", "-z", theirs, ours]).toString("utf8").split("\0"), files = all.filter((f) => NEWS.test(f));
  if (!files.length) return [];
  const a = heads(files.map((f) => theirs + ":" + f)), b = heads(files.map((f) => ours + ":" + f));
  const keep = files.filter((_, i) => asofOf(a[i]) > asofOf(b[i]));
  return keep.includes(IX) ? keep.concat(all.filter((f) => DAY.test(f))) : keep;
}
if (process.argv[1] && import.meta.url.endsWith("/" + process.argv[1].split("/").pop())) for (const f of older(process.argv[2], process.argv[3] || "HEAD")) console.log(f);
