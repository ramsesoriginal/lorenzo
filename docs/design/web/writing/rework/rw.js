/* RFC 0058 prototype, direction C: "the margin". One page per work; Write and Read are its two states (Ctrl+E);
   nothing reloads. The rail is the outline (keys, drag, a row menu); the left gutter holds the grip of the block being
   written and its style; the right gutter holds marks (who can see a passage, alternatives, comments). One formatting
   bar. Extends the shell prototype through its hooks; all data is made up (rw-data.js) and nothing is sent. */

const RS = {
  work: 'salt', node: 'c2', mode: 'write', place: null, rail: null, insp: false, source: false,
  bar: 'selection', later: true, acct: 'busy', save: 'saved', cur: null, focus: false,
  histPick: 1, findQ: 'Taren', readAs: 'you'
};
const RN = (id) => RW.nodes[id];
const RWK = () => RW.works.find((w) => w.id === RS.work);
const rwWords = (s) => (String(s || '').replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2').replace(/\^\[[^\]]*\]/g, '').replace(/[*_#>]/g, ' ').match(/\S+/g) || []).length;
const blockText = (b) => (b.t === 'alt' ? b.alts[b.chosen].src : b.src);
const ownWords = (id) => RN(id).blocks.reduce((n, b) => n + rwWords(blockText(b)), 0);
const allWords = (id) => ownWords(id) + RN(id).children.reduce((n, c) => n + allWords(c), 0);
const fmtN = (n) => Number(n).toLocaleString('en');
const parentOfN = (id) => { for (const k in RW.nodes) { const i = RW.nodes[k].children.indexOf(id); if (i >= 0) return { p: k, i }; } return null; };
const insideN = (id, anc) => id === anc || RN(anc).children.some((c) => insideN(id, c));
const structured = () => RN(RWK().root).children.length > 0;
const laterOn = () => RS.later;
function numbers(root) {
  const out = {}; const walk = (id, trail) => RN(id).children.forEach((c, i) => { const l = [...trail, i + 1]; out[c] = l.join('.'); walk(c, l); });
  if (RWK().look !== 'front') walk(root, []); return out;
}
const firstLeaf = (id) => (RN(id).blocks.length || !RN(id).children.length ? id : firstLeaf(RN(id).children[0]));

/* ---------------------------------------------------------------- LorenzoScript, a little of it */
function renderLS(src) {
  let n = 0;
  return esc(src)
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, (m, name, label) => `<button type="button" class="rw-link" data-entry="${name}">${label}</button>`)
    .replace(/\[\[([^\]]+)\]\]/g, (m, name) => `<button type="button" class="rw-link" data-entry="${name}">${name}</button>`)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/\^\[([^\]]+)\]/g, (m, note) => `<sup class="rw-fn" tabindex="0" title="${note}" aria-label="Footnote ${++n}: ${note}">${n}</sup>`);
}
/* the source of the paragraph being written, with its markup quiet (B4) */
function sourceLS(src) {
  return esc(src).replace(/(\[\[|\]\]|\*\*|\*|\^\[|\])/g, '<span class="rw-mk">$1</span>');
}

/* ---------------------------------------------------------------- the save state, in the status bar (D18) */
let rwSaveTimer = null;
function rwDirty() { RS.typing = true; updateStatus(); clearTimeout(rwSaveTimer); rwSaveTimer = setTimeout(() => { RS.typing = false; updateStatus(); }, 900); }
window.STATUS_SYNC = () => {
  if (cur().name !== 'w') return null;
  if (RS.save === 'conflict') return ['conflict', 'Changed elsewhere: autosave stopped', 'warning'];
  if (RS.save === 'local') return ['offline', 'Kept on this device', 'local-only'];
  if (RS.typing) return ['saving', 'Saving…', 'refresh'];
  return null;
};

/* ---------------------------------------------------------------- the shelf (Home) */
function pShelfRW() {
  if (RS.acct === 'new') {
    return `<div class="rw-shelf"><div class="rw-new"><div class="art-slot" aria-hidden="true" style="width:160px;height:120px;margin:0 auto"></div>
      <h1 style="margin-bottom:0">Begin with a sentence</h1><p>A book opens at its first chapter, ready to type. You can add chapters, scenes and pictures as you go.</p>
      ${startButtons()}</div></div>`;
  }
  const w = RW.works;
  const row = (x) => `<li><a href="#/w/${x.id}">${ic(x.kind === 'Book' ? 'kind-book' : 'kind-chapter')}<span class="t"><span class="t-sub" style="font-weight:500">${esc(x.title)}</span>${x.edition ? ` <span class="m">· ${esc(x.edition)}</span>` : ''}</span>${x.share !== 'Only you' ? `<span class="rw-mark rw-mark--quiet">${ic('visibility')}${esc(x.share)}</span>` : ''}<span class="m num">${fmtN(allWords(x.root))} words</span><span class="m">${esc(x.edited)}</span></a></li>`;
  return `<div class="rw-shelf"><div style="display:flex;align-items:center;gap:var(--s-3);flex-wrap:wrap"><h1 style="margin:0;flex:1">Your writing</h1>${startButtons()}</div>
    <button type="button" class="rw-continue" data-rw="open-work" data-id="salt" data-node="c2">${ic('manuscript')}<span class="grow"><span class="m">Continue</span><br><span class="t">The Salt Road</span> <span class="m">· Chapter 2, “Taren”</span></span><kbd class="rw-k">Enter</kbd></button>
    <div style="display:flex;gap:var(--s-2);align-items:center;flex-wrap:wrap"><div class="seg" role="group" aria-label="Show">${['All', 'Books', 'Chapters', 'Scenes'].map((t, i) => `<button type="button" aria-pressed="${i === 0}">${t}</button>`).join('')}</div><span class="grow" style="flex:1"></span><input class="input" type="search" placeholder="Search your writing" aria-label="Search your writing" style="max-width:240px"></div>
    <ul class="rw-works">${w.map(row).join('')}</ul>
    <h2 class="t-heading" style="margin:var(--s-5) 0 var(--s-2)">Shared with you to review</h2><p class="t-meta muted">Nothing yet. When someone asks you to read their work, it appears here.</p></div>`;
}
const startButtons = () => `<span class="rw-start"><button type="button" class="btn btn--primary" data-rw="new-book">${ic('add')}Write a book</button><button type="button" class="btn btn--primary" data-rw="start-menu" aria-label="Start something else" aria-haspopup="menu" data-keep-open>${ic('expand')}</button></span>`;
function shelfClick(e) {
  const a = e.target.closest('[data-rw]'); if (!a) return;
  const k = a.dataset.rw;
  if (k === 'open-work') openWork(a.dataset.id, a.dataset.node);
  else if (k === 'new-book') newBook();
  else if (k === 'start-menu') openMenu(a, [
    { label: 'A single scene', icon: 'kind-scene', fn: () => toast({ title: 'A scene opens, ready to type', text: 'A piece you can use in more than one place.' }) },
    { label: 'A chapter on its own', icon: 'kind-chapter', fn: () => toast({ title: 'A chapter opens', text: 'Place it in a book later.' }) },
    { label: 'An in-world document', icon: 'kind-book-alt', fn: () => toast({ title: 'A Carrier opens', text: 'A codex, a scroll or a newspaper the characters can hold.' }) },
    { label: 'A character’s account', icon: 'kind-being', fn: () => toast({ title: 'A character biography opens' }) },
    { sep: true },
    { label: 'Import Markdown or Word files…', icon: 'upload', fn: () => toast({ title: 'Choose files to import' }) },
    { label: 'Import a folder…', icon: 'upload', fn: () => toast({ title: 'Choose a folder to import' }) }
  ], { label: 'Start something else' });
}
function newBook() {
  const id = 'nb' + Date.now().toString(36);
  RW.nodes[id + '-ed'] = { title: 'Untitled book', kind: 'edition', children: [id + '-1'], blocks: [] };
  RW.nodes[id + '-1'] = { title: 'Chapter 1', kind: 'chapter', children: [], blocks: [{ t: 'p', src: '' }] };
  RW.works.unshift({ id, title: 'Untitled book', kind: 'Book', root: id + '-ed', look: 'plain', share: 'Only you', edited: 'Just now' });
  RS.acct = 'busy'; openWork(id, id + '-1', true);
}
function openWork(id, node, focusText) {
  RS.work = id; RS.node = node || firstLeaf(RWK().root); RS.mode = 'write'; RS.place = null; RS.cur = null; RS.rail = null;
  RS.wantFocus = focusText ? 0 : null; go('w/' + id);
}

/* ---------------------------------------------------------------- the work */
function pWorkRW() {
  const parts = S.route.split('/'); if (parts[1] && RW.works.some((w) => w.id === parts[1]) && parts[1] !== RS.work) { RS.work = parts[1]; RS.node = firstLeaf(RWK().root); }
  if (RS.rail === null) RS.rail = structured() && W() >= 1100 ? 'open' : 'closed';
  return `<div class="rw" id="rw" data-rail="${RS.rail}"><nav class="rw-rail" id="rw-rail" aria-label="Outline"></nav><div class="rw-scroll" id="rw-scroll"></div><aside class="rw-insp" id="rw-insp" aria-label="Details" hidden></aside></div><div class="rw-phonebar" id="rw-phonebar"></div><div aria-live="polite" class="visually-hidden" id="rw-live"></div>`;
}
let rwStatusObs = null;
function afterWorkRW() {
  if (!rwStatusObs) { rwStatusObs = new MutationObserver(decorateStatus); rwStatusObs.observe($('#status'), { childList: true }); }
  rwRail(); rwMain(); rwInsp();
  const sc = $('#rw-scroll'); sc.onscroll = () => sc.toggleAttribute('data-scrolled', sc.scrollTop > 4);
  if (RS.wantFocus !== null && RS.wantFocus !== undefined) { const t = $(`.rw-text[data-i="${RS.wantFocus}"]`); RS.wantFocus = null; if (t) t.focus(); }
}
/* scroll only the page column, never the shell around it */
function jumpTo(el) { const sc = $('#rw-scroll'); if (!sc || !el) return; sc.scrollTop += el.getBoundingClientRect().top - sc.getBoundingClientRect().top - 64; }
const say = (t) => { const l = $('#rw-live'); if (l) l.textContent = t; };

