// Runtime harness for ../admin.js — proves the load-bearing behaviours that a
// syntax check can't: the capture-phase delete guard actually suppresses Gokapi's
// inline onclick=deleteFile(...), download-limited files are NOT fetched on hover,
// unlimited images ARE previewed, non-images/password files show a note.
//
//   npm install   # jsdom
//   npm test
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const SRC = readFileSync(new URL("../admin.js", import.meta.url), "utf8");

const FILES = [
  { Id: "id1", Name: "cat.png",      ContentType: "image/png",       UrlHotlink: "/h/abc",              UnlimitedDownloads: true,  DownloadsRemaining: 0, IsPasswordProtected: false },
  { Id: "id2", Name: "leak.png",     ContentType: "image/png",       UrlHotlink: "/h/def",              UnlimitedDownloads: false, DownloadsRemaining: 2, IsPasswordProtected: false },
  { Id: "id3", Name: "secret.jpg",   ContentType: "image/jpeg",      UrlHotlink: "",                   UnlimitedDownloads: true,  DownloadsRemaining: 0, IsPasswordProtected: true  },
  { Id: "idP", Name: "report.pdf",   ContentType: "application/pdf", UrlHotlink: "/dh/idP/report.pdf", UnlimitedDownloads: true,  DownloadsRemaining: 0, IsPasswordProtected: false },
];

const rows = FILES.map(f =>
  `<tr id="row-${f.Id}">
     <td id="cell-name-${f.Id}">${f.Name}</td>
     <td>1 KB</td>
     <td><button id="button-delete-${f.Id}" type="button" onclick="deleteFile('${f.Id}')">trash</button></td>
   </tr>`).join("\n");

const dom = new JSDOM(`<!doctype html><table><tbody>${rows}</tbody></table>`,
  { runScripts: "dangerously", pretendToBeVisual: true, url: "https://example.test/admin" });
const { window } = dom;
const { document } = window;

window.__fetches = [];
window.__deleted = [];
window.__confirmReturn = true;
window.fetch = (url) => {
  window.__fetches.push(String(url));
  if (String(url).indexOf("/auth/token") !== -1) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ key: "VK" }) });
  if (String(url).indexOf("/api/files/list") !== -1) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(FILES) });
  return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) });
};
window.deleteFile = (id) => { window.__deleted.push(id); };
window.confirm = () => window.__confirmReturn;

window.eval(SRC);

const tick = (n = 3) => new Promise(res => { let i = 0; const s = () => (++i >= n ? res() : Promise.resolve().then(s)); s(); });
const wait = (ms) => new Promise(res => window.setTimeout(res, ms));
const hoverRow = (id) => document.getElementById("cell-name-" + id)
  .dispatchEvent(new window.MouseEvent("mouseover", { bubbles: true, clientX: 120, clientY: 120 }));
const clickDelete = (id) => document.getElementById("button-delete-" + id)
  .dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));

let pass = 0, fail = 0;
const check = (label, cond) => { console.log((cond ? "  OK   " : "  FAIL ") + label); cond ? pass++ : fail++; };

(async () => {
  await wait(20); await tick();
  const prev = () => document.getElementById("fichrs-preview");

  // limited image: NO fetch, a cost note, no <img>
  const before = window.__fetches.length;
  hoverRow("id2"); await tick(); await wait(5);
  check("limited image shows a cost note", prev() && prev().className === "fichrs-note" && /preview off/.test(prev().textContent));
  check("limited image triggered NO new fetch", window.__fetches.length === before);
  check("limited image rendered no <img>", !prev().querySelector("img"));

  // unlimited image: previewed via hotlink
  hoverRow("id1"); await tick(); await wait(5);
  check("unlimited image rendered an <img>", !!prev().querySelector("img"));
  check("unlimited <img> points at the hotlink", /\/h\/abc$/.test(prev().querySelector("img").src));

  // non-image unlimited master: note, no broken <img>, no fetch
  const beforePdf = window.__fetches.length;
  hoverRow("idP"); await tick(); await wait(5);
  check("non-image master shows 'not an image' note", prev().className === "fichrs-note" && /not an image/.test(prev().textContent));
  check("non-image master rendered no <img>", !prev().querySelector("img"));
  check("non-image master triggered NO fetch", window.__fetches.length === beforePdf);

  // password file: no-preview note
  hoverRow("id3"); await tick(); await wait(5);
  check("password file shows password note", prev().className === "fichrs-note" && /password-protected/.test(prev().textContent));

  // delete guard: Cancel suppresses
  window.__confirmReturn = false; window.__deleted = [];
  clickDelete("id2"); await tick();
  check("delete-guard: Cancel suppresses deleteFile() (file survives)", window.__deleted.length === 0);

  // delete guard: Confirm proceeds
  window.__confirmReturn = true;
  clickDelete("id1"); await tick();
  check("delete-guard: Confirm allows deleteFile() to run", window.__deleted.indexOf("id1") !== -1);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
