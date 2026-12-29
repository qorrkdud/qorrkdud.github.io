import {
  FORMATS, FIELDS, METRICS, MIN_POSTS, compileTypes, classify, summarize, compare, toCSV, fromCSV, pct,
  parseBotFolders, needsNumbers, readyDate,
} from './tracker.js';

const STORE = 'hook-tracker:posts';
const SAMPLE_FLAG = 'hook-tracker:sample';
const CONDITIONS = ['영상 길이·장수', '올린 시간대', '장면·디자인', '마무리 문구', '광고비'];
/** 표에서 바로 적는 숫자 (나머지 숫자는 CSV에만 남는다) */
const TABLE_FIELDS = ['reach', 'hook3', 'saves', 'shares'];

const $ = (id) => document.getElementById(id);
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

let types = []; let compiled = [];
let posts = [];
let filter = 'all';
const diffConds = new Set();

const typeLabel = (k) => types.find((t) => t.key === k)?.label || k;
const isSample = () => localStorage.getItem(SAMPLE_FLAG) === '1';
const save = () => localStorage.setItem(STORE, JSON.stringify(posts));
const load = () => { try { return JSON.parse(localStorage.getItem(STORE) || 'null'); } catch { return null; } };
const emptyNumbers = () => Object.fromEntries(FIELDS.map((f) => [f.key, null]));

/** 가상 예시를 쓰는 중이면 지운다 (내 기록과 섞이지 않게) */
function dropSample() {
  if (!isSample()) return;
  posts = [];
  localStorage.removeItem(SAMPLE_FLAG);
}

async function loadSample() {
  const data = await (await fetch('sample-data.json', { cache: 'no-cache' })).json();
  posts = data.posts.map((p, i) => ({ ...emptyNumbers(), ...p, id: `sample-${i}`, type: classify(p.hook, compiled).key, typeAuto: true }));
  localStorage.setItem(SAMPLE_FLAG, '1');
  save();
}

// ── 어떤 훅이 잘 됐나 ────────────────────────────────
function metricCell(row, m, max, best) {
  const v = row[m.key];
  if (v === null) return '<td class="few">–</td>';
  const isBest = best[m.key] === row.key;
  const few = row[`${m.key}Posts`] < MIN_POSTS;
  const w = max ? Math.round((v / max) * 100) : 0;
  return `<td${few ? ' class="few"' : ''}><div class="metric${isBest ? ' best' : ''}"><span>${pct(v)}${isBest ? '<span class="crown">1위</span>' : ''}</span><span class="bar"><span style="width:${w}%"></span></span></div></td>`;
}

function renderSummary() {
  const { rows, best, total } = summarize(posts, types, filter);
  const filled = rows.filter((r) => METRICS.some((m) => r[m.key] !== null));
  const max = {};
  for (const m of METRICS) max[m.key] = Math.max(0, ...filled.map((r) => r[m.key] ?? 0));
  $('sumBody').innerHTML = filled.length
    ? filled.map((r) => `<tr><td>${escapeHtml(r.label)}</td><td>${r.count}개</td>${METRICS.map((m) => metricCell(r, m, max[m.key], best)).join('')}</tr>`).join('')
    : `<tr><td colspan="5" class="few">${total ? '아래 표에 숫자를 적으면 여기에 나와요.' : '1단계에서 폴더를 불러오세요.'}</td></tr>`;

  const cards = [];
  for (const m of METRICS) {
    if (!best[m.key]) continue;
    const r = rows.find((x) => x.key === best[m.key]);
    const others = rows.filter((x) => x.key !== r.key && x[m.key] !== null && x[`${m.key}Posts`] >= MIN_POSTS);
    const avg = others.length ? others.reduce((s, x) => s + x[m.key], 0) / others.length : null;
    const times = avg ? r[m.key] / avg : null;
    cards.push(`<div class="card"><b>${escapeHtml(r.label)}</b> 훅이 ${escapeHtml(m.label)}이 가장 높아요 · ${pct(r[m.key])}${times && times >= 1.05 ? ` (다른 유형의 ${times.toFixed(1)}배)` : ''}<small>${escapeHtml(m.what)} 보는 숫자</small></div>`);
  }
  if (!cards.length) {
    const msg = !total ? '1단계에서 폴더를 불러오면 시작돼요.'
      : `유형마다 숫자를 적은 게시물이 ${MIN_POSTS}개 이상 모이면 어떤 훅이 잘 되는지 알려 드려요.`;
    cards.push(`<div class="card muted">${msg}</div>`);
  }
  $('insight').innerHTML = cards.join('');
}