function rwMain() {
  const sc = $('#rw-scroll'); if (!sc) return;
  sc.innerHTML = RS.place ? placeHTML() : RS.mode === 'read' ? readHTML() : writeHTML();
  if (RS.mode === 'write' && !RS.place) bindWrite();
  else bindReadOrPlace();
  $('#app').toggleAttribute('data-rw-focus', RS.focus);
  phoneBar(); updateStatus();
}
function headHTML() {
  const w = RWK(); const n = RN(RS.node);
  const crumb = n === RN(w.root) ? '' : esc(w.title);
  const share = `<button type="button" class="rw-share" data-rw="share" aria-haspopup="dialog">${ic(w.share === 'Only you' ? 'private' : 'visibility')}<span class="who">${esc(w.share)}</span><span aria-hidden="true">·</span>Share</button>`;
  return `<div class="rw-head"><a class="icon-btn" href="#/shelf" aria-label="Your writing" title="Your writing">${ic('back')}</a>
    ${RS.rail === 'closed' && structured() ? `<button type="button" class="btn btn--quiet" data-rw="rail" aria-controls="rw-rail" aria-expanded="false" title="Outline (${modKey} \\)">${ic('layout-inspect')}Outline</button>` : ''}
    <span class="rw-crumb">${crumb}</span><span class="grow"></span>
    ${share}
    <div class="seg" role="group" aria-label="Write or read"><button type="button" data-rw="mode" data-v="write" aria-pressed="${RS.mode === 'write' && !RS.place}" title="${modKey} E">Write</button><button type="button" data-rw="mode" data-v="read" aria-pressed="${RS.mode === 'read' && !RS.place}" title="${modKey} E">Read</button></div>
    <button type="button" class="icon-btn" data-rw="more" aria-label="More for this work" aria-haspopup="menu" data-keep-open>${ic('more')}</button></div>`;
}
function writeHTML() {
  const n = RN(RS.node); const w = RWK(); const nums = numbers(w.root);
  const sub = [];
  if (nums[RS.node]) sub.push(`Chapter ${nums[RS.node]}`);
  sub.push(`<span class="num">${fmtN(ownWords(RS.node))} words</span>`);
  if (laterOn() && n.byline) sub.push(`<span class="rw-mark rw-mark--quiet">${ic('kind-being')}by ${esc(n.byline)}</span>`);
  if (n.aud) sub.push(`<span class="rw-mark">${ic('private')}${esc(n.aud)}</span>`);
  const dock = RS.bar === 'docked' && !isPhone() ? `<div class="rw-dock" id="rw-dock">${barHTML()}</div>` : '';
  const blocks = n.blocks.map((b, i) => blockHTML(b, i)).join('');
  const kids = n.children.map((c) => `<button type="button" class="rw-childrow" data-rw="node" data-id="${c}">${ic('kind-chapter')}<span class="num">${nums[c] || ''}</span><span class="grow">${esc(RN(c).title)}</span><span class="t-meta num">${fmtN(allWords(c))} words</span></button>`).join('');
  const empty = !n.blocks.length && !n.children.length ? '<p class="rw-empty">Start typing. Select words to format them.</p>' : '';
  const shared = n.shared ? `<div class="rw-shared">${ic('kind-telling')}Shared: edits here change every issue that uses this Scene.</div>` : '';
  const copy = n.copyOf ? `<div class="rw-shared" style="background:none;padding-left:0">${ic('fork')}An independent copy. Another copy is in ${esc(n.copyOf)}. <button type="button" class="btn btn--quiet" data-rw="compare-copy" style="min-height:24px">${ic('compare')}Compare</button></div>` : '';
  return `${headHTML()}${dock}<div class="rw-sheet" id="rw-sheet">
    <h1 class="rw-title" contenteditable="true" spellcheck="true" data-rw-title aria-label="Title">${esc(n.title)}</h1>
    <div class="rw-sub">${sub.join('<span aria-hidden="true">·</span>')}${laterOn() && n.style ? `<span class="rw-mark rw-mark--quiet">${ic('appearance')}${esc(n.style)}</span>` : ''}</div>
    ${shared}${copy}${empty}${blocks}${kids}
    <button type="button" class="btn btn--quiet rw-plus" data-rw="plus" aria-haspopup="menu" data-keep-open>${ic('add')}Add</button></div>`;
}
function blockHTML(b, i) {
  const marks = [];
  if (b.aud && laterOn()) marks.push(`<button type="button" class="rw-mark" data-rw="aud" data-i="${i}" title="Who can see this passage">${ic('private')}${esc(b.aud)}</button>`);
  if (b.comments && laterOn()) marks.push(`<button type="button" class="rw-mark rw-mark--quiet" data-rw="comment" data-i="${i}">${ic('announce')}${b.comments}</button>`);
  const lg = `<div class="rw-lg"><button type="button" class="rw-grip" data-rw="grip" data-i="${i}" aria-label="Block ${i + 1}: move or more" aria-haspopup="menu" draggable="true" data-keep-open>${ic('drag')}</button>${b.style && laterOn() ? `<span class="rw-style">${esc(b.style)}</span>` : ''}</div>`;
  const rg = `<div class="rw-rg">${marks.join('')}</div>`;
  if (b.t === 'alt') {
    if (!laterOn()) return `<div class="rw-block" data-i="${i}">${lg}<div class="rw-text" tabindex="0" data-i="${i}" data-alt>${renderLS(b.alts[b.chosen].src)}</div>${rg}</div>`;
    const a = b.alts[b.chosen];
    return `<div class="rw-block" data-i="${i}">${lg}<div class="rw-alt"><div class="rw-alt-h">${ic('fork')}<span>${esc(b.label)}: <b style="color:var(--text-primary);font-weight:500">${esc(a.name)}</b></span><span class="grow"></span>
      <span class="rw-slot" role="group" aria-label="${esc(b.label)}, alternative ${b.chosen + 1} of ${b.alts.length}"><button type="button" data-rw="alt" data-d="-1" data-i="${i}" aria-label="Previous alternative (${modKey} [)">${ic('previous')}</button><span>${b.chosen + 1} of ${b.alts.length}</span><button type="button" data-rw="alt" data-d="1" data-i="${i}" aria-label="Next alternative (${modKey} ])">${ic('next')}</button></span></div>
      <div class="rw-text" tabindex="0" data-i="${i}" data-alt>${renderLS(a.src)}</div></div>${rg}</div>`;
  }
  const show = b.aud && !laterOn() ? '' : b.src;
  return `<div class="rw-block" data-i="${i}" ${b.aud && laterOn() ? 'data-aud' : ''}>${lg}<div class="rw-text" tabindex="0" data-i="${i}" ${b.t === 'h' ? 'data-h' : ''} ${RS.source ? 'data-source contenteditable="true"' : ''} role="textbox" aria-multiline="true" aria-label="${b.t === 'h' ? 'Heading' : 'Paragraph'} ${i + 1}">${RS.source ? sourceLS(show) : renderLS(show)}</div>${rg}</div>`;
}

