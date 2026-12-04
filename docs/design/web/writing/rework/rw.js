/* RFC 0058 prototype, direction C: "the margin", second round (after the persona check).
   One page per work; Write and Read are its two states (Ctrl+E); nothing reloads. The rail is the outline (keys, drag,
   a row menu); the left gutter holds the grip of the block being written; the right gutter holds marks (who can see a
   passage, a shared Scene, pending changes). One formatting bar, on selection. Text stays formatted while you type: a
   mark's markup shows only while the cursor touches it (decision 1). Every action keeps focus where it was (B1); every
   change is one step that Ctrl+Z or its message undoes, or refuses in words (D1).
   Extends the shell prototype through its hooks; all data is made up (rw-data.js) and nothing is sent. */

const RS = {
  work: "salt",
  node: "c2",
  mode: "write",
  place: null,
  rail: null,
  insp: false,
  source: false,
  markup: "caret",
  bar: "selection",
  later: true,
  acct: "busy",
  save: "saved",
  focus: false,
  readAs: "you",
  histA: 2,
  histB: 0,
  histView: "changes",
  findQ: "Taren",
  replQ: "",
  copyA: 0,
  copyB: 1,
  copyDiff: false,
  view: {},
  caret: {},
  cur: null,
  lastF: null,
  cardFor: null,
  num: [
    { style: "1", prefix: "Chapter " },
    { style: "1", prefix: "" },
    { style: "a", prefix: "" },
  ],
};
const RN = (id) => RW.nodes[id];
const RWK = () => RW.works.find((w) => w.id === RS.work);
const RD = (id) => RW.readers[id];
const fmtN = (n) => Number(n).toLocaleString("en");
const parentOfN = (id) => {
  for (const k in RW.nodes) {
    const i = RW.nodes[k].children.indexOf(id);
    if (i >= 0) return { p: k, i };
  }
  return null;
};
const insideN = (id, anc) =>
  id === anc || RN(anc).children.some((c) => insideN(id, c));
const structured = () => RN(RWK().root).children.length > 0;
const laterOn = () => RS.later;
const firstLeaf = (id) =>
  RN(id).blocks.length || !RN(id).children.length
    ? id
    : firstLeaf(RN(id).children[0]);
const childWord = () => RWK().child || "chapter";
const cap = (s) => s[0].toUpperCase() + s.slice(1);
let bidN = 1000;
const newBid = () => "b" + ++bidN;
let nidN = 0;
const newNid = () => "n" + Date.now().toString(36) + ++nidN;
function findBlock(bid) {
  for (const k in RW.nodes) {
    const bl = RW.nodes[k].blocks;
    const i = bl.findIndex((b) => b.id === bid);
    if (i >= 0) return { node: k, i, b: bl[i] };
  }
  return null;
}
const viewIdx = (b) => (RS.view[b.id] !== undefined ? RS.view[b.id] : b.chosen);
const srcOf = (b) => (b.t === "alt" ? b.alts[viewIdx(b)].src : b.src);
const readSrc = (b) => (b.t === "alt" ? b.alts[b.chosen].src : b.src);
const setSrc = (b, s) => {
  if (b.t === "alt") b.alts[viewIdx(b)].src = s;
  else b.src = s;
};
const say = (t) => {
  const l = $("#rw-live");
  if (l) {
    l.textContent = "";
    setTimeout(() => {
      l.textContent = t;
    }, 30);
  }
};
const inField = (el = document.activeElement) =>
  !!(el && el.closest && el.closest(".rw-text[data-bid]"));
const coarse = () => matchMedia("(pointer: coarse)").matches;

/* who can read what (S3, S10): a passage for a group is read by its members; reading as a group shows what all of them can read */
function canSee(aud, r) {
  if (!aud || !aud.length || r === "you") return true;
  const one = (p) =>
    aud.some((a) => a === p || (RD(a).members || []).includes(p));
  const R = RD(r);
  if (R && R.members && R.members.length)
    return aud.includes(r) || R.members.every(one);
  return one(r);
}
const audName = (aud) => (aud || []).map((a) => RD(a).name).join(", ");
const shareWords = (w) =>
  w.share.length ? w.share.map((a) => RD(a).name).join(", ") : "Only you";

/* numbering, per level (F17): style, prefix; 'none' hides a level */
const roman = (n) =>
  [
    [10, "x"],
    [9, "ix"],
    [5, "v"],
    [4, "iv"],
    [1, "i"],
  ].reduce((s, [v, r]) => {
    while (n >= v) {
      s += r;
      n -= v;
    }
    return s;
  }, "");
const numFmt = (n, st) =>
  st === "I"
    ? roman(n).toUpperCase()
    : st === "i"
      ? roman(n)
      : st === "A"
        ? String.fromCharCode(64 + n)
        : st === "a"
          ? String.fromCharCode(96 + n)
          : st === "none"
            ? ""
            : String(n);
function numbers(root) {
  const out = {};
  if (RWK().look === "front") return out;
  const walk = (id, trail) =>
    RN(id).children.forEach((c, i) => {
      const lv = trail.length;
      const st = (RS.num[lv] || RS.num[RS.num.length - 1]).style;
      const l = [...trail, numFmt(i + 1, st)];
      out[c] = l.filter(Boolean).join(".");
      walk(c, l);
    });
  walk(root, []);
  return out;
}
const numLabel = (id, nums) => {
  if (!nums[id]) return "";
  const depth = (() => {
    let d = 0,
      p = parentOfN(id);
    while (p && p.p !== RWK().root) {
      d++;
      p = parentOfN(p.p);
    }
    return d;
  })();
  return (RS.num[depth] || {}).prefix + nums[id];
};

/* ---------------------------------------------------------------- LorenzoScript, a little of it, with positions
   The parser returns marks with the source span of their markup, so the editor can show the text formatted and the
   markup only around the cursor, while the text itself stays the source, byte for byte. */
function lsParse(s, from = 0, to = s.length) {
  const out = [];
  let i = from,
    t = from;
  while (i < to) {
    let m = null;
    if (s.startsWith("[[", i)) {
      const end = s.indexOf("]]", i + 2);
      if (end > i + 2 && end + 2 <= to && !s.slice(i + 2, end).includes("\n")) {
        const inner = s.slice(i + 2, end);
        const bar = inner.indexOf("|");
        const o1 = bar >= 0 ? i + 3 + bar : i + 2;
        m = {
          k: "link",
          from: i,
          to: end + 2,
          open: [i, o1],
          close: [end, end + 2],
          name: bar >= 0 ? inner.slice(0, bar) : inner,
          kids: [{ k: "text", from: o1, to: end }],
        };
      }
    } else if (s.startsWith("^[", i)) {
      let d = 0,
        j = i + 1;
      for (; j < to; j++) {
        if (s[j] === "[") d++;
        else if (s[j] === "]") {
          d--;
          if (d === 0) break;
        }
      }
      if (j < to)
        m = {
          k: "fn",
          from: i,
          to: j + 1,
          open: [i, i + 2],
          close: [j, j + 1],
          kids: lsParse(s, i + 2, j),
        };
    } else if (s.startsWith("**", i)) {
      let end = s.indexOf("**", i + 2);
      if (end >= 0 && s[end + 2] === "*") end++;
      if (end > i + 2 && end + 2 <= to)
        m = {
          k: "strong",
          from: i,
          to: end + 2,
          open: [i, i + 2],
          close: [end, end + 2],
          kids: lsParse(s, i + 2, end),
        };
    } else if (s[i] === "*") {
      let j = i + 1;
      while (j < to) {
        if (s.startsWith("**", j)) {
          const e2 = s.indexOf("**", j + 2);
          if (e2 < 0 || e2 >= to) break;
          j = e2 + 2;
          continue;
        }
        if (s[j] === "*") break;
        j++;
      }
      if (j < to && s[j] === "*" && j > i + 1)
        m = {
          k: "em",
          from: i,
          to: j + 1,
          open: [i, i + 1],
          close: [j, j + 1],
          kids: lsParse(s, i + 1, j),
        };
    }
    if (m) {
      if (m.from > t) out.push({ k: "text", from: t, to: m.from });
      out.push(m);
      i = t = m.to;
    } else i++;
  }
  if (to > t) out.push({ k: "text", from: t, to });
  return out;
}
const countFn = (s) => {
  let n = 0;
  const w = (ns) =>
    ns.forEach((x) => {
      if (x.k === "fn") n++;
      if (x.kids) w(x.kids);
    });
  w(lsParse(s));
  return n;
};
/* Read: formatted, links are buttons, a footnote is a number that shows its note in place (C4) */
function readLS(s, ctx) {
  const walk = (nodes) =>
    nodes
      .map((n) => {
        if (n.k === "text") return esc(s.slice(n.from, n.to));
        if (n.k === "strong") return `<strong>${walk(n.kids)}</strong>`;
        if (n.k === "em") return `<em>${walk(n.kids)}</em>`;
        if (n.k === "link")
          return `<button type="button" class="rw-link" data-entry="${esc(n.name)}">${walk(n.kids)}</button>`;
        const k = ctx.fn.length + 1;
        const body = walk(n.kids);
        ctx.fn.push(body);
        const id = `fn-${ctx.key}-${k}`;
        return `<button type="button" class="rw-fn" aria-expanded="false" aria-controls="${id}" aria-label="Note ${k}">${k}</button><span class="rw-fnote" id="${id}" data-n="${k}">${body}</span>`;
      })
      .join("");
  return walk(lsParse(s));
}
/* Write: every source character is in the field; markup is hidden unless the cursor touches its mark (decision 1) */
function liveHTML(s, sel, all, fnBase = 0) {
  const c = sel && sel[0] === sel[1] ? sel[0] : null;
  let k = fnBase;
  const walk = (nodes) =>
    nodes
      .map((n) => {
        if (n.k === "text") return esc(s.slice(n.from, n.to));
        // A link clicked with the pointer stays formatted while its card is open; a key opens its markup.
        const open =
          all ||
          (c !== null &&
            c >= n.from &&
            c <= n.to &&
            !(n.k === "link" && RS.quietLink === n.from)) ||
          // A selection inside a footnote's text opens the note, or the selected words could not show (N11).
          (n.k === "fn" &&
            sel &&
            sel[0] !== sel[1] &&
            sel[0] < n.close[0] &&
            sel[1] > n.open[1]);
        const mk = (r) => `<span class="mk">${esc(s.slice(r[0], r[1]))}</span>`;
        const a = `data-m${open ? " data-open" : ""}`;
        const kids = walk(n.kids);
        if (n.k === "strong")
          return `<strong ${a}>${mk(n.open)}${kids}${mk(n.close)}</strong>`;
        if (n.k === "em")
          return `<em ${a}>${mk(n.open)}${kids}${mk(n.close)}</em>`;
        if (n.k === "link")
          return `<span class="rw-link" data-entry="${esc(n.name)}" ${a}>${mk(n.open)}${kids}${mk(n.close)}</span>`;
        return `<span class="fnx" data-n="${++k}" ${a}>${mk(n.open)}<span class="fnb">${kids}</span>${mk(n.close)}</span>`;
      })
      .join("");
  return walk(lsParse(s));
}
/* the visible text, with a map back to the source; footnotes included and flagged (Find, E5) */
function plainMap(s) {
  let text = "";
  const map = [],
    fn = [];
  const walk = (nodes, inFn) =>
    nodes.forEach((n) => {
      if (n.k === "text") {
        for (let i = n.from; i < n.to; i++) {
          text += s[i];
          map.push(i);
          fn.push(inFn);
        }
      } else {
        if (n.k === "fn") {
          text += " ";
          map.push(n.from);
          fn.push(true);
        }
        walk(n.kids, inFn || n.k === "fn");
      }
    });
  walk(lsParse(s), false);
  map.push(s.length);
  return { text, map, fn };
}
const plain = (s) => plainMap(s).text;
const rwWords = (s) => (plain(String(s || "")).match(/\S+/g) || []).length;
// A page counts its own words; a book or issue page, which has none of its own, counts everything in it (P3).
const pageWords = () =>
  RN(RS.node).blocks.length ? ownWords(RS.node) : allWords(RS.node);
const ownWords = (id) =>
  RN(id).blocks.reduce(
    (n, b) => n + (b.t === "pic" ? 0 : rwWords(readSrc(b))),
    0,
  );
const allWords = (id) =>
  ownWords(id) + RN(id).children.reduce((n, c) => n + allWords(c), 0);
const linkAt = (s, c) => {
  let hit = null;
  const w = (ns) =>
    ns.forEach((n) => {
      if (n.k === "link" && c >= n.from && c <= n.to) hit = n;
      if (n.kids) w(n.kids);
    });
  w(lsParse(s));
  return hit;
};

/* ---------------------------------------------------------------- the caret, in source characters */
function selIn(el) {
  const s = getSelection();
  if (
    !el ||
    !s.rangeCount ||
    !el.contains(s.anchorNode) ||
    !el.contains(s.focusNode)
  )
    return null;
  const off = (node, o) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    r.setEnd(node, o);
    return r.toString().length;
  };
  const a = off(s.anchorNode, s.anchorOffset),
    f = off(s.focusNode, s.focusOffset);
  return [Math.min(a, f), Math.max(a, f)];
}
const hiddenText = (n) =>
  !!n.parentElement.closest(
    "[data-m]:not([data-open]) > .mk, .fnx:not([data-open]) > .fnb",
  );
function placeSel(el, a, z = a) {
  const pos = (o) => {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n,
      at = 0,
      fallback = null;
    while ((n = w.nextNode())) {
      const end = at + n.data.length;
      if (o <= end) {
        if (!hiddenText(n)) return [n, o - at];
        if (!fallback) fallback = [n, o - at];
      }
      at = end;
    }
    return fallback || [el, el.childNodes.length];
  };
  const [n1, o1] = pos(a),
    [n2, o2] = pos(z);
  const r = document.createRange();
  try {
    r.setStart(n1, o1);
    r.setEnd(n2, o2);
  } catch (e) {
    r.selectNodeContents(el);
    r.collapse(false);
  }
  const s = getSelection();
  s.removeAllRanges();
  s.addRange(r);
}
function fnBase(bid) {
  const f = findBlock(bid);
  if (!f) return 0;
  return RN(f.node)
    .blocks.slice(0, f.i)
    .reduce((n, b) => n + (b.t === "pic" ? 0 : countFn(srcOf(b))), 0);
}
function paintField(el, sel) {
  const f = findBlock(el.dataset.bid);
  if (!f) return;
  const focused = document.activeElement === el;
  el.innerHTML = liveHTML(
    srcOf(f.b),
    focused ? sel : null,
    RS.source || (focused && RS.markup === "paragraph"),
    fnBase(f.b.id),
  );
  if (focused && sel) placeSel(el, sel[0], sel[1]);
}

/* ---------------------------------------------------------------- one history for the page: text and structure (D1)
   Each entry undoes its own change. If a later change depends on it, it refuses in words, as the server does (412). */
const H = { past: [], future: [], brk: false };
function pushText(f, before, after, sel) {
  const last = H.past[H.past.length - 1];
  const now = Date.now();
  const alt = f.b.t === "alt" ? viewIdx(f.b) : null;
  if (
    last &&
    last.kind === "text" &&
    last.bid === f.b.id &&
    last.alt === alt &&
    now - last.t < 900 &&
    !H.brk
  ) {
    last.after = after;
    last.t = now;
    last.selAfter = null;
  } else
    H.past.push({
      kind: "text",
      title: RS.editTitle || "Typing",
      bid: f.b.id,
      alt,
      node: f.node,
      before,
      after,
      sel,
      t: now,
    });
  H.future = [];
  H.brk = false;
  RS.editTitle = null;
  return H.past[H.past.length - 1];
}
function textEdit(el, a, z, ins, after) {
  const f = findBlock(el.dataset.bid);
  if (!f) return null;
  const s = srcOf(f.b);
  const next = s.slice(0, a) + ins + s.slice(z);
  if (next === s) return null;
  const e = pushText(f, s, next, [a, z]);
  setSrc(f.b, next);
  const c = after || [a + ins.length, a + ins.length];
  e.selAfter = c;
  paintField(el, c);
  RS.caret[f.b.id] = c;
  rwDirty();
  countsSoon();
  return e;
}
function refuseUndo() {
  oneToast({
    kind: "error",
    title: "Can’t undo this",
    text: "It was changed since. The version from before is in History.",
    action: { label: "Open History", fn: () => openPlace("history") },
  });
}
function undoEntry(e, quiet) {
  if (e.kind === "text") {
    const f = findBlock(e.bid);
    if (!f || (e.alt !== null && f.b.t !== "alt")) {
      refuseUndo();
      return false;
    }
    if (e.alt !== null) RS.view[e.bid] = e.alt;
    if (srcOf(f.b) !== e.after) {
      refuseUndo();
      return false;
    }
    setSrc(f.b, e.before);
    dropEntry(e);
    H.future.push(e);
    if (RS.node !== f.node) {
      RS.node = f.node;
      rwRail();
    }
    RS.place = null;
    if (RS.mode !== "write") RS.mode = "write";
    rwMain();
    restoreFocus({ k: "b", id: e.bid, sel: e.sel });
    countsSoon();
    rwDirty();
    if (!quiet) say("Undone: typing");
    return true;
  }
  if (!e.ok()) {
    refuseUndo();
    return false;
  }
  e.undo();
  dropEntry(e);
  H.future.push(e);
  if (!RW.nodes[RS.node]) RS.node = firstLeaf(RWK().root);
  flip(() => {
    rwRail();
    rwMain();
  });
  say("Undone: " + e.title);
  rwDirty();
  if (!quiet) oneToast({ title: "Undone", text: e.title });
  restoreFocus(e.focus ? e.focus() : RS.lastF);
  return true;
}
const dropEntry = (e) => {
  const i = H.past.indexOf(e);
  if (i >= 0) H.past.splice(i, 1);
};
function undoLast() {
  const e = H.past[H.past.length - 1];
  if (!e) {
    oneToast({ title: "Nothing to undo" });
    return;
  }
  undoEntry(e);
}
function redoLast() {
  const e = H.future.pop();
  if (!e) {
    oneToast({ title: "Nothing to redo" });
    return;
  }
  if (e.kind === "text") {
    const f = findBlock(e.bid);
    if (!f) return;
    if (e.alt !== null) RS.view[e.bid] = e.alt;
    setSrc(f.b, e.after);
    H.past.push(e);
    rwMain();
    restoreFocus({ k: "b", id: e.bid, sel: e.selAfter || e.sel });
    return;
  }
  e.run();
  H.past.push(e);
  flip(() => {
    rwRail();
    rwMain();
  });
  oneToast({ title: "Redone", text: e.title });
  restoreFocus(RS.lastF);
}
/* a change to the structure: done now (or pending while the server decides), one step to undo */
function op(title, o) {
  const doIt = () => {
    clearPending();
    if (o.run() === false) return;
    const e = {
      kind: "op",
      title,
      run: o.run,
      undo: o.undo,
      ok: o.ok || (() => true),
      focus: o.undoFocus,
    };
    H.past.push(e);
    H.future = [];
    H.brk = true;
    flip(() => {
      rwRail();
      rwMain();
    });
    rwDirty();
    countsSoon();
    if (!o.silent) {
      oneToast({
        kind: "undo",
        icon: "select-item",
        title,
        text: o.text,
        action: { label: "Undo", fn: () => undoEntry(e) },
      });
      say(title);
    }
    restoreFocus(o.focus ? o.focus() : RS.lastF, false, o.silent);
  };
  if (!o.pending) {
    doIt();
    return;
  }
  setPending(o.pending[0], o.pending[1]);
  say(o.pending[1]);
  setTimeout(doIt, 650);
}
function setPending(bid, label) {
  const b = $(`.rw-block[data-bid="${bid}"] .rw-rg`);
  if (b)
    b.insertAdjacentHTML(
      "afterbegin",
      `<span class="rw-pend">${ic("pending")}${esc(label)}</span>`,
    );
}
function clearPending() {
  $$(".rw-pend").forEach((x) => x.remove());
}
function oneToast(o) {
  $$("#toasts .toast").forEach((t) => dismiss(t, true));
  return toast(o);
}

/* ---------------------------------------------------------------- focus never lost (B1) */
function focusDesc(el = document.activeElement) {
  if (!el || !$("#rw") || !$("#rw").contains(el)) return null;
  const f = el.closest(".rw-text[data-bid]");
  if (f)
    return {
      k: "b",
      id: f.dataset.bid,
      sel: selIn(f) || RS.caret[f.dataset.bid],
    };
  const r = el.closest(".rw-row[data-id]");
  if (r) return { k: "row", id: r.dataset.id };
  const p = el.closest("[data-bid]");
  if (p) return { k: "b", id: p.dataset.bid, sel: RS.caret[p.dataset.bid] };
  const fk = el.closest("[data-fk]");
  if (fk) return { k: "fk", key: fk.dataset.fk };
  if (el.matches("[data-rw-title]")) return { k: "title" };
  return null;
}
/* an explicit restore wins over the safety net's; only the last one asked for runs */
let rfTimer = null,
  rfStrong = false;
function restoreFocus(d, weak, now) {
  if (weak && rfStrong) return;
  clearTimeout(rfTimer);
  rfStrong = !weak;
  const run = () => {
    rfStrong = false;
    if (OV.el || cur().name !== "w") return;
    if (d) RS.lastF = d;
    const a = document.activeElement;
    if (
      a &&
      a !== document.body &&
      a !== $("#main") &&
      a.isConnected &&
      $("#rw") &&
      $("#rw").contains(a) &&
      !d
    )
      return;
    let el = null;
    if (d && d.k === "b") {
      el = $(`.rw-text[data-bid="${d.id}"]`);
      if (el) {
        el.focus({ preventScroll: true });
        const s = d.sel ||
          RS.caret[d.id] || [
            srcOf(findBlock(d.id).b).length,
            srcOf(findBlock(d.id).b).length,
          ];
        paintField(el, s);
        inView(el);
        return;
      }
      el = $(`.rw-read [data-bid="${d.id}"], .rw-read [data-alt="${d.id}"]`);
    } else if (d && d.k === "row") el = $(`.rw-row[data-id="${d.id}"]`);
    else if (d && d.k === "fk") el = $(`[data-fk="${d.key}"]`);
    else if (d && d.k === "title") el = $("[data-rw-title]");
    if (!el || el.offsetParent === null)
      el = RS.place
        ? $(".rw-place h1")
        : RS.mode === "read"
          ? $(".rw-read article")
          : $(".rw-text[data-bid]") || $("[data-rw-title]");
    if (el) {
      el.focus({ preventScroll: true });
      inView(el);
    }
  };
  if (now) run();
  else rfTimer = setTimeout(run, 0);
}
function inView(el) {
  const sc = $("#rw-scroll");
  if (!sc || !el || !sc.contains(el)) return;
  const r = el.getBoundingClientRect(),
    b = sc.getBoundingClientRect();
  if (r.top < b.top + 64 || r.top > b.bottom - 60)
    sc.scrollTop += r.top - b.top - 96;
}
function jumpTo(el) {
  const sc = $("#rw-scroll");
  if (!sc || !el) return;
  sc.scrollTop +=
    el.getBoundingClientRect().top - sc.getBoundingClientRect().top - 72;
}
document.addEventListener("focusin", (e) => {
  if (cur().name !== "w") return;
  const d = focusDesc(e.target);
  if (d) RS.lastF = d;
});
document.addEventListener("focusout", () =>
  setTimeout(() => {
    if (cur().name !== "w" || OV.el) return;
    const a = document.activeElement;
    if ((!a || a === document.body || a === $("#main")) && !RS.ptr)
      restoreFocus(RS.lastF, true);
  }, 0),
);

