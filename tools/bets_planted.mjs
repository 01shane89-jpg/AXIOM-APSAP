// The planted case for the betting-market watch: every run must find it, or the job stops red and publishes nothing (owner 16 Dec
// 2026: every detector proves it can fire). Shaped on what was public before the US strike on Cuba of 28 Dec 2026 (a burst of new
// accounts, one $1,127 purchase an hour before), with made-up accounts. The ordinary bets beside it must not be marked.
import { purchases, flagsOf, H, DAY } from "./bets_lib.mjs";
export const T = 1798440000;
const w = (n) => "0x" + String(n).padStart(40, "0"), buy = (n, h, usd, px, o = "Yes") => ({ w: w(n), side: "BUY", o, sz: usd / px, px, t: T + h * H });
export const FIRST = {}, OLD = T - 300 * DAY;
export const TRADES = [
  buy(1, 0, 300, 0.12), buy(2, 6, 150, 0.12), buy(3, 11, 777, 0.12), buy(4, 20, 1000, 0.15), buy(5, 27, 500, 0.13), buy(6, 30, 1127, 0.11),   // the cluster
  buy(7, 5, 12000, 0.10),                                                                                                              // one new account, large
  buy(20, 1, 12000, 0.12), buy(21, 2, 3000, 0.12),                      // old accounts, ordinary size
  buy(22, 3, 60000, 0.20),                                              // an old account, very large: context
  buy(23, 4, 40000, 0.85), buy(24, 5, 90000, 0.99),                     // new accounts on the likely outcome
  buy(25, 6, 6000, 0.30, "No"),                                         // age unknown: never called new
];
for (const n of [1, 2, 3, 4, 5, 6, 7, 23, 24]) FIRST[w(n)] = TRADES.find((t) => t.w === w(n)).t - H / 2;
for (const n of [20, 21, 22]) FIRST[w(n)] = OLD;
/** [] when the rules find exactly what was planted, otherwise what went wrong */
export function planted() {
  const F = flagsOf(purchases(TRADES), (a) => FIRST[a] || null, T - 5 * DAY), bad = [], of = (k) => F.filter((f) => f.k === k);
  if (of("new").length !== 1 || of("new")[0].acc[0].w !== w(7)) bad.push("the large bet from a new account");
  if (of("cluster").length !== 1 || of("cluster")[0].n !== 7) bad.push("the burst of new accounts");
  if (of("major").length !== 1 || of("major")[0].acc[0].w !== w(22)) bad.push("the very large bet from an older account");
  if (F.length !== 3) bad.push("an ordinary bet was marked (" + F.length + " marks, 3 planted)");
  return bad;
}
