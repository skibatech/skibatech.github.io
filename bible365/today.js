"use strict";
(function () {
  var MONTHS = ["January", "February", "March", "April", "May", "June", "July",
    "August", "September", "October", "November", "December"];
  var WIDTH = 375, HEIGHT = 667, TEXT_LIMIT = 640, TITLE_WIDTH = 357;

  var stage = document.getElementById("stage");
  var card = document.getElementById("card");
  var titleEl = document.getElementById("title");
  var titleRow = titleEl.parentNode;
  var verseBox = document.getElementById("verse").parentNode;
  var bodyEl = document.getElementById("body");

  var cards = [];
  var index = -1;
  var loadedDay = new Date().toDateString();

  /* A date as a number without a year (March 28 is 228), so the same cards serve every year. */
  function order(month, day) {
    if (month === 1 && day === 29) { day = 28; }
    return month * 100 + day;
  }

  /* The card for a date, or the nearest earlier one. Before the first card of the year, the last one. */
  function find(month, day) {
    var want = order(month, day), found = cards.length - 1, i;
    for (i = 0; i < cards.length && cards[i].order <= want; i += 1) { found = i; }
    return found;
  }

  /* Whatever cards.json holds, in calendar order. An entry that could not be drawn is left out. */
  function load(data) {
    return data.filter(function (c) {
      var parts = String(c && c.date).split(" ");
      var month = MONTHS.indexOf(parts[0]), day = Number(parts[1]);
      if (month < 0 || !(day >= 1 && day <= 31) || !c.verse || !Array.isArray(c.body)) { return false; }
      c.month = month;
      c.day = day;
      c.order = month * 100 + day;
      return true;
    }).sort(function (x, y) { return x.order - y.order; });
  }

  function todayIndex() {
    var now = new Date();
    return find(now.getMonth(), now.getDate());
  }

  function hashIndex() {
    var m = /^#(\d\d)-(\d\d)$/.exec(location.hash);
    if (!m) { return undefined; }
    var month = Number(m[1]) - 1, day = Number(m[2]);
    if (month < 0 || month > 11 || day < 1 || day > 31) { return undefined; }
    return find(month, day);
  }

  function two(n) { return (n < 10 ? "0" : "") + n; }

  function writeHash() {
    var c = cards[index];
    var hash = index === todayIndex() ? "" : "#" + two(c.month + 1) + "-" + two(c.day);
    history.replaceState(null, "", location.pathname + location.search + hash);
  }

  /* Apple's Palatino is not the Windows Palatino Linotype the cards were laid out in.
     Step the type down only if a title or a reading would not fit. */
  function fit() {
    var size, last;
    titleRow.style.fontSize = "";
    for (size = 27; size > 18 && titleRow.children[1].offsetWidth + 88 > TITLE_WIDTH; size -= 0.5) {
      titleRow.style.fontSize = (size - 0.5) + "px";
    }
    verseBox.style.fontSize = bodyEl.style.fontSize = "";
    verseBox.style.lineHeight = bodyEl.style.lineHeight = "";
    last = bodyEl.lastElementChild;
    /* The verse starts at 14.8 px and the reading at 13.8 px; both shrink by the same factor. */
    for (size = 1; size > 0.82 && last && last.offsetTop + last.offsetHeight > TEXT_LIMIT; ) {
      size -= 0.014;
      verseBox.style.fontSize = (14.8 * size) + "px";
      verseBox.style.lineHeight = (17.6 * size) + "px";
      bodyEl.style.fontSize = (13.8 * size) + "px";
      bodyEl.style.lineHeight = (16.8 * size) + "px";
    }
  }

  /* Fill the width. If the reading would then run off the screen, shrink until it fits. */
  function scale() {
    var room = stage.clientWidth, height = stage.clientHeight;
    var last = bodyEl.lastElementChild;
    var needed = last ? last.offsetTop + last.offsetHeight + 8 : HEIGHT;
    /* On a wide screen, show the whole card. */
    if (room > 500) { needed = HEIGHT; }
    var factor = Math.min(room / WIDTH, height / needed);
    card.style.transform = "translateX(" + ((room - WIDTH * factor) / 2) + "px) scale(" + factor + ")";
  }

  function draw(i) {
    var c = cards[i];
    index = i;
    document.getElementById("date").textContent = c.date;
    titleEl.textContent = c.title;
    document.getElementById("verse").textContent = c.verse.text;
    document.getElementById("ref").textContent = c.verse.ref;
    bodyEl.textContent = "";
    c.body.forEach(function (text) {
      var p = document.createElement("p");
      p.textContent = text;
      bodyEl.appendChild(p);
    });
    fit();
    scale();
    card.classList.add("ready");
  }

  function show() {
    var i = hashIndex();
    if (i === undefined) { i = todayIndex(); }
    draw(i);
  }

  function step(by) {
    if (index < 0 || !cards.length) { return; }
    /* The file runs in calendar order for a full year, so it wraps around. */
    draw((index + by + cards.length) % cards.length);
    writeHash();
  }

  /* A tab left open overnight goes back to the new day's card. */
  function wake() {
    var day = new Date().toDateString();
    if (document.visibilityState !== "visible" || index < 0 || day === loadedDay) { return; }
    loadedDay = day;
    history.replaceState(null, "", location.pathname + location.search);
    show();
  }

  var start = null;
  document.addEventListener("touchstart", function (e) {
    start = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  }, { passive: true });
  document.addEventListener("touchend", function (e) {
    if (!start || e.touches.length) { return; }
    var dx = e.changedTouches[0].clientX - start.x;
    var dy = e.changedTouches[0].clientY - start.y;
    start = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) { step(dx < 0 ? 1 : -1); }
  }, { passive: true });
  document.addEventListener("touchcancel", function () { start = null; }, { passive: true });
  document.addEventListener("keydown", function (e) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) { return; }
    if (e.key === "ArrowLeft") { step(-1); }
    if (e.key === "ArrowRight") { step(1); }
  });
  window.addEventListener("hashchange", function () { if (index >= 0) { show(); } });
  window.addEventListener("resize", scale);
  window.addEventListener("pageshow", wake);
  document.addEventListener("visibilitychange", wake);

  fetch("cards.json", { cache: "no-cache", credentials: "same-origin" })
    .then(function (r) {
      if (!r.ok) { throw new Error("HTTP " + r.status); }
      return r.json();
    })
    .then(function (data) {
      cards = load(data);
      if (!cards.length) { throw new Error("no cards"); }
      show();
    })
    .catch(function () {
      document.getElementById("title").textContent = "Not loaded";
      document.getElementById("date").textContent = "Please reload";
      scale();
      card.classList.add("ready");
    });
})();
