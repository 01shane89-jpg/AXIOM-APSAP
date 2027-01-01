/* The mouse pointer is the A from the Axiom logo (owner 1 Jan 2027: "what if we made the mouse in osap the A in the axiom logo?").
   The shape is traced from the logo (assets/logo.png); the click point is the middle of its peak.
   - white A: resting, on the page and on the map (the open hand before). Blue A: anything that can be clicked.
   - unchanged, because they mean something: crosshair (measure, draw, observer and other map tools), resize, move, closed hand
     while dragging, text bar in typing fields, help, not allowed, busy.
   - it is a CSS cursor, drawn by the computer like any pointer, so nothing follows the mouse and nothing lags.
   The page's styles name "pointer", "default" and the map's "grab" in hundreds of places, many in scripts that add their own
   <style>. This swaps the word in each rule for a variable once, as the style arrives, so every rule keeps its own weight.
   Settings > Display > Axiom pointer turns it off, at once, on this device (localStorage "osap-pointer" = "off"): a pointer that
   somebody has enlarged in their computer's settings is not enlarged by a website's own.
   window.OSAP_CURSOR { on(), set(v) }, only on a device with a mouse or touchpad.
   High-contrast (forced colors) and touch-only screens keep the system's own pointer. */
(function () {
  "use strict";
  var D = document;
  if (!window.matchMedia || !matchMedia("(any-pointer: fine)").matches) return;
  var PATH = "M1.5 20.1 13.8 3h5L29.8 20.1h-6.1L15.9 7.7 7.2 20.1z";
  /* PNG copies for a browser that cannot use an SVG pointer */
  var PNG = {
    a: "iVBORw0KGgoAAAANSUhEUgAAACAAAAAYCAYAAACbU/80AAAEX0lEQVR4AcRVaWxUVRT+7lums7yqTUsgrTXUUI2SuCRMNbExgjFRNHGLQrWWWLoI2LSUBpoizkwd2pTC2BZBA5NOSym2LPGPGuOSaGpCgsblj0JES4JYfzipDp22sz7PfZOB92aBGf5wc899Z7vnfHc7T8BNbjcCwCKarRsls+JMIYcsW1flu558AQiU9HMBgpcBjhRyqgI7LcuWh/MBkRcAyWTtoqTV+/r7EF64bKC5//yoXLFCgiCOEIACopx6zgBoZVVgrHvN6sfQ8ubmtOAmkwkjw4cBhrtpl95Cji1XADYIwkRJSQk7esSXNXRVlR3NTY2AqnbCpKzM6qgz5ARANtsOgLEKnpxA6Kans727u1FWVipJgsqRiukeRs11AYgmZR3ANrS1tuDxNauhb8FgUC9qvKIoOPjeEBiYXSqwtWnKawzXAWC+gzF4H7j/PvS4u9PCbGlpxejY0TT92qeeRM36l7neDbP5Ts5ko2sBoCcnHrfZrMrkxDgkSTLEOHnqIxz7cBLbOnbA7/cbbFzw7N2D4uJiswSJHwVXZaSsABJPjj00NOhBxfLlhskXL/6J5k1bNF0gEEBbe4fG6wdKjgHPXjoKPEqFi26m3nqVzwxAtj4IxhzPP/cs6mpfvepNnKqqqKmtQyBwORBZjJeqgGvy+El88eVXZDX29ete0u4NUwUPYFtqtCakTABsssBOlZffLnkPvZ/w0o17+vfhzJnv6KWhAZifiS7O9ZIw3fTGZiwsLOg8E6z30AdQFJsiFcCb0BjHNAD8yYmSVDExPobCwkKD9w8//gRnt5t06ngsPHeCGN5DKmP1ly79hV0OF5cNRE8Sfb1u2lD2DL0o7WbqHQwARJPlRdCTc+zaCV5UoGv8ydW88hqisehMZDFoKIW0C19T9TkytP8AOEjdNI1tamyA3b4KTMBBUtxKdKXrAFjKGRN91dWPYMf2DqQ2ftv/mJ6mI2c1ZAsQGTqBaqfr8W/9xkbEYjGDjQu8TJtkuZh2eIjLSUoCYJJZOFFUdFvhsbFRMMaSdu378SefYnhklPMDtNpvOJOB/CpT23/59Sw87w6mmelHBefb/BfB6qhAPZF00AAknxxHuWzZ0qRN+87M/I36hmbaYZyLhoKdmjLLEFsM+miLTrve2Y3pCxfSvNq3toIXNTD4yGghgiDLVjsYc/GfCK9gXKmn2g2vY3Z2NhaJq1SSEdbbMvHReLg+FArFGpo2pZlFUYRv2AtREMvEAmsfdxAgsMN3VVaK/X09XDbQwOB+TE19y1ffhUjwZ4MxmxAOn6UFufm8TGV65b33oGPbVkortADWUjoCZv7t/HncUrQEJkuhgbZ3doG2dCoaDvZny5dJT/eEagN+b6RdSI3JZV5LqKCpkNkSAfF4rRqP76RErgzkpGAvUBIy0Zh7D0UQeZomZYqp6SjUWr6rQiQy/300PN9DiXiyVOKV5R9yzr+HQueyxEzkCAU/40HpCPjn5tH/AAAA//80U5zRAAAABklEQVQDAL2hnkAY3ix6AAAAAElFTkSuQmCC",
    go: "iVBORw0KGgoAAAANSUhEUgAAACAAAAAYCAYAAACbU/80AAAEXUlEQVR4AcRVa2wUVRT+7p2ZfcxuaU2pQB/KtrWlmpCIVEkQI2mMBg0mEiC+ELFVKSJCfNS2pt1aqwVKEK2StKZUxQeV+E/RiMFg4If8kF/0IZbG1daU+mi73feO5w5ZndnZhV3/cHO/2XPPOfec777Oclzl9n8IOCWH+oTscLcmoUVR1OXZridbApySfs3BexnQkoRWjbPTiuJckQ2JrAjINrWRkt5eWt+JVcdnTFh5bArO4nIZXDpEBOyEjHrGBGhlt4Kxttxld6JoXb0lOFdsqGzoARgqaZeakWHLlIALnH+i5M1nS5r60oaed2M1Fq6tAzStATb3TWkdDYaMCCgOV7fGmEckt+XNN0y3ip66NtgLCmWZa4KpZPUwa65IQLK5NwLssaL123HNLathbLGA3zjUZVl1o3znATCwatnuek5XXuZzBQKO6xhDr6t8KTy1bZYwI/t3YOKrDy36/BX3oKBmg9C3w+EoFUI6XI4APTnpiORU3VWth8Fl2RRj8sTnmPzmU/zc/RIif0+ZbGJQtm03lNx8hwxZHIVQpURaApeeHLut7Nl9cC5abJoc/N2H4a5tui7mn8b5t5/XZeOHkqPsmb10FLiDCled0WaUUxNQ1JvBWEv+qvux8O6Hjf50wTWce3UTYv6Z6UgwXqgB3slvP8MfZ46b/MTg2pr1yFu2Gkzj+wDXAqFLRioCLoWzo/YFxXLFC+8m++OXj7owe+4HIoJaYG48Gpx9nQajI3vrEQsFLP4VLx6EpLrcsh29FiMpLATEk4Mke6pe+QCyK4dc/uszwz9i7FA7KbTDsfDsAAmih+iJbglP/oYL73nF2AR7QSFKn2ynDWX30YvSb6bRwURAsjnXgZ7c9ZubIIoKDE08uUHvo9Di0fFI0G8qhbQLJ6j6vP/r0W4IkoZpurhobS3cVcvBON4hRS7h324g4CxhTOqbt3QlSh6yXipx2wPjo3Tk7EGaPU0wdSK1Cxr+Gn6jDlosZrKJgSjTTFbyaYcPiHECCQJMdvABOScvZ0lzPxhjCbv+O3XqC0x82S/k/bTa74SQAlMa03bNjQ3Cd+RNi1ktLsfizc2kZ5uoQN1Fgt51AoknV/lyD+z55ssaujiBoc6naIcxFA35G/RZaT6xoL+Ptuj0WP9rCIxfsHgVb9gBFxU1MIja4BQOXFHUajDmFX8iooIJpRGDHY8jOvNnLBLXqCQjbLSlkqPx8JZ4OBQb3rPVYmaShIqGXjAuFUl2tVM4cHDWo5bcIJU+3SHGJvgG3sL02e/F6hsR8Z81GdMNwuFBWlC7mJeqTLs9VSjeuJPS8u2AWkhHwBwB3084taYAJ2tyTBg92Aja0pPRsH9Punyp9HRPqDbg/MjuraZ4ifi+j7ugUYPCCjji8Ue0eLyJEnlToJWCPUBJyETfzHsogsi9NClVTF1HodaIXeWRyNyZaHiugxKJZMkQleUiOWffQ6GhNDEv5Qj5j4mgdATi5+rhHwAAAP//73PtIwAAAAZJREFUAwDrH55AOXivHgAAAABJRU5ErkJggg=="
  };
  function cur(fill, png, last) {
    var svg = "<svg xmlns='http://www.w3.org/2000/svg' width='32' height='24' viewBox='0 0 32 24'><path d='" + PATH + "' fill='" + fill +
      "' stroke='#05080c' stroke-width='3' stroke-linejoin='round' paint-order='stroke'/></svg>";
    return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '") 16 2, url("data:image/png;base64,' + png + '") 16 2, ' + last;
  }
  var css = D.createElement("style"); css.id = "osap-cursor-css";
  css.textContent =
    ":root{--cur-a:" + cur("#fff", PNG.a, "default") + ";--cur-go:" + cur("#42c5ff", PNG.go, "pointer") + ";--cur-map:" + cur("#fff", PNG.a, "grab") + "}" +
    "@media (forced-colors:active){:root{--cur-a:auto;--cur-go:pointer;--cur-map:grab}}" +
    "html.sysptr{--cur-a:auto;--cur-go:pointer;--cur-map:grab}" +
    "html{cursor:var(--cur-a)}" +
    /* what the browser itself styles; :where() keeps these weaker than any rule of the page */
    ":where(button,select,summary,label,option,input:is([type=button],[type=submit],[type=reset],[type=checkbox],[type=radio],[type=range],[type=file],[type=color])){cursor:var(--cur-a)}" +
    ":where(a[href],a[href] *){cursor:var(--cur-go)}" +
    ":where([contenteditable=''],[contenteditable=true]){cursor:text}" +
    /* scripts that set the hand on the element itself (the map over an item) */
    "[style*=\"cursor: pointer\"],[style*=\"cursor:pointer\"]{cursor:var(--cur-go)!important}";

  var TO = { pointer: "--cur-go", "default": "--cur-a", auto: "--cur-a" }, MAPHAND = /leaflet-grab|maplibregl-canvas-container/, seen = new WeakSet();
  function rules(list) {
    for (var i = 0; i < list.length; i++) {
      var r = list[i], c = r.style && r.style.cursor, v = c && (TO[c] || (c === "grab" && MAPHAND.test(r.selectorText) ? "--cur-map" : ""));
      if (v) r.style.setProperty("cursor", "var(" + v + ")", r.style.getPropertyPriority("cursor"));
      if (r.cssRules && r.cssRules.length) rules(r.cssRules);
    }
  }
  function sweep() {
    for (var i = 0; i < D.styleSheets.length; i++) {
      var s = D.styleSheets[i]; if (seen.has(s) || s.ownerNode === css) continue;
      try { rules(s.cssRules); seen.add(s); } catch (e) { /* not loaded yet, or another site's sheet: its own pointers stay */ }
    }
  }
  var KEY = "osap-pointer", on = true;
  try { on = localStorage.getItem(KEY) !== "off"; } catch (e) {}
  function show() { D.documentElement.classList.toggle("sysptr", !on); }
  window.OSAP_CURSOR = {
    on: function () { return on; },
    set: function (v) { on = !!v; try { if (on) localStorage.removeItem(KEY); else localStorage.setItem(KEY, "off"); } catch (e) {} show(); }
  };
  show();
  D.head.appendChild(css);
  sweep();
  new MutationObserver(sweep).observe(D.head, { childList: true });
  D.addEventListener("load", function (e) { if (e.target && e.target.tagName === "LINK") sweep(); }, true);
})();