/* ---------------------------------------------------------------- the save state (D2, D18) */
let rwSaveTimer = null;
function rwDirty() {
  RS.typing = true;
  updateStatus();
  clearTimeout(rwSaveTimer);
  rwSaveTimer = setTimeout(() => {
    RS.typing = false;
    updateStatus();
  }, 900);
}
window.STATUS_SYNC = () => {
  if (cur().name !== "w") return null;
  if (RS.save === "conflict")
    return ["conflict", "Not saved: changed on another device", "conflict"];
  if (RS.save === "local")
    return ["offline", "Kept on this device", "local-only"];
  if (RS.typing) return ["saving", "Saving…", "refresh"];
  return null;
};
function rwStrip() {
  const s = $("#strip");
  if (!s || cur().name !== "w") return;
  if (RS.save === "conflict") {
    s.innerHTML = `<div><div class="strip-in" data-kind="conflict" role="status">${ic("conflict")}<span class="msg"><b>“${esc(RN("c2").title)}” was changed on another device while you wrote here.</b> Your text stays on this page; nothing is saved until you choose.</span><span class="grow"></span><button type="button" class="btn" data-rw-strip="compare">Compare and choose</button></div></div>`;
    s.setAttribute("data-open", "");
  } else if (RS.save === "local") {
    s.innerHTML = `<div><div class="strip-in" data-kind="offline" role="status">${ic("local-only")}<span class="msg"><b>Not connected.</b> What you write is kept on this device and sent when you are back online.</span></div></div>`;
    s.setAttribute("data-open", "");
  } else if (!S.conflict && !S.offline) s.removeAttribute("data-open");
  s.onclick = (e) => {
    if (e.target.closest("[data-rw-strip]")) {
      RS.work = "salt";
      RS.node = "c2";
      openPlace("conflict");
    }
  };
}

/* ---------------------------------------------------------------- the shelf (Home) */
const MASCOT = "../../../../../apps/brand/mascots/ui_empty-manuscript.png";
function pShelfRW() {
  clearErrors();
  if (RS.acct === "new") {
    return `<div class="rw-shelf"><div class="rw-new"><img src="${MASCOT}" alt="" width="200" height="150" class="rw-mascot">
      <h1 style="margin-bottom:0">Begin with a sentence</h1><p>A book opens at its first chapter, ready to type. You can add chapters, scenes and pictures as you go.</p>
      ${startButtons()}</div></div>`;
  }
  const row = (x) =>
    `<li><a href="#/w/${x.id}">${ic(x.kind === "Book" ? "kind-book" : "kind-chapter")}<span class="t"><span class="t-sub" style="font-weight:500">${esc(x.title)}</span>${x.root && RN(x.root).kind === "edition" && RN(x.root).number ? ` <span class="m">· Issue ${RN(x.root).number}</span>` : ""}${x.owner ? `<br><span class="m">${esc(x.owner)}’s</span>` : ""}</span><span class="rw-wmeta">${x.share.length ? `<span class="rw-mark rw-mark--quiet">${ic("visibility")}${esc(shareWords(x))}</span>` : ""}<span class="m num">${fmtN(allWords(x.root))} words</span><span class="m">${esc(x.edited)}</span></span></a></li>`;
  const mine = RW.works.filter((w) => w.mine),
    theirs = RW.works.filter((w) => !w.mine);
  return `<div class="rw-shelf"><div style="display:flex;align-items:center;gap:var(--s-3);flex-wrap:wrap"><h1 style="margin:0;flex:1">Your writing</h1>${startButtons()}</div>
    <button type="button" class="rw-continue" data-rw="open-work" data-id="salt" data-node="c2">${ic("manuscript")}<span class="grow"><span class="m">Continue where you stopped</span><br><span class="t">The Salt Road</span> <span class="m">· Chapter 2, “Taren”</span></span>${ic("next")}</button>
    <div style="display:flex;gap:var(--s-2);align-items:center;flex-wrap:wrap"><div class="seg" role="group" aria-label="Show">${["All", "Books", "Chapters", "Scenes"].map((t, i) => `<button type="button" aria-pressed="${i === 0}">${t}</button>`).join("")}</div><span class="grow" style="flex:1"></span><input class="input" type="search" placeholder="Search your writing" aria-label="Search your writing" style="max-width:240px"></div>
    <ul class="rw-works" aria-label="Your works">${mine.map(row).join("")}</ul>
    <h2 class="t-heading" style="margin:var(--s-5) 0 var(--s-2)">Shared with you</h2><p class="t-meta muted" style="margin:0 0 var(--s-2)">Works other people write with you, or ask you to read.</p><ul class="rw-works" aria-label="Shared with you">${theirs.map(row).join("")}</ul></div>`;
}
const startButtons = () =>
  `<span class="rw-start"><button type="button" class="btn btn--primary" data-rw="new-book">${ic("add")}Write a book</button><button type="button" class="btn btn--primary" data-rw="start-menu" aria-label="Start something else" aria-haspopup="menu" data-keep-open>${ic("expand")}</button></span>`;
function shelfClick(e) {
  const a = e.target.closest("[data-rw]");
  if (!a) return;
  const k = a.dataset.rw;
  if (k === "open-work") openWork(a.dataset.id, a.dataset.node, true);
  else if (k === "new-book") newBook();
  else if (k === "start-menu")
    openMenu(
      a,
      [
        {
          label: "A single scene",
          icon: "kind-scene",
          fn: () =>
            toast({
              title: "A scene opens, ready to type",
              text: "A piece you can use in more than one place.",
            }),
        },
        {
          label: "A chapter on its own",
          icon: "kind-chapter",
          fn: () =>
            toast({
              title: "A chapter opens",
              text: "Place it in a book later.",
            }),
        },
        {
          label: "An in-world document",
          icon: "kind-book-alt",
          fn: () =>
            toast({
              title: "A Carrier opens",
              text: "A codex, a scroll or a newspaper the characters can hold.",
            }),
        },
        {
          label: "A character’s account",
          icon: "kind-being",
          fn: () => toast({ title: "A character biography opens" }),
        },
        { sep: true },
        {
          label: "Import Markdown or Word files…",
          icon: "upload",
          fn: () => toast({ title: "Choose files to import" }),
        },
        {
          label: "Import a folder…",
          icon: "upload",
          fn: () => toast({ title: "Choose a folder to import" }),
        },
      ],
      { label: "Start something else" },
    );
}
function newBook() {
  const id = "nb" + Date.now().toString(36);
  const bid = newBid();
  RW.nodes[id + "-ed"] = {
    title: "Untitled book",
    kind: "edition",
    children: [id + "-1"],
    blocks: [],
  };
  RW.nodes[id + "-1"] = {
    title: "Chapter 1",
    kind: "chapter",
    children: [],
    blocks: [{ id: bid, t: "p", src: "" }],
  };
  RW.works.unshift({
    id,
    title: "Untitled book",
    kind: "Book",
    root: id + "-ed",
    look: "plain",
    share: [],
    mine: true,
    edited: "Just now",
    fresh: true,
  });
  RS.acct = "busy";
  openWork(id, id + "-1", true);
}
function openWork(id, node, focusText) {
  clearErrors();
  RS.work = id;
  RS.node = node || firstLeaf(RWK().root);
  RS.mode = "write";
  RS.place = null;
  RS.cur = null;
  RS.rail = null;
  RS.focus = false;
  const b = RN(RS.node).blocks[0];
  RS.lastF =
    focusText && b
      ? {
          k: "b",
          id: b.id,
          sel: RS.caret[b.id] || [srcOf(b).length, srcOf(b).length],
        }
      : null;
  go("w/" + id);
}

/* ---------------------------------------------------------------- the work */
function pWorkRW() {
  const parts = S.route.split("/");
  if (
    parts[1] &&
    RW.works.some((w) => w.id === parts[1]) &&
    parts[1] !== RS.work
  ) {
    RS.work = parts[1];
    RS.node = firstLeaf(RWK().root);
  }
  if (RS.rail === null)
    RS.rail = structured() && W() >= 1100 ? "open" : "closed";
  return `<div class="rw" id="rw" data-rail="${RS.rail}"><nav class="rw-rail" id="rw-rail" aria-label="Outline"></nav><div class="rw-scrim" id="rw-scrim" hidden></div><div class="rw-scroll" id="rw-scroll"></div><aside class="rw-insp" id="rw-insp" aria-label="Details" hidden></aside><div class="rw-phonebar" id="rw-phonebar" hidden></div></div><div aria-live="polite" class="visually-hidden" id="rw-live"></div>`;
}
let rwStatusObs = null;
function afterWorkRW() {
  if (!rwStatusObs) {
    rwStatusObs = new MutationObserver(decorateStatus);
    rwStatusObs.observe($("#status"), { childList: true });
  }
  rwRail();
  rwMain();
  rwInsp();
  const sc = $("#rw-scroll");
  sc.onscroll = () => {
    sc.toggleAttribute("data-scrolled", sc.scrollTop > 4);
    $$(".rw-card").forEach((x) => x.remove());
  };
  restoreFocus(RS.lastF);
}
function rwMain() {
  const sc = $("#rw-scroll");
  if (!sc) return;
  $$(".rw-float, .rw-card").forEach((x) => x.remove());
  sc.innerHTML = RS.place
    ? placeHTML()
    : RS.mode === "read"
      ? readHTML()
      : writeHTML();
  if (RS.mode === "write" && !RS.place) bindWrite();
  else bindReadOrPlace();
  $("#app").toggleAttribute("data-rw-focus", RS.focus);
  focusBar();
  sheets();
  S.meta = metaRW(); // never stale after an undo or a change in place (P2, P6)
  updateStatus();
  rwStrip();
  phoneBar();
}
function headHTML() {
  const w = RWK();
  const back = RS.place
    ? `<button type="button" class="icon-btn" data-rw="back-page" data-fk="back" aria-label="Back to “${esc(RN(RS.node).title)}”" title="Back to “${esc(RN(RS.node).title)}”">${ic("back")}</button>`
    : `<a class="icon-btn" href="#/shelf" aria-label="Your writing" title="Your writing">${ic("back")}</a>`;
  const outline = structured()
    ? `<button type="button" class="icon-btn" data-rw="rail" data-fk="outline" aria-controls="rw-rail" aria-expanded="${RS.rail === "open"}" aria-label="Outline" title="Outline (${modKey} \\)">${ic("layout-inspect")}</button>`
    : "";
  const crumb =
    RS.rail === "open" && !isSmall() && !w.fresh
      ? ""
      : `<button type="button" class="rw-crumb" data-rw="rename-book" data-fk="crumb" title="Rename the book">${esc(w.title)}${w.fresh ? `<span class="rw-hint-inline">${ic("edit")}Name it</span>` : ""}</button>`;
  const share = `<button type="button" class="rw-share" data-rw="share" data-fk="share" aria-haspopup="dialog">${ic(w.share.length ? "visibility" : "private")}<span class="who">${esc(shareWords(w))}</span><span class="lbl">Share</span></button>`;
  const readAs =
    RS.mode === "read" && !RS.place && laterOn()
      ? `<button type="button" class="rw-readas" data-rw="readas" data-fk="readas" aria-haspopup="menu" data-keep-open>${ic("eye")}<span class="lbl">Reading as</span> <b>${esc(RS.readAs === "you" ? "you" : RD(RS.readAs).name)}</b>${ic("expand")}</button>`
      : "";
  return `<div class="rw-head"><div class="rw-head-in">${back}${outline}${crumb}<span class="grow"></span>${readAs}${readAs && isSmall() ? "" : share}
    <div class="seg rw-mode" role="group" aria-label="Write or read"><button type="button" data-rw="mode" data-v="write" data-fk="m-write" aria-pressed="${RS.mode === "write" && !RS.place}" title="${modKey} E">Write</button><button type="button" data-rw="mode" data-v="read" data-fk="m-read" aria-pressed="${RS.mode === "read" && !RS.place}" title="${modKey} E">Read</button></div>
    <button type="button" class="icon-btn" data-rw="more" data-fk="more" aria-label="More for this work" aria-haspopup="menu" data-keep-open>${ic("more")}</button></div></div>`;
}
function writeHTML() {
  const n = RN(RS.node);
  const w = RWK();
  const nums = numbers(w.root);
  const isRoot = RS.node === w.root;
  const sub = [];
  if (nums[RS.node]) sub.push(esc(numLabel(RS.node, nums)));
  sub.push(`<span class="num">${fmtN(pageWords())} words</span>`);
  if (w.id === "crier" && n.kind === "scene" && laterOn()) {
    if (n.byline !== undefined || n.slot)
      sub.push(
        `<button type="button" class="rw-chip" data-rw="byline" data-fk="byline" aria-haspopup="menu" data-keep-open>${ic("kind-being")}${n.byline ? `by ${esc(n.byline)}` : "Add a byline"}</button>`,
      );
    if (n.slot)
      sub.push(
        `<button type="button" class="rw-chip" data-rw="slot" data-fk="slot" aria-haspopup="menu" data-keep-open>${ic("layout-write")}On the page: ${esc(n.slot)}</button>`,
      );
    if (n.style && n.style !== "Masthead")
      sub.push(
        `<button type="button" class="rw-chip" data-rw="pstyle" data-fk="pstyle" aria-haspopup="menu" data-keep-open>${ic("appearance")}Style: ${esc(n.style)}</button>`,
      );
  }
  if (n.aud && laterOn())
    sub.push(
      `<button type="button" class="rw-mark" data-rw="naud" data-fk="naud">${ic("private")}${esc(audName(n.aud))}</button>`,
    );
  const blocks = n.blocks.map((b, i) => blockHTML(b, i, n)).join("");
  const kids = n.children
    .map(
      (c) =>
        `<button type="button" class="rw-childrow" data-rw="node" data-id="${c}">${ic("kind-chapter")}<span class="num">${esc(numLabel(c, nums))}</span><span class="grow">${esc(RN(c).title)}</span>${RN(c).aud ? `<span class="t-meta">${ic("private")}${esc(audName(RN(c).aud))}</span>` : ""}<span class="t-meta num">${fmtN(allWords(c))} words</span></button>`,
    )
    .join("");
  const shared = n.shared
    ? `<div class="rw-shared">${ic("kind-telling")}<span>Shared: edits here change every issue that uses this Scene. ${w.id === "crier" ? "The date and number are not part of it: each issue has its own." : ""}</span></div>`
    : "";
  const copy = n.copies
    ? `<div class="rw-shared rw-shared--quiet">${ic("fork")}<span>One of ${RW.copies[n.copies].length} independent copies of this Scene.</span><button type="button" class="btn btn--quiet" data-rw="compare-copy">${ic("compare")}Compare copies</button></div>`
    : "";
  const issue =
    isRoot && n.kind === "edition" && w.id === "crier"
      ? `<div class="rw-issue"><div class="row"><span class="lab">Number</span><b>${n.number || "—"}</b></div><div class="row"><span class="lab">In-world date</span><b>${esc(n.date || "Not set")}</b><button type="button" class="btn" data-rw="issue-date" data-fk="issue-date">${ic("kind-calendar")}${n.date ? "Change" : "Set the date"}</button></div><p class="t-meta muted">The newspaper look prints them under the shared masthead. Changing them changes only this issue.</p>${
          RWK().editions && RWK().editions.length > 1
            ? `<div class="row"><span class="lab">Other issues</span>${RWK()
                .editions.filter((e) => e !== RWK().root)
                .map(
                  (e) =>
                    `<button type="button" class="btn btn--quiet" data-rw="open-issue" data-id="${e}">${esc(RN(e).title)}</button>`,
                )
                .join("")}</div>`
            : ""
        }</div>`
      : "";
  const titleOf = isRoot
    ? n.kind === "edition" && w.id !== "crier"
      ? w.title
      : n.title
    : n.title;
  return `${headHTML()}<div class="rw-sheet" id="rw-sheet">
    <h1 class="rw-title" contenteditable="true" spellcheck="true" data-rw-title aria-label="Title">${esc(titleOf)}</h1>
    <div class="rw-sub">${sub.join('<span aria-hidden="true">·</span>')}</div>
    ${shared}${copy}${issue}${blocks}${kids}
    <button type="button" class="btn btn--quiet rw-plus" data-rw="plus" data-fk="plus" aria-haspopup="menu" data-keep-open>${ic("add")}Add</button></div>`;
}
function blockHTML(b, i, n) {
  const marks = [];
  if (b.aud && laterOn())
    marks.push(
      `<button type="button" class="rw-mark" data-rw="aud" data-bid="${b.id}" title="Who can see this passage">${ic("private")}${esc(audName(b.aud))}</button>`,
    );
  if (b.shared)
    marks.push(
      `<span class="rw-mark rw-mark--quiet" title="A Scene: it can be used in other places">${ic("kind-telling")}Scene, shared</span>`,
    );
  const label =
    b.t === "h"
      ? `Heading ${b.lv || 2}`
      : b.t === "quote"
        ? "Quote"
        : b.t === "pic"
          ? "Picture caption"
          : b.t === "alt"
            ? `${b.label}, ${b.alts[viewIdx(b)].name}`
            : "Paragraph";
  const lg = `<div class="rw-lg"><button type="button" class="rw-grip" data-rw="grip" data-bid="${b.id}" aria-label="${esc(label)} ${i + 1}: move or more (Shift F10)" aria-haspopup="menu" draggable="true" data-keep-open>${ic("drag")}</button>${b.style && laterOn() ? `<span class="rw-style">${esc(b.style)}</span>` : ""}</div>`;
  const rg = `<div class="rw-rg">${marks.join("")}</div>`;
  const ph =
    n.blocks.length === 1 && !srcOf(b)
      ? ' data-ph="Start typing. Select words to format them."'
      : "";
  const field = (extra = "") =>
    `<div class="rw-text lv" data-bid="${b.id}" contenteditable="true" spellcheck="true" role="textbox" aria-multiline="true" aria-label="${esc(label)} ${i + 1}" ${b.t === "h" ? `data-h="${b.lv || 2}"` : ""} ${b.t === "quote" ? "data-q" : ""} ${RS.source ? "data-source" : ""}${ph}${extra}>${liveHTML(srcOf(b), null, RS.source, fnBase(b.id))}</div>`;
  if (b.t === "alt") {
    if (!laterOn())
      return `<div class="rw-block" data-bid="${b.id}">${lg}${field()}${rg}</div>`;
    return `<div class="rw-block" data-bid="${b.id}">${lg}<div class="rw-alt">${altHead(b)}${field()}</div>${rg}</div>`;
  }
  if (b.aud && !laterOn()) return "";
  if (b.t === "pic")
    return `<div class="rw-block" data-bid="${b.id}">${lg}<figure class="rw-pic"><div class="art-slot" aria-hidden="true"></div>${field(" data-cap")}</figure>${rg}</div>`;
  const pre =
    RS.source && b.t === "h"
      ? `<span class="rw-hpre" aria-hidden="true">${"#".repeat(b.lv || 2)} </span>`
      : "";
  return `<div class="rw-block" data-bid="${b.id}" ${b.aud && laterOn() ? "data-aud" : ""}>${lg}${pre ? `<div class="rw-hwrap">${pre}${field()}</div>` : field()}${rg}</div>`;
}
/* an alternatives slot (S7): the arrows browse, "Use this one" chooses (F4) */
function altHead(b, read) {
  const v = viewIdx(b),
    a = b.alts[v];
  return `<div class="rw-alt-h">${ic("fork")}<span class="lab">${esc(b.label)}</span><span class="grow"></span>
    <span class="rw-slot" role="group" aria-label="${esc(b.label)}: ${esc(a.name)}, ${v + 1} of ${b.alts.length}${v === b.chosen ? ", chosen" : ""}"><button type="button" data-rw="alt" data-d="-1" data-bid="${b.id}" data-fk="altp-${b.id}" aria-label="Previous alternative (${modKey} [)">${ic("previous")}</button><span class="nm">${esc(a.name)}</span><span class="cnt">${v + 1} of ${b.alts.length}</span><button type="button" data-rw="alt" data-d="1" data-bid="${b.id}" data-fk="altn-${b.id}" aria-label="Next alternative (${modKey} ])">${ic("next")}</button></span>
    ${v === b.chosen ? `<span class="rw-chosen">${ic("select-item")}Chosen</span>` : `<span class="t-meta muted rw-chosenis">Chosen: ${esc(b.alts[b.chosen].name)}</span><button type="button" class="btn rw-use" data-rw="alt-use" data-bid="${b.id}" data-fk="altu-${b.id}">Use this one</button>`}
    ${read ? "" : `<button type="button" class="icon-btn" data-rw="alt-more" data-bid="${b.id}" data-fk="altm-${b.id}" aria-label="More for “${esc(b.label)}”" aria-haspopup="menu" data-keep-open>${ic("more")}</button>`}</div>`;
}

