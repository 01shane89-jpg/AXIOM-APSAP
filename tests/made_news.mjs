// Made-up news for the browser tests, dated from now and served in place of the day's live files, so a quiet or odd news day cannot
// fail a check of the page (29 and 31 Dec 2026: today_hold_smoke and today_readable_smoke did, with nothing wrong in the page).
// A test passes a request's path to madeFile first: a string is the file, "" means absent, null means read the real file.
const at = (h) => new Date(Date.now() - h * 36e5).toISOString().slice(0, 16), stamp = () => at(0).replace("T", " ") + "Z", js = (o) => JSON.stringify(o);
export const item = (title, h, outlet, n) => ({ title, date: at(h), link: "https://example.org/" + outlet.toLowerCase().replace(/\W/g, "") + "/" + n, outlet, lang: "en", via: "RSS", state: false, geo: null });
/* news: the last days' items; older: items only the history file holds */
export function madeNews(cc, outlets, news, older = []) {
  return {
    [`data/live/news/${cc}.js`]: "window.ASAP_NEWS=" + js({ asof: stamp(), sources: outlets.map((o) => ({ cc, source: o, ok: true, n: 6, newest: at(1) })), items: { [cc]: news } }) + ";",
    [`data/history/${cc}.js`]: `window.ASAP_HIST=window.ASAP_HIST||{};window.ASAP_HIST["${cc}"]=` + js({ news: news.concat(older), updated: stamp(), social: [] }) + ";",
  };
}
export const madeFile = (made, path) => (made[path] || (/^data\/(live|history)\//.test(path) ? "" : null));
