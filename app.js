(() => {
const COLORS = ['#3b82f6','#22c55e','#a855f7','#eab308','#ec4899','#14b8a6','#f43f5e','#38bdf8'];
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const DOW = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const STAGES = [['assigned','Assigned','Assigned'],['ongoing','Ongoing','Ongoing'],['ready','Ready to publish','Ready']];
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

let mode = isClient ? 'client' : 'team';
let people = [], clients = [], entries = [], clientInfo = null;
const now = new Date(); let view = new Date(now.getFullYear(), now.getMonth(), 1);
const fil = { client: '', person: '', status: '' };
const pName = id => people.find(p => p.id === id)?.name || 'Unknown';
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
    $('eyebrow').textContent = clientInfo.name + ' · schedule with Clipscale';
    // person names come back directly; build a local people list for filters
    const names = [...new Set(data.entries.map(e => e.person))].sort();
    if (names.length > people.length) { people = names.map(n => ({ id: n, name: n })); fillSelects(); }
    entries = data.entries.map(e => ({ ...e, person_id: e.person, client_id: 'me' }));
    clients = [{ id: 'me', name: clientInfo.name, color: clientInfo.color }];
  } else {
    const { data, error } = await sb.from('entries').select('*').gte('date', from).lte('date', to);
    if (error){ status('Couldn’t load the calendar'); return; }
    entries = data;
  }
  status(mode === 'team' ? 'Up to date' : 'View only');
  render();
}
async function loadLists(){
  const [p, c] = await Promise.all([sb.from('people').select('*').order('name'), sb.from('clients').select('*').order('name')]);
  people = p.data || []; clients = c.data || [];
  fillSelects(); render(); if ($('dManage').open) renderManage();
}