/* ---- the one formatting bar (M4): over a selection; on a phone, docked above the keyboard while you write */
const BAR = { bid: null, sel: null };
function barHTML(words, phone) {
  const t = (words || "").trim();
  const match =
    t.length > 2
      ? Object.keys(RW.entries).find(
          (k) =>
            k.toLowerCase() === t.toLowerCase() ||
            k.toLowerCase().endsWith(" " + t.toLowerCase()) ||
            k.toLowerCase().startsWith(t.toLowerCase() + " "),
        )
      : null;
  const B = (f, icon, label, kbd, show) =>
    `<button type="button" data-f="${f}" tabindex="-1" aria-label="${label}${kbd ? ` (${kbd})` : ""}" title="${label}${kbd ? ` (${kbd})` : ""}"${f === "style" || f === "para" ? ' aria-haspopup="menu" data-keep-open' : ""}>${ic(icon)}${show ? `<span class="lbl">${esc(show)}</span>` : ""}${f === "style" ? ic("expand") : ""}</button>`;
  const items = [];
  if (phone)
    items.push(
      B("para", "drag", "Paragraph: move it, and more", "", "Paragraph"),
      '<span class="sep"></span>',
    );
  items.push(
    B("style", "heading", "Text style", "", "Text"),
    '<span class="sep"></span>',
    B("bold", "bold", "Bold", `${modKey} B`),
    B("italic", "italic", "Italic", `${modKey} I`),
    B("fn", "superscript", "Footnote", `${modKey} Alt F`),
    '<span class="sep"></span>',
    B(
      "this",
      "entity-link",
      match
        ? `This is ${match}`
        : "This is… a link to a person, a place or a thing",
      `${modKey} K`,
      match ? `This is ${match}` : "This is…",
    ),
  );
  if (laterOn())
    items.push(
      B("aud", "private", "Who can see this passage", "", "Who can see…"),
    );
  return `<div class="rw-bar" role="toolbar" aria-label="Formatting" data-keep-open>${items.join("").replace('tabindex="-1"', 'tabindex="0"')}</div>`;
}
function phoneBar() {
  const pb = $("#rw-phonebar");
  if (!pb) return;
  const on = isPhone() && RS.mode === "write" && !RS.place && inField();
  if (on && !pb.innerHTML) {
    pb.innerHTML = barHTML("", true);
    pb.onmousedown = (e) => e.preventDefault();
    pb.onclick = (e) => {
      const f = inField() ? document.activeElement : null;
      if (f) {
        BAR.bid = f.dataset.bid;
        BAR.sel = selIn(f);
      }
      barClick(e);
    };
    pb.onkeydown = barKeys;
  }
  if (!on && !pb.contains(document.activeElement)) pb.innerHTML = "";
  pb.hidden = !pb.innerHTML;
  $("#app").toggleAttribute("data-rw-bar", !pb.hidden);
  const vv = window.visualViewport;
  if (vv)
    pb.style.setProperty(
      "--kb",
      Math.max(0, innerHeight - vv.height - vv.offsetTop) + "px",
    );
  // Toasts and Focus's way out sit above the bar, never under it (N4, N5).
  const app = $("#app"),
    rw = $("#rw");
  if (!pb.hidden && rw) {
    const top = pb.getBoundingClientRect().top;
    app.style.setProperty(
      "--pb-app",
      Math.round(app.getBoundingClientRect().bottom - top) + "px",
    );
    app.style.setProperty(
      "--pb-rw",
      Math.round(rw.getBoundingClientRect().bottom - top) + "px",
    );
  }
}
function showFloat(force) {
  if (
    (document.activeElement && document.activeElement.closest(".rw-float")) ||
    OV.el
  )
    return;
  $$(".rw-float").forEach((x) => x.remove());
  if (RS.bar !== "selection" || isPhone() || RS.mode !== "write" || RS.place)
    return;
  const t = inField() ? document.activeElement : null;
  if (!t) return;
  const sel = selIn(t);
  if (!sel || (sel[0] === sel[1] && !force)) return;
  BAR.bid = t.dataset.bid;
  BAR.sel = sel;
  const s = getSelection();
  const r = s.getRangeAt(0).getBoundingClientRect();
  const sc = $("#rw-scroll"),
    b = sc.getBoundingClientRect(),
    p = t.getBoundingClientRect();
  const f = document.createElement("div");
  f.className = "rw-float";
  f.innerHTML = barHTML(srcOf(findBlock(BAR.bid).b).slice(sel[0], sel[1]));
  sc.appendChild(f);
  /* above or below the selection, whichever covers fewer lines of text; never under the sticky head (C6) */
  const h = f.offsetHeight + 6,
    wd = f.offsetWidth;
  const sTop = r.top || p.top,
    sBot = r.bottom || p.bottom;
  const cx = Math.max(
    b.left + wd / 2 + 8,
    Math.min(
      b.left + sc.clientWidth - wd / 2 - 8,
      (r.left || p.left) + (r.width || 0) / 2,
    ),
  );
  const lines = [];
  $$(".rw-text, .rw-title", sc).forEach((el) => {
    const rg = document.createRange();
    rg.selectNodeContents(el);
    lines.push(...rg.getClientRects());
  });
  const covered = (top) =>
    lines.filter(
      (l) =>
        l.bottom > top + 2 &&
        l.top < top + h - 2 &&
        l.right > cx - wd / 2 &&
        l.left < cx + wd / 2,
    ).length;
  const upTop = sTop - h,
    downTop = sBot + 6;
  let below = covered(downTop) < covered(upTop);
  if (upTop < b.top + 56) below = true;
  f.style.left = cx - b.left + "px";
  f.style.top = (below ? downTop : upTop) - b.top + sc.scrollTop + "px";
  f.dataset.side = below ? "below" : "above";
  f.addEventListener("mousedown", (e) => e.preventDefault());
  f.addEventListener("click", barClick);
  f.addEventListener("keydown", barKeys);
}
function barKeys(e) {
  const btns = $$("button", e.currentTarget);
  const i = btns.indexOf(document.activeElement);
  if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
    e.preventDefault();
    const n =
      btns[(i + (e.key === "ArrowRight" ? 1 : -1) + btns.length) % btns.length];
    btns.forEach((x) => (x.tabIndex = -1));
    n.tabIndex = 0;
    n.focus();
  } else if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    backToText();
  }
}
function backToText(sel) {
  const t = $(`.rw-text[data-bid="${BAR.bid}"]`);
  $$(".rw-float").forEach((x) => x.remove());
  if (t) {
    t.focus({ preventScroll: true });
    paintField(t, sel || BAR.sel);
  }
}
function focusTheBar() {
  if (isPhone()) {
    const b = $("#rw-phonebar button");
    if (b) b.focus();
    return;
  }
  showFloat(true);
  const b = $(".rw-float button");
  if (b) b.focus();
}
function barClick(e) {
  const btn = e.target.closest("[data-f]");
  if (!btn) return;
  const k = btn.dataset.f;
  const t = $(`.rw-text[data-bid="${BAR.bid}"]`);
  if (!t) return;
  const sel = BAR.sel || [0, 0];
  if (k === "style") {
    styleMenuFor(btn, BAR.bid);
    return;
  }
  if (k === "para") {
    blockMenu(btn, BAR.bid);
    return;
  }
  backToText(sel);
  if (k === "bold" || k === "italic")
    wrapMark(t, k === "bold" ? "**" : "*", sel);
  else if (k === "fn") footnote(t, sel);
  else if (k === "this") thisIs(t, sel);
  else if (k === "aud") whoCanSee({ bid: BAR.bid });
}
function styleMenuFor(anchor, bid) {
  const b = findBlock(bid).b;
  openMenu(
    anchor,
    [
      ["Paragraph", "p", 0, "0"],
      ["Heading 1", "h", 1, "1"],
      ["Heading 2", "h", 2, "2"],
      ["Heading 3", "h", 3, "3"],
      ["Quote", "quote", 0, ""],
    ].map(([l, t, lv, k]) => ({
      label: l,
      check: b.t === t && (t !== "h" || (b.lv || 2) === lv),
      kbd: k ? `${modKey} Alt ${k}` : "",
      fn: () => setBlockType(bid, t, lv),
    })),
    { label: "Text style", align: "left" },
  );
}

/* ---- writing: the text stays formatted; a mark's markup shows only while the cursor touches it */
function wrapMark(t, m, sel) {
  const f = findBlock(t.dataset.bid);
  const s = srcOf(f.b);
  let [a, z] = sel || selIn(t) || [0, 0];
  while (a < z && /\s/.test(s[a])) a++;
  while (z > a && /\s/.test(s[z - 1])) z--;
  H.brk = true;
  RS.editTitle = m === "*" ? "Italic" : "Bold";
  if (a === z) {
    textEdit(t, a, a, m + m, [a + m.length, a + m.length]);
    H.brk = true;
    return;
  }
  /* the stars around the selection: 1 or 3 is italic, 2 or 3 is bold */
  let L = 0,
    R = 0;
  while (s[a - 1 - L] === "*") L++;
  while (s[z + R] === "*") R++;
  const run = Math.min(L, R);
  const has = m === "*" ? run % 2 === 1 : run >= 2;
  if (has) {
    const n = m.length;
    textEdit(t, a - n, z + n, s.slice(a, z), [a - n, z - n]);
    H.brk = true;
    return;
  }
  textEdit(t, a, z, m + s.slice(a, z) + m, [a + m.length, z + m.length]);
  H.brk = true;
}
function footnote(t, sel) {
  const [, z] = sel || selIn(t) || [0, 0];
  H.brk = true;
  RS.editTitle = "Footnote";
  textEdit(t, z, z, "^[]", [z + 2, z + 2]);
  H.brk = true;
  say("Footnote added. Type the note.");
}
function thisIs(t, sel) {
  const f = findBlock(t.dataset.bid);
  const s = srcOf(f.b);
  let [a, z] = sel || selIn(t) || [0, 0];
  while (a < z && /\s/.test(s[a])) a++;
  while (z > a && /\s/.test(s[z - 1])) z--;
  const words = s.slice(a, z);
  const link = (name) => {
    H.brk = true;
    RS.editTitle = `Link to ${name}`;
    const ins =
      !words || words === name ? `[[${name}]]` : `[[${name}|${words}]]`;
    const o = ins.length - 2 - (words || name).length;
    const e = textEdit(t, a, z, ins, [a + o, a + o + (words || name).length]);
    H.brk = true;
    RS.lastF = {
      k: "b",
      id: f.b.id,
      sel: [a + o, a + o + (words || name).length],
    };
    restoreFocus(RS.lastF);
    oneToast({
      kind: "undo",
      icon: "select-item",
      title: `“${words || name}” is ${name}`,
      text: "Your words stay as you wrote them.",
      action: { label: "Undo", fn: () => e && undoEntry(e) },
    });
  };
  RS.lastF = { k: "b", id: f.b.id, sel: [a, z] };
  const list = (q) =>
    Object.entries(RW.entries)
      .filter(([k]) => !q || k.toLowerCase().includes(q.toLowerCase()))
      .map(
        ([k, v]) =>
          `<button type="button" class="btn btn--quiet rw-pick" data-pick="${esc(k)}">${ic(v.icon)}<span class="grow">${esc(k)}</span><span class="t-meta muted">${v.kind}</span></button>`,
      )
      .join("");
  openDialog({
    title: words
      ? `Link “${esc(words)}”`
      : "Link to a person, a place or a thing",
    label: "Link",
    body: `<input class="input" id="rw-pickq" placeholder="Search people, places and things" aria-label="Search people, places and things" value="" data-autofocus style="width:100%;margin-bottom:var(--s-2)"><div class="stack-tight" id="rw-picks">${list("")}</div><button type="button" class="btn btn--quiet rw-pick" data-new>${ic("kind-entity-add")}<span class="grow">New entry “${esc(words || "Untitled")}”…</span></button>`,
    actions: [{ label: "Cancel" }],
    init: (d) => {
      const q = $("#rw-pickq", d);
      q.oninput = () => {
        $("#rw-picks", d).innerHTML = list(q.value);
      };
      q.onkeydown = (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          const p = $("[data-pick]", d);
          if (p) p.click();
        }
      };
      d.addEventListener("click", (e) => {
        const p = e.target.closest("[data-pick]");
        if (p) {
          closeOv(true);
          link(p.dataset.pick);
        } else if (e.target.closest("[data-new]")) {
          closeOv(true);
          RW.entries[words || "Untitled"] = {
            kind: "Being",
            icon: "kind-being",
            app: "Beings",
            lines: ["New, from this page"],
            seen: 1,
          };
          link(words || "Untitled");
        }
      });
    },
  });
}
function setBlockType(bid, t, lv) {
  const f = findBlock(bid);
  if (!f || f.b.t === "alt" || f.b.t === "pic") return;
  const old = { t: f.b.t, lv: f.b.lv };
  if (old.t === t && (t !== "h" || (old.lv || 2) === lv)) return;
  const sel = RS.caret[bid] || [0, 0];
  op(t === "h" ? `Heading ${lv}` : t === "quote" ? "Quote" : "Paragraph", {
    silent: true,
    run: () => {
      f.b.t = t;
      f.b.lv = t === "h" ? lv : undefined;
    },
    undo: () => {
      f.b.t = old.t;
      f.b.lv = old.lv;
    },
    ok: () => f.b.t === t,
    focus: () => ({ k: "b", id: bid, sel }),
  });
  say(t === "h" ? `Heading ${lv}` : t === "quote" ? "Quote" : "Paragraph");
}

function bindWrite() {
  const sheet = $("#rw-sheet");
  const sc = $("#rw-scroll");
  sc.onclick = writeClick;
  sheet.addEventListener("focusin", (e) => {
    const t = e.target.closest(".rw-text[data-bid]");
    if (!t) return;
    setCurrent(t.dataset.bid);
    phoneBar();
    if (!RS.ptr)
      paintField(
        t,
        selIn(t) ||
          RS.caret[t.dataset.bid] || [
            srcOf(findBlock(t.dataset.bid).b).length,
            srcOf(findBlock(t.dataset.bid).b).length,
          ],
      );
  });
  sheet.addEventListener("focusout", (e) => {
    const t = e.target.closest(".rw-text[data-bid]");
    if (!t) return;
    if (RS.comp) return;
    const s = selIn(t);
    if (s) RS.caret[t.dataset.bid] = s;
    setTimeout(() => {
      if (document.activeElement !== t && t.isConnected) paintField(t, null);
      phoneBar();
    }, 0);
  });
  sheet.addEventListener("beforeinput", beforeInput);
  sheet.addEventListener("compositionstart", () => {
    RS.comp = true;
  });
  sheet.addEventListener("compositionend", (e) => {
    RS.comp = false;
    reconcile(e.target.closest(".rw-text[data-bid]"));
  });
  sheet.addEventListener("input", (e) => {
    if (e.target.matches("[data-rw-title]")) {
      const n = RN(RS.node);
      const v = e.target.textContent;
      if (
        RS.node === RWK().root &&
        n.kind === "edition" &&
        RWK().id !== "crier"
      ) {
        RWK().title = v;
        RWK().fresh = false;
      }
      n.title = v;
      rwDirty();
      rwRail(true);
      return;
    }
    if (!RS.comp) reconcile(e.target.closest(".rw-text[data-bid]"));
  });
  sheet.addEventListener("copy", (e) => clip(e, false));
  sheet.addEventListener("cut", (e) => clip(e, true));
  sheet.addEventListener("keydown", fieldKeys);
  sheet.addEventListener("keyup", (e) => {
    const t = e.target.closest(".rw-text[data-bid]");
    if (!t || RS.comp) return;
    if (
      ["ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(
        e.key,
      ) &&
      !e.shiftKey
    ) {
      const s = selIn(t);
      if (s) paintField(t, s);
    }
    const s = selIn(t);
    if (s) RS.caret[t.dataset.bid] = s;
  });
  sheet.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".rw-text")) RS.ptr = true;
  });
  const grips = $$(".rw-grip", sheet);
  grips.forEach((g) => {
    g.addEventListener("dragstart", (e) => {
      e.dataTransfer.setData("text/rw-block", g.dataset.bid);
      e.dataTransfer.effectAllowed = "move";
    });
  });
  sheet.addEventListener("dragover", (e) => {
    if (e.dataTransfer.types.includes("text/rw-block")) e.preventDefault();
  });
  sheet.addEventListener("drop", (e) => {
    const from = e.dataTransfer.getData("text/rw-block");
    if (!from) return;
    e.preventDefault();
    const t = e.target.closest(".rw-block");
    const to = t ? findBlock(t.dataset.bid).i : RN(RS.node).blocks.length - 1;
    moveBlock(from, to);
  });
}
document.addEventListener("pointerup", (e) => {
  if (!RS.ptr) return;
  RS.ptr = false;
  const t = inField() ? document.activeElement : null;
  if (!t) return;
  const s = selIn(t);
  if (!s) return;
  RS.caret[t.dataset.bid] = s;
  if (s[0] === s[1]) {
    const l = e.target.closest && e.target.closest(".rw-link");
    const name = l && t.contains(l) ? l.dataset.entry : null;
    const m = name
      ? lsParse(srcOf(findBlock(t.dataset.bid).b)).find(
          (x) => x.k === "link" && s[0] >= x.from && s[0] <= x.to,
        )
      : null;
    RS.quietLink = m ? m.from : null;
    paintField(t, s);
    // The paint replaced the link's element: find the new one to place the card by.
    const now = name && $$(".rw-link", t).find((x) => x.dataset.entry === name);
    if (now) entryCard(name, now, false);
  }
});
function setCurrent(bid) {
  RS.cur = bid;
  $$(".rw-block").forEach((x) =>
    x.toggleAttribute("data-current", x.dataset.bid === bid),
  );
}
function reconcile(t) {
  if (!t) return;
  const f = findBlock(t.dataset.bid);
  if (!f) return;
  const now = t.textContent;
  if (now === srcOf(f.b)) return;
  const s = selIn(t) || [now.length, now.length];
  const e = pushText(f, srcOf(f.b), now, s);
  setSrc(f.b, now);
  e.selAfter = s;
  paintField(t, s);
  rwDirty();
  countsSoon();
}
function clip(e, cut) {
  const t = e.target.closest(".rw-text[data-bid]");
  if (!t) return;
  const s = selIn(t);
  if (!s || s[0] === s[1]) return;
  e.preventDefault();
  e.clipboardData.setData(
    "text/plain",
    srcOf(findBlock(t.dataset.bid).b).slice(s[0], s[1]),
  );
  if (cut) {
    H.brk = true;
    textEdit(t, s[0], s[1], "");
  }
}
function beforeInput(e) {
  const t = e.target.closest(".rw-text[data-bid]");
  if (!t) return;
  if (e.isComposing || e.inputType === "insertCompositionText") return;
  const f = findBlock(t.dataset.bid);
  const s = srcOf(f.b);
  const sel = selIn(t) || [s.length, s.length];
  let [a, z] = sel;
  let ins = "";
  const ranged = () => {
    const r = e.getTargetRanges && e.getTargetRanges()[0];
    if (!r) return false;
    const rr = document.createRange();
    rr.setStart(r.startContainer, r.startOffset);
    rr.setEnd(r.endContainer, r.endOffset);
    const o = (n, k) => {
      const q = document.createRange();
      q.selectNodeContents(t);
      q.setEnd(n, k);
      return q.toString().length;
    };
    a = o(rr.startContainer, rr.startOffset);
    z = o(rr.endContainer, rr.endOffset);
    return true;
  };
  switch (e.inputType) {
    case "insertText":
    case "insertReplacementText":
      ins =
        e.data !== null && e.data !== undefined
          ? e.data
          : e.dataTransfer
            ? e.dataTransfer.getData("text/plain")
            : "";
      if (e.inputType === "insertReplacementText") ranged();
      break;
    case "insertFromPaste":
    case "insertFromDrop":
    case "insertFromYank":
      ins = e.dataTransfer ? e.dataTransfer.getData("text/plain") : "";
      H.brk = true;
      break;
    case "insertLineBreak":
      ins = "\n";
      break;
    case "insertParagraph":
      e.preventDefault();
      enterKey(t, f, sel);
      return;
    case "deleteContentBackward":
      if (a === z) {
        a = Math.max(0, a - 1);
        if (a > 0 && /[\uDC00-\uDFFF]/.test(s[a])) a--;
        if (a === z && sel[0] === 0) {
          e.preventDefault();
          backAtStart(f);
          return;
        }
      }
      break;
    case "deleteContentForward":
      if (a === z) z = Math.min(s.length, z + 1);
      break;
    case "deleteWordBackward":
    case "deleteWordForward":
    case "deleteSoftLineBackward":
    case "deleteSoftLineForward":
    case "deleteHardLineBackward":
    case "deleteHardLineForward":
    case "deleteContent":
    case "deleteByCut":
    case "deleteByDrag":
      if (a === z && !ranged()) {
        if (e.inputType.includes("Backward")) {
          const m = /\S*\s*$/.exec(s.slice(0, a));
          a -= m ? m[0].length : 1;
        } else {
          const m = /^\s*\S*/.exec(s.slice(z));
          z += m ? m[0].length : 1;
        }
      }
      H.brk = true;
      break;
    case "formatBold":
      e.preventDefault();
      wrapMark(t, "**", sel);
      return;
    case "formatItalic":
      e.preventDefault();
      wrapMark(t, "*", sel);
      return;
    case "historyUndo":
      e.preventDefault();
      undoLast();
      return;
    case "historyRedo":
      e.preventDefault();
      redoLast();
      return;
    default:
      e.preventDefault();
      return;
  }
  e.preventDefault();
  if (a === z && !ins) return;
  if (ins === " " || ins === "\n") H.brk = H.brk || false;
  textEdit(t, a, z, ins);
}
function enterKey(t, f, sel) {
  const b = f.b;
  const s = srcOf(b);
  const [a, z] = sel;
  if (b.t === "alt" || b.t === "pic") {
    textEdit(t, a, z, "\n");
    return;
  }
  const nb = { id: newBid(), t: "p", src: s.slice(z) };
  const before = s;
  const node = f.node;
  op("New paragraph", {
    silent: true,
    run: () => {
      const g = findBlock(b.id);
      b.src = before.slice(0, a);
      RN(node).blocks.splice(g.i + 1, 0, nb);
    },
    undo: () => {
      b.src = b.src + nb.src;
      RN(node).blocks.splice(findBlock(nb.id).i, 1);
    },
    ok: () => {
      const g = findBlock(b.id),
        h = findBlock(nb.id);
      return g && h && h.i === g.i + 1 && h.node === node;
    },
    focus: () => ({ k: "b", id: nb.id, sel: [0, 0] }),
    undoFocus: () => ({ k: "b", id: b.id, sel: [a, a] }),
  });
}
function backAtStart(f) {
  const blocks = RN(f.node).blocks;
  const prev = blocks[f.i - 1];
  const b = f.b;
  if (b.t === "alt" || b.t === "pic") return;
  if (!prev || prev.t === "alt" || prev.t === "pic") {
    if (!srcOf(b) && blocks.length > 1) removeBlock(b.id, true);
    return;
  }
  const at = prev.src.length;
  const mine = b.src;
  const node = f.node;
  op("Joined two paragraphs", {
    silent: true,
    run: () => {
      prev.src += mine;
      blocks.splice(findBlock(b.id).i, 1);
    },
    undo: () => {
      prev.src = prev.src.slice(0, at);
      const g = findBlock(prev.id);
      RN(node).blocks.splice(g.i + 1, 0, b);
      b.src = mine;
    },
    ok: () => !!findBlock(prev.id) && prev.src.endsWith(mine),
    focus: () => ({ k: "b", id: prev.id, sel: [at, at] }),
    undoFocus: () => ({ k: "b", id: b.id, sel: [0, 0] }),
  });
}
function fieldKeys(e) {
  RS.quietLink = null;
  if (e.target.matches("[data-rw-title]")) {
    if (e.key === "Enter") {
      e.preventDefault();
      const f = $(".rw-text[data-bid]");
      if (f) {
        f.focus();
        paintField(f, [0, 0]);
      }
    }
    return;
  }
  const t = e.target.closest(".rw-text[data-bid]");
  if (!t) return;
  const f = findBlock(t.dataset.bid);
  if (!f) return;
  const s = srcOf(f.b);
  const sel = selIn(t) || [0, 0];
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  // End goes past markup the browser cannot reach because it is hidden: a closing footnote, `**` or `]]`.
  if (e.key === "End" && !mod && !e.shiftKey) {
    setTimeout(() => {
      const now = selIn(t);
      if (!now || now[0] !== now[1]) return;
      if (
        /^(?:\*{1,3}|\]\]|\|[^\]]*\]\]|\^\[[\s\S]*\])+$/.test(s.slice(now[0]))
      ) {
        RS.caret[t.dataset.bid] = [s.length, s.length];
        paintField(t, [s.length, s.length]);
      }
    }, 0);
  }
  if (RS.comp) return;
  if (mod && !e.altKey && !e.shiftKey && (k === "b" || k === "i")) {
    e.preventDefault();
    wrapMark(t, k === "b" ? "**" : "*", sel);
    return;
  }
  if (mod && !e.altKey && !e.shiftKey && k === "k") {
    e.preventDefault();
    e.stopPropagation();
    thisIs(t, sel);
    return;
  }
  if (mod && e.altKey && /^Digit[0-3]$/.test(e.code)) {
    e.preventDefault();
    const n = +e.code.slice(5);
    RS.caret[f.b.id] = sel;
    setBlockType(f.b.id, n ? "h" : "p", n);
    return;
  }
  if (mod && e.altKey && e.code === "KeyF") {
    e.preventDefault();
    footnote(t, sel);
    return;
  }
  if (e.altKey && !mod && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
    e.preventDefault();
    RS.caret[f.b.id] = sel;
    moveBlock(f.b.id, f.i + (e.key === "ArrowUp" ? -1 : 1), sel);
    return;
  }
  if (e.altKey && !mod && e.key === "Enter") {
    const l = linkAt(s, sel[0]);
    if (l) {
      e.preventDefault();
      const el = $$(".rw-link", t).find((x) => x.dataset.entry === l.name) || t;
      entryCard(l.name, el, true);
    }
    return;
  }
  if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
    e.preventDefault();
    RS.caret[f.b.id] = sel;
    blockMenu($(`.rw-grip[data-bid="${f.b.id}"]`), f.b.id);
    return;
  }
  if (e.key === "Enter" && !e.shiftKey && !mod && !e.altKey) {
    e.preventDefault();
    enterKey(t, f, sel);
    return;
  }
  if (e.key === "Backspace" && !mod && sel[0] === 0 && sel[1] === 0) {
    e.preventDefault();
    backAtStart(f);
    return;
  }
  if (
    (e.key === "ArrowLeft" || e.key === "ArrowRight") &&
    !e.shiftKey &&
    !mod &&
    !e.altKey
  ) {
    e.preventDefault();
    const right = e.key === "ArrowRight";
    if (sel[0] !== sel[1]) {
      const c = right ? sel[1] : sel[0];
      paintField(t, [c, c]);
      return;
    }
    let c = sel[0] + (right ? 1 : -1);
    if (/[\uDC00-\uDFFF]/.test(s[c]) && c > 0 && c < s.length)
      c += right ? 1 : -1;
    if (c < 0 || c > s.length) {
      const fields = $$(".rw-text[data-bid]");
      const n = fields[fields.indexOf(t) + (right ? 1 : -1)];
      if (n) {
        n.focus();
        const ns = srcOf(findBlock(n.dataset.bid).b);
        paintField(n, right ? [0, 0] : [ns.length, ns.length]);
      }
      return;
    }
    paintField(t, [c, c]);
    RS.caret[f.b.id] = [c, c];
    return;
  }
  if (
    (e.key === "ArrowUp" || e.key === "ArrowDown") &&
    !e.shiftKey &&
    !mod &&
    !e.altKey
  ) {
    const r = getSelection().rangeCount
      ? getSelection().getRangeAt(0).getClientRects()[0]
      : null;
    const box = t.getBoundingClientRect();
    const lh = parseFloat(getComputedStyle(t).lineHeight) || 28;
    const edge = !r
      ? true
      : e.key === "ArrowUp"
        ? r.top - box.top < lh * 0.9
        : box.bottom - r.bottom < lh * 0.9;
    if (edge) {
      const fields = $$(".rw-text[data-bid]");
      const n = fields[fields.indexOf(t) + (e.key === "ArrowDown" ? 1 : -1)];
      if (n) {
        e.preventDefault();
        n.focus();
        const ns = srcOf(findBlock(n.dataset.bid).b);
        paintField(n, e.key === "ArrowDown" ? [0, 0] : [ns.length, ns.length]);
      }
    }
  }
}
let countTimer = null;
function countsSoon() {
  clearTimeout(countTimer);
  countTimer = setTimeout(() => {
    S.meta = metaRW();
    updateStatus();
    const sub = $(".rw-sub .num");
    if (sub) sub.textContent = `${fmtN(pageWords())} words`;
    rwRail(true);
    if (RS.insp) rwInsp(true);
  }, 250);
}

