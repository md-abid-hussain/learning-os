// The page the code runner loads in a sandboxed frame (sandbox="allow-scripts", no same-origin). It is a static file, so the
// app's Content-Security-Policy can forbid inline scripts: the learner's code is not part of the page, it arrives as a message
// from the app and runs in a blob Worker with the network APIs removed first. The CSP in frame.html allows no network either.
(function () {
  var PRELUDE =
    'for (const k of ["fetch","XMLHttpRequest","WebSocket","EventSource","importScripts","indexedDB","caches","WebTransport","navigator"]) { try { Object.defineProperty(self, k, { value: undefined, configurable: false }); } catch (e) {} }\n' +
    'const __fmt = (v) => { if (typeof v === "string") return v; try { return typeof v === "object" && v !== null ? JSON.stringify(v) : String(v); } catch (e) { return String(v); } };\n' +
    'const console = { log: (...a) => postMessage({ k: "log", t: a.map(__fmt).join(" ") }), info: (...a) => postMessage({ k: "log", t: a.map(__fmt).join(" ") }), warn: (...a) => postMessage({ k: "log", t: a.map(__fmt).join(" ") }), error: (...a) => postMessage({ k: "err", t: a.map(__fmt).join(" ") }) };\n';
  var send = function (m) {
    parent.postMessage(m, "*");
  };
  var started = false;
  addEventListener("message", function (e) {
    // Only the app that framed this page, and only once.
    if (e.source !== parent || started || !e.data || e.data.type !== "run" || typeof e.data.source !== "string") return;
    started = true;
    try {
      var body =
        PRELUDE +
        "(async () => {\n" +
        e.data.source +
        "\n})().then(() => postMessage({ k: 'done' }), (e) => { postMessage({ k: 'err', t: String(e && e.stack ? e.message : e) }); postMessage({ k: 'done' }); });";
      var w = new Worker(URL.createObjectURL(new Blob([body], { type: "text/javascript" })));
      w.onmessage = function (m) {
        send(m.data);
      };
      w.onerror = function (m) {
        send({ k: "err", t: m.message || "The code could not run." });
        send({ k: "done" });
        m.preventDefault();
      };
    } catch (err) {
      send({ k: "err", t: String(err) });
      send({ k: "done" });
    }
  });
  send({ k: "ready" });
})();
