// How many push watches there are (the refresh job's "Any push watches?" step). When the list cannot be read it prints "error",
// not 0: the job then runs tools/push_watches.mjs, which fails red on the same read, so a broken list read never passes as
// "nobody has a watch" (silent zero, 10 Dec 2026).
import { fetchList } from "./push_lib.mjs";
let n;
try { n = (await fetchList()).watches.length; } catch (e) { console.error("push: could not read the push list:", e.message); n = "error"; }
console.log(n);