/* ---- structural changes: in place, animated, pending where the server decides, one step each (M1, M7, D1) */
function flip(update) {
  // A block is `display: contents`, so its children move, keyed by the block and their place in it (N6).
  const els = () =>
    $$(".rw-row[data-id], .rw-block[data-bid] > *, .rw-childrow");
  const key = (el) => {
    const b =
      el.parentElement && el.parentElement.closest(".rw-block[data-bid]");
    if (b && el.parentElement === b)
      return b.dataset.bid + ":" + [...b.children].indexOf(el);
    return el.dataset.id || el.dataset.bid || el.textContent;
  };
  const first = new Map(
    els().map((el) => [key(el), el.getBoundingClientRect()]),
  );
  update();
  if (reducedMotion()) return;
  els().forEach((el) => {
    const a = first.get(key(el));
    if (!a) {
      el.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 220,
        easing: "ease-out",
      });
      return;
    }
    const b = el.getBoundingClientRect();
    const dy = a.top - b.top,
      dx = a.left - b.left;
    if ((dx || dy) && getComputedStyle(el).display !== "contents")
      el.animate(
        [{ transform: `translate(${dx}px,${dy}px)` }, { transform: "none" }],
        { duration: 260, easing: "cubic-bezier(0.2,0.8,0.2,1)" },
      );
  });
}
function moveBlock(bid, to, sel) {
  const f = findBlock(bid);
  if (!f) return;
  const blocks = RN(f.node).blocks;
  const from = f.i;
  if (to < 0 || to >= blocks.length || from === to) {
    say(to < 0 ? "Already first" : "Already last");
    return;
  }
  const node = f.node;
  const keep = () => ({ k: "b", id: bid, sel: sel || RS.caret[bid] });
  op(`Moved paragraph ${from + 1} to ${to + 1}`, {
    run: () => {
      const g = findBlock(bid);
      const [b] = blocks.splice(g.i, 1);
      blocks.splice(to, 0, b);
    },
    undo: () => {
      const g = findBlock(bid);
      const [b] = blocks.splice(g.i, 1);
      blocks.splice(Math.min(from, blocks.length), 0, b);
    },
    ok: () => {
      const g = findBlock(bid);
      return g && g.node === node && g.i === to;
    },
    focus: keep,
    undoFocus: keep,
    text: "The text is unchanged.",
  });
}
function removeBlock(bid, silent) {
  const f = findBlock(bid);
  if (!f) return;
  const node = f.node,
    at = f.i,
    b = f.b;
  const prev = RN(node).blocks[at - 1] || RN(node).blocks[at + 1];
  op("Removed a paragraph", {
    silent,
    run: () => {
      RN(node).blocks.splice(findBlock(bid).i, 1);
    },
    undo: () => {
      RN(node).blocks.splice(Math.min(at, RN(node).blocks.length), 0, b);
    },
    ok: () => !findBlock(bid) && !!RW.nodes[node],
    focus: () =>
      prev
        ? { k: "b", id: prev.id, sel: [srcOf(prev).length, srcOf(prev).length] }
        : null,
    undoFocus: () => ({ k: "b", id: bid, sel: [0, 0] }),
    text: "Its words are in History too.",
  });
}
function firstWords(s) {
  const p = plain(s)
    .split(/(?<=[.!?])\s/)[0]
    .trim();
  if (p.length <= 40) return p.replace(/[.!?]$/, "");
  const cut = p.slice(0, 41);
  return cut.slice(0, cut.lastIndexOf(" ")).replace(/[,;:]$/, "");
}
function makeChapter(bid) {
  const f = findBlock(bid);
  const id = newNid();
  const node = f.node,
    at = f.i;
  const b = f.b;
  const title = firstWords(srcOf(b)) || `Untitled ${childWord()}`;
  const host = parentOfN(node) || { p: node, i: RN(node).children.length - 1 };
  op(`Made a ${cap(childWord())}: “${title}”`, {
    pending: [bid, `Making a ${childWord()}…`],
    run: () => {
      RN(node).blocks.splice(findBlock(bid).i, 1);
      RW.nodes[id] = { title, kind: "chapter", children: [], blocks: [b] };
      RN(host.p).children.splice(host.i + 1, 0, id);
    },
    undo: () => {
      const p = parentOfN(id);
      RN(p.p).children.splice(p.i, 1);
      RN(node).blocks.splice(
        Math.min(at, RN(node).blocks.length),
        0,
        ...RN(id).blocks,
      );
      delete RW.nodes[id];
    },
    ok: () => RW.nodes[id] && !RN(id).children.length && parentOfN(id),
    text: `Its text, notes and history go with it. It sits after “${RN(host.p).children[host.i] ? RN(RN(host.p).children[host.i]).title : RN(host.p).title}” in the outline, where you can move or rename it.`,
    focus: () => ({ k: "row", id }),
    undoFocus: () => ({ k: "b", id: bid }),
  });
}
function splitHere(bid) {
  const f = findBlock(bid);
  const s = srcOf(f.b);
  const c = (RS.caret[bid] || [0])[0];
  if (f.b.t === "alt" || c <= 0 || c >= s.length) {
    oneToast({
      kind: "error",
      title: "Not split",
      text: "Put the cursor inside the paragraph, where it should split.",
    });
    return;
  }
  const nb = { id: newBid(), t: "p", src: s.slice(c) };
  const node = f.node;
  op("Split the paragraph", {
    pending: [bid, "Splitting…"],
    run: () => {
      f.b.src = s.slice(0, c).replace(/\s+$/, "");
      nb.src = s.slice(c).replace(/^\s+/, "");
      RN(node).blocks.splice(findBlock(bid).i + 1, 0, nb);
    },
    undo: () => {
      f.b.src = f.b.src + " " + nb.src;
      RN(node).blocks.splice(findBlock(nb.id).i, 1);
    },
    ok: () => {
      const g = findBlock(bid),
        h = findBlock(nb.id);
      return g && h && h.i === g.i + 1;
    },
    focus: () => ({ k: "b", id: nb.id, sel: [0, 0] }),
    undoFocus: () => ({ k: "b", id: bid, sel: [c, c] }),
  });
}
function blockMenu(anchor, bid) {
  const f = findBlock(bid);
  if (!f) return;
  const b = f.b;
  RS.lastF = { k: "b", id: bid, sel: RS.caret[bid] };
  setCurrent(bid);
  const W2 = cap(childWord());
  const items = [
    { label: "Move", heading: true },
    {
      label: "Move up",
      icon: "up",
      kbd: "Alt ↑",
      fn: () => moveBlock(bid, f.i - 1),
    },
    {
      label: "Move down",
      icon: "down",
      kbd: "Alt ↓",
      fn: () => moveBlock(bid, f.i + 1),
    },
    {
      label: `Move to another ${childWord()}…`,
      icon: "move",
      fn: () => moveToChapter(bid),
    },
    { label: "Make", heading: true },
    { label: "Split at the cursor", icon: "split", fn: () => splitHere(bid) },
    {
      label: `Make a ${W2} of it`,
      icon: "kind-chapter-add",
      fn: () => makeChapter(bid),
    },
    {
      label: "Make a Scene, to use elsewhere",
      icon: "kind-scene",
      fn: () =>
        op("Made a Scene", {
          pending: [bid, "Making a Scene…"],
          run: () => {
            b.shared = true;
          },
          undo: () => {
            b.shared = false;
          },
          ok: () => b.shared,
          text: "It stays here, and can now be used in other places.",
          focus: () => ({ k: "b", id: bid }),
        }),
    },
  ];
  if (laterOn())
    items.push(
      { label: "Readers and versions", heading: true },
      {
        label: "Who can see this…",
        icon: "private",
        fn: () => whoCanSee({ bid }),
      },
      ...(b.t === "alt"
        ? []
        : [
            {
              label: "Add an alternative",
              icon: "fork",
              fn: () => addAlternative(bid),
            },
          ]),
      { label: "Style…", icon: "appearance", fn: () => styleMenu(anchor, bid) },
    );
  items.push(
    { sep: true },
    {
      label: "Footnote here",
      icon: "superscript",
      kbd: `${modKey} Alt F`,
      fn: () => {
        const t = $(`.rw-text[data-bid="${bid}"]`);
        t.focus();
        footnote(t, RS.caret[bid]);
      },
    },
    {
      label: "History of this text…",
      icon: "history",
      fn: () => openPlace("history"),
    },
    {
      label: "Copy link",
      icon: "link",
      fn: () => oneToast({ title: "Link copied" }),
    },
    { sep: true },
    {
      label: "Remove",
      icon: "delete",
      kbd: "",
      danger: true,
      fn: () => removeBlock(bid),
    },
  );
  openMenu(anchor || $(`.rw-text[data-bid="${bid}"]`), items, {
    label: "Paragraph",
    align: "left",
  });
}
function styleMenu(anchor, bid) {
  const b = findBlock(bid).b;
  const old = b.style;
  openMenu(
    anchor || $(`.rw-grip[data-bid="${bid}"]`),
    ["Plain", "Epigraph", "Pull-quote", "Notice box", "In-world document"].map(
      (s) => ({
        label: s,
        check: (b.style || "Plain") === s,
        fn: () =>
          op(`Style: ${s}`, {
            run: () => {
              b.style = s === "Plain" ? undefined : s;
            },
            undo: () => {
              b.style = old;
            },
            text: "Read and print show it. The page you write on stays plain.",
            focus: () => ({ k: "b", id: bid }),
          }),
      }),
    ),
    { label: "Style", align: "left" },
  );
}
function moveToChapter(bid) {
  const f = findBlock(bid);
  const w = RWK();
  const nums = numbers(w.root);
  const all = [];
  const walk = (id) =>
    RN(id).children.forEach((c) => {
      all.push(c);
      walk(c);
    });
  walk(w.root);
  openDialog({
    title: `Move to another ${childWord()}`,
    body: `<div class="rw-opts" role="radiogroup" aria-label="Where in it"><label class="rw-opt"><input type="radio" name="where" value="start"> At the start</label><label class="rw-opt"><input type="radio" name="where" value="end" checked> At the end</label></div><p class="t-meta muted">For an exact place, drag it in the outline, or move it there and use Alt with the arrows.</p><div class="stack-tight">${all
      .filter((c) => c !== f.node)
      .map(
        (c) =>
          `<button type="button" class="btn btn--quiet rw-pick" data-to="${c}"><span class="num muted">${esc(numLabel(c, nums))}</span> <span class="grow">${esc(RN(c).title)}</span></button>`,
      )
      .join("")}</div>`,
    actions: [{ label: "Cancel" }],
    init: (d) =>
      d.addEventListener("click", (e) => {
        const p = e.target.closest("[data-to]");
        if (!p) return;
        const start = $('input[name="where"]:checked', d).value === "start";
        closeOv(true);
        const to = p.dataset.to;
        const node = f.node,
          at = f.i;
        op(`Moved to “${RN(to).title}”`, {
          pending: [bid, "Moving…"],
          run: () => {
            const g = findBlock(bid);
            const [b] = RN(node).blocks.splice(g.i, 1);
            if (start) RN(to).blocks.unshift(b);
            else RN(to).blocks.push(b);
          },
          undo: () => {
            const g = findBlock(bid);
            const [b] = RN(g.node).blocks.splice(g.i, 1);
            RN(node).blocks.splice(Math.min(at, RN(node).blocks.length), 0, b);
          },
          ok: () => {
            const g = findBlock(bid);
            return g && g.node === to;
          },
          text: `${start ? "At the start" : "At the end"} of it. Its text is unchanged.`,
          focus: () => null,
        });
      }),
  });
}
function addAlternative(bid) {
  const f = findBlock(bid);
  const b = f.b;
  const old = { ...b };
  const alt = {
    id: bid,
    t: "alt",
    label: "Alternatives",
    chosen: 0,
    alts: [
      { name: "First", src: b.src },
      { name: "Second", src: "" },
    ],
  };
  op("Added an alternative", {
    run: () => {
      RN(f.node).blocks.splice(findBlock(bid).i, 1, alt);
      RS.view[bid] = 1;
    },
    undo: () => {
      const g = findBlock(bid);
      RN(g.node).blocks.splice(g.i, 1, { ...old, src: alt.alts[0].src });
      delete RS.view[bid];
    },
    ok: () => {
      const g = findBlock(bid);
      return g && g.b === alt && alt.alts.slice(1).every((a) => !a.src);
    },
    text: "Write the second one here. The first stays chosen: readers see only the chosen one.",
    focus: () => ({ k: "b", id: bid, sel: [0, 0] }),
  });
}
function whoCanSee(target) {
  const isNode = !!target.node;
  const obj = isNode ? RN(target.node) : findBlock(target.bid).b;
  if (!isNode) RS.lastF = { k: "b", id: target.bid, sel: RS.caret[target.bid] };
  const opts = [
    ["", "Everyone who can read this work", ""],
    ...Object.entries(RW.readers)
      .filter(([k]) => k !== "you" && k !== "table")
      .map(([k, r]) => [
        k,
        r.name,
        r.members && r.members.length
          ? r.members.map((m) => RD(m).name).join(", ") +
            (r.note ? ` (${r.note})` : "")
          : r.note ||
            (k === "gm"
              ? RWK().mine
                ? "Only you, as the GM"
                : "The table’s GM, and you"
              : ""),
      ]),
  ];
  const curA = (obj.aud || [])[0] || "";
  const where = isNode
    ? `“${esc(RWK().title)}”`
    : `“${esc(RN(findBlock(target.bid).node).title)}”`;
  openDialog({
    title: isNode
      ? `Who can see “${esc(obj.title)}”`
      : "Who can see this passage",
    body: `<p class="t-meta muted" style="margin-top:0">It stays in its place in ${where}. Anyone else reads ${isNode ? "the issue" : "the chapter"} without it, and nothing shows that it is missing.</p><div class="rw-opts" role="radiogroup" aria-label="Who can see it">${opts.map(([v, l, note]) => `<label class="rw-opt"><input type="radio" name="aud" value="${v}" ${v === curA ? "checked" : ""}><span><span>${esc(l)}</span>${note ? `<span class="t-meta muted">${esc(note)}</span>` : ""}</span></label>`).join("")}</div>`,
    actions: [
      { label: "Cancel" },
      {
        label: "Save",
        kind: "primary",
        fn: (d) => {
          const v = $('input[name="aud"]:checked', d).value;
          const old = obj.aud;
          const nv = v ? [v] : undefined;
          if ((old || [])[0] === (nv || [])[0]) return;
          op(v ? `Only ${RD(v).name} can see it` : "Everyone can see it", {
            pending: isNode ? null : [target.bid, "Saving who can see it…"],
            run: () => {
              obj.aud = nv;
            },
            undo: () => {
              obj.aud = old;
            },
            ok: () => (obj.aud || [])[0] === (nv || [])[0],
            focus: () =>
              isNode ? { k: "fk", key: "naud" } : { k: "b", id: target.bid },
          });
        },
      },
    ],
  });
}
function browseAlt(bid, d) {
  const b = findBlock(bid).b;
  RS.view[bid] = (viewIdx(b) + d + b.alts.length) % b.alts.length;
  const a = b.alts[RS.view[bid]];
  rwMain();
  say(
    `${b.label}: ${a.name}, ${RS.view[bid] + 1} of ${b.alts.length}${RS.view[bid] === b.chosen ? ", chosen" : ", not chosen"}`,
  );
  restoreFocus({ k: "fk", key: (d < 0 ? "altp-" : "altn-") + bid });
}
function useAlt(bid) {
  const b = findBlock(bid).b;
  const old = b.chosen,
    v = viewIdx(b);
  op(`Chose “${b.alts[v].name}”`, {
    run: () => {
      b.chosen = v;
    },
    undo: () => {
      b.chosen = old;
    },
    ok: () => b.chosen === v,
    text: "Readers now see this one.",
    focus: () => ({ k: "b", id: bid }),
  });
}
function altMenu(anchor, bid) {
  const b = findBlock(bid).b;
  const v = viewIdx(b);
  openMenu(
    anchor,
    [
      {
        label: `Rename “${b.alts[v].name}”…`,
        icon: "edit",
        fn: () =>
          openDialog({
            title: "Rename this alternative",
            body: `<input class="input" id="rw-altname" value="${esc(b.alts[v].name)}" aria-label="Name" data-autofocus style="width:100%">`,
            actions: [
              { label: "Cancel" },
              {
                label: "Rename",
                kind: "primary",
                fn: (d) => {
                  const old = b.alts[v].name;
                  const nv = $("#rw-altname", d).value || old;
                  op(`Renamed to “${nv}”`, {
                    run: () => {
                      b.alts[v].name = nv;
                    },
                    undo: () => {
                      b.alts[v].name = old;
                    },
                    focus: () => ({ k: "fk", key: "altm-" + bid }),
                  });
                },
              },
            ],
          }),
      },
      {
        label: "Add another",
        icon: "add",
        fn: () => {
          const n = b.alts.length;
          op("Added an alternative", {
            run: () => {
              b.alts.push({ name: `Alternative ${n + 1}`, src: "" });
              RS.view[bid] = n;
            },
            undo: () => {
              b.alts.splice(n, 1);
              RS.view[bid] = b.chosen;
            },
            ok: () => b.alts.length === n + 1 && !b.alts[n].src,
            text: "It is not chosen until you choose it.",
            focus: () => ({ k: "b", id: bid, sel: [0, 0] }),
          });
        },
      },
      { label: "Use this one", icon: "select-item", fn: () => useAlt(bid) },
      { sep: true },
      {
        label: `Remove “${b.alts[v].name}”`,
        icon: "delete",
        danger: true,
        fn: () => {
          if (b.alts.length < 2) return;
          const gone = b.alts[v];
          const oldC = b.chosen;
          op(`Removed “${gone.name}”`, {
            run: () => {
              b.alts.splice(v, 1);
              if (b.chosen >= b.alts.length || b.chosen === v) b.chosen = 0;
              else if (b.chosen > v) b.chosen--;
              RS.view[bid] = b.chosen;
            },
            undo: () => {
              b.alts.splice(v, 0, gone);
              b.chosen = oldC;
              RS.view[bid] = v;
            },
            focus: () => ({ k: "b", id: bid }),
          });
        },
      },
    ],
    { label: b.label },
  );
}