/* ---- the one formatting bar (M4) */
function barHTML(sel) {
  const match = sel ? Object.keys(RW.entries).find((k) => k.toLowerCase().includes(sel.toLowerCase().trim()) && sel.trim().length > 2) : null;
  const items = [
    `<button type="button" data-f="style" aria-haspopup="menu" data-keep-open>${ic('heading')}<span class="lbl">Text</span>${ic('expand')}</button>`, '<span class="sep"></span>',
    `<button type="button" data-f="bold" aria-label="Bold (${modKey} B)" title="Bold (${modKey} B)">${ic('bold')}</button>`,
    `<button type="button" data-f="italic" aria-label="Italic (${modKey} I)" title="Italic (${modKey} I)">${ic('italic')}</button>`,
    `<button type="button" data-f="list" aria-label="List" title="List">${ic('list')}</button>`, '<span class="sep"></span>',
    `<button type="button" data-f="this" title="Link to a person, a place or a thing (${modKey} K)">${ic('entity-link')}<span class="lbl">${match ? `This is ${esc(match)}` : 'This is…'}</span></button>`
  ];
  if (laterOn()) items.push(`<button type="button" data-f="aud" title="Who can see this passage">${ic('private')}<span class="lbl">Who can see this…</span></button>`, `<button type="button" data-f="comment" title="Comment">${ic('announce')}<span class="visually-hidden">Comment</span></button>`);
  return `<div class="rw-bar" role="toolbar" aria-label="Formatting">${items.join('')}</div>`;
}
function phoneBar() {
  const pb = $('#rw-phonebar'); if (!pb) return;
  pb.innerHTML = RS.mode === 'write' && !RS.place && isPhone() ? barHTML() : '';
  pb.hidden = !pb.innerHTML;
}
let rwSel = '';
function showFloat() {
  $$('.rw-float').forEach((x) => x.remove());
  if (RS.bar !== 'selection' || isPhone() || RS.mode !== 'write') return;
  const s = getSelection(); if (!s.rangeCount || s.isCollapsed) return;
  const t = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement).closest('.rw-text[contenteditable="true"]'); if (!t) return;
  rwSel = s.toString();
  const r = s.getRangeAt(0).getBoundingClientRect(), sc = $('#rw-scroll'), b = sc.getBoundingClientRect();
  const f = document.createElement('div'); f.className = 'rw-float'; f.innerHTML = barHTML(rwSel);
  f.style.left = (r.left + r.width / 2 - b.left) + 'px'; f.style.top = (r.top - b.top + sc.scrollTop - 46) + 'px';
  sc.appendChild(f); f.addEventListener('mousedown', (e) => e.preventDefault()); f.addEventListener('click', barClick);
}
function barClick(e) {
  const b = e.target.closest('[data-f]'); if (!b) return; const k = b.dataset.f;
  const s = getSelection(); const text = s.toString();
  const ins = (x) => document.execCommand('insertText', false, x);
  if (k === 'bold') ins(`**${text || 'bold text'}**`);
  else if (k === 'italic') ins(`*${text || 'italic text'}*`);
  else if (k === 'list') ins(`- ${text}`);
  else if (k === 'style') openMenu(b, [['Text', 'p'], ['Heading 1', 'h'], ['Heading 2', 'h'], ['Heading 3', 'h']].map(([l, t], i) => ({ label: l, kbd: i ? `${modKey} Alt ${i}` : '', fn: () => setBlockType(t) })), { label: 'Style' });
  else if (k === 'this') thisIs(text);
  else if (k === 'aud') whoCanSee(RS.cur);
  else if (k === 'comment') toast({ title: 'Comments on a passage come with S8', text: 'Drawn here so the margin has room for them.' });
  $$('.rw-float').forEach((x) => x.remove());
}
function thisIs(text) {
  const match = Object.keys(RW.entries).find((k) => text && k.toLowerCase().includes(text.toLowerCase().trim()) && text.trim().length > 2);
  const link = (name) => { const t = (text || '').trim(); document.execCommand('insertText', false, !t || t === name ? `[[${name}]]` : `[[${name}|${t}]]`); toast({ title: `Linked to ${name}`, text: 'The words you wrote stay as they are.' }); };
  if (match) { link(match); return; }
  const el = document.activeElement;
  openDialog({ title: 'Link these words', label: 'Link', body: `<p class="t-meta muted" style="margin-top:0">People, places and things you can see in this library.</p><div class="stack-tight">${Object.entries(RW.entries).map(([k, v]) => `<button type="button" class="btn btn--quiet" style="justify-content:flex-start;width:100%" data-pick="${esc(k)}">${ic(v.icon)}${esc(k)} <span class="t-meta muted">· ${v.kind}</span></button>`).join('')}</div>`,
    actions: [{ label: 'Cancel' }], init: (d) => d.addEventListener('click', (e) => { const p = e.target.closest('[data-pick]'); if (!p) return; closeOv(); if (el) el.focus(); setTimeout(() => link(p.dataset.pick), 0); }) });
}

/* ---- editing: Live (the paragraph being written shows its source), or Source everywhere */
function bindWrite() {
  const sheet = $('#rw-sheet'); const sc = $('#rw-scroll');
  sc.onclick = writeClick;
  sheet.addEventListener('mousedown', (e) => { const l = e.target.closest('.rw-link'); if (l && !l.closest('[contenteditable="true"]')) e.preventDefault(); });
  sheet.addEventListener('focusin', (e) => {
    if (e.target.closest('.rw-link')) return;
    const t = e.target.closest('.rw-text'); if (!t) return;
    setCurrent(+t.dataset.i);
    const b = RN(RS.node).blocks[+t.dataset.i];
    if (!RS.source && t.getAttribute('contenteditable') !== 'true' && b && b.t !== 'alt' && !(b.aud && !laterOn())) {
      t.setAttribute('contenteditable', 'true'); t.innerHTML = sourceLS(b.src);
      const r = document.createRange(); r.selectNodeContents(t); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    }
    $('#rw-dock') && $('#rw-dock').setAttribute('data-live', '');
  });
  sheet.addEventListener('focusout', (e) => {
    const t = e.target.closest('.rw-text'); if (!t || t.getAttribute('contenteditable') !== 'true') return;
    const i = +t.dataset.i; const b = RN(RS.node).blocks[i]; if (!b) return;
    const next = t.innerText.replace(/\n$/, '');
    if (next !== b.src) { b.src = next; rwDirty(); refreshCounts(); }
    if (!RS.source) { t.removeAttribute('contenteditable'); t.innerHTML = renderLS(b.src); }
    $('#rw-dock') && $('#rw-dock').removeAttribute('data-live');
  });
  sheet.addEventListener('input', (e) => { if (e.target.closest('.rw-text')) rwDirty(); if (e.target.matches('[data-rw-title]')) { RN(RS.node).title = e.target.textContent; rwDirty(); rwRail(); } });
  sheet.addEventListener('keydown', writeKeys);
  const grips = $$('.rw-grip', sheet);
  grips.forEach((g) => { g.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/rw-block', g.dataset.i); e.dataTransfer.effectAllowed = 'move'; }); });
  sheet.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/rw-block')) e.preventDefault(); });
  sheet.addEventListener('drop', (e) => {
    const from = e.dataTransfer.getData('text/rw-block'); if (from === '') return; e.preventDefault();
    const t = e.target.closest('.rw-block'); const to = t ? +t.dataset.i : RN(RS.node).blocks.length - 1;
    moveBlock(+from, to);
  });
}
function setCurrent(i) { RS.cur = i; $$('.rw-block').forEach((x) => x.toggleAttribute('data-current', +x.dataset.i === i)); }
function refreshCounts() { S.meta = metaRW(); updateStatus(); const sub = $('.rw-sub .num'); if (sub) sub.textContent = `${fmtN(ownWords(RS.node))} words`; rwRail(true); }
function writeKeys(e) {
  const t = e.target.closest('.rw-text'); const mod = e.ctrlKey || e.metaKey;
  if (e.target.matches('[data-rw-title]') && e.key === 'Enter') { e.preventDefault(); const f = $('.rw-text'); if (f) f.focus(); return; }
  if (!t) return; const i = +t.dataset.i; const blocks = RN(RS.node).blocks;
  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); t.blur(); moveBlock(i, i + (e.key === 'ArrowUp' ? -1 : 1), true); return; }
  if (mod && e.altKey && ['1', '2', '3'].includes(e.key)) { e.preventDefault(); setBlockType('h'); return; }
  if (mod && (e.key === 'b' || e.key === 'i')) { e.preventDefault(); const s = getSelection().toString(); const m = e.key === 'b' ? '**' : '*'; document.execCommand('insertText', false, `${m}${s || (e.key === 'b' ? 'bold' : 'italic')}${m}`); return; }
  if (mod && e.key.toLowerCase() === 'k' && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); thisIs(getSelection().toString()); return; }
  if ((e.key === 'ContextMenu') || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); blockMenu($(`.rw-grip[data-i="${i}"]`), i); return; }
  if (e.key === 'Escape') { e.preventDefault(); t.blur(); t.focus(); return; }
  if (RS.source || t.hasAttribute('data-alt')) return;
  const sel = getSelection(); const atEnd = sel.isCollapsed && caretOffset(t) >= t.innerText.replace(/\n$/, '').length;
  if (e.key === 'Enter' && !e.shiftKey && atEnd && t.getAttribute('contenteditable') === 'true') {
    e.preventDefault(); t.blur(); blocks.splice(i + 1, 0, { t: 'p', src: '' }); rwDirty(); rwMain(); const n = $(`.rw-text[data-i="${i + 1}"]`); if (n) n.focus(); return;
  }
  if (e.key === 'Backspace' && t.innerText.replace(/\n$/, '') === '' && blocks.length > 1) {
    e.preventDefault(); blocks.splice(i, 1); rwDirty(); rwMain(); const p = $(`.rw-text[data-i="${Math.max(0, i - 1)}"]`); if (p) p.focus(); return;
  }
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.shiftKey && !mod) {
    const off = caretOffset(t), len = t.innerText.replace(/\n$/, '').length;
    if ((e.key === 'ArrowDown' && off >= len) || (e.key === 'ArrowUp' && off === 0)) { const n = $(`.rw-text[data-i="${i + (e.key === 'ArrowDown' ? 1 : -1)}"]`); if (n) { e.preventDefault(); n.focus(); } }
  }
}
function caretOffset(el) { const s = getSelection(); if (!s.rangeCount) return 0; const r = s.getRangeAt(0).cloneRange(); r.selectNodeContents(el); r.setEnd(s.getRangeAt(0).endContainer, s.getRangeAt(0).endOffset); return r.toString().length; }
function setBlockType(t) {
  const i = RS.cur; if (i === null) return; const b = RN(RS.node).blocks[i]; if (!b || b.t === 'alt') return;
  const el = $(`.rw-text[data-i="${i}"]`); if (el && el.getAttribute('contenteditable') === 'true') b.src = el.innerText.replace(/\n$/, '');
  b.t = t; rwDirty(); rwMain(); const n = $(`.rw-text[data-i="${i}"]`); if (n) n.focus();
}

