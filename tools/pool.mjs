// Run fn(item, index) over a list, at most n at a time, starting the next one as soon as a place is free.
// Batches of 16 waited for the slowest page of each batch (up to its 8 s time-out) before starting the next: 160 article pages
// took 54 s in batches and 16 s this way, with the same number open at once (measured 24 Dec 2026).
// until (ms, Date.now() clock): nothing new is started after it; what is already running finishes. Returns how many were started.
export async function pool(list, n, fn, until = Infinity) {
  let at = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => {
    while (at < list.length && Date.now() < until) { const k = at++; await fn(list[k], k); }
  }));
  return at;
}
