(() => {
const COLORS = ['#3b82f6','#22c55e','#a855f7','#eab308','#ec4899','#14b8a6','#f43f5e','#38bdf8'];
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const DOW = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const STAGES = [['assigned','Assigned','Assigned'],['ongoing','Ongoing','Ongoing'],['ready','Ready to publish','Ready']];
const WSTAGES = { files: 'Getting files', timeline: 'Fixing the timeline', rough: 'Rough cuts', intro: 'Working on intro', body: 'Working on the body', details: 'Adding details', done: 'Finished' };
const hasYt = e => (e.platforms || []).includes('youtube');
const isReq = e => e.status === 'requested';
// finished / in progress / planned, for at-a-glance colouring
const grp = s => s === 'ready' ? 'done' : s === 'ongoing' ? 'progress' : 'planned';
const GRP = { done: ['✓', 'Finished'], progress: ['●', 'In progress'], planned: ['○', 'Planned'] };
const gBadge = s => { const g = grp(s); return `<span class="gb g-${g}">${GRP[g][0]} ${GRP[g][1]}</span>`; };
const stLabel = (s, short) => s === 'requested' ? 'Requested' : STAGES[stageIdx(s)][short ? 2 : 1];
const stageIdx = s => Math.max(0, STAGES.findIndex(x => x[0] === s));
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ymd = d => d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
const parse = s => { const [y,m,d] = s.split('-').map(Number); return new Date(y, m-1, d); };
const safeColor = c => /^#[0-9a-f]{6}$/i.test(c || '') ? c : '#888888';
const show = id => ['login','app','msg'].forEach(x => $(x).hidden = x !== id);
const status = t => $('status').textContent = t;
const showErr = (id, t) => { $(id).textContent = t; $(id).hidden = false; };

const cfg = window.CAL_CONFIG || {};
if (!cfg.SUPABASE_URL || cfg.SUPABASE_URL.includes('YOUR-PROJECT')) {
  $('msgTitle').textContent = 'Almost there';
  $('msgText').textContent = 'Add your Supabase URL and anon key to config.js, then reload.';
  return show('msg');
}
const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);

// Client links look like calendar.clipscale.studio/?c=<token>
const token = new URLSearchParams(location.search).get('c');
const isClient = !!token && /^[0-9a-f-]{36}$/i.test(token);

let mode = isClient ? 'client' : 'team', canRequest = false;
let people = [], clients = [], entries = [], clientInfo = null;
const now = new Date(); let view = new Date(now.getFullYear(), now.getMonth(), 1);
const fil = { client: '', person: '', status: '' };
const pName = id => mode === 'client' ? '' : !id ? 'Not assigned yet' : (people.find(p => p.id === id)?.name || 'Unknown');
const joinDot = (...a) => a.filter(Boolean).join(' · ');
const client = id => clients.find(c => c.id === id) || { name: 'Unknown client', color: '#888888' };

function range(){
  const y = view.getFullYear(), m = view.getMonth(), off = (new Date(y,m,1).getDay()+6) % 7;
  return [ymd(new Date(y, m, 1 - off)), ymd(new Date(y, m + 1, 14))];
}

// ---------- loading ----------
async function loadMonth(){
  status('Loading…');
  const [from, to] = range();
  if (mode === 'client'){
    const { data, error } = await sb.rpc('client_schedule', { token, from_date: from, to_date: to });
    if (error || !data?.client){
      $('msgTitle').textContent = 'Link not valid';
      $('msgText').textContent = 'This calendar link has expired or was typed incorrectly. Ask Clipscale Studio for a new one.';
      return show('msg');
    }
    clientInfo = data.client;
    const only = (clientInfo.platforms || []).map(p => PLATS.find(x => x[0] === p)?.[1]).filter(Boolean);
    $('eyebrow').textContent = clientInfo.name + ' · schedule with Clipscale';
    const ICON = { youtube: '▶', facebook: 'f', snapchat: '👻', tiktok: '♪' };
    const ps = clientInfo.platforms?.length ? clientInfo.platforms : null;
    $('platBar').hidden = false;
    $('platBar').innerHTML = '<span class="pblabel">' + (ps ? 'Showing' : 'Showing all platforms') + '</span>' +
      (ps || []).map(p => `<span class="pbig pl-${esc(p)}"><i>${ICON[p] || ''}</i>${esc(PLATS.find(x => x[0] === p)?.[1] || p)}</span>`).join('');
    // creators get no assigned date: their calendar places each task on its delivery day
    entries = data.entries.map(e => ({ ...e, date: e.due_date || '', person_id: null, client_id: 'me' }));
    canRequest = !ps || ps.includes('youtube');
    $('reqBtn').hidden = !canRequest; $('who').textContent = canRequest ? 'Shared calendar' : 'View only';
    clients = [{ id: 'me', name: clientInfo.name, color: clientInfo.color }];
  } else {
    const days = []; for (let d = parse(from); ymd(d) <= to; d.setDate(d.getDate()+1)) days.push(ymd(d));
    const { data, error } = await sb.from('entries').select('*').or(`and(date.gte.${from},date.lte.${to}),and(due_date.gte.${from},due_date.lte.${to}),publish_days.ov.{${days.join(',')}},status.eq.requested`);
    if (error){ status('Couldn’t load the calendar'); return; }
    entries = data;
  }
  const nReq = entries.filter(isReq).length;
  status(mode === 'team' ? (nReq ? `Up to date · ${nReq} new request${nReq > 1 ? 's' : ''}` : 'Up to date') : (canRequest ? 'Live' : 'View only'));
  render();
}
async function loadLists(){
  const [p, c] = await Promise.all([sb.from('people').select('*').order('name'), sb.from('clients').select('*').order('name')]);
  people = p.data || []; clients = c.data || [];
  fillSelects(); render(); if ($('dManage').open) renderManage();
}

// ---------- rendering ----------
const PLATS = [['facebook','Facebook','FB'],['snapchat','Snapchat','Snap'],['tiktok','TikTok','TikTok'],['youtube','YouTube','YT']];
const safeUrl = u => /^https?:\/\/[^\s"'<>]+$/i.test(u || '') ? u : '';
const shown = () => entries.filter(e => (!fil.client || e.client_id === fil.client) && (!fil.person || e.person_id === fil.person) && (!fil.status || (e.status || 'assigned') === fil.status));
const label = e => e.title || client(e.client_id).name;
const hm = iso => { const d = new Date(iso); return String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0'); };
const toLocalInput = iso => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? '' : ymd(d) + 'T' + hm(iso); };
const fromLocalInput = v => { if (!v) return null; const d = new Date(v); return isNaN(d) ? null : d.toISOString(); };
// Every planned post of a task: the main video plus each short that has a time
const posts = e => [ ...(e.publish_at ? [{ e, i: null, at: e.publish_at, name: label(e), st: e.status }] : []),
  ...(e.subtasks || []).map((x, i) => x.publish_at ? { e, i, at: x.publish_at, name: x.title || 'Short ' + (i+1), st: x.status } : null).filter(Boolean) ];
const fmtDay = s => { const d = parse(s); return DOW[(d.getDay()+6)%7] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0,3); };

function steps(st, attr){
  if (st === 'requested') return `<${mode === 'team' ? 'button type="button" ' + attr + ' title="Open to assign"' : 'div'} class="steps s-requested"><em>● Requested</em></${mode === 'team' ? 'button' : 'div'}>`;
  const team = mode === 'team', n = stageIdx(st), lab = STAGES[n][1];
  const tag = team ? 'button type="button" ' + attr + ' title="Click to move to the next stage"' : 'div';
  return `<${tag} class="steps s-${STAGES[n][0]}" aria-label="Status: ${lab}">${STAGES.map((_, i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}<em>${lab}</em></${team ? 'button' : 'div'}>`;
}
function platBadges(e, full){
  const pub = e.published || {};
  return (e.platforms || []).map(p => { const P = PLATS.find(x => x[0] === p); if (!P) return '';
    const u = safeUrl(pub[p]), txt = (full ? P[1] : P[2]) + (u ? ' ✓' : '');
    return u ? `<a class="pb pl-${p}" href="${esc(u)}" target="_blank" rel="noopener" title="Open the ${P[1]} post">${esc(txt)} ↗</a>` : `<span class="pb pl-${p}" title="${P[1]}: not posted yet">${esc(txt)}</span>`; }).join('');
}
// Full card, used in the day view
function card(e){
  const c = client(e.client_id), yt = safeUrl(e.youtube_url), subs = e.subtasks || [], team = mode === 'team';
  return `<article class="task g-${grp(e.status)}" style="--c:${safeColor(c.color)}" data-id="${esc(e.id)}">
    <div class="thead"><div>${gBadge(e.status)}<strong>${esc(label(e))}</strong><small>${esc(joinDot(e.title && c.name, pName(e.person_id)))}</small></div>
      ${team ? '<button type="button" class="btn sm" data-edit>Edit</button>' : e.mine && isReq(e) ? '<button type="button" class="btn sm" data-cedit>Edit</button>' : ''}</div>
    ${steps(e.status, 'data-next')}
    ${e.due_date ? `<small class="due">◆ Delivery: ${esc(fmtDay(e.due_date))}</small>` : ''}
    ${e.publish_at ? `<small class="post">↑ Planned post: ${esc(fmtDay(ymd(new Date(e.publish_at))))}, ${hm(e.publish_at)}</small>` : ''}
    ${hasYt(e) && e.work_pct != null ? `<div class="wk"><span>YouTube: ${esc(WSTAGES[e.work_stage] || 'Not started')}</span><span class="wbar"><i style="width:${Math.max(0, Math.min(100, +e.work_pct || 0))}%"></i></span><b>${+e.work_pct || 0}%</b></div>` : ''}
    <div class="plrow">${platBadges(e, true)}${safeUrl(e.files_url) ? `<a class="pb files" href="${esc(e.files_url)}" target="_blank" rel="noopener">📁 Working files ↗</a>` : ''}${yt ? `<a class="pb yt" href="${esc(yt)}" target="_blank" rel="noopener">▶ YouTube original ↗</a>` : ''}</div>
    ${subs.length ? `<div class="subs"><small class="cap">Shorts</small>${subs.map((x, i) => { const u = safeUrl(x.url);
      return `<div class="sub"><span>${esc(x.title || 'Short ' + (i+1))}${x.publish_at ? `<small class="post"> · ↑ ${esc(fmtDay(ymd(new Date(x.publish_at))))}, ${hm(x.publish_at)}</small>` : ''}</span>${steps(x.status, 'data-nextsub="' + i + '"')}${u ? `<a class="pb" href="${esc(u)}" target="_blank" rel="noopener">Posted ↗</a>` : ''}</div>`; }).join('')}</div>` : ''}
    ${e.note ? `<p class="tnote">${esc(e.note)}</p>` : ''}
  </article>`;
}
// Compact card, used in the team-member columns
function mini(e){
  const c = client(e.client_id), subs = e.subtasks || [];
  return `<button type="button" class="mini g-${grp(e.status)}" style="--c:${safeColor(c.color)}" data-open="${esc(e.id)}">
    <small>${esc(fmtDay(e.date))}${e.title ? ' · ' + esc(c.name) : ''}</small><strong>${esc(label(e))}</strong>${e.due_date ? `<small class="due">◆ Delivery ${esc(fmtDay(e.due_date))}</small>` : ''}${e.publish_at ? `<small class="post">↑ Posts ${esc(fmtDay(ymd(new Date(e.publish_at))))}, ${hm(e.publish_at)}</small>` : ''}
    <span class="mrow2"><span class="ms s-${esc(e.status || 'assigned')}">${stLabel(e.status, true)}</span>${(e.platforms || []).map(p => `<span class="dotp pl-${p}" title="${p}"></span>`).join('')}${subs.length ? `<span class="sc">+${subs.length} short${subs.length > 1 ? 's' : ''}</span>` : ''}</span>
    ${hasYt(e) && e.work_pct != null ? `<span class="wk sm" title="${esc(WSTAGES[e.work_stage] || 'Not started')}"><span>${esc(WSTAGES[e.work_stage] || 'Not started')}</span><span class="wbar"><i style="width:${Math.max(0, Math.min(100, +e.work_pct || 0))}%"></i></span><b>${+e.work_pct || 0}%</b></span>` : ''}
  </button>`;
}

function render(){
  const y = view.getFullYear(), m = view.getMonth(), team = mode === 'team';
  $('title').innerHTML = esc(MONTHS[m]) + ' <span class="gt">' + y + '</span>';
  const first = new Date(y, m, 1), off = (first.getDay()+6) % 7, dim = new Date(y, m+1, 0).getDate();
  const weeks = Math.ceil((off + dim) / 7), todayS = ymd(new Date()), list = shown();
  const byDay = {};
  for (const e of list) if (e.date) (byDay[e.date] ||= []).push(e);
  // creators: also show each video's name on its post day (and its shorts' post days)
  if (!team) for (const e of list) for (const p of posts(e)){ const k = ymd(new Date(p.at)); if (!(byDay[k] ||= []).includes(e)) byDay[k].push(e); }
  const dueDay = {};
  if (team) for (const e of list) if (e.due_date) (dueDay[e.due_date] ||= []).push(e);
  const postDay = {};
  for (const e of list) for (const p of posts(e)) (postDay[ymd(new Date(p.at))] ||= []).push(p);
  let h = DOW.map(d => `<div class="dow">${d}</div>`).join('');
  for (let i = 0; i < weeks*7; i++){
    const d = new Date(y, m, 1 - off + i), s = ymd(d), l = byDay[s] || [];
    const pc = (postDay[s] || []).length, future = s >= todayS && d.getMonth() === m;
    const cls = ['day', d.getMonth() !== m && 'out', (i%7) > 4 && 'we', s === todayS && 'today', l.length && 'has', pc && 'posting', !pc && future && 'nopost'].filter(Boolean).join(' ');
    const dots = l.slice(0, 3).map(e => `<span class="nm g-${grp(e.status)}" style="--c:${safeColor(client(e.client_id).color)}"><b>${GRP[grp(e.status)][0]}</b>${esc(label(e))}</span>`).join('') + (l.length > 3 ? `<span class="more">+${l.length - 3} more</span>` : '');
    h += `<button type="button" class="${cls}" data-date="${s}" aria-label="${esc(fmtDay(s))}: ${l.length} task${l.length === 1 ? '' : 's'}, ${pc} planned post${pc === 1 ? '' : 's'}"><span class="dn"><i>${d.getDate()}</i>${l.length ? `<b>${l.length}</b>` : ''}</span><span class="dots">${dots}</span>${dueDay[s] ? `<span class="dc">◆ ${dueDay[s].length} due</span>` : ''}${pc ? `<span class="pc">↑ ${pc} post${pc > 1 ? 's' : ''}</span>` : future ? '<span class="pc none2">No posts</span>' : ''}</button>`;
  }
  $('grid').innerHTML = h;
  let pdays = 0, left = 0; for (let k = 1; k <= dim; k++){ const s = ymd(new Date(y, m, k)); if (postDay[s]?.length) pdays++; else if (s >= todayS) left++; }
  $('postSum').innerHTML = `<b>${pdays}</b> of ${dim} days have a planned post this month.` + (left ? ` <span>${left} upcoming day${left > 1 ? 's have' : ' has'} nothing to post yet.</span>` : '');
  const pre = `${y}-${String(m+1).padStart(2,'0')}`;
  const month = list.filter(e => e.date.startsWith(pre)).sort((a,b) => a.date.localeCompare(b.date));
  const cols = (fil.person ? people.filter(p => p.id === fil.person) : people);
  const reqs = list.filter(e => isReq(e) || !e.person_id).sort((a,b) => (a.due_date || a.date).localeCompare(b.due_date || b.date));
  const reqCol = team && reqs.length ? `<div class="col reqcol"><div class="colh"><strong>● New requests</strong><span>${reqs.length}</span></div>${reqs.map(mini).join('')}</div>` : '';
  const ORDER = { requested: 0, assigned: 1, ongoing: 2, ready: 3 };
  if (!team){ const mine = list.slice().sort((a,b) => (ORDER[a.status] ?? 1) - (ORDER[b.status] ?? 1) || String(a.due_date || '').localeCompare(String(b.due_date || ''))); $('reqs').hidden = !mine.length; $('reqList').innerHTML = mine.map(card).join(''); }
  $('cols').innerHTML = reqCol + (cols.length ? cols.map(p => { const mine = month.filter(e => e.person_id === p.id);
    return `<div class="col"><div class="colh"><strong>${esc(p.name)}</strong><span>${mine.length}</span></div>${mine.map(mini).join('') || '<p class="none">Nothing this month</p>'}</div>`; }).join('')
    : '<p class="none">No tasks this month yet.</p>');
  const used = new Set(entries.map(e => e.client_id));
  $('legend').innerHTML = (team ? clients.filter(c => used.has(c.id)).map(c => `<span><i style="--c:${safeColor(c.color)}"></i>${esc(c.name)}</span>`).join('') : '') +
    '<span class="lg"><span class="gb g-planned">○ Planned</span>requested or assigned</span><span class="lg"><span class="gb g-progress">● In progress</span>ongoing</span><span class="lg"><span class="gb g-done">✓ Finished</span>ready to publish</span><span class="lg"><span class="pc">↑ 2 posts</span>planned posts</span>';
  if (team) renderMatrix(pre);
  if ($('dDay').open) renderDay();
}
function renderMatrix(pre){
  $('sumTitle').textContent = 'Who works with whom in ' + MONTHS[view.getMonth()];
  if (!people.length || !clients.length){ $('matrix').innerHTML = '<tbody><tr><td class="empty">Add team members and clients to see the summary.</td></tr></tbody>'; return; }
  const cnt = {}; for (const e of entries) if (e.date.startsWith(pre)){ const k = e.person_id + '|' + e.client_id; cnt[k] = (cnt[k]||0) + 1; }
  $('matrix').innerHTML = `<thead><tr><th>Team member</th>${clients.map(c => `<th>${esc(c.name)}</th>`).join('')}<th>Tasks</th></tr></thead><tbody>` +
    people.map(p => { let tot = 0; const cells = clients.map(c => { const n = cnt[p.id+'|'+c.id]||0; tot += n; return n ? `<td>${n}</td>` : '<td class="z">–</td>'; }).join('');
      return `<tr><td>${esc(p.name)}</td>${cells}<td><strong>${tot}</strong></td></tr>`; }).join('') + '</tbody>';
}
function fillSelects(){
  const keep = (sel, items, all) => { const v = sel.value; sel.innerHTML = (all ? `<option value="">${all}</option>` : '') + items.map(i => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join(''); if ([...sel.options].some(o => o.value === v)) sel.value = v; };
  keep($('fPerson'), people, 'Everyone');
  if (mode === 'team'){ keep($('fClient'), clients, 'All clients'); keep($('eClient'), clients); keep($('ePerson'), people, '— Not assigned yet —'); }
}

// ---------- day view ----------
let dayOpen = null;
function openDay(s){ dayOpen = s; renderDay(); $('dAdd').hidden = mode !== 'team'; if (!$('dDay').open) $('dDay').showModal(); scrollTl(); }
function renderDay(){
  const d = parse(dayOpen), all = shown(), l = all.filter(e => e.date === dayOpen).sort((a,b) => pName(a.person_id).localeCompare(pName(b.person_id)));
  const ps = all.flatMap(posts).filter(p => ymd(new Date(p.at)) === dayOpen).sort((a,b) => new Date(a.at) - new Date(b.at));
  $('dTitle').textContent = DOW[(d.getDay()+6)%7] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()];
  const team = mode === 'team';
  const item = p => { const c = client(p.e.client_id);
    return `<${team ? 'button type="button"' : 'div'} class="tl-item g-${grp(p.st)}" style="--c:${safeColor(c.color)}" data-open="${esc(p.e.id)}">
      <b>${hm(p.at)}</b><span><strong>${p.i != null ? 'Short: ' : ''}${esc(p.name)}</strong><small>${esc(joinDot(c.name, pName(p.e.person_id)))}</small></span>
      <span class="ms s-${esc(p.st || 'assigned')}">${stLabel(p.st, true)}</span>${platBadges(p.e, false)}</${team ? 'button' : 'div'}>`; };
  let tl = '';
  for (let hr = 0; hr < 24; hr++){
    const inHr = ps.filter(p => new Date(p.at).getHours() === hr);
    tl += `<div class="tl-row${inHr.length ? ' busy' : ''}"><span class="tl-h">${String(hr).padStart(2,'0')}:00</span><div class="tl-c">${inHr.map(item).join('')}</div></div>`;
  }
  const due = team ? all.filter(e => e.due_date === dayOpen) : [];
  $('dList').innerHTML = (team
      ? `<section class="dsec"><div class="cap">Work assigned today (${l.length})</div>${l.length ? l.map(card).join('') : '<p class="none">No tasks assigned on this day.</p>'}</section>
         <section class="dsec"><div class="cap">Delivery due today (${due.length})</div>${due.length ? due.map(card).join('') : '<p class="none">Nothing due on this day.</p>'}</section>`
      : `<section class="dsec"><div class="cap">Delivered on this day (${l.length})</div>${l.length ? l.map(card).join('') : '<p class="none">Nothing delivered on this day.</p>'}</section>`) + `
<section class="dsec"><div class="cap">Planned posts, 24 hours (${ps.length})</div>${ps.length ? '' : '<p class="none">Nothing planned to post on this day.</p>'}<div class="tl">${tl}</div></section>`;
}
function scrollTl(){ const first = $('dList').querySelector('.tl-row.busy'); if (first){ const tlEl = first.parentElement; tlEl.scrollTop = first.offsetTop - 8; } }
$('dAdd').onclick = () => { $('dDay').close(); openEntry(null, dayOpen); };

// ---------- task dialog (team only) ----------
let editing = null, subs = [];
const fixUrl = v => { v = v.trim(); if (!v) return null; if (!/^https?:\/\//i.test(v)) v = 'https://' + v; return safeUrl(v) || null; };
function platsChecked(){ return [...$('ePlats').querySelectorAll('input:checked')].map(i => i.value); }
function renderPub(vals){
  const cur = vals || Object.fromEntries([...$('ePub').querySelectorAll('input')].map(i => [i.dataset.p, i.value]));
  $('ePub').innerHTML = platsChecked().map(p => `<label>${PLATS.find(x => x[0] === p)[1]} post link (once published)<input type="text" inputmode="url" data-p="${p}" maxlength="500" value="${esc(cur[p] || '')}" placeholder="Paste the link after it's posted"></label>`).join('');
}
function renderSubs(){
  $('eSubs').innerHTML = subs.map((x, i) => `<div class="subed" data-i="${i}">
    <div class="mrow"><input type="text" data-f="title" maxlength="100" value="${esc(x.title || '')}" placeholder="Short ${i+1} title" aria-label="Short ${i+1} title">
      <select data-f="status" aria-label="Short ${i+1} status">${STAGES.map(st => `<option value="${st[0]}" ${x.status === st[0] ? 'selected' : ''}>${st[1]}</option>`).join('')}</select>
      <button type="button" class="btn ico danger" data-rm aria-label="Remove short ${i+1}">×</button></div>
    <label class="inl">Planned post<input type="datetime-local" data-f="publish_at" value="${esc(x.publish_at || '')}" aria-label="Short ${i+1} planned post date and time"></label>
    <input type="text" inputmode="url" data-f="url" maxlength="500" value="${esc(x.url || '')}" placeholder="Posted link (once published)" aria-label="Short ${i+1} posted link"></div>`).join('');
  $('eAddSub').hidden = subs.length >= 2;
}
$('eSubs').addEventListener('input', ev => { const w = ev.target.closest('.subed'), f = ev.target.dataset.f; if (w && f) subs[+w.dataset.i][f] = ev.target.value; });
$('eSubs').addEventListener('click', ev => { if (ev.target.closest('[data-rm]')){ subs.splice(+ev.target.closest('.subed').dataset.i, 1); renderSubs(); } });
$('eAddSub').onclick = () => { if (subs.length < 2){ subs.push({ title: '', status: 'assigned', url: '' }); renderSubs(); $('eSubs').querySelector('.subed:last-child input').focus(); } };
const showWork = () => { $('eWork').hidden = !platsChecked().includes('youtube'); };
$('ePlats').addEventListener('change', () => { renderPub(); showWork(); });
$('eWPct').oninput = () => { $('eWPctOut').textContent = $('eWPct').value + '%'; };
$('eWStage').onchange = () => { if ($('eWStage').value === 'done'){ $('eWPct').value = 100; $('eWPct').oninput(); } };

function openEntry(e, date){
  if (!people.length || !clients.length){ openManage(); return showErr('mErr', 'Add at least one team member and one client first.'); }
  editing = e || null;
  $('eTitle').textContent = e ? 'Edit task' : 'Add task';
  $('eDate').value = e ? e.date : (date || ymd(new Date()));
  $('eUntil').value = e?.due_date || '';
  $('ePerson').value = e ? (e.person_id || '') : (fil.person || people[0].id);
  $('eFiles').value = e?.files_url || ''; $('eReqNote').hidden = !(e && isReq(e));
  $('eClient').value = e ? e.client_id : (fil.client || clients[0].id);
  $('eName').value = e?.title || ''; $('eYt').value = e?.youtube_url || '';
  const pl = e ? (e.platforms || []) : ['facebook','snapchat','tiktok'];
  $('ePlats').querySelectorAll('input').forEach(i => i.checked = pl.includes(i.value));
  $('ePub').innerHTML = ''; renderPub(e?.published || {});
  $('eWStage').value = e?.work_stage || ''; $('eWPct').value = e?.work_pct ?? 0; $('eWPct').oninput(); showWork();
  subs = (e?.subtasks || []).map(x => ({ ...x, publish_at: toLocalInput(x.publish_at) })); renderSubs();
  $('ePostAt').value = toLocalInput(e?.publish_at);
  setStage(e && isReq(e) ? 'assigned' : (e?.status || 'assigned'));
  $('eNote').value = e?.note || ''; $('eDel').hidden = !e; $('eErr').hidden = true;
  $('dEntry').showModal();
}
$('fEntry').addEventListener('submit', async ev => {
  ev.preventDefault(); $('eErr').hidden = true;
  const platforms = platsChecked(), published = {};
  let bad = false;
  $('ePub').querySelectorAll('input').forEach(i => { if (i.value.trim()){ const u = fixUrl(i.value); if (u) published[i.dataset.p] = u; else bad = true; } });
  const yt = $('eYt').value.trim() ? fixUrl($('eYt').value) : null; if ($('eYt').value.trim() && !yt) bad = true;
  const subtasks = subs.map(x => { const u = x.url?.trim() ? fixUrl(x.url) : null; if (x.url?.trim() && !u) bad = true;
    return { title: (x.title || '').trim().slice(0, 100), status: x.status || 'assigned', url: u, publish_at: fromLocalInput(x.publish_at) }; });
  const publish_at = fromLocalInput($('ePostAt').value);
  const publish_days = [...new Set([publish_at, ...subtasks.map(x => x.publish_at)].filter(Boolean).map(t => ymd(new Date(t))))];
  if (bad) return showErr('eErr', 'One of the links doesn’t look right. Links should start with https://');
  const files = $('eFiles').value.trim() ? fixUrl($('eFiles').value) : null;
  if ($('eFiles').value.trim() && !files) return showErr('eErr', 'The working files link doesn’t look right. Links should start with https://');
  const person = $('ePerson').value || null;
  const body = { person_id: person, files_url: files, client_id: $('eClient').value, title: $('eName').value.trim() || null, youtube_url: yt,
    platforms, published, subtasks, publish_at, publish_days,
    work_stage: platforms.includes('youtube') ? ($('eWStage').value || null) : null,
    work_pct: platforms.includes('youtube') ? +$('eWPct').value : null, note: $('eNote').value.trim() || null, status: person ? curStage : 'requested' };
  body.due_date = $('eUntil').value || null;
  if (body.due_date && body.due_date < $('eDate').value) return showErr('eErr', 'The delivery date must be on or after the day it was assigned.');
  const rows = [{ ...body, date: $('eDate').value }];
  $('eSave').disabled = true;
  const { error } = editing
    ? await sb.from('entries').update({ ...body, date: $('eDate').value }).eq('id', editing.id)
    : await sb.from('entries').insert(rows);
  $('eSave').disabled = false;
  if (error) return showErr('eErr', /column/i.test(error.message || '') ? 'The database needs the latest update. Run the newest SQL update in Supabase, then try again.' : 'Couldn’t save. Please try again.');
  $('dEntry').close(); loadMonth();
});
$('eDel').onclick = () => confirmDo('Delete this task?', `${label(editing)} (${pName(editing.person_id)}) on ${editing.date}.`,
  async () => { await sb.from('entries').delete().eq('id', editing.id); $('dEntry').close(); loadMonth(); });

// ---------- confirm ----------
let pending = null;
function confirmDo(title, text, fn, ok = 'Delete'){ $('cTitle').textContent = title; $('cText').textContent = text; $('cOk').textContent = ok; pending = fn; $('dConfirm').showModal(); }
$('cOk').onclick = async () => { $('cOk').disabled = true; try { await pending?.(); } catch { status('Something went wrong'); } $('cOk').disabled = false; $('dConfirm').close(); };
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());

// ---------- team & clients ----------
function openManage(){ renderManage(); $('mErr').hidden = true; $('dManage').showModal(); }
function renderManage(){
  $('mPeople').innerHTML = people.map(p => `<div class="mrow"><input type="text" value="${esc(p.name)}" data-pid="${esc(p.id)}" aria-label="Team member name"><button class="btn ico danger" data-delp="${esc(p.id)}" aria-label="Remove ${esc(p.name)}">×</button></div>`).join('') || '<p class="note">No team members yet.</p>';
  $('mClients').innerHTML = clients.map(c => `<div class="mrow"><input type="color" class="sw" value="${safeColor(c.color)}" data-ccol="${esc(c.id)}" aria-label="Colour for ${esc(c.name)}"><input type="text" value="${esc(c.name)}" data-cid="${esc(c.id)}" aria-label="Client name"><button class="btn sm" data-share="${esc(c.id)}">Share links</button><button class="btn ico danger" data-delc="${esc(c.id)}" aria-label="Remove ${esc(c.name)}">×</button></div>`).join('') || '<p class="note">No clients yet.</p>';
}
$('dManage').addEventListener('change', async ev => {
  const t = ev.target; let r = {};
  if (t.dataset.pid && t.value.trim()) r = await sb.from('people').update({ name: t.value.trim() }).eq('id', t.dataset.pid);
  if (t.dataset.cid && t.value.trim()) r = await sb.from('clients').update({ name: t.value.trim() }).eq('id', t.dataset.cid);
  if (t.dataset.ccol) r = await sb.from('clients').update({ color: t.value }).eq('id', t.dataset.ccol);
  if (r.error) showErr('mErr', 'Couldn’t save that change.'); else loadLists();
});
$('dManage').addEventListener('click', async ev => {
  const d = ev.target.dataset;
  if (d.delp) confirmDo('Remove team member?', `${pName(d.delp)} and all their tasks will be removed.`, async () => { await sb.from('people').delete().eq('id', d.delp); await loadLists(); loadMonth(); });
  if (d.delc) confirmDo('Remove client?', `${client(d.delc).name} and all their tasks will be removed, and their link will stop working.`, async () => { await sb.from('clients').delete().eq('id', d.delc); await loadLists(); loadMonth(); });
  if (d.share) openShare(d.share);
});

// ---------- share links ----------
let shareFor = null;
const urlFor = t => location.origin + location.pathname + '?c=' + t;
const platNames = ps => ps.map(p => PLATS.find(x => x[0] === p)?.[1] || p).join(', ');
async function copyText(btn, url, label){
  try { await navigator.clipboard.writeText(url); btn.textContent = 'Copied!'; setTimeout(() => btn.textContent = label, 1500); }
  catch { prompt('Copy this link and send it to your client:', url); }
}
async function openShare(cid){
  shareFor = cid; $('sErr').hidden = true;
  $('sTitle').textContent = 'Share links · ' + client(cid).name;
  if (!$('dShare').open) $('dShare').showModal();
  await renderShare();
}
async function renderShare(){
  const { data, error } = await sb.from('share_links').select('*').eq('client_id', shareFor).order('created_at');
  if (error){ $('sList').innerHTML = ''; return showErr('sErr', 'Couldn’t load the links. Run the latest SQL update in Supabase, then try again.'); }
  const c = client(shareFor);
  $('sList').innerHTML = (data || []).map(l => `<div class="mrow slink"><span><strong>${esc(platNames(l.platforms))}</strong><small>Made ${esc(fmtDay(l.created_at.slice(0,10)))}</small></span>
      <button class="btn sm" data-scopy="${esc(l.token)}">Copy</button><button class="btn ico danger" data-sdel="${esc(l.token)}" aria-label="Turn off this link">×</button></div>`).join('') +
    (c.share_token ? `<div class="mrow slink"><span><strong>All platforms</strong><small>Original link</small></span>
      <button class="btn sm" data-scopy="${esc(c.share_token)}">Copy</button><button class="btn sm" data-sreset title="Turn off the original link and make a new one">New link</button></div>` : '');
}
$('sCreate').onclick = async ev => {
  const platforms = [...$('sPlats').querySelectorAll('input:checked')].map(i => i.value);
  if (!platforms.length) return showErr('sErr', 'Tick at least one platform.');
  $('sErr').hidden = true; ev.target.disabled = true;
  const { data, error } = await sb.from('share_links').insert({ client_id: shareFor, platforms }).select().single();
  ev.target.disabled = false;
  if (error) return showErr('sErr', 'Couldn’t make the link. Run the latest SQL update in Supabase, then try again.');
  await renderShare();
  copyText(ev.target, urlFor(data.token), 'Create & copy link');
};
$('sList').addEventListener('click', async ev => {
  const d = ev.target.dataset;
  if (d.scopy) copyText(ev.target, urlFor(d.scopy), 'Copy');
  if (d.sdel) confirmDo('Turn off this link?', 'Anyone who has this link won’t be able to open the calendar any more.', async () => { await sb.from('share_links').delete().eq('token', d.sdel); await renderShare(); }, 'Turn off');
  if (d.sreset !== undefined) confirmDo('Make a new original link?', `The original link you sent ${client(shareFor).name} will stop working.`,
    async () => { const { error } = await sb.rpc('reset_client_link', { cid: shareFor }); if (error) showErr('sErr', 'Couldn’t reset the link.'); await loadLists(); await renderShare(); }, 'New link');
});
async function addItem(kind){
  const inp = $(kind === 'people' ? 'newPerson' : 'newClient'), name = inp.value.trim(); if (!name) return;
  const body = kind === 'people' ? { name } : { name, color: COLORS[clients.length % COLORS.length] };
  const { error } = await sb.from(kind).insert(body);
  if (error) return showErr('mErr', 'Couldn’t add that.');
  inp.value = ''; loadLists();
}
$('addPerson').onclick = () => addItem('people'); $('addClient').onclick = () => addItem('clients');
$('newPerson').onkeydown = e => { if (e.key === 'Enter') addItem('people'); };
$('newClient').onkeydown = e => { if (e.key === 'Enter') addItem('clients'); };

// ---------- interaction ----------
async function advance(e, subIdx){
  if (subIdx == null && isReq(e)){ $('dDay').close(); return openEntry(e); }
  const nextOf = st => STAGES[(stageIdx(st) + 1) % STAGES.length][0];
  const patch = subIdx == null ? { status: nextOf(e.status) } : { subtasks: (e.subtasks || []).map((x, i) => i === subIdx ? { ...x, status: nextOf(x.status) } : x) };
  const prev = { status: e.status, subtasks: e.subtasks };
  Object.assign(e, patch); render();
  const { error } = await sb.from('entries').update(patch).eq('id', e.id);
  if (error){ Object.assign(e, prev); render(); status('Couldn’t update the status'); }
}
$('grid').addEventListener('click', ev => { const d = ev.target.closest('[data-date]'); if (d) openDay(d.dataset.date); });
$('cols').addEventListener('click', ev => { const b = ev.target.closest('[data-open]'); if (!b) return;
  const e = entries.find(x => x.id === b.dataset.open); if (!e) return;
  if (mode === 'team') openEntry(e); else openDay(e.date); });
$('dList').addEventListener('click', ev => {
  const o = ev.target.closest('.tl-item[data-open]');
  if (o){ if (mode === 'team'){ const e = entries.find(x => x.id === o.dataset.open); if (e){ $('dDay').close(); openEntry(e); } } return; }
  const ce = ev.target.closest('[data-cedit]');
  if (ce){ const e = entries.find(x => x.id === ce.closest('.task').dataset.id); if (e){ $('dDay').close(); openReq(e); } return; }
  const t = ev.target.closest('.task'); if (!t || mode !== 'team') return;
  const e = entries.find(x => x.id === t.dataset.id); if (!e) return;
  if (ev.target.closest('[data-edit]')){ $('dDay').close(); openEntry(e); return; }
  if (ev.target.closest('[data-next]')) return advance(e);
  const s = ev.target.closest('[data-nextsub]'); if (s) return advance(e, +s.dataset.nextsub);
});
const move = n => { view = new Date(view.getFullYear(), view.getMonth() + n, 1); render(); loadMonth(); };
$('prev').onclick = () => move(-1); $('next').onclick = () => move(1);
$('today').onclick = () => { view = new Date(new Date().getFullYear(), new Date().getMonth(), 1); render(); loadMonth(); };
$('fClient').onchange = e => { fil.client = e.target.value; render(); };
$('fPerson').onchange = e => { fil.person = e.target.value; render(); };
$('fStatus').onchange = e => { fil.status = e.target.value; render(); };
let curStage = 'assigned';
function setStage(s){ curStage = s; const n = stageIdx(s); $('eStages').querySelectorAll('button').forEach((b, i) => { b.classList.toggle('on', i <= n); b.setAttribute('aria-pressed', i === n); }); }
$('eStages').onclick = ev => { const b = ev.target.closest('button[data-stage]'); if (b) setStage(b.dataset.stage); };
$('addBtn').onclick = () => openEntry(null);
$('manageBtn').onclick = openManage;

// ---------- creator requests ----------
let reqEditing = null;
function openReq(e){
  reqEditing = e || null; $('rErr').hidden = true;
  $('rTitle').textContent = e ? 'Edit your video' : 'Add a YouTube video';
  $('rName').value = e?.title || ''; $('rFiles').value = e?.files_url || ''; $('rYt').value = e?.youtube_url || '';
  $('rDue').value = e?.due_date || ''; $('rPost').value = toLocalInput(e?.publish_at);
  $('rDel').hidden = !e; $('rSave').textContent = e ? 'Save' : 'Send to team';
  $('dReq').showModal();
}
$('reqBtn').onclick = () => openReq(null);
$('reqList').addEventListener('click', ev => { const b = ev.target.closest('[data-cedit]'); if (!b) return;
  const e = entries.find(x => x.id === b.closest('.task').dataset.id); if (e) openReq(e); });
$('fReq').addEventListener('submit', async ev => {
  ev.preventDefault(); $('rErr').hidden = true;
  const name = $('rName').value.trim(); if (!name) return showErr('rErr', 'Give the video a name.');
  const files = $('rFiles').value.trim() ? fixUrl($('rFiles').value) : null, yt = $('rYt').value.trim() ? fixUrl($('rYt').value) : null;
  if (($('rFiles').value.trim() && !files) || ($('rYt').value.trim() && !yt)) return showErr('rErr', 'One of the links doesn’t look right. Links should start with https://');
  const post = fromLocalInput($('rPost').value);
  const args = { token, p_title: name, p_files: files, p_youtube: yt, p_due: $('rDue').value || null, p_publish: post, p_publish_day: post ? ymd(new Date(post)) : null };
  $('rSave').disabled = true;
  const { error } = reqEditing ? await sb.rpc('client_update_task', { ...args, p_id: reqEditing.id }) : await sb.rpc('client_add_task', args);
  $('rSave').disabled = false;
  if (error){
    const m = String(error.message || '');
    return showErr('rErr', /already assigned|not found/i.test(m) ? 'Our team has already picked this video up, so it can’t be changed here any more.' : /too many/i.test(m) ? 'You have a lot of videos waiting already. Please wait for our team to pick some up.' : 'Couldn’t save. Please try again.');
  }
  $('dReq').close(); loadMonth();
});
$('rDel').onclick = () => confirmDo('Remove this video?', `“${reqEditing.title}” will be removed from the calendar.`, async () => {
  const { error } = await sb.rpc('client_delete_task', { token, p_id: reqEditing.id });
  if (error) throw error; $('dReq').close(); loadMonth(); }, 'Remove');

// ---------- sign in ----------
$('fLogin').addEventListener('submit', async ev => {
  ev.preventDefault(); $('lBtn').disabled = true;
  const { error } = await sb.auth.signInWithOtp({ email: $('lEmail').value.trim(), options: { emailRedirectTo: location.origin + location.pathname } });
  $('lBtn').disabled = false; $('lMsg').hidden = false;
  let t = 'Check your inbox and click the link to sign in.';
  if (error){
    const m = String(error.message || '');
    if (error.status === 429 || /rate limit|seconds/i.test(m)) t = 'Too many sign-in emails were sent recently. Please wait a while and try again.';
    else if (/not authorized/i.test(m)) t = 'The email service isn’t set up for this address yet. Ask the calendar owner to finish the email setup in Supabase.';
    else t = 'Couldn’t send the link: ' + m;
  }
  $('lMsg').textContent = t;
});
$('signOut').onclick = async () => { await sb.auth.signOut(); location.reload(); };

let started = false;
async function startTeam(session){
  if (started) return; started = true;
  $('who').textContent = session.user.email; $('signOut').hidden = false;
  const { data, error } = await sb.from('team_members').select('email').limit(1);
  if (error){
    $('msgTitle').textContent = 'Couldn’t check access';
    $('msgText').textContent = 'The database said: ' + (error.message || error.code) + '. Send this to whoever set up the calendar.';
    return show('msg');
  }
  if (!data?.length){
    $('msgTitle').textContent = 'Not on the team list';
    $('msgText').textContent = `${session.user.email} doesn't have access yet. Ask the calendar owner to add this email.`;
    return show('msg');
  }
  $('fClient').hidden = $('addBtn').hidden = $('manageBtn').hidden = $('sum').hidden = false;
  $('hint').textContent = 'Days marked ↑ have a planned post. Click a day to see its tasks and a 24-hour plan of its posts. Click a task in the team columns to edit it. In the day view, click a status bar to move it to the next stage.';
  show('app'); await loadLists(); loadMonth();
}

if (isClient){
  $('eyebrow').textContent = 'Your schedule with Clipscale';
  $('who').textContent = 'View only';
  $('fPerson').hidden = $('board').hidden = true; $('layout').classList.add('solo');
  $('hint').textContent = 'This is your private calendar link. Click a day to see the details. You can add a YouTube video for our team, and change it until we assign it.';
  show('app'); loadMonth();
} else {
  sb.auth.getSession().then(({ data }) => data.session ? startTeam(data.session) : show('login'));
  sb.auth.onAuthStateChange((evt, session) => { if (evt === 'SIGNED_IN' && session) startTeam(session); });
}
})();