function rwUndo(title, undo, text) {
  S.undo.push({ title, undo });
  toast({ kind: 'undo', icon: 'select-item', title, text, action: { label: 'Undo', fn: () => { undo(); S.undo = S.undo.filter((u) => u.undo !== undo); } } });
}
/* ---- structural changes: in place, animated, pending where the server decides, with Undo (M1, M7) */
const snap = () => JSON.stringify(RW.nodes);
function structural(title, fn, { pending, at, text } = {}) {
  const before = snap();
  const run = () => {
    if (fn() === false) return;
    flip(() => { rwRail(); rwMain(); });
    rwUndo(title, () => { RW.nodes = JSON.parse(before); if (!RW.nodes[RS.node]) RS.node = firstLeaf(RWK().root); flip(() => { rwRail(); rwMain(); }); say('Undone: ' + title); }, text);
    rwDirty(); say(title);
  };
  if (!pending) { run(); return; }
  const el = $(`.rw-text[data-i="${at}"]`); if (el) el.dataset.pending = pending;
  say(pending); setTimeout(run, 650);
}
function flip(update) {
  const els = () => $$('.rw-row[data-id], .rw-block > .rw-text, .rw-childrow');
  const key = (el) => el.dataset.id || (el.closest('.rw-block') ? 'b' + el.textContent.slice(0, 40) : el.textContent);
  const first = new Map(els().map((el) => [key(el), el.getBoundingClientRect()]));
  update();
  if (reducedMotion()) return;
  els().forEach((el) => { const a = first.get(key(el)); if (!a) { el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' }); return; } const b = el.getBoundingClientRect(); const dy = a.top - b.top, dx = a.left - b.left; if (dx || dy) el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(0.2,0.8,0.2,1)' }); });
}
function moveBlock(from, to, keyboard) {
  const blocks = RN(RS.node).blocks; if (to < 0 || to >= blocks.length || from === to) return;
  structural(`Moved paragraph ${from + 1} to ${to + 1}`, () => { const [b] = blocks.splice(from, 1); blocks.splice(to, 0, b); });
  if (keyboard) setTimeout(() => { const g = $(`.rw-grip[data-i="${to}"]`); setCurrent(to); if (g) g.focus(); }, 0);
}
function makeChapter(i) {
  const id = 'n' + Date.now().toString(36);
  structural('Made a Chapter', () => { const [b] = RN(RS.node).blocks.splice(i, 1); RW.nodes[id] = { title: b.src.split(/[.!?]/)[0].slice(0, 40) || 'New chapter', kind: 'chapter', children: [], blocks: [b] }; const p = parentOfN(RS.node); const host = p ? p.p : RS.node; const at = p ? p.i + 1 : RN(host).children.length; RN(host).children.splice(at, 0, id); }, { pending: 'Making a Chapter…', at: i, text: 'Its text, notes and history go with it.' });
}
function splitHere(i) {
  structural('Split the text', () => { const b = RN(RS.node).blocks[i]; const cut = b.src.indexOf('. ') + 1; if (cut <= 0) { toast({ kind: 'error', title: 'Not split here', text: 'There is no safe place to split inside one sentence. Put the cursor between paragraphs.' }); return false; } RN(RS.node).blocks.splice(i, 1, { ...b, src: b.src.slice(0, cut) }, { t: 'p', src: b.src.slice(cut + 1) }); }, { pending: 'Splitting…', at: i });
}
function blockMenu(anchor, i) {
  const b = RN(RS.node).blocks[i]; if (!b) return;
  const items = [
    { label: 'Move up', icon: 'up', kbd: 'Alt ↑', fn: () => moveBlock(i, i - 1, true) },
    { label: 'Move down', icon: 'down', kbd: 'Alt ↓', fn: () => moveBlock(i, i + 1, true) },
    { label: 'Move to another chapter…', icon: 'move', fn: () => moveToChapter(i) },
    { sep: true },
    { label: 'Split here', icon: 'split', fn: () => splitHere(i) },
    { label: 'Make a Chapter', icon: 'kind-chapter-add', fn: () => makeChapter(i) },
    { label: 'Make a Scene (to use elsewhere)', icon: 'kind-scene', fn: () => structural('Made a Scene', () => { b.shared = true; }, { pending: 'Making a Scene…', at: i, text: 'It stays here as a shared telling.' }) }
  ];
  if (laterOn()) items.push({ label: 'Who can see this…', icon: 'private', fn: () => whoCanSee(i) }, { label: 'Add an alternative', icon: 'fork', fn: () => addAlternative(i) }, { label: 'Style…', icon: 'appearance', fn: () => styleMenu(anchor, i) });
  items.push({ label: 'Compare with…', icon: 'compare', fn: () => { RS.place = 'history'; rwMain(); } }, { label: 'Copy link', icon: 'link', fn: () => toast({ title: 'Link copied' }) }, { sep: true }, { label: 'Remove', icon: 'delete', danger: true, fn: () => structural('Removed a paragraph', () => { RN(RS.node).blocks.splice(i, 1); }) });
  openMenu(anchor || $('#rw-sheet'), items, { label: 'Block', align: 'left' });
}
function styleMenu(anchor, i) {
  const b = RN(RS.node).blocks[i];
  openMenu(anchor, ['Plain', 'Epigraph', 'Pull-quote', 'Notice box', 'In-world document'].map((s) => ({ label: s, check: (b.style || 'Plain') === s, fn: () => { b.style = s === 'Plain' ? undefined : s; rwMain(); toast({ title: `Style: ${s}`, text: 'It shows in Read and print. The editor stays plain.' }); } })), { label: 'Style' });
}
function moveToChapter(i) {
  const w = RWK(); const nums = numbers(w.root); const all = []; const walk = (id) => RN(id).children.forEach((c) => { all.push(c); walk(c); }); walk(w.root);
  openDialog({ title: 'Move to another chapter', body: `<div class="stack-tight">${all.filter((c) => c !== RS.node).map((c) => `<button type="button" class="btn btn--quiet" style="justify-content:flex-start;width:100%" data-to="${c}"><span class="num muted">${nums[c] || ''}</span> ${esc(RN(c).title)}</button>`).join('')}</div>`, actions: [{ label: 'Cancel' }],
    init: (d) => d.addEventListener('click', (e) => { const p = e.target.closest('[data-to]'); if (!p) return; closeOv(); structural(`Moved to “${RN(p.dataset.to).title}”`, () => { const [b] = RN(RS.node).blocks.splice(i, 1); RN(p.dataset.to).blocks.push(b); }, { pending: 'Moving…', at: i }); }) });
}
function addAlternative(i) {
  const b = RN(RS.node).blocks[i];
  structural('Added an alternative', () => { RN(RS.node).blocks.splice(i, 1, { t: 'alt', label: 'Alternatives', chosen: 0, alts: [{ name: 'First', src: b.src }, { name: 'Second', src: '' }] }); }, { text: 'Readers see only the chosen one.' });
}
function whoCanSee(i) {
  if (i === null || i === undefined) { toast({ title: 'Put the cursor in a passage first' }); return; }
  const b = RN(RS.node).blocks[i]; const opts = ['Everyone who can read this work', 'GM only', 'Mira’s player', 'Gull’s Rest crowd'];
  const curA = b.aud || opts[0];
  openDialog({ title: 'Who can see this passage', body: `<p class="t-meta muted" style="margin-top:0">It stays in its place in “${esc(RN(RS.node).title)}”. Anyone else reads the chapter without it, and nothing shows that it is missing.</p>${opts.map((o) => `<label class="row" style="gap:8px;padding:6px 0"><input type="radio" name="aud" value="${esc(o)}" ${o === curA ? 'checked' : ''}> ${esc(o)}</label>`).join('')}`,
    actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary', fn: (d) => { const v = $('input[name="aud"]:checked', d).value; structural(v === opts[0] ? 'Passage shown to everyone' : `Passage: ${v}`, () => { b.aud = v === opts[0] ? undefined : v; }, { pending: 'Saving who can see it…', at: i }); } }] });
}
function switchAlt(i, d) {
  const b = RN(RS.node).blocks[i]; if (!b || b.t !== 'alt') return;
  b.chosen = (b.chosen + d + b.alts.length) % b.alts.length; rwDirty(); rwMain();
  say(`${b.label}: ${b.alts[b.chosen].name}, chosen`); const g = $(`.rw-slot button[data-i="${i}"][data-d="${d}"]`); if (g) g.focus();
}

/* ---- clicks on the page */
function writeClick(e) {
  const link = e.target.closest('.rw-link'); if (link && !link.closest('[contenteditable="true"]')) { e.preventDefault(); entryCard(link); return; }
  const a = e.target.closest('[data-rw]'); if (!a) { if (!e.target.closest('.rw-card')) $$('.rw-card').forEach((x) => x.remove()); return; }
  headClick(a, e);
}
function headClick(a, e) {
  const k = a.dataset.rw;
  if (k === 'mode') setMode(a.dataset.v);
  else if (k === 'rail') toggleRail();
  else if (k === 'share') openShare();
  else if (k === 'more') moreMenu(a);
  else if (k === 'grip') { setCurrent(+a.dataset.i); blockMenu(a, +a.dataset.i); }
  else if (k === 'node') openNode(a.dataset.id);
  else if (k === 'alt') switchAlt(+a.dataset.i, +a.dataset.d);
  else if (k === 'aud') whoCanSee(+a.dataset.i);
  else if (k === 'plus') openMenu(a, [{ label: 'Text', icon: 'edit', fn: () => { RN(RS.node).blocks.push({ t: 'p', src: '' }); rwMain(); const l = $$('.rw-text').pop(); if (l) l.focus(); } }, { label: 'Picture…', icon: 'picture', fn: () => toast({ title: 'Choose a picture' }) }, { label: 'Chapter', icon: 'kind-chapter-add', fn: () => addChapter(RS.node) }, { label: 'Scene from elsewhere…', icon: 'kind-scene', fn: () => toast({ title: 'Find a Scene to use here' }) }], { label: 'Add', align: 'left' });
  else if (k === 'compare-copy') { RS.place = 'compare'; rwMain(); }
  else if (k === 'back-page') { RS.place = null; rwMain(); }
  else if (k === 'exit-focus') { RS.focus = false; rwMain(); }
  else if (k === 'restore') toast({ title: 'Restored that passage', text: 'Into a draft. Your current text is in History.' });
  else if (k === 'replace') { const n = findHits().length; toast({ kind: 'undo', title: `Replaced ${n} times`, text: 'A version from before is in History.', action: { label: 'Undo', fn: () => toast({ title: 'Undone' }) } }); }
  else if (k === 'rev') { RS.histPick = +a.dataset.v; rwMain(); }
  else if (k === 'readas') { RS.readAs = RS.readAs === 'you' ? 'player' : 'you'; rwMain(); }
}
function entryCard(link) {
  $$('.rw-card').forEach((x) => x.remove());
  const name = link.dataset.entry; const en = RW.entries[name] || { kind: 'Entry', icon: 'kind-entity', app: 'Beings', lines: ['No details you can see'], seen: 1 };
  const sc = $('#rw-scroll'), r = link.getBoundingClientRect(), b = sc.getBoundingClientRect();
  const c = document.createElement('div'); c.className = 'rw-card'; c.setAttribute('role', 'dialog'); c.setAttribute('aria-label', name);
  c.innerHTML = `<div class="kind">${ic(en.icon)}${en.kind}</div><h2>${esc(name)}</h2><ul>${en.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul><div class="t-meta muted">Named ${en.seen} times in this work</div><div class="actions"><button type="button" class="btn">${ic('next')}Open in ${en.app}</button><button type="button" class="btn btn--quiet" data-close-card>Close</button></div>`;
  c.style.left = Math.min(r.left - b.left, sc.clientWidth - 300) + 'px'; c.style.top = (r.bottom - b.top + sc.scrollTop + 6) + 'px';
  sc.appendChild(c); c.querySelector('button').focus();
  c.addEventListener('click', (e) => { if (e.target.closest('[data-close-card]')) { c.remove(); link.focus(); } else if (e.target.closest('.btn')) toast({ title: `Opens ${name} in ${en.app}` }); });
  c.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); c.remove(); link.focus(); } });
}