// ── 내 게시물 ────────────────────────────────────────
function typeSelect(p) {
  return `<select class="cell-type" aria-label="유형">${types.map((t) => `<option value="${t.key}"${t.key === p.type ? ' selected' : ''}>${escapeHtml(t.label)}</option>`).join('')}</select>`;
}

function numInput(p, key) {
  if (key === 'hook3' && p.format !== 'reel') return '<td class="num na">–</td>';
  const v = p[key] ?? '';
  return `<td class="num"><input class="cell-num" type="number" min="0" ${key === 'hook3' ? 'max="100" step="0.1"' : 'step="1"'} inputmode="decimal" placeholder="적기" data-key="${key}" value="${escapeHtml(v)}" aria-label="${escapeHtml(FIELDS.find((f) => f.key === key).label)}"></td>`;
}

function renderPosts() {
  const list = [...posts].sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.format.localeCompare(b.format));
  $('postCount').textContent = posts.length ? `${posts.length}개` : '';
  $('postBody').innerHTML = list.length ? list.map((p) => `
    <tr data-id="${escapeHtml(p.id)}">
      <td class="date">${escapeHtml(p.date.slice(5).replace('-', '/'))}<br><span class="chip ${p.format}">${FORMATS[p.format]}</span></td>
      <td class="hook">${escapeHtml(p.hook)}${p.topic ? `<small>${escapeHtml(p.topic)}</small>` : ''}</td>
      <td>${typeSelect(p)}</td>
      ${TABLE_FIELDS.map((k) => numInput(p, k)).join('')}
      <td><button type="button" class="del" title="이 게시물 지우기" aria-label="지우기">×</button></td>
    </tr>`).join('') : '<tr><td colspan="8" class="few">1단계에서 폴더를 불러오거나, 아래 "게시물 직접 추가하기"로 넣어 주세요.</td></tr>';
  renderTodo();
}

function renderTodo() {
  const now = today();
  const todo = posts.filter(needsNumbers);
  const ready = todo.filter((p) => !(readyDate(p.date) > now));
  $('todo').hidden = !todo.length || isSample();
  $('todo').textContent = todo.length
    ? `숫자를 아직 안 적은 게시물 ${todo.length}개${ready.length < todo.length ? ` · 이 중 ${todo.length - ready.length}개는 올린 지 이틀이 안 돼서 나중에 적어도 돼요` : ''}`
    : '';
}

// ── 두 게시물 비교 ───────────────────────────────────
function renderPickers() {
  const list = [...posts].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const opts = (sel) => `<option value="">고르기</option>${list.map((p) => `<option value="${escapeHtml(p.id)}"${p.id === sel ? ' selected' : ''}>${escapeHtml(p.date.slice(5))} ${FORMATS[p.format]} · ${escapeHtml(p.hook)}</option>`).join('')}`;
  const a = $('pickA').value; const b = $('pickB').value;
  $('pickA').innerHTML = opts(a); $('pickB').innerHTML = opts(b);
}