// ---------- rendering ----------
function render(){
  const y = view.getFullYear(), m = view.getMonth(), team = mode === 'team';
  $('title').innerHTML = esc(MONTHS[m]) + ' <span class="gt">' + y + '</span>';
  const first = new Date(y, m, 1), off = (first.getDay()+6) % 7, dim = new Date(y, m+1, 0).getDate();
  const weeks = Math.ceil((off + dim) / 7), todayS = ymd(new Date());
  const shown = entries.filter(e => (!fil.client || e.client_id === fil.client) && (!fil.person || e.person_id === fil.person) && (!fil.status || (e.status || 'assigned') === fil.status));
  const byDay = {};
  for (const e of shown) (byDay[e.date] ||= []).push(e);
  for (const k in byDay) byDay[k].sort((a,b) => pName(a.person_id).localeCompare(pName(b.person_id)));
  const chip = e => { const c = client(e.client_id);
    const top = team ? c.name : pName(e.person_id), sub = team ? pName(e.person_id) + (e.note ? ' · ' + e.note : '') : (e.note || '');
    return `<div class="chip${team ? ' edit' : ''}" style="--c:${safeColor(c.color)}" data-id="${esc(e.id)}" ${team ? 'tabindex="0" role="button"' : ''}>
      <strong>${esc(top)}</strong>${sub ? `<small>${esc(sub)}</small>` : ''}${steps(e)}</div>`; };
  const steps = e => { const n = stageIdx(e.status), lab = STAGES[n][1], short = STAGES[n][2];
    return `<${team ? 'button type="button" data-next title="Move to the next stage"' : 'div'} class="steps s-${STAGES[n][0]}" aria-label="Status: ${lab}">${STAGES.map((_, i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}<em>${short}</em></${team ? 'button' : 'div'}>`; };
  let h = DOW.map(d => `<div class="dow">${d}</div>`).join('');
  for (let i = 0; i < weeks*7; i++){
    const d = new Date(y, m, 1 - off + i), s = ymd(d), list = byDay[s] || [];
    const cls = ['day', d.getMonth() !== m && 'out', (i%7) > 4 && 'we', s === todayS && 'today', team && 'edit'].filter(Boolean).join(' ');
    h += `<div class="${cls}" data-date="${s}"><div class="dn"><i>${d.getDate()}</i></div>${list.map(chip).join('')}</div>`;
  }
  $('grid').innerHTML = h;
  const pre = `${y}-${String(m+1).padStart(2,'0')}`;
  const days = Object.keys(byDay).filter(s => s.startsWith(pre)).sort();
  $('list').innerHTML = days.length ? days.map(s => { const d = parse(s);
    return `<div class="lrow" data-date="${s}"><div><b>${d.getDate()}</b><small>${DOW[(d.getDay()+6)%7]}</small></div><div class="chips">${byDay[s].map(chip).join('')}</div></div>`; }).join('')
    : `<div class="empty">Nothing scheduled in ${MONTHS[m]} yet.</div>`;
  if (team){
    const used = new Set(entries.map(e => e.client_id));
    $('legend').innerHTML = clients.filter(c => used.has(c.id)).map(c => `<span><i style="--c:${safeColor(c.color)}"></i>${esc(c.name)}</span>`).join('');
    renderMatrix(pre);
  } else $('legend').innerHTML = '';
}
function renderMatrix(pre){
  $('sumTitle').textContent = 'Who works with whom in ' + MONTHS[view.getMonth()];
  if (!people.length || !clients.length){ $('matrix').innerHTML = '<tbody><tr><td class="empty">Add team members and clients to see the summary.</td></tr></tbody>'; return; }
  const cnt = {}; for (const e of entries) if (e.date.startsWith(pre)){ const k = e.person_id + '|' + e.client_id; cnt[k] = (cnt[k]||0) + 1; }
  $('matrix').innerHTML = `<thead><tr><th>Team member</th>${clients.map(c => `<th>${esc(c.name)}</th>`).join('')}<th>Days</th></tr></thead><tbody>` +
    people.map(p => { let tot = 0; const cells = clients.map(c => { const n = cnt[p.id+'|'+c.id]||0; tot += n; return n ? `<td>${n}</td>` : '<td class="z">–</td>'; }).join('');
      return `<tr><td>${esc(p.name)}</td>${cells}<td><strong>${tot}</strong></td></tr>`; }).join('') + '</tbody>';
}
function fillSelects(){
  const keep = (sel, items, all) => { const v = sel.value; sel.innerHTML = (all ? `<option value="">${all}</option>` : '') + items.map(i => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join(''); if ([...sel.options].some(o => o.value === v)) sel.value = v; };
  keep($('fPerson'), people, 'Everyone');
  if (mode === 'team'){ keep($('fClient'), clients, 'All clients'); keep($('eClient'), clients); keep($('ePerson'), people); }
}

// ---------- entry dialog (team only) ----------
let editing = null;
function openEntry(e, date){
  if (!people.length || !clients.length){ openManage(); return showErr('mErr', 'Add at least one team member and one client first.'); }
  editing = e || null;
  $('eTitle').textContent = e ? 'Edit assignment' : 'Add assignment';
  $('eDate').value = e ? e.date : (date || ymd(new Date()));
  $('eUntil').value = ''; $('untilWrap').hidden = $('skipWrap').hidden = !!e;
  $('ePerson').value = e ? e.person_id : (fil.person || people[0].id);
  $('eClient').value = e ? e.client_id : (fil.client || clients[0].id);
  setStage(e?.status || 'assigned');
  $('eNote').value = e?.note || ''; $('eDel').hidden = !e; $('eErr').hidden = true;
  $('dEntry').showModal();
}
$('fEntry').addEventListener('submit', async ev => {
  ev.preventDefault(); $('eErr').hidden = true;
  const body = { person_id: $('ePerson').value, client_id: $('eClient').value, note: $('eNote').value.trim() || null, status: curStage };
  let rows = [];
  if (editing) rows = null;
  else {
    const from = parse($('eDate').value), to = $('eUntil').value ? parse($('eUntil').value) : from;
    if (to < from) return showErr('eErr', '“Until” must be on or after the start date.');
    for (let d = new Date(from); d <= to && rows.length < 62; d.setDate(d.getDate()+1)){
      if ($('eUntil').value && $('eSkip').checked && (d.getDay()+6)%7 > 4) continue;
      rows.push({ ...body, date: ymd(d) });
    }
  }
  $('eSave').disabled = true;
  const { error } = editing
    ? await sb.from('entries').update({ ...body, date: $('eDate').value }).eq('id', editing.id)
    : await sb.from('entries').insert(rows);
  $('eSave').disabled = false;
  if (error) return showErr('eErr', 'Couldn’t save. Please try again.');
  $('dEntry').close(); loadMonth();
});
$('eDel').onclick = () => confirmDo('Delete this assignment?', `${pName(editing.person_id)} with ${client(editing.client_id).name} on ${editing.date}.`,
  async () => { await sb.from('entries').delete().eq('id', editing.id); $('dEntry').close(); loadMonth(); });

// ---------- confirm ----------
let pending = null;
function confirmDo(title, text, fn, ok = 'Delete'){ $('cTitle').textContent = title; $('cText').textContent = text; $('cOk').textContent = ok; pending = fn; $('dConfirm').showModal(); }
$('cOk').onclick = async () => { $('cOk').disabled = true; try { await pending?.(); } catch { status('Something went wrong'); } $('cOk').disabled = false; $('dConfirm').close(); };
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());