/* ---------------------------------------------------------------- the rail: Word's navigation pane, driven by keys */
function rwRail(keepFocus) {
  const el = $('#rw-rail'); if (!el) return;
  const focused = document.activeElement && document.activeElement.closest('.rw-row') ? document.activeElement.dataset.id : null;
  const w = RWK(); const nums = numbers(w.root);
  const row = (id, depth) => {
    const n = RN(id); const aud = n.aud ? `<span class="rw-lock" title="${esc(n.aud)}"><span class="visually-hidden">${esc(n.aud)}</span>${ic('private')}</span>` : '';
    const kids = n.children.length ? `<ul role="group">${n.children.map((c) => row(c, depth + 1)).join('')}</ul>` : '';
    return `<li role="none"><div class="rw-row" role="treeitem" aria-level="${depth}" ${n.children.length ? 'aria-expanded="true"' : ''} tabindex="${id === RS.node ? 0 : -1}" data-id="${id}" draggable="true" ${id === RS.node ? 'aria-current="page"' : ''}><span class="n">${nums[id] || ''}</span><span class="t">${esc(n.title)}</span>${aud}<span class="w">${fmtN(ownWords(id))}</span><button type="button" class="more" tabindex="-1" data-rowmenu="${id}" aria-label="More for ${esc(n.title)}" data-keep-open>${ic('more')}</button></div>${kids}</li>`;
  };
  el.innerHTML = `<h2><span class="grow">Outline</span><button type="button" class="icon-btn" data-railclose aria-label="Hide the outline (${modKey} \\)" style="min-height:28px;height:28px;min-width:28px">${ic('collapse')}</button></h2>
    <ul class="rw-tree" role="tree" aria-label="Outline of ${esc(w.title)}"><li role="none"><div class="rw-row rw-root" role="treeitem" aria-level="1" aria-expanded="true" tabindex="${RS.node === w.root ? 0 : -1}" data-id="${w.root}" ${RS.node === w.root ? 'aria-current="page"' : ''}><span class="t">${esc(w.title)}</span>${w.edition ? `<span class="w">${esc(w.edition)}</span>` : ''}<button type="button" class="more" tabindex="-1" data-rowmenu="${w.root}" aria-label="More for ${esc(w.title)}" data-keep-open>${ic('more')}</button></div>
    <ul role="group">${RN(w.root).children.map((c) => row(c, 2)).join('')}</ul></li></ul>
    <p class="rw-hint">Drag to reorder, or <kbd>Alt</kbd> with the arrows. <kbd>Alt →</kbd> nests, <kbd>Alt ←</kbd> lifts out.</p>`;
  if (keepFocus && focused) { const f = $(`.rw-row[data-id="${focused}"]`, el); if (f) f.focus({ preventScroll: true }); }
  el.onclick = railClick; el.onkeydown = railKeys;
  let dragId = null;
  el.ondragstart = (e) => { const r = e.target.closest('.rw-row[data-id]'); if (!r || r.classList.contains('rw-root')) return; dragId = r.dataset.id; r.setAttribute('data-dragging', ''); e.dataTransfer.setData('text/rw-node', dragId); };
  el.ondragend = () => $$('.rw-row', el).forEach((r) => { r.removeAttribute('data-dragging'); r.removeAttribute('data-drop'); });
  el.ondragover = (e) => { const r = e.target.closest('.rw-row[data-id]'); if (!r || !dragId || r.dataset.id === dragId) return; e.preventDefault(); const bx = r.getBoundingClientRect(); const y = (e.clientY - bx.top) / bx.height; $$('.rw-row', el).forEach((x) => x.removeAttribute('data-drop')); r.dataset.drop = r.classList.contains('rw-root') ? 'inside' : y < 0.3 ? 'before' : y > 0.7 ? 'after' : 'inside'; };
  el.ondrop = (e) => { const r = e.target.closest('.rw-row[data-drop]'); if (!r || !dragId) return; e.preventDefault(); placeNode(dragId, r.dataset.id, r.dataset.drop); dragId = null; };
}
function placeNode(id, target, where) {
  if (insideN(target, id)) { toast({ kind: 'error', title: 'Not there', text: 'A chapter cannot go inside itself. Nothing moved.' }); return; }
  structural(`Moved “${RN(id).title}”`, () => {
    const from = parentOfN(id); RN(from.p).children.splice(from.i, 1);
    if (where === 'inside') RN(target).children.push(id);
    else { const t = parentOfN(target); RN(t.p).children.splice(t.i + (where === 'after' ? 1 : 0), 0, id); }
  });
  setTimeout(() => { const r = $(`.rw-row[data-id="${id}"]`); if (r) r.focus(); }, 0);
}
function railClick(e) {
  if (e.target.closest('[data-railclose]')) { toggleRail(); return; }
  const m = e.target.closest('[data-rowmenu]'); if (m) { e.stopPropagation(); rwRowMenu(m, m.dataset.rowmenu); return; }
  const r = e.target.closest('.rw-row[data-id]'); if (r) openNode(r.dataset.id);
}
function rwRowMenu(anchor, id) {
  const w = RWK();
  if (id === w.root) {
    openMenu(anchor, [
      { label: 'Add a chapter', icon: 'kind-chapter-add', fn: () => addChapter(id) },
      { label: 'Numbering and contents…', icon: 'list-numbered', fn: () => { RS.place = 'settings'; rwMain(); } },
      { label: 'Editions…', icon: 'kind-edition', fn: () => { RS.place = 'settings'; rwMain(); } },
      ...(w.id === 'crier' ? [{ label: 'New issue from this one', icon: 'copy', fn: () => toast({ title: 'Issue 15 made from Issue 14', text: 'The masthead stays shared. It starts private.' }) }] : [])
    ], { label: w.title, align: 'left' });
    return;
  }
  const p = parentOfN(id);
  openMenu(anchor, [
    { label: 'Open', icon: 'next', kbd: 'Enter', fn: () => openNode(id) },
    { label: 'Move up', icon: 'up', kbd: 'Alt ↑', fn: () => railMove(id, -1) },
    { label: 'Move down', icon: 'down', kbd: 'Alt ↓', fn: () => railMove(id, 1) },
    { label: 'Nest under the one above', icon: 'indent', kbd: 'Alt →', fn: () => railNest(id) },
    { label: 'Lift out one level', icon: 'outdent', kbd: 'Alt ←', fn: () => railLift(id) },
    { label: 'Join with the one above…', icon: 'join', kbd: `${modKey} J`, fn: () => railJoin(id) },
    { label: 'Add a chapter after', icon: 'kind-chapter-add', fn: () => addChapter(p.p, p.i + 1) },
    { sep: true },
    { label: 'Remove from the outline', icon: 'unassign', danger: true, fn: () => structural(`Took “${RN(id).title}” out of the outline`, () => { RN(p.p).children.splice(p.i, 1); if (RS.node === id) RS.node = firstLeaf(w.root); }, { text: 'Its text and subchapters are kept, as a chapter on its own.' }) }
  ], { label: RN(id).title, align: 'left' });
}
function addChapter(parent, at) {
  const id = 'n' + Date.now().toString(36);
  structural('Added a chapter', () => { RW.nodes[id] = { title: 'Untitled chapter', kind: 'chapter', children: [], blocks: [{ t: 'p', src: '' }] }; RN(parent).children.splice(at === undefined ? RN(parent).children.length : at, 0, id); });
  openNode(id, true);
}
function railMove(id, d) { const p = parentOfN(id); const to = p.i + d; if (to < 0 || to >= RN(p.p).children.length) return; structural(`Moved “${RN(id).title}” ${d < 0 ? 'up' : 'down'}`, () => { RN(p.p).children.splice(p.i, 1); RN(p.p).children.splice(to, 0, id); }); refocusRow(id); }
function railNest(id) { const p = parentOfN(id); if (p.i === 0) { toast({ title: 'Nothing above to nest under' }); return; } const above = RN(p.p).children[p.i - 1]; structural(`Nested “${RN(id).title}” under “${RN(above).title}”`, () => { RN(p.p).children.splice(p.i, 1); RN(above).children.push(id); }); refocusRow(id); }
function railLift(id) { const p = parentOfN(id); const gp = parentOfN(p.p); if (!gp) { toast({ title: 'Already at the top level' }); return; } structural(`Lifted “${RN(id).title}” out one level`, () => { RN(p.p).children.splice(p.i, 1); RN(gp.p).children.splice(gp.i + 1, 0, id); }); refocusRow(id); }
function railJoin(id) {
  const p = parentOfN(id); if (p.i === 0) { toast({ title: 'Nothing above to join with' }); return; } const above = RN(p.p).children[p.i - 1];
  openDialog({ title: `Join “${RN(id).title}” into “${RN(above).title}”?`, body: `<p style="margin-top:0">Its text and pictures move to the end of “${esc(RN(above).title)}”, in the same order. Its notes and history stay with it, and links to it lead to the joined text.</p>`, actions: [{ label: 'Cancel' }, { label: 'Join', kind: 'primary', auto: true, fn: () => { structural('Joined two chapters', () => { RN(above).blocks.push(...RN(id).blocks); RN(above).children.push(...RN(id).children); RN(p.p).children.splice(p.i, 1); if (RS.node === id) RS.node = above; }, { text: 'The version before the join is in History.' }); refocusRow(above); } }] });
}
const refocusRow = (id) => setTimeout(() => { const r = $(`.rw-row[data-id="${id}"]`); if (r) r.focus({ preventScroll: true }); }, 0);
function railKeys(e) {
  const r = e.target.closest('.rw-row[data-id]'); if (!r) return; const id = r.dataset.id; const mod = e.ctrlKey || e.metaKey;
  const rows = $$('.rw-row[data-id]', $('#rw-rail')); const i = rows.indexOf(r);
  const focusRow = (x) => { if (!x) return; rows.forEach((y) => y.tabIndex = -1); x.tabIndex = 0; x.focus(); };
  if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); railMove(id, -1); }
  else if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); railMove(id, 1); }
  else if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); railNest(id); }
  else if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); railLift(id); }
  else if (mod && e.key.toLowerCase() === 'j') { e.preventDefault(); railJoin(id); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); focusRow(rows[i + 1]); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); focusRow(rows[i - 1]); }
  else if (e.key === 'Home') { e.preventDefault(); focusRow(rows[0]); }
  else if (e.key === 'End') { e.preventDefault(); focusRow(rows[rows.length - 1]); }
  else if (e.key === 'Enter') { e.preventDefault(); openNode(id, true); }
  else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); rwRowMenu(r, id); }
}
function openNode(id, focusText) {
  RS.node = id; RS.place = null; RS.cur = null; if (RS.mode === 'read') RS.mode = 'read';
  rwRail(); rwMain(); $('#rw-scroll').scrollTop = 0;
  if (RS.mode === 'read') { const h = $(`[data-anchor="${id}"]`); if (h) jumpTo(h); }
  if (focusText) { const t = $('.rw-text') || $('.rw-title'); if (t) t.focus(); }
  if (isSmall() && RS.rail === 'open') toggleRail(true);
  S.meta = metaRW(); updateStatus();
}
function toggleRail(silent) {
  RS.rail = RS.rail === 'open' ? 'closed' : 'open'; $('#rw').dataset.rail = RS.rail; rwMain();
  if (RS.rail === 'open' && !silent) { const r = $('.rw-row[aria-current="page"]') || $('.rw-row'); if (r) setTimeout(() => r.focus(), 60); }
}