/* ---- clicks on the page */
function writeClick(e) {
  const a = e.target.closest("[data-rw]");
  if (!a) {
    if (!e.target.closest(".rw-card") && !e.target.closest(".rw-link"))
      $$(".rw-card").forEach((x) => x.remove());
    return;
  }
  headClick(a, e);
}
function headClick(a) {
  const k = a.dataset.rw;
  if (k === "mode") setMode(a.dataset.v);
  else if (k === "rail") toggleRail();
  else if (k === "share") openShare();
  else if (k === "more") moreMenu(a);
  else if (k === "readas") readAsMenu(a);
  else if (k === "rename-book") renameBook(a);
  else if (k === "grip") {
    RS.caret[a.dataset.bid] = RS.caret[a.dataset.bid] || [0, 0];
    blockMenu(a, a.dataset.bid);
  } else if (k === "node") openNode(a.dataset.id, true);
  else if (k === "alt") browseAlt(a.dataset.bid, +a.dataset.d);
  else if (k === "alt-use") useAlt(a.dataset.bid);
  else if (k === "alt-more") altMenu(a, a.dataset.bid);
  else if (k === "aud") whoCanSee({ bid: a.dataset.bid });
  else if (k === "naud") whoCanSee({ node: RS.node });
  else if (k === "byline") bylineMenu(a);
  else if (k === "slot") slotMenu(a);
  else if (k === "pstyle") pieceStyleMenu(a);
  else if (k === "issue-date")
    dateDialog("The date of this issue", RN(RS.node).date, (v) => {
      const n = RN(RS.node);
      const old = n.date;
      op(`Issue ${n.number}: ${v}`, {
        run: () => {
          n.date = v;
        },
        undo: () => {
          n.date = old;
        },
        text: "Only this issue changes.",
        focus: () => ({ k: "fk", key: "issue-date" }),
      });
    });
  else if (k === "plus") addMenu(a);
  else if (k === "compare-copy") openPlace("compare");
  else if (k === "back-page") {
    RS.place = null;
    rwMain();
    restoreFocus({ k: "b", id: RS.cur });
  } else if (k === "leave-focus") {
    RS.focus = false;
    rwMain();
    restoreFocus(RS.lastF);
  } else if (k === "focus-contents") contentsMenu(a);
  else if (k === "rev-name") nameVersion();
  else if (k === "restore") restoreWords();
  else if (k === "open-issue") {
    RWK().root = a.dataset.id;
    rwRail();
    openNode(a.dataset.id, true);
  } else if (k === "replace") replaceAll();
  else if (k === "hist-view") {
    RS.histView = a.dataset.v;
    rwMain();
    restoreFocus({ k: "fk", key: "hv-" + a.dataset.v });
  } else if (k === "hit") openHit(+a.dataset.i);
  else if (k === "conflict") resolveConflict(a.dataset.v);
  else if (k === "copy-diff") {
    RS.copyDiff = !RS.copyDiff;
    rwMain();
    restoreFocus({ k: "fk", key: "copy-diff" });
  }
}
function addMenu(a) {
  const w = RWK();
  const ch = childWord();
  const isPieceHost = w.id === "crier";
  const addB = (b) =>
    op("Added", {
      silent: true,
      run: () => {
        RN(RS.node).blocks.push(b);
      },
      undo: () => {
        RN(RS.node).blocks.splice(findBlock(b.id).i, 1);
      },
      ok: () => !!findBlock(b.id) && !srcOf(b),
      focus: () => ({ k: "b", id: b.id, sel: [0, 0] }),
    });
  const after =
    RS.node === w.root
      ? [w.root, undefined]
      : (() => {
          const p = parentOfN(RS.node);
          return isPieceHost ? [p.p, p.i + 1] : [RS.node, undefined];
        })();
  openMenu(
    a,
    [
      {
        label: "Text",
        icon: "edit",
        fn: () => addB({ id: newBid(), t: "p", src: "" }),
      },
      {
        label: "Heading",
        icon: "heading",
        fn: () => addB({ id: newBid(), t: "h", lv: 2, src: "" }),
      },
      {
        label: "Picture…",
        icon: "picture",
        fn: () => addB({ id: newBid(), t: "pic", src: "" }),
      },
      { sep: true },
      {
        label: isPieceHost
          ? "A piece, after this one"
          : RS.node === w.root
            ? `A ${ch}`
            : `A ${ch} inside this one`,
        icon: "kind-chapter-add",
        fn: () => addChapter(after[0], after[1]),
      },
      {
        label: "A Scene from elsewhere…",
        icon: "kind-scene",
        fn: () =>
          oneToast({
            title: "Find a Scene to use here",
            text: "It is shared: edits to it change every place that uses it.",
          }),
      },
    ],
    { label: "Add", align: "left" },
  );
}
/* the entry card on a link (M11): by click, or Alt+Enter with the cursor in the link (B5); beside the line, never over it */
function entryCard(name, anchor, takeFocus) {
  $$(".rw-card").forEach((x) => x.remove());
  const en = RW.entries[name] || {
    kind: "Entry",
    icon: "kind-entity",
    app: "Beings",
    lines: ["No details you can see"],
    seen: 1,
  };
  const sc = $("#rw-scroll");
  const r = anchor.getBoundingClientRect(),
    b = sc.getBoundingClientRect();
  const c = document.createElement("div");
  c.className = "rw-card";
  c.setAttribute("role", "dialog");
  c.setAttribute("aria-label", name);
  c.innerHTML = `<div class="kind">${ic(en.icon)}${en.kind}</div><h2>${esc(name)}</h2><ul>${en.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul><div class="t-meta muted">Named ${en.seen} times in this work</div><div class="actions"><button type="button" class="btn">${ic("next")}Open in ${en.app}</button><button type="button" class="btn btn--quiet" data-close-card>Close <kbd class="rw-k">Esc</kbd></button></div>`;
  sc.appendChild(c);
  const below =
    r.bottom + c.offsetHeight + 12 < b.bottom ||
    r.top - c.offsetHeight - 12 < b.top + 56;
  c.style.left =
    Math.max(
      8,
      Math.min(r.left - b.left, sc.clientWidth - c.offsetWidth - 12),
    ) + "px";
  c.style.top =
    (below ? r.bottom + 6 : r.top - c.offsetHeight - 6) -
    b.top +
    sc.scrollTop +
    "px";
  const back = document.activeElement;
  const close = () => {
    c.remove();
    if (takeFocus && back && back.isConnected) {
      back.focus({ preventScroll: true });
      if (back.matches(".rw-text"))
        paintField(back, RS.caret[back.dataset.bid]);
    }
  };
  if (takeFocus) {
    if (back && back.matches(".rw-text"))
      RS.caret[back.dataset.bid] = selIn(back);
    c.querySelector("button").focus();
  }
  c.addEventListener("mousedown", (e) => {
    if (!takeFocus) e.preventDefault();
  });
  c.addEventListener("click", (e) => {
    if (e.target.closest("[data-close-card]")) close();
    else if (e.target.closest(".btn"))
      oneToast({ title: `Opens ${name} in ${en.app}` });
  });
  c.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    }
  });
  RS.cardClose = close;
}

/* ---- a newspaper piece: byline, place on the page, style (F8, decision 2) */
function nodeOp(title, n, key, v, focusKey) {
  const old = n[key];
  op(title, {
    run: () => {
      n[key] = v;
    },
    undo: () => {
      n[key] = old;
    },
    ok: () => n[key] === v,
    text: "Read shows it.",
    focus: () => ({ k: "fk", key: focusKey }),
  });
}
function bylineMenu(a) {
  const n = RN(RS.node);
  const beings = Object.entries(RW.entries)
    .filter(([, v]) => v.kind === "Being")
    .map(([k]) => k);
  openMenu(
    a,
    [
      { label: "Who wrote it, in the world", heading: true },
      ...beings.map((k) => ({
        label: k,
        check: n.byline === k,
        fn: () => nodeOp(`By ${k}`, n, "byline", k, "byline"),
      })),
      {
        label: "A friend of the paper",
        check: n.byline === "A friend of the paper",
        fn: () =>
          nodeOp(
            "By a friend of the paper",
            n,
            "byline",
            "A friend of the paper",
            "byline",
          ),
      },
      { sep: true },
      {
        label: "No byline",
        check: !n.byline,
        fn: () => nodeOp("No byline", n, "byline", "", "byline"),
      },
    ],
    { label: "Byline", align: "left" },
  );
}
const SLOTS = [
  ["Lead", "Two columns wide, at the top"],
  ["Column", "One column"],
  ["Box", "One column, ruled round"],
  ["Full width", "Across the page"],
];
function slotMenu(a) {
  const n = RN(RS.node);
  openMenu(
    a,
    [
      { label: "On the page (pieces flow in outline order)", heading: true },
      ...SLOTS.map(([s, d]) => ({
        label: `${s}: ${d}`,
        check: n.slot === s,
        fn: () => nodeOp(`On the page: ${s}`, n, "slot", s, "slot"),
      })),
    ],
    { label: "On the page", align: "left" },
  );
}
function pieceStyleMenu(a) {
  const n = RN(RS.node);
  openMenu(
    a,
    [
      ["Plain", "Plain"],
      ["Gossip", "Gossip: italic, chatty"],
      ["Notice", "Notice: small, set close"],
    ].map(([s, l]) => ({
      label: l,
      check: n.style === s,
      fn: () => nodeOp(`Style: ${s}`, n, "style", s, "pstyle"),
    })),
    { label: "Style of this piece", align: "left" },
  );
}
function renameBook(a) {
  const w = RWK();
  const root = RN(w.root);
  openDialog({
    title: w.id === "crier" ? "Rename the newspaper" : "Name this book",
    body: `<input class="input" id="rw-bookname" value="${esc(w.fresh ? "" : w.title)}" placeholder="${esc(w.title)}" aria-label="Title" data-autofocus style="width:100%"><p class="t-meta muted">It shows on Home, in Read and on the title page.</p>`,
    actions: [
      { label: "Cancel" },
      {
        label: "Save",
        kind: "primary",
        fn: (d) => {
          const v = $("#rw-bookname", d).value.trim();
          if (!v) return;
          const old = w.title,
            oldR = root.title,
            fresh = w.fresh;
          op(`Named “${v}”`, {
            run: () => {
              w.title = v;
              if (w.id !== "crier") root.title = v;
              w.fresh = false;
            },
            undo: () => {
              w.title = old;
              root.title = oldR;
              w.fresh = fresh;
            },
            focus: () => ({ k: "fk", key: "crumb" }),
          });
        },
      },
    ],
  });
}
function dateDialog(title, val, onSave) {
  const m = /^(\w+), (\d+) (\w+), (\d+)$/.exec(val || "") || [];
  const days = [
    "Firstday",
    "Secondday",
    "Thirdday",
    "Fourthday",
    "Fifthday",
    "Sixthday",
    "Restday",
  ];
  const months = [
    "Thawmonth",
    "Seedmonth",
    "Highsun",
    "Reaping",
    "Leaffall",
    "Deepwinter",
  ];
  openDialog({
    title,
    body: `<p class="t-meta muted" style="margin-top:0">In the world’s own calendar.</p><div class="rw-date"><label>Day of the week<select class="input" id="rw-dw">${days.map((d) => `<option ${d === m[1] ? "selected" : ""}>${d}</option>`).join("")}</select></label><label>Day<input class="input" id="rw-dd" type="number" min="1" max="40" value="${m[2] || 15}"></label><label>Month<select class="input" id="rw-dm">${months.map((d) => `<option ${d === (m[3] || "Reaping") ? "selected" : ""}>${d}</option>`).join("")}</select></label><label>Year<input class="input" id="rw-dy" type="number" value="${m[4] || 1347}"></label></div>`,
    actions: [
      { label: "Cancel" },
      {
        label: "Save",
        kind: "primary",
        fn: (d) =>
          onSave(
            `${$("#rw-dw", d).value}, ${$("#rw-dd", d).value} ${$("#rw-dm", d).value}, ${$("#rw-dy", d).value}`,
          ),
      },
    ],
  });
}

/* ---------------------------------------------------------------- the rail: Word's navigation pane, driven by keys */
function rwRail(keepFocus) {
  const el = $("#rw-rail");
  if (!el) return;
  const focused =
    document.activeElement && document.activeElement.closest(".rw-row")
      ? document.activeElement.dataset.id
      : null;
  const w = RWK();
  const nums = numbers(w.root);
  const row = (id, depth) => {
    const n = RN(id);
    const aud = n.aud
      ? `<span class="rw-lock" title="${esc(audName(n.aud))}"><span class="visually-hidden">, ${esc(audName(n.aud))}</span>${ic("private")}</span>`
      : "";
    const kids = n.children.length
      ? `<ul role="group">${n.children.map((c) => row(c, depth + 1)).join("")}</ul>`
      : "";
    return `<li role="none"><div class="rw-row" role="treeitem" aria-level="${depth}" ${n.children.length ? 'aria-expanded="true"' : ""} tabindex="${id === RS.node ? 0 : -1}" data-id="${id}" draggable="true" ${id === RS.node ? 'aria-current="page"' : ""}><span class="n">${esc(nums[id] || "")}</span><span class="t">${esc(n.title)}</span>${n.shared ? `<span class="rw-lock" title="Shared Scene"><span class="visually-hidden">, shared</span>${ic("kind-telling")}</span>` : ""}${aud}<span class="w">${fmtN(ownWords(id))}</span><button type="button" class="more" tabindex="-1" data-rowmenu="${id}" aria-label="More for ${esc(n.title)}" data-keep-open>${ic("more")}</button></div>${kids}</li>`;
  };
  const ed = RN(w.root);
  el.innerHTML = `<h2><span class="grow">Outline</span><button type="button" class="icon-btn" data-railclose aria-label="Hide the outline (${modKey} \\)">${ic("layout-inspect")}</button></h2>
    <ul class="rw-tree" role="tree" aria-label="Outline of ${esc(w.title)}"><li role="none"><div class="rw-row rw-root" role="treeitem" aria-level="1" aria-expanded="true" tabindex="${RS.node === w.root ? 0 : -1}" data-id="${w.root}" ${RS.node === w.root ? 'aria-current="page"' : ""}><span class="t">${esc(w.title)}</span>${ed.number ? `<span class="w">Issue ${ed.number}</span>` : ""}<button type="button" class="more" tabindex="-1" data-rowmenu="${w.root}" aria-label="More for ${esc(w.title)}" data-keep-open>${ic("more")}</button></div>
    <ul role="group">${ed.children.map((c) => row(c, 2)).join("")}</ul></li></ul>`;
  if (keepFocus && focused) {
    const f = $(`.rw-row[data-id="${focused}"]`, el);
    if (f) f.focus({ preventScroll: true });
  }
  el.onclick = railClick;
  el.onkeydown = railKeys;
  let dragId = null;
  el.ondragstart = (e) => {
    const r = e.target.closest(".rw-row[data-id]");
    if (!r || r.classList.contains("rw-root")) return;
    dragId = r.dataset.id;
    r.setAttribute("data-dragging", "");
    e.dataTransfer.setData("text/rw-node", dragId);
  };
  el.ondragend = () =>
    $$(".rw-row", el).forEach((r) => {
      r.removeAttribute("data-dragging");
      r.removeAttribute("data-drop");
    });
  el.ondragover = (e) => {
    const r = e.target.closest(".rw-row[data-id]");
    if (!r || !dragId || r.dataset.id === dragId) return;
    e.preventDefault();
    const bx = r.getBoundingClientRect();
    const y = (e.clientY - bx.top) / bx.height;
    $$(".rw-row", el).forEach((x) => x.removeAttribute("data-drop"));
    r.dataset.drop = r.classList.contains("rw-root")
      ? "inside"
      : y < 0.3
        ? "before"
        : y > 0.7
          ? "after"
          : "inside";
  };
  el.ondrop = (e) => {
    const r = e.target.closest(".rw-row[data-drop]");
    if (!r || !dragId) return;
    e.preventDefault();
    placeNode(dragId, r.dataset.id, r.dataset.drop);
    dragId = null;
  };
}
/* move a node and undo it: undo only while it is still where this step put it */
function nodeMove(title, id, put, o = {}) {
  const from = parentOfN(id);
  let to = null;
  op(title, {
    text: "Only its place changed: its words are as they were.",
    ...o,
    run: () => {
      const p = parentOfN(id);
      RN(p.p).children.splice(p.i, 1);
      put();
      to = parentOfN(id);
    },
    undo: () => {
      const p = parentOfN(id);
      RN(p.p).children.splice(p.i, 1);
      RN(from.p).children.splice(
        Math.min(from.i, RN(from.p).children.length),
        0,
        id,
      );
    },
    ok: () => {
      const p = parentOfN(id);
      return p && to && p.p === to.p && p.i === to.i;
    },
    focus: () => ({ k: "row", id }),
    undoFocus: () => ({ k: "row", id }),
  });
}
function placeNode(id, target, where) {
  if (insideN(target, id)) {
    oneToast({
      kind: "error",
      title: "Not moved",
      text: `A ${childWord()} cannot go inside itself.`,
    });
    return;
  }
  nodeMove(`Moved “${RN(id).title}”`, id, () => {
    if (where === "inside") RN(target).children.push(id);
    else {
      const t = parentOfN(target);
      RN(t.p).children.splice(t.i + (where === "after" ? 1 : 0), 0, id);
    }
  });
}
function railClick(e) {
  if (e.target.closest("[data-railclose]")) {
    toggleRail();
    return;
  }
  const m = e.target.closest("[data-rowmenu]");
  if (m) {
    e.stopPropagation();
    rwRowMenu(m, m.dataset.rowmenu);
    return;
  }
  const r = e.target.closest(".rw-row[data-id]");
  if (r) openNode(r.dataset.id, true);
}
function rwRowMenu(anchor, id) {
  const w = RWK();
  const ch = childWord();
  RS.lastF = { k: "row", id };
  if (id === w.root) {
    openMenu(
      anchor,
      [
        {
          label: `Add a ${ch}`,
          icon: "kind-chapter-add",
          fn: () => addChapter(id),
        },
        {
          label:
            w.id === "crier"
              ? "Open the issue’s page (date, number)"
              : "Open the book’s page",
          icon: "next",
          fn: () => openNode(id, true),
        },
        {
          label: "Numbering and contents…",
          icon: "list-numbered",
          fn: () => openPlace("settings"),
        },
        ...(w.id === "crier"
          ? [
              {
                label: "New issue from this one",
                icon: "copy",
                fn: () => newIssue(),
              },
              ...(w.editions.length
                ? [
                    { sep: true },
                    { label: "Issues", heading: true },
                    ...w.editions.map((e) => ({
                      label: RN(e).title,
                      check: e === w.root,
                      fn: () => {
                        w.root = e;
                        openNode(e, true);
                      },
                    })),
                  ]
                : []),
            ]
          : [
              {
                label: "Editions…",
                icon: "kind-edition",
                fn: () => openPlace("settings"),
              },
            ]),
      ],
      { label: w.title, align: "left" },
    );
    return;
  }
  const p = parentOfN(id);
  openMenu(
    anchor,
    [
      {
        label: "Open",
        icon: "next",
        kbd: "Enter",
        fn: () => openNode(id, true),
      },
      {
        label: "Move up",
        icon: "up",
        kbd: "Alt ↑",
        fn: () => railMove(id, -1),
      },
      {
        label: "Move down",
        icon: "down",
        kbd: "Alt ↓",
        fn: () => railMove(id, 1),
      },
      {
        label: "Nest under the one above",
        icon: "indent",
        kbd: "Alt →",
        fn: () => railNest(id),
      },
      {
        label: "Lift out one level",
        icon: "outdent",
        kbd: "Alt ←",
        fn: () => railLift(id),
      },
      {
        label: "Join with the one above…",
        icon: "join",
        kbd: `${modKey} J`,
        fn: () => railJoin(id),
      },
      {
        label: `Add a ${ch} after`,
        icon: "kind-chapter-add",
        fn: () => addChapter(p.p, p.i + 1),
      },
      ...(laterOn()
        ? [
            {
              label: "Who can see this…",
              icon: "private",
              fn: () => {
                RS.node = id;
                whoCanSee({ node: id });
              },
            },
          ]
        : []),
      { sep: true },
      {
        label: "Take out of the outline (keeps the text)",
        icon: "unassign",
        danger: true,
        fn: () => {
          const at = parentOfN(id);
          op(`Took “${RN(id).title}” out of the outline`, {
            run: () => {
              const q = parentOfN(id);
              RN(q.p).children.splice(q.i, 1);
              if (RS.node === id || insideN(RS.node, id)) RS.node = at.p;
            },
            undo: () => {
              RN(at.p).children.splice(
                Math.min(at.i, RN(at.p).children.length),
                0,
                id,
              );
            },
            ok: () => !parentOfN(id),
            text: `Its text is kept, as a ${ch} on its own you can find from Home.`,
            focus: () => ({
              k: "row",
              id: RN(at.p).children[Math.max(0, at.i - 1)] || at.p,
            }),
            undoFocus: () => ({ k: "row", id }),
          });
        },
      },
    ],
    { label: RN(id).title, align: "left" },
  );
}
function addChapter(parent, at) {
  const id = newNid();
  const bid = newBid();
  const ch = childWord();
  const sheet = isSmall() && RS.rail === "open";
  op(`Added a ${ch}`, {
    run: () => {
      RW.nodes[id] = {
        title: `Untitled ${ch}`,
        kind: ch === "piece" ? "scene" : "chapter",
        children: [],
        blocks: [{ id: bid, t: "p", src: "" }],
        ...(ch === "piece"
          ? { slot: "Column", style: "Plain", byline: "" }
          : {}),
      };
      RN(parent).children.splice(
        at === undefined ? RN(parent).children.length : at,
        0,
        id,
      );
      RS.node = id;
    },
    undo: () => {
      const p = parentOfN(id);
      if (p) RN(p.p).children.splice(p.i, 1);
      delete RW.nodes[id];
      if (RS.node === id) RS.node = parent;
    },
    ok: () =>
      RW.nodes[id] &&
      !RN(id).children.length &&
      RN(id).blocks.every((b) => !srcOf(b)) &&
      RN(id).title === `Untitled ${ch}`,
    text: sheet
      ? "Its row is selected: Enter opens it to type its title."
      : "Type its title.",
    focus: () => (sheet ? { k: "row", id } : { k: "title" }),
  });
  if (!sheet)
    setTimeout(() => {
      const t = $("[data-rw-title]");
      if (t) {
        const r = document.createRange();
        r.selectNodeContents(t);
        getSelection().removeAllRanges();
        getSelection().addRange(r);
      }
    }, 30);
}
function newIssue() {
  const w = RWK();
  const from = RN(w.root);
  const n = (from.number || 0) + 1;
  const id = `crier-${n}`;
  const oldRoot = w.root;
  const copied = [];
  op(`Issue ${n} made from Issue ${from.number}`, {
    run: () => {
      const kids = from.children.map((c) => {
        if (RN(c).shared) return c;
        const nid = newNid();
        RW.nodes[nid] = {
          ...JSON.parse(JSON.stringify(RN(c))),
          blocks: RN(c).blocks.map((b) => ({
            ...JSON.parse(JSON.stringify(b)),
            id: newBid(),
          })),
        };
        copied.push(nid);
        return nid;
      });
      RW.nodes[id] = {
        title: `Issue ${n}`,
        kind: "edition",
        number: n,
        date: "",
        children: kids,
        blocks: [],
      };
      w.editions.push(id);
      w.root = id;
      RS.node = id;
    },
    undo: () => {
      w.root = oldRoot;
      w.editions.splice(w.editions.indexOf(id), 1);
      copied.forEach((c) => delete RW.nodes[c]);
      delete RW.nodes[id];
      RS.node = oldRoot;
    },
    ok: () => !!RW.nodes[id],
    text: `Shared with Issue ${from.number}: the masthead. Copied: ${from.children.filter((c) => !RN(c).shared).length} pieces, which you can change without touching Issue ${from.number}. It starts private. Set its date here. Issue ${from.number} stays as it was: the issue’s ⋯ in the outline lists every issue.`,
    focus: () => ({ k: "fk", key: "issue-date" }),
  });
}
function railMove(id, d) {
  const p = parentOfN(id);
  const to = p.i + d;
  if (to < 0 || to >= RN(p.p).children.length) {
    say(d < 0 ? "Already first" : "Already last");
    return;
  }
  nodeMove(`Moved “${RN(id).title}” ${d < 0 ? "up" : "down"}`, id, () => {
    RN(p.p).children.splice(to, 0, id);
  });
}
function railNest(id) {
  const p = parentOfN(id);
  if (p.i === 0) {
    oneToast({ title: "Nothing above to nest under" });
    return;
  }
  const above = RN(p.p).children[p.i - 1];
  nodeMove(`Nested “${RN(id).title}” under “${RN(above).title}”`, id, () => {
    RN(above).children.push(id);
  });
}
function railLift(id) {
  const p = parentOfN(id);
  const gp = parentOfN(p.p);
  if (!gp) {
    oneToast({ title: "Already at the top level" });
    return;
  }
  nodeMove(`Lifted “${RN(id).title}” out one level`, id, () => {
    const g = parentOfN(p.p);
    RN(g.p).children.splice(g.i + 1, 0, id);
  });
}
function railJoin(id) {
  const p = parentOfN(id);
  const ch = childWord();
  if (p.i === 0) {
    oneToast({
      kind: "error",
      title: "Not joined",
      text: `“${RN(id).title}” is the first in its level: there is nothing above it to join with.`,
    });
    return;
  }
  const above = RN(p.p).children[p.i - 1];
  const shared = [id, above].find((x) => RN(x).shared);
  if (shared) {
    oneToast({
      kind: "error",
      title: "Not joined",
      text: `“${RN(shared).title}” is a Scene used in other places. Joining would change them too.`,
    });
    return;
  }
  openDialog({
    title: `Join “${esc(RN(id).title)}” into “${esc(RN(above).title)}”?`,
    body: `<p style="margin-top:0">Its text and pictures move to the end of “${esc(RN(above).title)}”, in the same order. Its notes and history stay with it, and links to it lead to the joined text.</p>`,
    actions: [
      { label: "Cancel" },
      {
        label: "Join",
        kind: "primary",
        auto: true,
        fn: () => {
          const moved = RN(id).blocks.map((b) => b.id),
            kids = RN(id).children.slice(),
            nb = RN(above).blocks.length,
            nc = RN(above).children.length;
          const node = RN(id);
          op(`Joined “${RN(id).title}” into “${RN(above).title}”`, {
            pending: null,
            run: () => {
              RN(above).blocks.push(...node.blocks);
              RN(above).children.push(...node.children);
              const q = parentOfN(id);
              RN(q.p).children.splice(q.i, 1);
              node.blocks = [];
              node.children = [];
              if (RS.node === id) RS.node = above;
            },
            undo: () => {
              node.blocks = RN(above).blocks.splice(nb);
              node.children = RN(above).children.splice(nc);
              RN(p.p).children.splice(
                Math.min(p.i, RN(p.p).children.length),
                0,
                id,
              );
            },
            ok: () =>
              RN(above)
                .blocks.slice(nb)
                .map((b) => b.id)
                .join() === moved.join() &&
              RN(above).children.slice(nc).join() === kids.join(),
            text: "The version before the join is in History.",
            focus: () => ({ k: "row", id: above }),
            undoFocus: () => ({ k: "row", id }),
          });
        },
      },
    ],
  });
}
function railKeys(e) {
  const r = e.target.closest(".rw-row[data-id]");
  if (!r) return;
  const id = r.dataset.id;
  const mod = e.ctrlKey || e.metaKey;
  const root = r.classList.contains("rw-root");
  const rows = $$(".rw-row[data-id]", $("#rw-rail"));
  const i = rows.indexOf(r);
  const focusRow = (x) => {
    if (!x) return;
    rows.forEach((y) => (y.tabIndex = -1));
    x.tabIndex = 0;
    x.focus();
  };
  if (e.altKey && !root && e.key === "ArrowUp") {
    e.preventDefault();
    railMove(id, -1);
  } else if (e.altKey && !root && e.key === "ArrowDown") {
    e.preventDefault();
    railMove(id, 1);
  } else if (e.altKey && !root && e.key === "ArrowRight") {
    e.preventDefault();
    railNest(id);
  } else if (e.altKey && !root && e.key === "ArrowLeft") {
    e.preventDefault();
    railLift(id);
  } else if (mod && !root && e.key.toLowerCase() === "j") {
    e.preventDefault();
    railJoin(id);
  } else if (e.key === "ArrowDown") {
    e.preventDefault();
    focusRow(rows[i + 1]);
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    focusRow(rows[i - 1]);
  } else if (e.key === "Home") {
    e.preventDefault();
    focusRow(rows[0]);
  } else if (e.key === "End") {
    e.preventDefault();
    focusRow(rows[rows.length - 1]);
  } else if (e.key === "Enter") {
    e.preventDefault();
    openNode(id, true);
  } else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
    e.preventDefault();
    rwRowMenu($(".more", r), id);
  }
}
function openNode(id, focusText) {
  clearErrors();
  RS.node = id;
  RS.place = null;
  RS.cur = null;
  if (isSmall() && RS.rail === "open") RS.rail = "closed";
  const rw = $("#rw");
  if (rw) rw.dataset.rail = RS.rail;
  rwRail();
  rwMain();
  $("#rw-scroll").scrollTop = 0;
  if (RS.mode === "read") {
    const h = $(`[data-anchor="${id}"]`);
    if (h) jumpTo(h);
  }
  S.meta = metaRW();
  updateStatus();
  if (focusText) {
    const b = RN(id).blocks[0];
    restoreFocus(
      RS.mode === "read"
        ? { k: "fk", key: "anchor-" + id }
        : b
          ? { k: "b", id: b.id, sel: RS.caret[b.id] || [0, 0] }
          : { k: "title" },
    );
  }
}
function toggleRail(silent) {
  RS.rail = RS.rail === "open" ? "closed" : "open";
  $("#rw").dataset.rail = RS.rail;
  rwMain();
  if (RS.rail === "open" && !silent) {
    const r = $('.rw-row[aria-current="page"]') || $(".rw-row");
    if (r) setTimeout(() => r.focus(), 60);
  } else if (!silent)
    restoreFocus(
      isSmall()
        ? { k: "fk", key: "outline" }
        : RS.lastF && RS.lastF.k !== "row"
          ? RS.lastF
          : { k: "fk", key: "outline" },
    );
}
/* below the desktop step the outline and Details are sheets: a scrim, Esc closes, the page behind is inert (A7) */
function sheets() {
  const rw = $("#rw");
  if (!rw) return;
  const railSheet = RS.rail === "open" && isSmall();
  const inspSheet = RS.insp && W() <= 1199;
  const on = railSheet || inspSheet;
  const scrim = $("#rw-scrim");
  scrim.hidden = !on;
  $("#rw-scroll").inert = on;
  if ($("#rw-rail")) $("#rw-rail").inert = RS.rail !== "open" || inspSheet;
  if ($("#rw-insp")) $("#rw-insp").inert = !RS.insp;
  scrim.onclick = () => {
    if (inspSheet) toggleInsp();
    else toggleRail();
  };
}