function renderAB() {
  const a = posts.find((p) => p.id === $('pickA').value);
  const b = posts.find((p) => p.id === $('pickB').value);
  if (!a || !b || a === b) {
    $('ab').innerHTML = '<p class="ab-empty">비교할 게시물 두 개를 골라 주세요. 같은 형식이고 훅 말고는 조건이 같을수록 정확해요.</p>';
    return;
  }
  const r = compare(a, b, [...diffConds]);
  const resText = { diff: '차이 있음', chance: '우연일 수 있음', few: '숫자가 적어 판단 못 함', missing: '숫자 없음' };
  $('ab').innerHTML = `
    <div class="conds"><b>훅 말고 달랐던 것이 있나요?</b>${CONDITIONS.map((c) => `<label><input type="checkbox" class="cond" value="${escapeHtml(c)}" ${diffConds.has(c) ? 'checked' : ''}> ${escapeHtml(c)}</label>`).join('')}</div>
    ${r.metrics.length ? `<div class="table-wrap"><table><thead><tr><th>숫자</th><th>A안</th><th>B안</th><th>판단</th></tr></thead><tbody>
      ${r.metrics.map((m) => `<tr><td>${escapeHtml(m.label)}</td><td>${pct(m.a)}</td><td>${pct(m.b)}</td><td><span class="res ${m.result}">${resText[m.result]}</span></td></tr>`).join('')}
    </tbody></table></div>` : ''}
    <div class="verdict ${r.kind}"><div class="v">결론: ${escapeHtml(r.verdict)}</div><p>${escapeHtml(r.reason)}</p></div>`;
}

function renderAll() {
  $('sampleBanner').hidden = !isSample() || !posts.length;
  renderSummary();
  renderPosts();
  renderPickers();
  renderAB();
}