/* ---------------------------------------------------------------- the head's menus and dialogs */
function moreMenu(a) {
  openMenu(a, [
    { label: RS.focus ? 'Leave focus' : 'Focus', icon: 'focus-mode', kbd: `${modKey} Shift F`, fn: () => { RS.focus = !RS.focus; rwMain(); } },
    { label: 'Details', icon: 'layout-inspect', kbd: `${modKey} Alt I`, fn: () => toggleInsp() },
    { label: RS.source ? 'Show formatted (Live)' : 'Show the source', icon: 'code', kbd: `${modKey} /`, fn: () => toggleSource() },
    { label: 'Find in this work…', icon: 'search', fn: () => { RS.place = 'find'; rwMain(); } },
    { label: 'History and compare…', icon: 'history', fn: () => { RS.place = 'history'; rwMain(); } },
    { sep: true },
    ...(laterOn() ? [{ label: 'Look…', icon: 'appearance', fn: () => lookMenu(a) }] : []),
    { label: 'Export…', icon: 'export', kbd: `${modKey} P`, fn: () => openDialog({ title: 'Export', body: '<p style="margin-top:0">The saved writing, as it reads.</p><div class="stack-tight"><button type="button" class="btn" style="width:100%;justify-content:flex-start">Plain text files and your pictures, in a ZIP</button><button type="button" class="btn" style="width:100%;justify-content:flex-start">Word document</button><button type="button" class="btn" style="width:100%;justify-content:flex-start">Markdown</button><button type="button" class="btn" style="width:100%;justify-content:flex-start">Print or save as PDF</button></div>', actions: [{ label: 'Close' }] }) },
    { label: 'Numbering, contents and editions…', icon: 'settings', fn: () => { RS.place = 'settings'; rwMain(); } }
  ], { label: 'More' });
}
function lookMenu(a) {
  const w = RWK();
  openMenu(a, [['plain', 'Plain'], ['book', 'Book'], ['tome', 'Tome'], ['scroll', 'Scroll'], ['front', 'Front page']].map(([v, l]) => ({ label: l, check: w.look === v, fn: () => { w.look = v; setMode('read'); toast({ title: `Look: ${l}`, text: 'Read and print show it. The editor stays plain.' }); } })), { label: 'Look' });
}
function openShare() {
  const w = RWK(); const opts = ['Only you', 'Everyone at the table', 'Choose people…'];
  openDialog({ title: `Share “${esc(w.title)}”`, label: 'Share', body: `<h3 class="t-sub" style="margin:0 0 var(--s-2)">Who can read it</h3>${opts.map((o) => `<label class="row" style="gap:8px;padding:6px 0"><input type="radio" name="share" value="${o}" ${o === w.share ? 'checked' : ''}> ${o}</label>`).join('')}
    <p class="t-meta muted">Passages marked for fewer people stay hidden from everyone else.</p>
    <h3 class="t-sub" style="margin:var(--s-4) 0 var(--s-2)">People reading to give notes</h3><div class="row" style="gap:8px"><input class="input" type="email" placeholder="Their email" aria-label="Reviewer email" style="flex:1"><button type="button" class="btn">Add</button></div>
    <p class="t-meta muted">They read this edition and write notes only they and you can see. Editing is not live: if two people change the same text, each chooses which version to keep.</p>`,
    actions: [{ label: 'Cancel' }, { label: 'Done', kind: 'primary', fn: (d) => { const v = $('input[name="share"]:checked', d).value; w.share = v === 'Choose people…' ? 'Mira, Joss' : v; rwMain(); } }] });
}
function setMode(m) { RS.mode = m; RS.place = null; flipView(); }
function flipView() { if (document.startViewTransition && !reducedMotion()) document.startViewTransition(() => rwMain()); else rwMain(); }
function toggleInsp() { RS.insp = !RS.insp; rwInsp(); if (RS.insp) setTimeout(() => { const h = $('#rw-insp h2 button'); if (h) h.focus(); }, 30); }
function toggleSource() { RS.source = !RS.source; rwMain(); toast({ title: RS.source ? 'Source' : 'Live', text: RS.source ? 'Every paragraph as you wrote it.' : 'Paragraphs formatted; the one you write in shows its source.' }); }

/* ---------------------------------------------------------------- the inspector (M10, M17) */
function rwInsp() {
  const el = $('#rw-insp'); if (!el) return; el.hidden = !RS.insp; if (!RS.insp) return;
  const n = RN(RS.node); const own = ownWords(RS.node); const goal = 1500;
  const linked = Object.keys(RW.entries).filter((k) => n.blocks.some((b) => blockText(b).includes(`[[${k}`)));
  el.innerHTML = `<h2><span class="grow">Details</span><button type="button" class="icon-btn" data-inspclose aria-label="Close details">${ic('close')}</button></h2>
    <section><h3>This text</h3><div class="row"><span class="grow">Description</span><button type="button" class="btn btn--quiet">Add</button></div><div class="row"><span class="grow">Notes (only you)</span><span class="t-meta muted">2</span></div><div class="row"><span class="grow">Told by</span><span class="t-meta muted">Nobody chosen</span></div><div class="row"><span class="grow">When it happens</span><span class="t-meta muted">Not set</span></div><div class="row"><button type="button" class="btn">Check names</button><button type="button" class="btn">Suggest dates</button></div></section>
    <section><h3>On this page</h3>${linked.length ? linked.map((k) => `<div class="row">${ic(RW.entries[k].icon)}<span class="grow">${esc(k)}</span><span class="t-meta muted">${RW.entries[k].kind}</span></div>`).join('') : '<p class="t-meta muted">No people or places linked yet. Select a name and choose “This is…”.</p>'}</section>
    <section id="rw-count"><h3>Count and goals</h3><div class="row"><span class="grow">This page</span><b class="num">${fmtN(own)}</b></div><div class="row"><span class="grow">Whole book</span><b class="num">${fmtN(allWords(RWK().root))}</b></div>
      <div class="row"><span class="grow">Goal for this page</span><span class="num">${fmtN(goal)}</span></div><div class="rw-meter" aria-hidden="true"><i style="width:${Math.min(100, Math.round(own / goal * 100))}%"></i></div>
      <div class="row" style="margin-top:var(--s-2)"><button type="button" class="btn">${ic('goal')}Start a session goal</button><button type="button" class="btn">${ic('kind-clock-play')}Timer</button></div><p class="t-meta muted">Goals and the timer are yours, kept in this browser tab.</p></section>
    ${n.copyOf || n.shared ? `<section><h3>Copies</h3><p>${n.shared ? 'Shared with every issue that uses it.' : `Another copy is in ${esc(n.copyOf)}.`}</p><button type="button" class="btn" data-rw="compare-copy">${ic('compare')}Compare</button></section>` : ''}`;
  el.onclick = (e) => { if (e.target.closest('[data-inspclose]')) toggleInsp(); else if (e.target.closest('[data-rw="compare-copy"]')) { RS.place = 'compare'; rwMain(); } else if (e.target.closest('.btn')) toast({ title: e.target.closest('.btn').textContent.trim() }); };
}