/* ---------------------------------------------------------------- the head's menus and dialogs */
function moreMenu(a) {
  const w = RWK();
  openMenu(
    a,
    [
      {
        label: RS.focus ? "Leave focus" : "Focus",
        icon: "focus-mode",
        kbd: `${modKey} Shift F`,
        fn: () => toggleFocus(),
      },
      {
        label: "Details",
        icon: "layout-inspect",
        kbd: `${modKey} Alt I`,
        fn: () => toggleInsp(),
      },
      {
        label: RS.source ? "Show formatted" : "Show the source",
        icon: "code",
        kbd: `${modKey} /`,
        fn: () => toggleSource(),
      },
      {
        label: "Show markup in the paragraph you write in",
        icon: "code",
        check: RS.markup === "paragraph",
        fn: () => {
          RS.markup = RS.markup === "paragraph" ? "caret" : "paragraph";
          oneToast({
            title:
              RS.markup === "paragraph"
                ? "Markup shows in the paragraph you write in"
                : "Markup shows only where the cursor is",
          });
          restoreFocus(RS.lastF);
        },
      },
      { sep: true },
      {
        label: "Find…",
        icon: "search",
        kbd: `${modKey} F`,
        fn: () => openFind(),
      },
      {
        label: "Replace…",
        icon: "search",
        kbd: `${modKey} H`,
        fn: () => openFind(true),
      },
      {
        label: "History and compare…",
        icon: "history",
        fn: () => openPlace("history"),
      },
      { sep: true },
      ...(laterOn()
        ? [{ label: "Look…", icon: "appearance", fn: () => lookDialog() }]
        : []),
      {
        label: "Contents and numbering…",
        icon: "list-numbered",
        fn: () => openPlace("settings"),
      },
      {
        label: "Print…",
        icon: "export",
        kbd: `${modKey} P`,
        fn: () => printDialog(),
      },
      { label: "Export…", icon: "export", fn: () => exportDialog() },
      {
        label: `Share “${w.title}”…`,
        icon: "visibility",
        fn: () => openShare(),
      },
    ],
    { label: "More" },
  );
}
function readersSelect(id, def) {
  return `<select class="input" id="${id}">${Object.entries(RW.readers)
    .filter(([k]) => k !== "gm")
    .map(
      ([k, r]) =>
        `<option value="${k}" ${k === def ? "selected" : ""}>${esc(k === "you" ? "You, with every passage" : r.name)}</option>`,
    )
    .join("")}</select>`;
}
const defaultReader = () =>
  RS.mode === "read" && RS.readAs !== "you"
    ? RS.readAs
    : RWK().share[0] || "you";
function printDialog() {
  openDialog({
    title: "Print",
    body: `<p class="t-meta muted" style="margin-top:0">As Read shows it, with its look, for the reader you choose. Passages for other people are left out, and nothing shows they are missing.</p><div class="rw-form"><label>For${readersSelect("rw-pfor", defaultReader())}</label><label>Paper<select class="input"><option>A4</option><option>US Letter</option><option>A5</option></select></label><label>Margins<select class="input"><option>Normal</option><option>Narrow</option><option>Wide</option></select></label><label class="rw-opt"><input type="checkbox" ${RWK().look === "front" ? "" : "checked"}> Page numbers and running heads</label></div>`,
    actions: [
      { label: "Cancel" },
      {
        label: "Print…",
        kind: "primary",
        fn: (d) => {
          // Print what Read shows, for that reader: switch to Read, then the browser prints it.
          const r = $("#rw-pfor", d).value;
          const back = { mode: RS.mode, readAs: RS.readAs };
          RS.mode = "read";
          RS.readAs = r;
          RS.place = null;
          rwMain();
          setTimeout(() => {
            window.print();
            RS.mode = back.mode;
            RS.readAs = back.readAs;
            rwMain();
          }, 50);
        },
      },
    ],
  });
}
function exportDialog() {
  const w = RWK();
  openDialog({
    title: `Export “${esc(w.title)}”`,
    body: `<div class="rw-opts" role="radiogroup" aria-label="Format">${[
      ["docx", "Word document", "As Read shows it, look included"],
      ["pdf", "PDF", "As Read shows it, look included"],
      ["md", "Markdown", "Text and headings; the look is left out"],
      [
        "src",
        "LorenzoScript source and pictures, as files",
        "Every byte, one file per chapter, ready for Pandoc or to bring back in",
      ],
      ["zip", "Plain text files, in a ZIP", "Text only"],
    ]
      .map(
        ([v, l, n], i) =>
          `<label class="rw-opt"><input type="radio" name="fmt" value="${v}" ${i === 0 ? "checked" : ""}><span><span>${l}</span><span class="t-meta muted">${n}</span></span></label>`,
      )
      .join("")}</div>
    <div class="rw-form"><label>For${readersSelect("rw-efor", defaultReader())}</label>${w.editions ? `<label>Edition<select class="input">${w.editions.map((e) => `<option ${e === w.root ? "selected" : ""}>${esc(RN(e).title)}</option>`).join("")}</select></label>` : '<label>Edition<select class="input"><option>The only edition</option></select></label>'}</div>`,
    actions: [
      { label: "Cancel" },
      {
        label: "Export",
        kind: "primary",
        fn: (d) => {
          const r = $("#rw-efor", d).value;
          oneToast({
            title: "Exported",
            text: `For ${RD(r).name}. The file is in your downloads.`,
          });
        },
      },
    ],
  });
}
function lookDialog() {
  const w = RWK();
  const looks = [
    [
      "plain",
      "Plain",
      "Your words, nothing added. Notes at the end of each chapter.",
    ],
    [
      "book",
      "Book",
      "A title page, centred headings, a drop capital. Notes at the end of each chapter.",
    ],
    [
      "tome",
      "Tome",
      "An old book: small capitals, ruled headings with an ornament, notes in the margin.",
    ],
    ["scroll", "Scroll", "One long column, no breaks between chapters."],
    [
      "front",
      "Newspaper",
      "A masthead with the issue’s date, pieces in columns by their place on the page.",
    ],
  ];
  openDialog({
    title: "Look",
    wide: true,
    body: `<p class="t-meta muted" style="margin-top:0">How Read and print show “${esc(w.title)}”. The page you write on stays plain.</p><div class="rw-looks" role="radiogroup" aria-label="Look">${looks.map(([v, l, d]) => `<label class="rw-look"><input type="radio" name="look" value="${v}" ${w.look === v ? "checked" : ""}><span class="pv" data-look="${v}" aria-hidden="true"><b>${v === "front" ? "THE CRIER" : "Chapter One"}</b><i>The ferry left an hour before light, as it always had.</i></span><span><span class="t-sub">${l}</span><span class="t-meta muted">${d}</span></span></label>`).join("")}</div>`,
    actions: [
      { label: "Cancel" },
      {
        label: "Use this look",
        kind: "primary",
        fn: (d) => {
          const v = $('input[name="look"]:checked', d).value;
          const old = w.look;
          if (v === old) return;
          op(`Look: ${looks.find((x) => x[0] === v)[1]}`, {
            run: () => {
              w.look = v;
              RS.mode = "read";
            },
            undo: () => {
              w.look = old;
            },
            text: "Read and print show it.",
            focus: () => null,
          });
        },
      },
    ],
  });
}
function openShare() {
  const w = RWK();
  const val = !w.share.length
    ? "only"
    : w.share[0] === "table"
      ? "table"
      : "some";
  openDialog({
    title: `Share “${esc(w.title)}”`,
    label: "Share",
    body: `<h3 class="t-sub" style="margin:0 0 var(--s-2)">Who can read it</h3><div class="rw-opts" role="radiogroup" aria-label="Who can read it">
    <label class="rw-opt"><input type="radio" name="share" value="only" ${val === "only" ? "checked" : ""}><span><span>Only you</span></span></label>
    <label class="rw-opt"><input type="radio" name="share" value="table" ${val === "table" ? "checked" : ""}><span><span>Everyone at the table</span><span class="t-meta muted">${RD(
      "table",
    )
      .members.map((m) => `${RD(m).name} (${RD(m).note})`)
      .join(", ")}</span></span></label>
    <label class="rw-opt"><input type="radio" name="share" value="some" ${val === "some" ? "checked" : ""}><span><span>Some of them</span><span class="t-meta muted">Choose people or groups</span></span></label></div>
    <p class="t-meta muted">Passages marked for fewer people stay hidden from everyone else.</p>
    <h3 class="t-sub" style="margin:var(--s-4) 0 var(--s-2)">People reading to give notes</h3><div class="rw-email"><input class="input" type="email" placeholder="Their email" aria-label="Reviewer email"><button type="button" class="btn">Add</button></div>
    <p class="t-meta muted">They read this edition and write notes only they and you can see. Editing is not live: if two people change the same text, each chooses which version to keep.</p>`,
    actions: [
      { label: "Cancel" },
      {
        label: "Done",
        kind: "primary",
        fn: (d) => {
          const v = $('input[name="share"]:checked', d).value;
          const old = w.share;
          const nv = v === "only" ? [] : v === "table" ? ["table"] : ["mira"];
          op(
            nv.length
              ? `Shared with ${shareWords({ share: nv })}`
              : "Only you can read it",
            {
              run: () => {
                w.share = nv;
              },
              undo: () => {
                w.share = old;
              },
              focus: () => ({ k: "fk", key: "share" }),
            },
          );
        },
      },
    ],
  });
}
function readAsMenu(a) {
  openMenu(
    a,
    [
      { label: "Read it as", heading: true },
      ...Object.entries(RW.readers)
        .filter(([k]) => k !== "gm")
        .map(([k, r]) => ({
          label:
            k === "you"
              ? "You, the author: every passage"
              : r.members
                ? `${r.name}: what all of them can read`
                : r.name,
          icon: r.icon,
          check: RS.readAs === k,
          fn: () => {
            RS.readAs = k;
            rwMain();
            say(`Reading as ${r.name}`);
            restoreFocus({ k: "fk", key: "readas" });
          },
        })),
    ],
    { label: "Reading as" },
  );
}
function contentsMenu(a) {
  const w = RWK();
  const nums = numbers(w.root);
  const all = [];
  const walk = (id, d) =>
    RN(id).children.forEach((c) => {
      all.push([c, d]);
      walk(c, d + 1);
    });
  walk(w.root, 0);
  openMenu(
    a,
    all.map(([c, d]) => ({
      label: `${"  ".repeat(d)}${nums[c] ? nums[c] + "  " : ""}${RN(c).title}`,
      check: c === RS.node,
      fn: () => openNode(c, true),
    })),
    { label: "Contents" },
  );
}
function setMode(m) {
  const d = focusDesc() || RS.lastF;
  if (d && d.k === "b" && d.sel) RS.caret[d.id] = d.sel;
  RS.mode = m;
  RS.place = null;
  const run = () => {
    rwMain();
    restoreFocus(
      d && d.k === "b"
        ? d
        : d && d.k === "fk"
          ? { k: "fk", key: m === "read" ? "m-read" : "m-write" }
          : null,
    );
  };
  if (document.startViewTransition && !reducedMotion())
    document.startViewTransition(run);
  else run();
  say(m === "read" ? "Reading" : "Writing");
}
function toggleFocus() {
  RS.focus = !RS.focus;
  const d = RS.lastF;
  rwMain();
  restoreFocus(d);
  say(RS.focus ? "Focus. Esc leaves it." : "Focus left");
}
function toggleInsp() {
  RS.insp = !RS.insp;
  const d = RS.lastF;
  rwInsp();
  sheets();
  if (RS.insp)
    setTimeout(() => {
      const h = $("#rw-insp [data-inspclose]");
      if (h) h.focus();
    }, 30);
  else restoreFocus(d);
}
function toggleSource() {
  RS.source = !RS.source;
  const d = RS.lastF;
  rwMain();
  restoreFocus(d);
  say(RS.source ? "Source: every paragraph as you wrote it" : "Formatted");
}
function openPlace(p) {
  RS.lastPi = null;
  const d = focusDesc();
  if (d && d.k === "b") RS.caret[d.id] = d.sel;
  RS.place = p;
  rwMain();
  $("#rw-scroll").scrollTop = 0;
  restoreFocus({ k: "fk", key: "place-first" });
}
function openFind(replace) {
  const t = inField() ? document.activeElement : null;
  const s = t ? selIn(t) : null;
  if (t && s && s[0] !== s[1])
    RS.findQ = srcOf(findBlock(t.dataset.bid).b).slice(s[0], s[1]);
  RS.findReplace = !!replace;
  openPlace("find");
  setTimeout(() => {
    const q = $(replace ? "#rw-repl-q" : "#rw-find-q");
    if (q) {
      q.focus();
      q.select();
    }
  }, 20);
}

/* ---------------------------------------------------------------- the inspector (M10, M17) */
function rwInsp(keep) {
  const el = $("#rw-insp");
  if (!el) return;
  el.hidden = !RS.insp;
  if (!RS.insp) return;
  const n = RN(RS.node);
  const own = pageWords();
  const goal = 1500;
  const f = keep ? focusDesc() : null;
  const linked = Object.keys(RW.entries).filter((k) =>
    n.blocks.some((b) => b.t !== "pic" && readSrc(b).includes(`[[${k}`)),
  );
  el.innerHTML = `<h2><span class="grow">Details</span><button type="button" class="icon-btn" data-inspclose aria-label="Close details (Esc)">${ic("close")}</button></h2>
    <section><h3>This text</h3><div class="row"><span class="grow">Description</span><button type="button" class="btn btn--quiet" data-i="desc">Add</button></div><div class="row"><span class="grow">Notes (only you)</span><span class="t-meta muted">2</span></div><div class="row"><span class="grow">Told by</span><button type="button" class="btn btn--quiet" data-i="told">Nobody chosen</button></div><div class="row"><span class="grow">When it happens</span><button type="button" class="btn btn--quiet" data-i="when">${esc(n.when || "Not set")}</button></div><div class="row"><button type="button" class="btn" data-i="names">Check names</button><button type="button" class="btn" data-i="suggest">Suggest dates</button></div></section>
    <section><h3>On this page</h3>${linked.length ? linked.map((k) => `<div class="row">${ic(RW.entries[k].icon)}<span class="grow">${esc(k)}</span><span class="t-meta muted">${RW.entries[k].kind}</span></div>`).join("") : '<p class="t-meta muted">No people or places linked yet. Select a name and choose “This is…”.</p>'}</section>
    <section id="rw-count"><h3>Count and goals</h3><div class="row"><span class="grow">This page</span><b class="num">${fmtN(own)}</b></div><div class="row"><span class="grow">Whole ${RWK().kind === "Book" ? "book" : "work"}</span><b class="num">${fmtN(allWords(RWK().root))}</b></div>
      <div class="row"><span class="grow">Goal for this page</span><span class="num">${fmtN(goal)}</span></div><div class="rw-meter" role="img" aria-label="${Math.min(100, Math.round((own / goal) * 100))}% of the goal"><i style="width:${Math.min(100, Math.round((own / goal) * 100))}%"></i></div>
      <div class="row" style="margin-top:var(--s-2)"><button type="button" class="btn" data-i="goal">${ic("goal")}Start a session goal</button><button type="button" class="btn" data-i="timer">${ic("kind-clock-play")}Timer</button></div><p class="t-meta muted">Goals and the timer are yours, kept in this browser tab.</p></section>
    ${n.copies || n.shared ? `<section><h3>Copies</h3><p>${n.shared ? "Shared with every issue that uses it." : `One of ${RW.copies[n.copies].length} independent copies.`}</p>${n.copies ? `<button type="button" class="btn" data-i="compare">${ic("compare")}Compare copies</button>` : ""}</section>` : ""}`;
  if (f) restoreFocus(f);
  el.onclick = (e) => {
    if (e.target.closest("[data-inspclose]")) {
      toggleInsp();
      return;
    }
    const b = e.target.closest("[data-i]");
    if (!b) return;
    const k = b.dataset.i;
    if (k === "compare") openPlace("compare");
    else if (k === "when")
      dateDialog("When it happens", n.when, (v) => {
        const old = n.when;
        op(`Happens on ${v}`, {
          run: () => {
            n.when = v;
          },
          undo: () => {
            n.when = old;
          },
          focus: () => null,
        });
        rwInsp();
      });
    else if (k === "suggest")
      openDialog({
        title: "Dates this text suggests",
        body: `<p class="t-meta muted" style="margin-top:0">Found in the text and in the entries it links to. Choose one to set “When it happens”.</p><div class="stack-tight">${[
          ["Fourthday, 14 Reaping, 1347", "the date of Issue 14 of the Crier"],
          [
            "Firstday, 3 Seedmonth, 1346",
            "“the spring of 1346”, from Taren Holt",
          ],
        ]
          .map(
            ([d, why]) =>
              `<button type="button" class="btn btn--quiet rw-pick" data-d="${esc(d)}"><span class="grow">${esc(d)}</span><span class="t-meta muted">${esc(why)}</span></button>`,
          )
          .join("")}</div>`,
        actions: [{ label: "Cancel" }],
        init: (d) =>
          d.addEventListener("click", (e) => {
            const p = e.target.closest("[data-d]");
            if (!p) return;
            closeOv();
            const v = p.dataset.d,
              old = n.when;
            op(`Happens on ${v}`, {
              run: () => {
                n.when = v;
              },
              undo: () => {
                n.when = old;
              },
              focus: () => null,
            });
            rwInsp();
          }),
      });
    else oneToast({ title: b.textContent.trim() });
  };
}