// ---------- team & clients ----------
const linkFor = c => location.origin + location.pathname + '?c=' + c.share_token;
function openManage(){ renderManage(); $('mErr').hidden = true; $('dManage').showModal(); }
function renderManage(){
  $('mPeople').innerHTML = people.map(p => `<div class="mrow"><input type="text" value="${esc(p.name)}" data-pid="${esc(p.id)}" aria-label="Team member name"><button class="btn ico danger" data-delp="${esc(p.id)}" aria-label="Remove ${esc(p.name)}">×</button></div>`).join('') || '<p class="note">No team members yet.</p>';
  $('mClients').innerHTML = clients.map(c => `<div class="mrow"><input type="color" class="sw" value="${safeColor(c.color)}" data-ccol="${esc(c.id)}" aria-label="Colour for ${esc(c.name)}"><input type="text" value="${esc(c.name)}" data-cid="${esc(c.id)}" aria-label="Client name"><button class="btn sm" data-copy="${esc(c.id)}">Copy link</button><button class="btn sm" data-reset="${esc(c.id)}" title="Make a new link; the old one stops working">New link</button><button class="btn ico danger" data-delc="${esc(c.id)}" aria-label="Remove ${esc(c.name)}">×</button></div>`).join('') || '<p class="note">No clients yet.</p>';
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
  if (d.delp) confirmDo('Remove team member?', `${pName(d.delp)} and all their assignments will be removed.`, async () => { await sb.from('people').delete().eq('id', d.delp); await loadLists(); loadMonth(); });
  if (d.delc) confirmDo('Remove client?', `${client(d.delc).name} and all their assignments will be removed, and their link will stop working.`, async () => { await sb.from('clients').delete().eq('id', d.delc); await loadLists(); loadMonth(); });
  if (d.copy){
    const url = linkFor(client(d.copy));
    try { await navigator.clipboard.writeText(url); ev.target.textContent = 'Copied!'; setTimeout(() => ev.target.textContent = 'Copy link', 1500); }
    catch { prompt('Copy this link and send it to your client:', url); }
  }
  if (d.reset) confirmDo('Make a new link?', `The link you sent ${client(d.reset).name} before will stop working. You'll need to send them the new one.`,
    async () => { const { error } = await sb.rpc('reset_client_link', { cid: d.reset }); if (error) showErr('mErr', 'Couldn’t reset the link.'); await loadLists(); }, 'New link');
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

// ---------- grid interaction ----------
async function advance(e, btn){
  const next = STAGES[(stageIdx(e.status) + 1) % STAGES.length][0], prev = e.status;
  e.status = next; render();
  const { error } = await sb.from('entries').update({ status: next }).eq('id', e.id);
  if (error){ e.status = prev; render(); status('Couldn’t update the status'); }
}
function onCal(ev){
  if (mode !== 'team') return;
  const nx = ev.target.closest('[data-next]');
  if (nx){ ev.stopPropagation(); const e = entries.find(x => x.id === nx.closest('.chip').dataset.id); if (e) advance(e); return; }
  const chipEl = ev.target.closest('.chip'), dayEl = ev.target.closest('[data-date]');
  if (chipEl){ const e = entries.find(x => x.id === chipEl.dataset.id); if (e) openEntry(e); return; }
  if (dayEl) openEntry(null, dayEl.dataset.date);
}
$('grid').addEventListener('click', onCal); $('list').addEventListener('click', onCal);
document.addEventListener('keydown', ev => { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.classList?.contains('chip')){ ev.preventDefault(); ev.target.click(); } });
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
  $('hint').textContent = 'Click a day to add an assignment, or click an assignment to change it. Click the status bar on an assignment to move it to the next stage. Send clients their own view-only link from “Team & clients”.';
  show('app'); await loadLists(); loadMonth();
}

if (isClient){
  $('eyebrow').textContent = 'Your schedule with Clipscale';
  $('who').textContent = 'View only';
  $('hint').textContent = 'This is your private calendar link. It updates whenever our team changes the schedule.';
  show('app'); loadMonth();
} else {
  sb.auth.getSession().then(({ data }) => data.session ? startTeam(data.session) : show('login'));
  sb.auth.onAuthStateChange((evt, session) => { if (evt === 'SIGNED_IN' && session) startTeam(session); });
}
})();