/* ---------------------------------------------------------------- Read: the same page, editing off, shaped by the look */
function readHTML() {
  const w = RWK(); const nums = numbers(w.root); const player = RS.readAs === 'player';
  const para = (b) => {
    if (b.t === 'alt') return `<p>${renderLS(b.alts[b.chosen].src)}</p>`;
    if (b.aud) { if (!laterOn() || player) return ''; return `<div class="gm"><span class="rw-mark">${ic('private')}${esc(b.aud)}</span><p>${renderLS(b.src)}</p></div>`; }
    return b.t === 'h' ? `<h3>${renderLS(b.src)}</h3>` : `<p>${renderLS(b.src)}</p>`;
  };
  const asLine = laterOn() ? `<div class="reading-as">${ic('eye')}Reading as <button type="button" class="btn btn--quiet" data-rw="readas" style="min-height:26px">${RS.readAs === 'you' ? 'you, the author' : 'Mira’s player'}${ic('expand')}</button></div>` : '';
  const share = `<div class="reading-as">${ic(w.share === 'Only you' ? 'private' : 'visibility')}${w.share === 'Only you' ? 'Only you can read this.' : `${esc(w.share)} can read this.`}</div>`;
  const exit = RS.focus ? `<button type="button" class="btn rw-exitfocus" data-rw="exit-focus">Leave focus <kbd class="rw-k">Esc</kbd></button>` : '';
  let body;
  if (w.look === 'front') {
    const piece = (id) => { const n = RN(id); if (n.aud && player) return ''; return `<section class="piece" data-style="${esc(n.style || '')}" data-anchor="${id}"><h2>${esc(n.title)}</h2>${n.byline && laterOn() ? `<p class="byline">by ${esc(n.byline)}</p>` : ''}${n.aud && laterOn() ? `<span class="rw-mark">${ic('private')}${esc(n.aud)}</span>` : ''}<div class="body">${n.blocks.map(para).join('')}</div></section>`; };
    const ks = RN(w.root).children; const mast = RN(ks[0]);
    body = `<div class="rw-paper"><div class="mast">${mast.blocks.map((b, i) => i === 0 ? `<h1>${renderLS(b.src)}</h1>` : `<p>${renderLS(b.src)}</p>`).join('')}</div><div class="cols"><div>${piece(ks[1])}</div><div>${ks.slice(2).map(piece).join('')}</div></div></div>`;
  } else {
    const walk = (id, depth) => RN(id).children.map((c) => `<h2 data-anchor="${c}" style="${depth ? 'font-size:1.5rem' : ''}">${nums[c] ? `<span class="n">${nums[c]}</span>` : ''}${esc(RN(c).title)}</h2>${RN(c).blocks.map(para).join('')}${walk(c, depth + 1)}`).join('');
    const tp = w.look === 'book' || w.look === 'tome' ? `<div class="rw-titlepage"><h1>${esc(w.title)}</h1><div class="by">Tobi’s scholar, Ysolde of the North Steps</div></div>` : `<h1>${esc(w.title)}</h1>`;
    body = `${tp}${RN(w.root).blocks.map(para).join('')}${walk(w.root, 0)}`;
  }
  return `${RS.focus ? '' : headHTML()}<div class="rw-read" data-look="${w.look}">${exit}<article>${RS.focus ? '' : asLine + share}${body}</article></div>`;
}
function bindReadOrPlace() {
  const sc = $('#rw-scroll');
  sc.onclick = (e) => { const link = e.target.closest('.rw-link'); if (link) { entryCard(link); return; } const a = e.target.closest('[data-rw]'); if (a) headClick(a, e); };
  sc.oninput = (e) => { if (e.target.id === 'rw-find-q') { RS.findQ = e.target.value; const r = $('#rw-hits'); if (r) r.innerHTML = hitsHTML(); } };
  if (RS.mode === 'read' && !RS.place) { const h = $(`[data-anchor="${RS.node}"]`); if (h && RS.node !== RWK().root) requestAnimationFrame(() => jumpTo(h)); }
}