/* ---------------------------------------------------------------- Read: the same page, editing off, shaped by the look */
function readHTML() {
  const w = RWK();
  const nums = numbers(w.root);
  const r = laterOn() ? RS.readAs : "you";
  const author = r === "you";
  const ctx = { fn: [], key: "" };
  const notes = () => {
    if (!ctx.fn.length) return "";
    const h = `<ol class="rw-notes" aria-label="Notes">${ctx.fn.map((f, i) => `<li id="fe-${ctx.key}-${i + 1}">${f}</li>`).join("")}</ol>`;
    ctx.fn = [];
    return h;
  };
  const para = (b) => {
    if (b.aud && !laterOn()) return "";
    if (!canSee(b.aud, r)) return "";
    if (b.t === "alt") {
      if (author && laterOn())
        return `<div class="rw-ralt" data-alt="${b.id}" tabindex="-1">${altHead(b, true)}<p>${readLS(srcOf(b), ctx)}</p></div>`;
      return `<p data-bid="${b.id}" tabindex="-1">${readLS(readSrc(b), ctx)}</p>`;
    }
    const inner =
      b.t === "h"
        ? `<h3 data-bid="${b.id}" tabindex="-1">${readLS(b.src, ctx)}</h3>`
        : b.t === "quote" || b.style === "Pull-quote"
          ? `<blockquote class="pull" data-bid="${b.id}" tabindex="-1">${readLS(b.src, ctx)}</blockquote>`
          : b.t === "pic"
            ? `<figure data-bid="${b.id}" tabindex="-1"><div class="art-slot" aria-hidden="true"></div><figcaption>${readLS(b.src, ctx)}</figcaption></figure>`
            : `<p data-bid="${b.id}" tabindex="-1">${readLS(b.src, ctx)}</p>`;
    if (b.aud && author)
      return `<div class="gm"><span class="rw-mark">${ic("private")}${esc(audName(b.aud))}</span>${inner}</div>`;
    return inner;
  };
  const asLine =
    laterOn() && !author
      ? `<div class="reading-as">${ic("eye")}<span>As <b>${esc(RD(r).name)}</b> sees it. Passages for other people are left out.</span></div>`
      : "";
  const share = author
    ? `<div class="reading-as">${ic(w.share.length ? "visibility" : "private")}<span>${
        w.share.length
          ? `${esc(shareWords(w))} can read this${
              w.share[0] === "table"
                ? `: ${RD("table")
                    .members.map((m) => RD(m).name)
                    .join(" and ")}`
                : ""
            }.`
          : "Only you can read this."
      }</span></div>`
    : "";
  let body;
  if (w.look === "front") {
    const ed = RN(w.root);
    const piece = (id) => {
      const n = RN(id);
      if (!canSee(n.aud, r) || (n.aud && !laterOn())) return "";
      ctx.key = id;
      const inner = n.blocks.map(para).join("");
      return `<section class="piece" data-slot="${esc(n.slot || "Column")}" data-style="${esc(n.style || "")}" data-anchor="${id}" data-fk="anchor-${id}" tabindex="-1"><h2>${esc(n.title)}</h2>${n.byline && laterOn() ? `<p class="byline">by ${esc(n.byline)}</p>` : ""}${n.aud && author && laterOn() ? `<span class="rw-mark">${ic("private")}${esc(audName(n.aud))}</span>` : ""}<div class="body">${inner}</div>${notes()}</section>`;
    };
    const mastId = ed.children.find((c) => RN(c).style === "Masthead");
    const mast = mastId ? RN(mastId) : null;
    body = `<div class="rw-paper">${mast ? `<header class="mast" data-anchor="${mastId}" data-fk="anchor-${mastId}" tabindex="-1">${mast.blocks.map((b, i) => (i === 0 ? `<h1 data-bid="${b.id}">${readLS(b.src, ctx)}</h1>` : `<p data-bid="${b.id}">${readLS(b.src, ctx)}</p>`)).join("")}<p class="dateline">${ed.number ? `<span>No. ${ed.number}</span>` : ""}<span>${esc(ed.date || "Date not set")}</span></p></header>` : ""}<div class="np">${ed.children
      .filter((c) => c !== mastId)
      .map(piece)
      .join("")}</div></div>`;
  } else {
    const walk = (id, depth) =>
      RN(id)
        .children.map((c) => {
          if (RN(c).aud && !canSee(RN(c).aud, r)) return "";
          ctx.key = c;
          const head = `<h2 data-anchor="${c}" data-fk="anchor-${c}" tabindex="-1" class="lv${depth}">${nums[c] ? `<span class="n">${esc(numLabel(c, nums))}</span>` : ""}${esc(RN(c).title)}</h2>`;
          const own = RN(c).blocks.map(para).join("");
          return head + own + notes() + walk(c, depth + 1);
        })
        .join("");
    const tp =
      w.look === "book" || w.look === "tome"
        ? `<div class="rw-titlepage"><h1>${esc(w.title)}</h1>${w.author ? `<div class="by">${esc(w.author)}</div>` : ""}</div>`
        : `<h1>${esc(w.title)}</h1>`;
    ctx.key = w.root;
    body = `${tp}${RN(w.root).blocks.map(para).join("")}${notes()}${walk(w.root, 0)}`;
  }
  return `${RS.focus ? "" : headHTML()}<div class="rw-read" data-look="${w.look}"><article tabindex="-1" aria-label="${esc(w.title)}">${RS.focus ? "" : asLine + share}${body}</article></div>`;
}
/* Focus: chrome away; a fixed bar fades in on any touch, pointer move or Tab, and always leads out (F5) */
function focusBar() {
  let fb = $("#rw-focusbar");
  if (!RS.focus) {
    if (fb) fb.remove();
    return;
  }
  if (!fb) {
    fb = document.createElement("div");
    fb.id = "rw-focusbar";
    fb.className = "rw-focusbar";
    $("#rw").appendChild(fb);
    fb.onclick = (e) => {
      const a = e.target.closest("[data-rw]");
      if (a) headClick(a);
    };
  }
  const asChip =
    RS.mode === "read" && RS.readAs !== "you" && laterOn()
      ? `<span class="rw-mark rw-mark--quiet">${ic("eye")}Reading as ${esc(RD(RS.readAs).name)}</span>`
      : "";
  fb.innerHTML = `${asChip}${structured() ? `<button type="button" class="btn btn--quiet" data-rw="focus-contents" data-fk="contents" aria-haspopup="menu" data-keep-open>${ic("list")}Contents</button>` : ""}<button type="button" class="btn" data-rw="leave-focus" data-fk="leave-focus">Leave focus <kbd class="rw-k">Esc</kbd></button>`;
  wake();
}
let idleT = null;
function wake() {
  const fb = $("#rw-focusbar");
  if (!fb) return;
  fb.removeAttribute("data-idle");
  clearTimeout(idleT);
  idleT = setTimeout(() => {
    if (!fb.contains(document.activeElement)) fb.setAttribute("data-idle", "");
  }, 2500);
}
["pointermove", "touchstart", "pointerdown"].forEach((ev) =>
  document.addEventListener(
    ev,
    () => {
      if (RS.focus) wake();
    },
    { passive: true },
  ),
);

function bindReadOrPlace() {
  const sc = $("#rw-scroll");
  sc.onclick = (e) => {
    const fn = e.target.closest(".rw-fn");
    if (fn) {
      const n = $("#" + fn.getAttribute("aria-controls"));
      const open = fn.getAttribute("aria-expanded") !== "true";
      fn.setAttribute("aria-expanded", open);
      n.toggleAttribute("data-open", open);
      return;
    }
    const link = e.target.closest(".rw-link");
    if (link) {
      entryCard(link.dataset.entry, link, true);
      return;
    }
    const pick = e.target.closest("[data-rev]");
    if (pick) {
      RS[pick.dataset.side] = +pick.dataset.rev;
      rwMain();
      restoreFocus({
        k: "fk",
        key: `rev-${pick.dataset.side}-${pick.dataset.rev}`,
      });
      return;
    }
    const a = e.target.closest("[data-rw]");
    if (a) headClick(a, e);
  };
  sc.oninput = (e) => {
    if (e.target.id === "rw-find-q") {
      RS.findQ = e.target.value;
      const r = $("#rw-hits");
      if (r) r.innerHTML = hitsHTML();
    }
    if (e.target.id === "rw-repl-q") RS.replQ = e.target.value;
  };
  sc.onchange = (e) => {
    const s = e.target.closest("select[data-pick]");
    if (s) {
      RS[s.dataset.pick] = +s.value;
      rwMain();
      restoreFocus({ k: "fk", key: "sel-" + s.dataset.pick });
    }
  };
  sc.onkeydown = (e) => {
    if (e.target.id === "rw-find-q" && e.key === "Enter") {
      e.preventDefault();
      openHit(0);
    }
    if (e.target.id === "rw-revname" && e.key === "Enter") {
      e.preventDefault();
      saveVersionName(e.target.value);
    }
  };
  document.onselectionchange = null;
  if (RS.place === "history") {
    const btn = $('[data-rw="restore"]');
    const upd = () => {
      const s = getSelection();
      const ok =
        s.rangeCount &&
        !s.isCollapsed &&
        $("#rw-old") &&
        $("#rw-old").contains(s.anchorNode);
      if (btn)
        setDisabled(
          btn,
          !ok && typeof RS.lastPi !== "number",
          "Select words in the older version first",
        );
    };
    RS.selWatch = upd;
    upd();
  }
  if (RS.mode === "read" && !RS.place) {
    const h = $(`[data-anchor="${RS.node}"]`);
    if (h && RS.node !== RWK().root) requestAnimationFrame(() => jumpTo(h));
  }
}
document.addEventListener("selectionchange", () => {
  if (cur().name === "w" && inField() && !rfStrong) {
    const t = document.activeElement;
    const s = selIn(t);
    if (s) {
      RS.lastF = { k: "b", id: t.dataset.bid, sel: s };
      RS.caret[t.dataset.bid] = s;
    }
  }
  if (RS.selWatch && RS.place === "history") RS.selWatch();
  clearTimeout(window.__rwSel);
  window.__rwSel = setTimeout(() => {
    if (cur().name === "w") showFloat();
  }, 120);
});

/* ---------------------------------------------------------------- places: History and Compare, Find, settings, conflict */
const escq = (t) =>
  esc(t).replace(/(\[\[|\]\]|\*\*|\^\[|\|)/g, '<span class="mk-q">$1</span>');
function wdiff2(a, b) {
  const A = a.split(/(\s+)/),
    B = b.split(/(\s+)/);
  const m = A.length,
    n = B.length;
  const L = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--)
    for (let j = n - 1; j >= 0; j--)
      L[i][j] =
        A[i] === B[j]
          ? L[i + 1][j + 1] + 1
          : Math.max(L[i + 1][j], L[i][j + 1]);
  let i = 0,
    j = 0,
    one = "",
    left = "",
    right = "";
  while (i < m && j < n) {
    if (A[i] === B[j]) {
      const t = escq(A[i]);
      one += t;
      left += t;
      right += t;
      i++;
      j++;
    } else if (L[i + 1][j] >= L[i][j + 1]) {
      const t = `<del>${escq(A[i])}</del>`;
      one += t;
      left += t;
      i++;
    } else {
      const t = `<ins>${escq(B[j])}</ins>`;
      one += t;
      right += t;
      j++;
    }
  }
  while (i < m) {
    const t = `<del>${escq(A[i++])}</del>`;
    one += t;
    left += t;
  }
  while (j < n) {
    const t = `<ins>${escq(B[j++])}</ins>`;
    one += t;
    right += t;
  }
  const p = (h) =>
    h
      .split(/\n\n/)
      .map((x, k) => `<p data-pi="${k}">${x.replace(/\n/g, "<br>")}</p>`)
      .join("");
  return { one: p(one), left: p(left), right: p(right) };
}
const nodeSrc = (id) =>
  RN(id)
    .blocks.filter((b) => b.t !== "pic")
    .map((b) => (b.t === "h" ? "#".repeat(b.lv || 2) + " " : "") + readSrc(b))
    .join("\n\n");
function versions(id) {
  const v = RW.history[id] || [
    { at: "Now", who: "You", name: "", src: null },
    {
      at: "Yesterday, 18:20",
      who: "You",
      name: "",
      src: RN(id)
        .blocks.slice(0, Math.max(1, RN(id).blocks.length - 1))
        .map((b) => readSrc(b))
        .join("\n\n"),
    },
  ];
  RW.history[id] = v;
  return v;
}
function placeHTML() {
  const first = 'data-fk="place-first" tabindex="-1"';
  if (RS.place === "history") {
    const vs = versions(RS.node);
    const srcAt = (i) => (vs[i].src === null ? nodeSrc(RS.node) : vs[i].src);
    const A = Math.min(RS.histA, vs.length - 1),
      B = Math.min(RS.histB, vs.length - 1);
    const d = wdiff2(srcAt(A), srcAt(B));
    const wide = W() >= 1100;
    const lab = (i) => (vs[i].name ? `${vs[i].name}, ${vs[i].at}` : vs[i].at);
    const sel = (side, val) =>
      `<select class="input" data-pick="${side}" data-fk="sel-${side}" aria-label="${side === "histA" ? "Older version" : "Newer version"}">${vs.map((v, i) => `<option value="${i}" ${i === val ? "selected" : ""}>${esc(v.name ? `${v.name} (${v.at})` : v.at)}${v.who !== "You" ? ` · ${esc(v.who)}` : ""}</option>`).join("")}</select>`;
    const view = RS.histView;
    const panes = wide
      ? `<div class="rw-two"><div><h2>${esc(lab(A))}</h2><div class="rw-diff" id="rw-old">${oldCol(d.left)}</div></div><div><h2>${esc(lab(B))}</h2><div class="rw-diff">${d.right}</div></div></div>`
      : `<div class="seg" role="group" aria-label="Show">${[
          ["changes", "Changes"],
          ["old", "Older"],
          ["new", "Newer"],
        ]
          .map(
            ([v, l]) =>
              `<button type="button" data-rw="hist-view" data-v="${v}" data-fk="hv-${v}" aria-pressed="${view === v}">${l}</button>`,
          )
          .join(
            "",
          )}</div><div class="rw-diff" ${view === "old" ? 'id="rw-old"' : ""}>${view === "old" ? oldCol(d.left) : view === "new" ? d.right : d.one}</div>`;
    return `${headHTML()}<div class="rw-place"><h1 ${first}>History of “${esc(RN(RS.node).title)}”</h1><p class="sub">Every saved version, as written: markup and footnotes included. Removed words are struck through, added words underlined.</p>
      <div class="rw-cmp"><label>Compare ${sel("histA", A)}</label><label>with ${sel("histB", B)}</label></div>
      <div class="rw-acts">${RS.naming ? `<label class="rw-namefield">Name<input class="input" id="rw-revname" value="${esc(vs[A].name)}" data-fk="revname" placeholder="Before the ledger scene"></label>` : `<button type="button" class="btn btn--quiet" data-rw="rev-name" data-fk="rev-name" ${vs[A].src === null ? "disabled" : ""}>${ic("edit")}${vs[A].name ? "Rename this version" : "Name this version"}</button>`}<button type="button" class="btn" data-rw="restore" data-fk="restore">${ic("history")}Restore the selected words</button><span class="t-meta muted">Select words in the older version, or Tab to one of its paragraphs, to restore the paragraphs they are in.</span></div>
      ${panes}</div>`;
  }
  if (RS.place === "compare") {
    const cs = RW.copies.gate;
    const A = Math.min(RS.copyA, cs.length - 1),
      B = Math.min(RS.copyB, cs.length - 1);
    const src = (c) => (c.node ? nodeSrc(c.node) : c.src);
    const sel = (side, val) =>
      `<select class="input" data-pick="${side}" data-fk="sel-${side}" aria-label="Copy">${cs.map((c, i) => `<option value="${i}" ${i === val ? "selected" : ""}>${esc(c.where)}</option>`).join("")}</select>`;
    const d = wdiff2(src(cs[A]), src(cs[B]));
    const col = (c, html) =>
      `<div><h2>${esc(c.where)}</h2><p class="t-meta muted">${ic("visibility")} ${esc(c.who.map((x) => (x === "you" ? "Only you" : RD(x).name)).join(", "))} can read it</p><div class="rw-diff">${html}</div></div>`;
    return `${headHTML()}<div class="rw-place"><h1 ${first}>Copies of “The East Gate”</h1><p class="sub">${cs.length} independent copies of one Scene. Nothing is merged; each stays as it is. A note on a deliberate difference comes with comments (S8).</p>
      <ul class="rw-copies">${cs.map((c) => `<li>${ic("fork")}<span class="grow">${esc(c.where)}</span><span class="t-meta muted">${esc(c.who.map((x) => (x === "you" ? "Only you" : RD(x).name)).join(", "))}</span></li>`).join("")}</ul>
      <div class="rw-cmp"><label>Compare ${sel("copyA", A)}</label><label>with ${sel("copyB", B)}</label><label class="rw-opt"><input type="checkbox" data-rw="copy-diff" data-fk="copy-diff" ${RS.copyDiff ? "checked" : ""}> Show the word differences</label></div>
      <div class="rw-two">${col(cs[A], RS.copyDiff ? d.left : d.left.replace(/<\/?(del|ins)>/g, ""))}${col(cs[B], RS.copyDiff ? d.right : d.right.replace(/<\/?(del|ins)>/g, ""))}</div></div>`;
  }
  if (RS.place === "find") {
    return `${headHTML()}<div class="rw-place"><h1 ${first}>Find in “${esc(RWK().title)}”</h1><p class="sub">Every ${childWord()} at once, footnotes included. Replacing is one step: ${modKey} Z undoes it.</p>
      <div class="rw-find"><input class="input" id="rw-find-q" value="${esc(RS.findQ)}" aria-label="Find" data-fk="find-q"><input class="input" id="rw-repl-q" value="${esc(RS.replQ)}" placeholder="Replace with" aria-label="Replace with" data-fk="repl-q"><button type="button" class="btn" data-rw="replace" data-fk="replace">Replace all</button><label class="t-meta rw-opt"><input type="checkbox"> Match case</label><label class="t-meta rw-opt"><input type="checkbox"> Whole words</label></div>
      <div id="rw-hits" aria-live="polite">${hitsHTML()}</div></div>`;
  }
  if (RS.place === "conflict") {
    const b = RN("c2").blocks[RW.theirs.c2];
    const d = wdiff2(RW.theirs.src, b.src);
    return `${headHTML()}<div class="rw-place"><h1 ${first}>Two versions of “${esc(RN("c2").title)}”</h1><p class="sub">Your other device saved a change to paragraph ${RW.theirs.c2 + 1} at 09:40, while you wrote here. Choose what to keep. The one you do not keep stays in History.</p>
      <div class="rw-two"><div><h2>Yours, on this page</h2><div class="rw-diff">${d.right}</div></div><div><h2>From your other device, 09:40</h2><div class="rw-diff">${d.left}</div></div></div>
      <div class="rw-acts"><button type="button" class="btn btn--primary" data-rw="conflict" data-v="mine">Keep yours</button><button type="button" class="btn" data-rw="conflict" data-v="theirs">Keep theirs</button><button type="button" class="btn btn--quiet" data-rw="conflict" data-v="both">Keep both, theirs as an alternative</button></div></div>`;
  }
  const lv = ["Chapters", "Inside chapters", "Inside those"];
  return `${headHTML()}<div class="rw-place" style="max-width:1040px"><h1 ${first}>Contents and numbering</h1><p class="sub">How “${esc(RWK().title)}” is numbered and listed in Read, print and export. Titles are never changed.</p>
    <div class="form"><div class="form-sec"><div><h2 class="t-heading">Numbering</h2><p class="t-meta muted">Each level, its style and the words before the number. Numbers restart inside each level above.</p></div><div class="rw-numtable" role="table" aria-label="Numbering">${lv
      .map(
        (l, i) =>
          `<div role="row" class="rw-numrow"><span role="cell">${l}</span><label role="cell">Style<select class="input" data-num="${i}" data-k="style" data-fk="num-${i}-style">${[
            ["1", "1, 2, 3"],
            ["I", "I, II, III"],
            ["A", "A, B, C"],
            ["a", "a, b, c"],
            ["i", "i, ii, iii"],
            ["none", "No number"],
          ]
            .map(
              ([v, t]) =>
                `<option value="${v}" ${RS.num[i].style === v ? "selected" : ""}>${t}</option>`,
            )
            .join(
              "",
            )}</select></label><label role="cell">Before it<input class="input" data-num="${i}" data-k="prefix" data-fk="num-${i}-prefix" value="${esc(RS.num[i].prefix)}" placeholder="none"></label></div>`,
      )
      .join(
        "",
      )}<p class="t-meta muted rw-numexample" aria-live="polite">${esc(numExample())}</p></div></div>
    <div class="form-sec"><div><h2 class="t-heading">Contents</h2><p class="t-meta muted">A list made from the outline, at the start.</p></div><div><label class="rw-opt"><input type="checkbox" checked> Show a contents list, two levels deep</label></div></div>
    <div class="form-sec"><div><h2 class="t-heading">Editions</h2><p class="t-meta muted">Another edition is an independent copy with its own words, outline and in-world date. It starts private.</p></div><div><button type="button" class="btn">${ic("copy")}Make another edition</button></div></div></div></div>`;
}
document.addEventListener("change", (e) => {
  const n = e.target.closest && e.target.closest("[data-num]");
  if (!n || RS.place !== "settings") return;
  RS.num[+n.dataset.num][n.dataset.k] = n.value;
  // Only the rail and the example change; the control keeps focus, so arrows keep choosing (P2).
  rwRail();
  const ex = $(".rw-numexample");
  if (ex) ex.textContent = numExample();
});
function numExample() {
  return `Example: ${(RS.num[0].prefix || "") + numFmt(2, RS.num[0].style)}${RS.num[1].style !== "none" ? `, ${RS.num[1].prefix || ""}${numFmt(2, RS.num[0].style)}.${numFmt(1, RS.num[1].style)}` : ""}`;
}
function nameVersion() {
  RS.naming = true;
  rwMain();
  const i = $("#rw-revname");
  if (i) {
    i.focus();
    i.select();
  }
}
function saveVersionName(v) {
  const vs = versions(RS.node);
  const A = Math.min(RS.histA, vs.length - 1);
  vs[A].name = v.trim();
  RS.naming = false;
  rwMain();
  oneToast({ title: v.trim() ? `Named “${v.trim()}”` : "Name removed" });
  restoreFocus({ k: "fk", key: "rev-name" });
}
/* the older version: each paragraph can be reached by Tab, and Enter restores it (keyboard path, P2) */
const oldCol = (h) =>
  h.replace(
    /<p data-pi="(\d+)">/g,
    (m, k) =>
      `<p data-pi="${k}" tabindex="0" aria-label="Paragraph ${+k + 1} of the older version. Enter restores it.">`,
  );
