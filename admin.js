// fichrs — Gokapi admin overlay (snow-trail). Drop into Gokapi's customDir.
//
// Two safety behaviours for the Gokapi v2.2.x admin file list, both best-effort
// and self-contained. Neither couples to any external CLI or service.
//
// 1. Download-safe image preview on row hover.
//    Hotlinks DO increment the download counter in Gokapi 2.2.x
//    (showHotlink -> ServeFile(..., increaseCounter=true)). So auto-previewing a
//    download-limited file would silently spend one of its downloads. We preview
//    only when UnlimitedDownloads is true; limited files get a text note instead,
//    and never trigger a fetch. Non-images and password-protected files: a note.
//
// 2. Accidental-delete guard.
//    Gokapi's native deleteFile() deletes on a SINGLE unconfirmed click. We
//    intercept the delete button in the CAPTURE phase (which fires before the
//    button's own inline onclick), and require an explicit confirm() naming the
//    file. Cancel suppresses the native handler; the file survives.
(function () {
  "use strict";

  var key = null;
  var map = null;
  var fetchedAt = 0;
  var refreshing = null;

  // ---- API plumbing (PERM_VIEW token -> /api/files/list) -------------------
  // A view-only token is enough to read file metadata (ContentType, download
  // limits) so the preview can decide what is safe to show.

  function getKey() {
    if (key) return Promise.resolve(key);
    return fetch("/auth/token", { headers: { permission: "PERM_VIEW" } })
      .then(function (r) {
        if (!r.ok) throw new Error("token fetch failed");
        return r.json();
      })
      .then(function (j) { key = j.key; return key; });
  }

  function refreshMap(force) {
    if (refreshing) return refreshing;
    if (!force && map && Date.now() - fetchedAt < 30000) return Promise.resolve();
    refreshing = getKey()
      .then(function (k) { return fetch("/api/files/list", { headers: { apikey: k } }); })
      .then(function (r) {
        if (r.status === 401) { key = null; return null; } // token expired; next hover retries
        return r.json();
      })
      .then(function (files) {
        if (files) {
          map = {};
          files.forEach(function (f) { map[f.Id] = f; });
          fetchedAt = Date.now();
        }
      })
      .catch(function () { /* preview is best-effort */ })
      .then(function () { refreshing = null; });
    return refreshing;
  }

  // ---- (1) Hover preview, download-safe -------------------------------------

  function previewBox() {
    var el = document.getElementById("fichrs-preview");
    if (!el) {
      el = document.createElement("div");
      el.id = "fichrs-preview";
      document.body.appendChild(el);
    }
    return el;
  }

  function placeBox(el, ev) {
    var pad = 18;
    var x = ev.clientX + pad;
    var y = ev.clientY + pad;
    var rect = el.getBoundingClientRect();
    if (x + rect.width > window.innerWidth - 8) x = ev.clientX - rect.width - pad;
    if (y + rect.height > window.innerHeight - 8) y = ev.clientY - rect.height - pad;
    el.style.left = x + "px";
    el.style.top = y + "px";
  }

  function showPreview(fileId, ev) {
    var f = map && map[fileId];
    if (!f) return hidePreview();
    var el = previewBox();
    el.className = "";
    // UrlHotlink is non-empty for ANY non-password file (it falls through to a
    // plain download URL when no hotlink id is set), so gate on ContentType too:
    // only actual images get the <img> path. Everything else takes the note branch.
    var isImage = f.ContentType && f.ContentType.indexOf("image/") === 0;
    if (f.UrlHotlink && isImage && f.UnlimitedDownloads) {
      // Unlimited downloads: the hotlink hit is cosmetic (the counter never exhausts).
      el.innerHTML = "";
      var img = document.createElement("img");
      img.src = f.UrlHotlink;
      img.alt = f.Name;
      el.appendChild(img);
    } else if (f.UrlHotlink && isImage && !f.UnlimitedDownloads) {
      // Limited downloads: previewing would spend one. Show a note, never fetch.
      el.className = "fichrs-note";
      var n = f.DownloadsRemaining;
      el.textContent = f.Name + ": preview off (would use 1 of " +
        (n === 1 ? "the last download)" : n + " downloads)");
    } else {
      el.className = "fichrs-note";
      var reason = f.IsPasswordProtected ? "password-protected" : "not an image";
      el.textContent = f.Name + ": no preview (" + reason + ")";
    }
    el.style.display = "block";
    placeBox(el, ev);
  }

  function hidePreview() {
    var el = document.getElementById("fichrs-preview");
    if (el) el.style.display = "none";
  }

  document.addEventListener("mouseover", function (ev) {
    var tr = ev.target && ev.target.closest && ev.target.closest('tr[id^="row-"]');
    if (!tr) return hidePreview();
    var fileId = tr.id.slice(4);
    var stale = !map || !(fileId in map);
    Promise.resolve(refreshMap(stale)).then(function () { showPreview(fileId, ev); });
  });
  document.addEventListener("mousemove", function (ev) {
    var el = document.getElementById("fichrs-preview");
    if (el && el.style.display === "block") placeBox(el, ev);
  });
  document.addEventListener("mouseleave", hidePreview, true);

  // ---- (2) Accidental-delete guard -----------------------------------------
  // Capture phase: fires before the button's own onclick, so cancelling here
  // stops Gokapi's deleteFile() from ever running.
  document.addEventListener("click", function (ev) {
    var btn = ev.target && ev.target.closest && ev.target.closest('[id^="button-delete-"]');
    if (!btn) return;
    var id = btn.id.slice("button-delete-".length);
    var f = map && map[id];
    var name = f && f.Name ? f.Name : id;
    var msg = 'Delete "' + name + '" permanently?\n\n' +
      "Gokapi drops the file's key on delete — this is not recoverable here.";
    if (!window.confirm(msg)) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
    }
  }, true);

  refreshMap(true);
})();