/* ---------------------------------------------------------------- places: History and Compare, Find, settings */
function wdiff(a, b) {
  const A = a.split(/(\s+)/), B = b.split(/(\s+)/); const m = A.length, n = B.length; const L = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  let i = 0, j = 0, out = '';
  while (i < m && j < n) { if (A[i] === B[j]) { out += esc(A[i]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) { out += `<del>${esc(A[i])}</del>`; i++; } else { out += `<ins>${esc(B[j])}</ins>`; j++; } }
  while (i < m) out += `<del>${esc(A[i++])}</del>`; while (j < n) out += `<ins>${esc(B[j++])}</ins>`;
  return out.replace(/\n/g, '<br>');
}
const plain = (s) => s.replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2').replace(/\^\[[^\]]*\]/g, '').replace(/\*/g, '');
function placeHTML() {
  const back = `<button type="button" class="btn btn--quiet" data-rw="back-page">${ic('back')}Back to “${esc(RN(RS.node).title)}”</button>`;
  if (RS.place === 'history' || RS.place === 'compare') {
    if (RS.place === 'compare') {
      const n = RN('gate') ? 'gate' : RS.node; const a = plain(RN(n).blocks.map((b) => b.src).join('\n\n')); const b = plain(RW.copies.gate || '');
      return `${headHTML()}<div class="rw-place">${back}<h1>Compare copies of “The East Gate”</h1><p class="sub">Two independent copies of one Scene. Nothing is merged; each stays as it is.</p>
        <div class="rw-two"><div><h2>Session 12 (this copy)</h2><div class="rw-diff">${esc(a)}</div></div><div><h2>Brother Aldric’s diary</h2><div class="rw-diff">${esc(b)}</div></div></div>
        <h2 class="t-heading" style="margin-top:var(--s-5)">The differences, word by word</h2><div class="rw-diff">${wdiff(a, b)}</div></div>`;
    }
    const revs = RW.history.c2; const curSrc = plain(RN('c2').blocks.map((b) => b.src).join('\n\n')); const pick = revs[RS.histPick]; const old = plain(pick.src || curSrc);
    return `${headHTML()}<div class="rw-place">${back}<h1>History of “Taren”</h1><p class="sub">Every saved version, newest first. Pick one to compare it with now.</p>
      <div class="rw-hist"><ul class="rw-revs">${revs.map((r, i) => `<li><button type="button" data-rw="rev" data-v="${i}" aria-pressed="${i === RS.histPick}">${i === 0 ? '<span class="nm">Now</span>' : r.name ? `<span class="nm">${esc(r.name)}</span>` : ''}${esc(r.at)}<span class="who">${esc(r.who)}</span></button></li>`).join('')}</ul>
      <div><p class="t-meta muted" style="margin:0 0 var(--s-2)">${RS.histPick === 0 ? 'This is the current text.' : `Since ${esc(pick.at)}: removed words are struck through, added words underlined.`}</p><div style="display:flex;gap:var(--s-2);margin-bottom:var(--s-3);flex-wrap:wrap"><button type="button" class="btn" data-rw="restore">Restore this passage</button><button type="button" class="btn">Load as a draft</button><button type="button" class="btn btn--quiet">Name this version</button></div>
      <div class="rw-diff">${RS.histPick === 0 ? esc(curSrc).replace(/\n/g, '<br>') : wdiff(old, curSrc)}</div></div></div></div>`;
  }
  if (RS.place === 'find') {
    return `${headHTML()}<div class="rw-place">${back}<h1>Find in “${esc(RWK().title)}”</h1><p class="sub">Every chapter at once. Replacing saves a version first, and can be undone.</p>
      <div class="rw-find"><input class="input" id="rw-find-q" value="${esc(RS.findQ)}" aria-label="Find"><input class="input" placeholder="Replace with" aria-label="Replace with"><button type="button" class="btn" data-rw="replace">Replace all</button><label class="t-meta"><input type="checkbox"> Match case</label><details class="t-meta"><summary>More options</summary><label><input type="checkbox"> Whole words</label> <label><input type="checkbox"> Regular expression</label></details></div>
      <div id="rw-hits">${hitsHTML()}</div></div>`;
  }
  return `${headHTML()}<div class="rw-place" style="max-width:1040px">${back}<h1>Numbering, contents and editions</h1><p class="sub">How “${esc(RWK().title)}” is numbered and listed. Titles are never changed.</p>
    <div class="form"><div class="form-sec"><div><h2 class="t-heading">Numbering</h2><p class="t-meta muted">Each level of chapters, and where it starts.</p></div><div class="stack-tight"><label class="row" style="gap:8px">Chapters <select class="input" style="max-width:200px"><option>1, 2, 3</option><option>I, II, III</option><option>A, B, C</option><option>None</option></select></label><label class="row" style="gap:8px">Inside chapters <select class="input" style="max-width:200px"><option>1.1, 1.2</option><option>None</option></select></label></div></div>
    <div class="form-sec"><div><h2 class="t-heading">Contents</h2><p class="t-meta muted">A list made from the outline, at the start of the book.</p></div><div><label class="row" style="gap:8px"><input type="checkbox" checked> Show a contents list, two levels deep</label></div></div>
    <div class="form-sec"><div><h2 class="t-heading">Editions</h2><p class="t-meta muted">Another edition is an independent copy with its own words and outline. It starts private.</p></div><div><button type="button" class="btn">${ic('copy')}Make another edition</button></div></div></div></div>`;
}
function findHits() {
  const q = RS.findQ.trim().toLowerCase(); if (!q) return []; const out = []; const w = RWK(); const nums = numbers(w.root);
  const walk = (id) => { RN(id).blocks.forEach((b) => { const t = plain(blockText(b)); let k = t.toLowerCase().indexOf(q); while (k >= 0) { out.push({ id, t, k, n: nums[id] }); k = t.toLowerCase().indexOf(q, k + 1); } }); RN(id).children.forEach(walk); };
  walk(w.root); return out;
}
function hitsHTML() {
  const hits = findHits(); const q = RS.findQ.trim();
  if (!q) return '<p class="t-meta muted">Type a word or a name.</p>';
  if (!hits.length) return `<p class="t-meta muted">“${esc(q)}” is not in this work.</p>`;
  return `<p class="t-meta muted">${hits.length} ${hits.length === 1 ? 'place' : 'places'}</p>` + hits.map((h) => `<div class="rw-hit"><div class="where">${h.n ? `Chapter ${h.n}, ` : ''}“${esc(RN(h.id).title)}”</div><div>…${esc(h.t.slice(Math.max(0, h.k - 50), h.k))}<mark>${esc(h.t.substr(h.k, q.length))}</mark>${esc(h.t.slice(h.k + q.length, h.k + q.length + 60))}…</div></div>`).join('');
}

/* ---------------------------------------------------------------- the status bar: the count opens Count (Q3), links here */
function metaRW() { return `${fmtN(ownWords(RS.node))} words`; }
function decorateStatus() {
  if (cur().name !== 'w') return; const num = $('#status .num'); if (!num || num.querySelector('button')) return;
  const n = RN(RS.node); const back = RW.backlinks[RS.node];
  num.innerHTML = `<button type="button" class="btn btn--quiet" data-rw-count title="Count, goals and the timer" style="min-height:24px;padding:0 6px">${esc(num.textContent)}</button>${back ? `<button type="button" class="btn btn--quiet" data-rw-back style="min-height:24px;padding:0 6px">${ic('link')}${back.length} links here</button>` : ''}`;
  num.onclick = (e) => {
    if (e.target.closest('[data-rw-count]')) { RS.insp = true; rwInsp(); setTimeout(() => { const c = $('#rw-count'); if (c) { $('#rw-insp').scrollTop = c.offsetTop - 8; c.querySelector('button') && c.querySelector('button').focus(); } }, 30); }
    else if (e.target.closest('[data-rw-back]')) openMenu(e.target.closest('button'), [{ head: esc(`Links to “${n.title}”`) }, ...back.map((b) => ({ label: b, icon: 'link', fn: () => toast({ title: `Opens ${b}` }) }))], { label: 'Links here' });
  };
}

/* ---------------------------------------------------------------- keys for the whole work (M8) */
document.addEventListener('keydown', (e) => {
  if (cur().name !== 'w' || OV.el) return;
  const mod = e.ctrlKey || e.metaKey; const k = e.key.toLowerCase();
  if (mod && k === 's') { e.preventDefault(); RS.typing = false; updateStatus(); toast({ title: 'Saved' }); }
  else if (mod && k === 'e') { e.preventDefault(); setMode(RS.mode === 'write' ? 'read' : 'write'); say(RS.mode === 'read' ? 'Reading' : 'Writing'); }
  else if (mod && k === '/') { e.preventDefault(); toggleSource(); }
  else if (mod && e.key === '\\') { e.preventDefault(); toggleRail(); }
  else if (mod && e.altKey && k === 'i') { e.preventDefault(); toggleInsp(); }
  else if (mod && e.shiftKey && k === 'f') { e.preventDefault(); RS.focus = !RS.focus; rwMain(); }
  else if (mod && k === 'p') { e.preventDefault(); setMode('read'); toast({ title: 'Print opens here', text: 'The browser’s print dialog prints Read as you see it.' }); }
  else if (mod && (e.key === '[' || e.key === ']')) { const i = RS.cur !== null ? RS.cur : RN(RS.node).blocks.findIndex((b) => b.t === 'alt'); if (i >= 0 && RN(RS.node).blocks[i] && RN(RS.node).blocks[i].t === 'alt') { e.preventDefault(); switchAlt(i, e.key === '[' ? -1 : 1); } }
  else if (e.key === 'Escape' && RS.focus) { RS.focus = false; rwMain(); }
  else if (e.key === 'Escape') { $$('.rw-card, .rw-float').forEach((x) => x.remove()); }
}, true);
document.addEventListener('selectionchange', () => { clearTimeout(window.__rwSel); window.__rwSel = setTimeout(showFloat, 120); });

/* ---------------------------------------------------------------- the palette learns the work's actions (A5) */
const _palActions = palActions;
palActions = function () {
  const base = _palActions();
  if (cur().name !== 'w') return [{ name: 'Write a book', icon: 'add', run: () => newBook() }, ...base];
  const w = RWK(); const nums = numbers(w.root);
  const go = Object.keys(nums).map((id) => ({ name: `Go to ${nums[id] || ''} ${RN(id).title}`, icon: 'kind-chapter', run: () => openNode(id) }));
  return [
    { name: RS.mode === 'write' ? 'Read' : 'Write', icon: 'layout-write', kbd: `${modKey} E`, run: () => setMode(RS.mode === 'write' ? 'read' : 'write') },
    { name: 'Show or hide the outline', icon: 'layout-inspect', kbd: `${modKey} \\`, run: () => toggleRail() },
    { name: 'Details', icon: 'layout-inspect', kbd: `${modKey} Alt I`, run: () => toggleInsp() },
    { name: RS.source ? 'Show formatted (Live)' : 'Show the source', icon: 'code', kbd: `${modKey} /`, run: () => toggleSource() },
    { name: 'Focus', icon: 'focus-mode', kbd: `${modKey} Shift F`, run: () => { RS.focus = !RS.focus; rwMain(); } },
    { name: 'Find in this work', icon: 'search', run: () => { RS.place = 'find'; rwMain(); } },
    { name: 'History and compare', icon: 'history', run: () => { RS.place = 'history'; rwMain(); } },
    { name: 'Share…', icon: 'visibility', run: () => openShare() },
    { name: 'Save now', icon: 'save', kbd: `${modKey} S`, run: () => toast({ title: 'Saved' }) },
    ...go, ...base
  ];
};

/* ---------------------------------------------------------------- routes and controls */
window.ROUTES_EXT = {
  shelf: { app: 'writing', tab: 'shelf', render: pShelfRW, after: () => { $('#main').onclick = shelfClick; $('#main').onkeydown = (e) => { if (e.key === 'Enter' && e.target === $('#main')) openWork('salt', 'c2'); }; }, meta: () => `${RW.works.length} works` },
  w: { app: 'writing', tab: 'shelf', render: pWorkRW, after: afterWorkRW, full: true, meta: () => metaRW() }
};
window.START_ROUTE = 'shelf'; window.GO_EXT = { w: 'shelf' };
DATA.apps.find((a) => a.id === 'writing').route = 'shelf';
DATA.appTabs.writing = [['Home', 'shelf']];
window.INWORLD = () => null;
const PBR = (k, v, t, on) => `<button type="button" data-p="${k}" data-v="${v}" aria-pressed="${on}">${t}</button>`;
window.PROTO_EXT = () => `<span class="group"><b>Work</b>${[['salt', 'Novel (Maren)'], ['treatise', 'Player’s book (Tobi)'], ['crier', 'Newspaper (Sanne)'], ['prep', 'Session prep (Rafael)']].map(([v, t]) => PBR('rwwork', v, t, RS.work === v)).join('')}</span>`
  + `<span class="group"><b>Formatting bar (Q7)</b>${[['selection', 'On selection'], ['docked', 'Docked']].map(([v, t]) => PBR('rwbar', v, t, RS.bar === v)).join('')}</span>`
  + `<span class="group"><b>Later features (S3 to S10)</b>${[['1', 'Show'], ['0', 'Hide']].map(([v, t]) => PBR('rwlater', v, t, String(+RS.later) === v)).join('')}</span>`
  + `<span class="group"><b>Save</b>${[['saved', 'Saved'], ['local', 'On this device'], ['conflict', 'Conflict']].map(([v, t]) => PBR('rwsave', v, t, RS.save === v)).join('')}</span>`
  + `<span class="group"><b>Account</b>${[['busy', 'Has work'], ['new', 'New']].map(([v, t]) => PBR('rwacct', v, t, RS.acct === v)).join('')}</span>`;
window.PROTO_SYNC = () => $$('#proto [data-p^="rw"]').forEach((b) => { const k = b.dataset.p, v = b.dataset.v; const on = k === 'rwwork' ? RS.work === v : k === 'rwbar' ? RS.bar === v : k === 'rwlater' ? String(+RS.later) === v : k === 'rwsave' ? RS.save === v : RS.acct === v; b.setAttribute('aria-pressed', on); });
window.PROTO_CLICK = (k, v) => {
  if (k === 'rwwork') { openWork(v); return true; }
  if (k === 'rwbar') { RS.bar = v; if (cur().name === 'w') rwMain(); return true; }
  if (k === 'rwlater') { RS.later = v === '1'; if (cur().name === 'w') { rwRail(); rwMain(); } return true; }
  if (k === 'rwsave') { RS.save = v; updateStatus(); return true; }
  if (k === 'rwacct') { RS.acct = v; go('shelf'); render(true); return true; }
  return false;
};
