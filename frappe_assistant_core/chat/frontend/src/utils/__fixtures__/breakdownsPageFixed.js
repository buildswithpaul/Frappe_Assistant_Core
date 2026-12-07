const esc = frappe.utils.escape_html;
const isMaint = await fac.hasRole('Maintenance User');
const isMgr = await fac.hasRole('Manufacturing Manager');
const isOp = await fac.hasRole('Manufacturing User');
const ws = await frappe.db.get_list('Workstation', {fields: ['name'], limit: 100});
root_element.querySelector('#ws').innerHTML = ws.map(w => `<option value="${esc(w.name)}">${esc(w.name)}</option>`).join('');
if (!isOp) root_element.querySelector('#log').style.display = 'none';
root_element.querySelector('#log').addEventListener('click', async () => {
  const msg = root_element.querySelector('#msg');
  try {
    await frappe.db.insert({doctype: 'Machine Breakdown', workstation: root_element.querySelector('#ws').value, what_happened: root_element.querySelector('#what').value, stopped_at: root_element.querySelector('#stopped').value.replace('T', ' ') + ':00', status: 'Open'});
    msg.textContent = 'Breakdown logged.';
  load();
  } catch (e) { msg.textContent = 'Could not log: ' + (e.message || e); }
});
root_element.querySelector('#savefix').addEventListener('click', async () => {
  const box = root_element.querySelector('#fixbox');
  const notes = root_element.querySelector('#fixnotes').value.trim();
  if (!notes) { root_element.querySelector('#fixmsg').textContent = 'Describe what was done.'; return; }
  await frappe.db.set_value('Machine Breakdown', box.dataset.name, {status: 'Fixed', fix_notes: notes, restarted_at: new Date().toISOString().slice(0, 19).replace("T", " ")});
  box.style.display = 'none'; root_element.querySelector('#fixnotes').value = '';
  load();
});
async function load() {
  const today = frappe.datetime.get_today();
  const rows = await frappe.db.get_list('Machine Breakdown', {fields: ['name','workstation','what_happened','stopped_at','restarted_at','status','taken_by','fix_notes'], filters: [['status','!=','Fixed']], order_by: 'stopped_at desc', limit: 200});
  const downByLine = {};
  rows.forEach(r => { downByLine[r.workstation] = r; });
  root_element.querySelector('#lines').innerHTML = '<tr><th>Line</th><th>Status</th><th>Since</th></tr>' + ws.map(w => { const d = downByLine[w.name]; return `<tr><td>${esc(w.name)}</td><td>${d ? '<span class="mk-badge">Down</span>' : 'Running'}</td><td>${d ? esc(frappe.datetime.str_to_user(d.stopped_at)) : ''}</td></tr>`; }).join('');
  root_element.querySelector('#open').innerHTML = '<tr><th>Line</th><th>What happened</th><th>Stopped</th><th>Status</th><th></th></tr>' + rows.map(r => `<tr><td>${esc(r.workstation)}</td><td>${esc(r.what_happened)}</td><td>${esc(frappe.datetime.str_to_user(r.stopped_at))}</td><td>${esc(r.status)}</td><td>${isMaint && r.status === 'Open' ? `<button class="mk-btn" data-take="${esc(r.name)}">Take</button>` : ''}${isMaint && r.status === 'In Progress' ? `<button class="mk-btn mk-btn-primary" data-fix="${esc(r.name)}">Mark fixed</button>` : ''}</td></tr>`).join('');
  const done = await frappe.db.get_list('Machine Breakdown', {fields: ['stopped_at','restarted_at'], filters: [['stopped_at','>=', today + ' 00:00:00']], limit: 500});
  const now = new Date();
  let mins = 0;
  rows.concat(done).forEach(r => { if (!r.stopped_at || (r.stopped_at.slice(0,10) !== today && !r.restarted_at)) return; const s = new Date(r.stopped_at.replace(' ', 'T')); const e = r.restarted_at ? new Date(r.restarted_at.replace(' ', 'T')) : now; mins += Math.max(0, Math.round((e - s) / 60000)); });
  root_element.querySelector('#mins').textContent = mins;
}
root_element.addEventListener('click', async (ev) => {
  const t = ev.target.dataset.take, f = ev.target.dataset.fix;
  if (t) { await frappe.db.set_value('Machine Breakdown', t, {status: 'In Progress', taken_by: frappe.session.user}); load(); }
  if (f) { const box = root_element.querySelector('#fixbox'); box.style.display = 'block'; box.dataset.name = f; }
});
load();