document.addEventListener("keydown", (e) => {
  const p = e.target.closest && e.target.closest("#rw-old [data-pi]");
  if (p && e.key === "Enter") {
    e.preventDefault();
    restoreWords(+p.dataset.pi);
  }
});
document.addEventListener("focusin", (e) => {
  const p = e.target.closest && e.target.closest("#rw-old [data-pi]");
  if (!p) return;
  RS.lastPi = +p.dataset.pi;
  const b = $('[data-rw="restore"]');
  if (b) setDisabled(b, false);
});
function restoreWords(only) {
  const s = getSelection();
  const old = $("#rw-old");
  if (
    typeof only !== "number" &&
    (!s.rangeCount || s.isCollapsed || !old || !old.contains(s.anchorNode)) &&
    old &&
    typeof RS.lastPi === "number"
  )
    only = RS.lastPi;
  if (
    typeof only !== "number" &&
    (!s.rangeCount || s.isCollapsed || !old || !old.contains(s.anchorNode))
  ) {
    oneToast({
      kind: "error",
      title: "Nothing selected",
      text: "Select words in the older version first.",
    });
    return;
  }
  const pi = (n) =>
    +(
      (n.nodeType === 1 ? n : n.parentElement).closest("[data-pi]") || {
        dataset: { pi: 0 },
      }
    ).dataset.pi;
  const a =
      typeof only === "number"
        ? only
        : Math.min(pi(s.anchorNode), pi(s.focusNode)),
    z =
      typeof only === "number"
        ? only
        : Math.max(pi(s.anchorNode), pi(s.focusNode));
  const vs = versions(RS.node);
  const oldParas = (
    vs[Math.min(RS.histA, vs.length - 1)].src || nodeSrc(RS.node)
  ).split(/\n\n/);
  const blocks = RN(RS.node).blocks.filter(
    (b) => b.t !== "pic" && b.t !== "alt",
  );
  const changes = [];
  for (let i = a; i <= z; i++) {
    const b = blocks[i];
    const v = (oldParas[i] || "").replace(/^#+ /, "");
    if (b && v && b.src !== v) changes.push([b, b.src, v]);
  }
  if (!changes.length) {
    oneToast({
      title: "Already the same",
      text: "Those paragraphs read the same now.",
    });
    return;
  }
  op(
    `Restored ${changes.length} ${changes.length === 1 ? "paragraph" : "paragraphs"}`,
    {
      run: () =>
        changes.forEach(([b, , v]) => {
          b.src = v;
        }),
      undo: () =>
        changes.forEach(([b, o]) => {
          b.src = o;
        }),
      ok: () => changes.every(([b, , v]) => b.src === v),
      text: "The text from before is in History.",
      focus: () => ({ k: "fk", key: "restore" }),
    },
  );
}
function findHits() {
  const q = RS.findQ;
  if (!q.trim()) return [];
  const ql = q.toLowerCase();
  const out = [];
  const w = RWK();
  const nums = numbers(w.root);
  const walk = (id) => {
    RN(id).blocks.forEach((b) => {
      const s = srcOf(b);
      const pm = plainMap(s);
      const t = pm.text.toLowerCase();
      let k = t.indexOf(ql);
      while (k >= 0) {
        out.push({
          id,
          bid: b.id,
          t: pm.text,
          k,
          n: numLabel(id, nums),
          a: pm.map[k],
          z: pm.map[k + ql.length - 1] + 1,
          fn: pm.fn[k],
        });
        k = t.indexOf(ql, k + 1);
      }
    });
    RN(id).children.forEach(walk);
  };
  walk(w.root);
  return out;
}
function hitsHTML() {
  const hits = findHits();
  const q = RS.findQ.trim();
  if (!q) return '<p class="t-meta muted">Type a word or a name.</p>';
  if (!hits.length)
    return `<p class="t-meta muted">“${esc(q)}” is not in this work.</p>`;
  return (
    `<p class="t-meta muted">${hits.length} ${hits.length === 1 ? "place" : "places"}. Enter opens the first.</p>` +
    hits
      .map(
        (h, i) =>
          `<button type="button" class="rw-hit" data-rw="hit" data-i="${i}" data-fk="hit-${i}"><span class="where">${h.n ? `${esc(h.n)}, ` : ""}“${esc(RN(h.id).title)}”${h.fn ? ", in a footnote" : ""}</span><span>…${esc(h.t.slice(Math.max(0, h.k - 50), h.k))}<mark>${esc(h.t.substr(h.k, RS.findQ.length))}</mark>${esc(h.t.slice(h.k + RS.findQ.length, h.k + RS.findQ.length + 60))}…</span></button>`,
      )
      .join("")
  );
}
function openHit(i) {
  const h = findHits()[i];
  if (!h) return;
  RS.place = null;
  RS.mode = "write";
  RS.node = h.id;
  rwRail();
  rwMain();
  restoreFocus({ k: "b", id: h.bid, sel: [h.a, h.z] });
  setTimeout(() => showFloat(), 60);
}
function replaceAll() {
  const hits = findHits();
  const rq = RS.replQ;
  if (!hits.length) {
    oneToast({ title: "Nothing to replace" });
    return;
  }
  const by = {};
  hits.forEach((h) => {
    (by[h.bid] = by[h.bid] || []).push(h);
  });
  const changes = Object.entries(by).map(([bid, hs]) => {
    const b = findBlock(bid).b;
    const before = srcOf(b);
    let s = before;
    hs.slice()
      .reverse()
      .forEach((h) => {
        s = s.slice(0, h.a) + rq + s.slice(h.z);
      });
    return [b, before, s, b.t === "alt" ? viewIdx(b) : null];
  });
  // A named version is saved first, for every text changed (M15), so History can always bring it back.
  const nodes = [...new Set(Object.keys(by).map((bid) => findBlock(bid).node))];
  const saved = nodes.map((id) => [
    id,
    {
      at: "Just now",
      who: "You",
      name: `Before replacing “${RS.findQ}”`,
      src: nodeSrc(id),
    },
  ]);
  op(
    `Replaced “${RS.findQ}” ${hits.length} ${hits.length === 1 ? "time" : "times"}`,
    {
      run: () => {
        saved.forEach(([id, v]) => versions(id).splice(1, 0, v));
        changes.forEach(([b, , s, v]) => {
          if (v !== null) RS.view[b.id] = v;
          setSrc(b, s);
        });
      },
      undo: () => {
        saved.forEach(([id, v]) => {
          const vs = versions(id);
          if (vs.includes(v)) vs.splice(vs.indexOf(v), 1);
        });
        changes.forEach(([b, o, , v]) => {
          if (v !== null) RS.view[b.id] = v;
          setSrc(b, o);
        });
      },
      ok: () =>
        changes.every(
          ([b, , s, v]) => (v !== null ? b.alts[v].src : b.src) === s,
        ),
      text: "One step: Undo puts every one back, and History keeps the text from before.",
      focus: () => ({ k: "fk", key: "replace" }),
    },
  );
}
function resolveConflict(v) {
  const b = RN("c2").blocks[RW.theirs.c2];
  const mine = b.src;
  if (v === "theirs") b.src = RW.theirs.src;
  if (v === "both") {
    const i = RN("c2").blocks.indexOf(b);
    RN("c2").blocks.splice(i, 1, {
      id: b.id,
      t: "alt",
      label: "Two versions",
      chosen: 0,
      alts: [
        { name: "Yours", src: mine },
        { name: "From the other device", src: RW.theirs.src },
      ],
    });
  }
  RS.save = "saved";
  RS.place = null;
  rwMain();
  syncProto();
  oneToast({
    title:
      v === "mine"
        ? "Kept yours, and saved"
        : v === "theirs"
          ? "Kept theirs, and saved"
          : "Kept both, as alternatives",
    text: "The other version is in History.",
  });
  restoreFocus({ k: "b", id: b.id });
}

/* ---------------------------------------------------------------- the status bar: the count opens Count (Q3), links here */
function metaRW() {
  // In Read as another reader, the count is what that reader reads (P6).
  if (RS.mode === "read" && RS.readAs !== "you" && laterOn()) {
    const n = RN(RS.node).blocks.reduce(
      (t, b) =>
        t +
        (b.t === "pic" || !canSee(b.aud, RS.readAs) ? 0 : rwWords(readSrc(b))),
      0,
    );
    return `${fmtN(n)} words as ${RD(RS.readAs).name} reads it`;
  }
  return `${fmtN(pageWords())} words`;
}
function decorateStatus() {
  if (cur().name !== "w") return;
  const num = $("#status .num");
  if (!num || num.querySelector("button")) return;
  const n = RN(RS.node);
  const back = RW.backlinks[RS.node];
  num.innerHTML = `<button type="button" class="rw-statbtn" data-rw-count title="Count, goals and the timer">${ic("word-count")}${esc(num.textContent)}</button>${back ? `<button type="button" class="rw-statbtn" data-rw-back aria-haspopup="menu" data-keep-open>${ic("link")}${back.length} links here</button>` : ""}`;
  num.onclick = (e) => {
    if (e.target.closest("[data-rw-count]")) {
      RS.insp = true;
      rwInsp();
      sheets();
      setTimeout(() => {
        const c = $("#rw-count");
        if (c) {
          $("#rw-insp").scrollTop = c.offsetTop - 8;
          const b = c.querySelector("button");
          if (b) b.focus();
        }
      }, 30);
    } else if (e.target.closest("[data-rw-back]"))
      openMenu(
        e.target.closest("button"),
        [
          { head: esc(`Links to “${n.title}”`) },
          ...back.map((b) => ({
            label: b,
            icon: "link",
            fn: () => oneToast({ title: `Opens ${b}` }),
          })),
        ],
        { label: "Links here" },
      );
  };
}

/* ---------------------------------------------------------------- menus fit the window and scroll inside themselves (C12) */
const _openMenu = openMenu;
openMenu = function (anchor, items, o) {
  // The shell gives focus back to the opener when a menu closes. When that is a paragraph, the
  // browser puts the caret at its start; put it back where it was before the chosen entry runs.
  const d = focusDesc();
  _openMenu(anchor, items, o);
  if (d && d.k === "b" && d.sel) {
    const prev = OV.onClose;
    OV.onClose = () => {
      RS.caret[d.id] = d.sel;
      const t = $(`.rw-text[data-bid="${d.id}"]`);
      if (t && document.activeElement === t) paintField(t, d.sel);
      if (prev) prev();
    };
  }
  const m = $("#menu");
  if (m.classList.contains("as-sheet")) return;
  m.style.maxHeight = "";
  m.style.overflow = "";
  const f = frame().getBoundingClientRect(),
    r = m.getBoundingClientRect(),
    a = anchor ? anchor.getBoundingClientRect() : r;
  if (r.bottom > f.bottom - 8) {
    const above = a.top - f.top - 14,
      below = f.bottom - a.bottom - 14;
    if (above > below && r.height > below) {
      m.style.top =
        Math.max(8, a.top - f.top - 6 - Math.min(r.height, above)) + "px";
      m.style.maxHeight = above + "px";
    } else m.style.maxHeight = below + "px";
    m.style.overflow = "auto";
  }
};
/* one message at a time while writing (D4) */

/* ---------------------------------------------------------------- keys for the whole work (M8): page keys first (B2) */
document.addEventListener(
  "keydown",
  (e) => {
    if (cur().name !== "w" || OV.el) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    const code = e.code;
    if (e.key === "Escape") {
      if ($(".rw-card")) {
        e.preventDefault();
        RS.cardClose
          ? RS.cardClose()
          : $$(".rw-card").forEach((x) => x.remove());
        return;
      }
      if ($(".rw-float")) {
        $$(".rw-float").forEach((x) => x.remove());
        return;
      }
      if (
        RS.insp &&
        (W() <= 1199 || $(".rw-insp").contains(document.activeElement))
      ) {
        e.preventDefault();
        toggleInsp();
        return;
      }
      if (RS.rail === "open" && isSmall()) {
        e.preventDefault();
        toggleRail();
        return;
      }
      if (RS.focus) {
        e.preventDefault();
        toggleFocus();
        return;
      }
      if (RS.place) {
        e.preventDefault();
        RS.place = null;
        RS.naming = false;
        rwMain();
        restoreFocus({ k: "b", id: RS.cur });
        return;
      }
      return;
    }
    if (e.altKey && !mod && e.key === "F10") {
      e.preventDefault();
      if (RS.mode === "write" && !RS.place) focusTheBar();
      return;
    }
    if (
      RS.focus &&
      RS.mode === "read" &&
      !mod &&
      !e.altKey &&
      !inField() &&
      !e.target.closest("input, select, button")
    ) {
      const sc = $("#rw-scroll");
      const step = sc.clientHeight - 80;
      if (
        ["ArrowDown", "PageDown", " ", "ArrowRight"].includes(e.key) &&
        !e.shiftKey
      ) {
        e.preventDefault();
        sc.scrollBy({
          top: step,
          behavior: reducedMotion() ? "auto" : "smooth",
        });
        return;
      }
      if (
        ["ArrowUp", "PageUp", "ArrowLeft"].includes(e.key) ||
        (e.key === " " && e.shiftKey)
      ) {
        e.preventDefault();
        sc.scrollBy({
          top: -step,
          behavior: reducedMotion() ? "auto" : "smooth",
        });
        return;
      }
    }
    if (RS.focus && e.key === "Tab") wake();
    if (!mod) return;
    if (e.altKey && code === "KeyI") {
      e.preventDefault();
      e.stopPropagation();
      toggleInsp();
      return;
    }
    if (e.altKey) return;
    const inInput =
      e.target.matches && e.target.matches("input, select, textarea");
    if (k === "z" && !e.shiftKey && !inInput) {
      e.preventDefault();
      e.stopPropagation();
      undoLast();
    } else if (((k === "z" && e.shiftKey) || k === "y") && !inInput) {
      e.preventDefault();
      e.stopPropagation();
      redoLast();
    } else if (k === "e") {
      e.preventDefault();
      setMode(RS.mode === "write" || RS.place ? "read" : "write");
    } else if (k === "/") {
      e.preventDefault();
      toggleSource();
    } else if (e.key === "\\") {
      e.preventDefault();
      toggleRail();
    } else if (k === "f" && e.shiftKey) {
      e.preventDefault();
      toggleFocus();
    } else if (k === "f") {
      e.preventDefault();
      openFind();
    } else if (k === "h") {
      e.preventDefault();
      openFind(true);
    } else if (k === "p") {
      e.preventDefault();
      printDialog();
    } else if (k === "s") {
      e.preventDefault();
      RS.typing = false;
      updateStatus();
      oneToast({
        title:
          RS.save === "saved"
            ? "Saved"
            : RS.save === "local"
              ? "Kept on this device"
              : "Not saved: choose a version first",
      });
    } else if (e.key === "[" || e.key === "]") {
      const curB = RS.cur && findBlock(RS.cur);
      const b =
        curB && curB.b.t === "alt"
          ? curB.b
          : RN(RS.node).blocks.find((x) => x.t === "alt");
      if (b && laterOn()) {
        e.preventDefault();
        browseAlt(b.id, e.key === "[" ? -1 : 1);
      }
    }
  },
  true,
);

/* ---------------------------------------------------------------- the palette learns the work's actions, first (B12) */
const _palActions = palActions;
palActions = function () {
  const base = _palActions();
  if (cur().name !== "w")
    return [
      { name: "Write a book", icon: "add", run: () => newBook() },
      ...base,
    ];
  const w = RWK();
  const nums = numbers(w.root);
  const last = H.past[H.past.length - 1];
  const all = [];
  const walk = (id) =>
    RN(id).children.forEach((c) => {
      all.push(c);
      walk(c);
    });
  walk(w.root);
  return [
    ...(last
      ? [
          {
            name: `Undo: ${last.title}`,
            icon: "undo",
            kbd: `${modKey} Z`,
            run: () => undoLast(),
          },
        ]
      : []),
    // The paragraph being written and the chapter being shown: the block menu's and the row menu's actions (P2)
    ...(RS.mode === "write" && !RS.place && RS.cur && findBlock(RS.cur)
      ? [
          ...[1, 2, 3].map((lv) => ({
            name: `Make it a heading, level ${lv}`,
            icon: "heading",
            kbd: `${modKey} Alt ${lv}`,
            run: () => setBlockType(RS.cur, "h", lv),
          })),
          {
            name: "Make it a paragraph",
            icon: "heading",
            kbd: `${modKey} Alt 0`,
            run: () => setBlockType(RS.cur, "p"),
          },
          {
            name: "Move this paragraph up",
            icon: "up",
            kbd: "Alt ↑",
            run: () =>
              moveBlock(
                RS.cur,
                Math.max(0, findBlock(RS.cur).i - 1),
                RS.caret[RS.cur],
              ),
          },
          {
            name: "Move this paragraph down",
            icon: "down",
            kbd: "Alt ↓",
            run: () =>
              moveBlock(RS.cur, findBlock(RS.cur).i + 1, RS.caret[RS.cur]),
          },
          {
            name: "Split the paragraph at the cursor",
            icon: "split",
            run: () => splitHere(RS.cur),
          },
        ]
      : []),
    ...(RS.node !== w.root
      ? [
          {
            name: `Move “${RN(RS.node).title}” up in the outline`,
            icon: "up",
            run: () => railMove(RS.node, -1),
          },
          {
            name: `Move “${RN(RS.node).title}” down in the outline`,
            icon: "down",
            run: () => railMove(RS.node, 1),
          },
          {
            name: `Join “${RN(RS.node).title}” with the one above`,
            icon: "merge",
            kbd: `${modKey} J`,
            run: () => railJoin(RS.node),
          },
        ]
      : []),
    {
      name: RS.mode === "write" ? "Read" : "Write",
      icon: "layout-write",
      kbd: `${modKey} E`,
      run: () => setMode(RS.mode === "write" ? "read" : "write"),
    },
    {
      name: "Show or hide the outline",
      icon: "layout-inspect",
      kbd: `${modKey} \\`,
      run: () => toggleRail(),
    },
    {
      name: "Details",
      icon: "layout-inspect",
      kbd: `${modKey} Alt I`,
      run: () => toggleInsp(),
    },
    {
      name: "Count and goals",
      icon: "word-count",
      run: () => {
        RS.insp = true;
        rwInsp();
        sheets();
      },
    },
    {
      name: RS.source ? "Show formatted" : "Show the source",
      icon: "code",
      kbd: `${modKey} /`,
      run: () => toggleSource(),
    },
    {
      name: RS.focus ? "Leave focus" : "Focus",
      icon: "focus-mode",
      kbd: `${modKey} Shift F`,
      run: () => toggleFocus(),
    },
    {
      name: "Find in this work",
      icon: "search",
      kbd: `${modKey} F`,
      run: () => openFind(),
    },
    {
      name: "Replace in this work",
      icon: "search",
      kbd: `${modKey} H`,
      run: () => openFind(true),
    },
    {
      name: "History and compare",
      icon: "history",
      run: () => openPlace("history"),
    },
    { name: "Look", icon: "appearance", run: () => lookDialog() },
    {
      name: "Contents and numbering",
      icon: "list-numbered",
      run: () => openPlace("settings"),
    },
    {
      name: "Print",
      icon: "export",
      kbd: `${modKey} P`,
      run: () => printDialog(),
    },
    { name: "Export", icon: "export", run: () => exportDialog() },
    { name: "Share", icon: "visibility", run: () => openShare() },
    {
      name: "Save now",
      icon: "save",
      kbd: `${modKey} S`,
      run: () => oneToast({ title: "Saved" }),
    },
    ...all.map((id) => ({
      name: `Go to ${numLabel(id, nums)} ${RN(id).title}`.replace(/\s+/g, " "),
      icon: "kind-chapter",
      run: () => openNode(id, true),
    })),
    ...base,
  ];
};

/* ---------------------------------------------------------------- routes and controls */
window.ROUTES_EXT = {
  shelf: {
    app: "writing",
    tab: "shelf",
    render: pShelfRW,
    after: () => {
      $("#main").onclick = shelfClick;
    },
    meta: () => `${RW.works.length} works`,
  },
  w: {
    app: "writing",
    tab: "shelf",
    render: pWorkRW,
    after: afterWorkRW,
    full: true,
    meta: () => metaRW(),
  },
};
window.START_ROUTE = "shelf";
window.GO_EXT = { w: "shelf" };
DATA.apps.find((a) => a.id === "writing").route = "shelf";
DATA.appTabs.writing = [["Home", "shelf"]];
window.INWORLD = () => null;
if (window.visualViewport) visualViewport.addEventListener("resize", phoneBar);
const PBR = (k, v, t, on) =>
  `<button type="button" data-p="${k}" data-v="${v}" aria-pressed="${on}">${t}</button>`;
window.PROTO_EXT = () =>
  `<span class="group"><b>Work</b>${[
    ["salt", "Novel (Maren)"],
    ["treatise", "Player’s book (Tobi)"],
    ["crier", "Newspaper (Sanne)"],
    ["prep", "Session prep (Rafael)"],
  ]
    .map(([v, t]) => PBR("rwwork", v, t, RS.work === v))
    .join("")}</span>` +
  `<span class="group"><b>Later features (S3 to S10)</b>${[
    ["1", "Show"],
    ["0", "Hide"],
  ]
    .map(([v, t]) => PBR("rwlater", v, t, String(+RS.later) === v))
    .join("")}</span>` +
  `<span class="group"><b>Save</b>${[
    ["saved", "Saved"],
    ["local", "On this device"],
    ["conflict", "Conflict"],
  ]
    .map(([v, t]) => PBR("rwsave", v, t, RS.save === v))
    .join("")}</span>` +
  `<span class="group"><b>Account</b>${[
    ["busy", "Has work"],
    ["new", "New"],
  ]
    .map(([v, t]) => PBR("rwacct", v, t, RS.acct === v))
    .join("")}</span>`;
window.PROTO_SYNC = () =>
  $$('#proto [data-p^="rw"]').forEach((b) => {
    const k = b.dataset.p,
      v = b.dataset.v;
    const on =
      k === "rwwork"
        ? RS.work === v
        : k === "rwlater"
          ? String(+RS.later) === v
          : k === "rwsave"
            ? RS.save === v
            : RS.acct === v;
    b.setAttribute("aria-pressed", on);
  });
window.PROTO_CLICK = (k, v) => {
  if (k === "rwwork") {
    openWork(v, null, true);
    return true;
  }
  if (k === "rwlater") {
    RS.later = v === "1";
    if (cur().name === "w") {
      rwRail();
      rwMain();
    }
    return true;
  }
  if (k === "rwsave") {
    RS.save = v;
    updateStatus();
    rwStrip();
    return true;
  }
  if (k === "rwacct") {
    RS.acct = v;
    go("shelf");
    render(true);
    return true;
  }
  return false;
};

/* An error message belongs to the place it happened: leaving that place clears it (N8). */
function clearErrors() {
  $$('.toast[data-kind="error"]').forEach((t) => dismiss(t, true));
}