// ── 직접 추가 폼 ─────────────────────────────────────
function suggestType(force = false) {
  const hook = $('f-hook').value;
  const { key, matched } = classify(hook, compiled);
  if (force || !$('f-type').dataset.touched) $('f-type').value = key;
  $('typeNote').innerHTML = !hook.trim() ? '' : matched
    ? `자동 추천: ${escapeHtml(typeLabel(key))} (<mark>${escapeHtml(matched)}</mark> 때문)`
    : '맞는 유형이 없어 기타로 뒀어요';
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function init() {
  const data = await (await fetch('hook-types.json', { cache: 'no-cache' })).json();
  types = data.types;
  compiled = compileTypes(types);
  $('typeCount').textContent = types.length;
  $('typeVersion').textContent = data.version;
  $('f-type').innerHTML = types.map((t) => `<option value="${t.key}">${escapeHtml(t.label)}</option>`).join('');
  $('f-date').value = today();

  const saved = load();
  if (saved === null) await loadSample(); else posts = saved;
  renderAll();

  // 1단계: 폴더 불러오기
  $('importFolder').addEventListener('change', (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    const found = parseBotFolders(files.map((f) => f.webkitRelativePath || f.name));
    if (!found.length) { alert('날짜로 시작하는 게시물 폴더를 찾지 못했어요. cardnews-bot 안의 output 폴더를 골라 주세요.'); return; }
    dropSample();
    const seen = new Set(posts.map((p) => `${p.date}|${p.hook}|${p.format}`));
    let added = 0;
    found.forEach((f, n) => {
      if (seen.has(`${f.date}|${f.hook}|${f.format}`)) return;
      posts.push({ ...emptyNumbers(), ...f, id: `bot-${Date.now()}-${n}`, type: classify(f.hook, compiled).key, typeAuto: true });
      added += 1;
    });
    save(); renderAll();
    alert(added ? `게시물 ${added}개를 불러왔어요. 이제 '내 게시물' 표에 숫자를 적어 주세요.` : '새로 불러올 게시물이 없어요. 모두 이미 있어요.');
    if (added) document.getElementById('list-label').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // 2단계: 표에서 바로 적기
  let sumTimer = 0;
  $('postBody').addEventListener('input', (e) => {
    const input = e.target.closest('.cell-num');
    if (!input) return;
    const p = posts.find((x) => x.id === input.closest('tr').dataset.id);
    if (!p) return;
    const v = input.value === '' ? null : Number(input.value);
    p[input.dataset.key] = input.dataset.key === 'hook3' && v !== null ? Math.min(100, Math.max(0, v)) : v;
    if (isSample() && !p.id.startsWith('sample-')) localStorage.removeItem(SAMPLE_FLAG);
    save();
    clearTimeout(sumTimer);
    sumTimer = setTimeout(() => { renderSummary(); renderTodo(); renderAB(); }, 250);
  });
  $('postBody').addEventListener('change', (e) => {
    const sel = e.target.closest('.cell-type');
    if (!sel) return;
    const p = posts.find((x) => x.id === sel.closest('tr').dataset.id);
    p.type = sel.value; p.typeAuto = sel.value === classify(p.hook, compiled).key;
    save(); renderSummary(); renderAB();
  });
  $('postBody').addEventListener('click', (e) => {
    if (!e.target.classList.contains('del')) return;
    const id = e.target.closest('tr').dataset.id;
    const p = posts.find((x) => x.id === id);
    if (!confirm(`"${p.hook}" 게시물을 지울까요?`)) return;
    posts = posts.filter((x) => x.id !== id);
    save(); renderAll();
  });
  // 숫자 칸에서 Enter를 누르면 아래 줄 같은 칸으로
  $('postBody').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.classList.contains('cell-num')) return;
    e.preventDefault();
    const { key } = e.target.dataset;
    const next = e.target.closest('tr').nextElementSibling?.querySelector(`.cell-num[data-key="${key}"]`);
    if (next) { next.focus(); next.select(); } else e.target.blur();
  });

  // 3단계: 결과 거르기
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
    filter = t.dataset.format;
    document.querySelectorAll('.tab').forEach((x) => x.setAttribute('aria-selected', String(x === t)));
    renderSummary();
  }));

  // 직접 추가
  $('f-hook').addEventListener('input', () => suggestType());
  $('f-type').addEventListener('change', () => { $('f-type').dataset.touched = '1'; });
  $('form').addEventListener('submit', (e) => {
    e.preventDefault();
    const hook = $('f-hook').value.trim();
    if (!hook) return;
    dropSample();
    const type = $('f-type').value;
    posts.push({ ...emptyNumbers(), id: `p-${Date.now()}`, date: $('f-date').value, format: $('f-format').value, hook, topic: '', type, typeAuto: type === classify(hook, compiled).key });
    save();
    $('f-hook').value = ''; delete $('f-type').dataset.touched; suggestType(true);
    renderAll();
    $('typeNote').textContent = '추가했어요. 숫자는 위 표에 적어 주세요.';
  });

  // 비교
  $('pickA').addEventListener('change', renderAB);
  $('pickB').addEventListener('change', renderAB);
  $('ab').addEventListener('change', (e) => {
    if (!e.target.classList.contains('cond')) return;
    if (e.target.checked) diffConds.add(e.target.value); else diffConds.delete(e.target.value);
    renderAB();
  });

  // 백업 · 예시
  $('exportCsv').addEventListener('click', () => download(`훅성과_${today()}.csv`, toCSV(posts, types)));
  $('importCsv').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const added = fromCSV(await file.text(), types, compiled);
    e.target.value = '';
    if (!added.length) { alert('불러올 기록을 찾지 못했어요. 첫 줄에 날짜, 형식, 훅 같은 머리글이 있는지 확인해 주세요.'); return; }
    dropSample();
    posts.push(...added); save(); renderAll();
    alert(`${added.length}개를 불러왔어요.`);
  });
  $('loadSample').addEventListener('click', async () => {
    if (posts.length && !isSample() && !confirm('지금 기록을 지우고 가상 예시를 넣을까요? 먼저 CSV로 내보내 두면 안전해요.')) return;
    await loadSample(); renderAll();
  });
  $('clearAll').addEventListener('click', () => {
    if (!posts.length || !confirm('모든 기록을 지울까요? 되돌릴 수 없어요.')) return;
    posts = []; localStorage.removeItem(SAMPLE_FLAG); save(); renderAll();
  });
}

init();
