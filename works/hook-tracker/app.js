import {
  FORMATS, FIELDS, METRICS, MIN_POSTS, compileTypes, classify, rate, summarize, compare, nextStep, toCSV, fromCSV, pct,
  parseBotFolders, needsNumbers, readyDate,
} from './tracker.js';

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const STORE = 'hook-tracker:posts';
const SAMPLE_FLAG = 'hook-tracker:sample';
const CONDITIONS = ['영상 길이·장수', '올린 시간대', '장면·디자인', '마무리 문구', '광고비'];

const $ = (id) => document.getElementById(id);
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtNum = (v) => (v === null || v === undefined || v === '' ? '–' : Number(v).toLocaleString('ko-KR'));

let types = []; let compiled = [];
let posts = [];
let editingId = null;
let typeTouched = false; // 사용자가 유형을 직접 골랐는지
let filter = 'all';
let picks = []; // 비교할 게시물 id (최대 2개)
const diffConds = new Set();

const typeLabel = (k) => types.find((t) => t.key === k)?.label || k;

function save() {
  localStorage.setItem(STORE, JSON.stringify(posts));
}

function load() {
  try { return JSON.parse(localStorage.getItem(STORE) || 'null'); } catch { return null; }
}

async function loadSample() {
  const res = await fetch('sample-data.json', { cache: 'no-cache' });
  const data = await res.json();
  posts = data.posts.map((p, i) => ({ ...p, id: `sample-${i}`, type: classify(p.hook, compiled).key, typeAuto: true }));
  localStorage.setItem(SAMPLE_FLAG, '1');
  picks = [];
  save();
}

// ── 입력 폼 ─────────────────────────────────────────
const currentFormat = () => document.querySelector('input[name="format"]:checked').value;

function renderNumberFields() {
  const fmt = currentFormat();
  const keep = {};
  $('numbers').querySelectorAll('input').forEach((i) => { keep[i.dataset.key] = i.value; });
  $('numbers').innerHTML = FIELDS.filter((f) => f.formats.includes(fmt)).map((f) => `
    <label>${escapeHtml(f.label)}<input type="number" min="0" step="${f.key === 'hook3' ? '0.1' : '1'}" inputmode="decimal" data-key="${f.key}" value="${escapeHtml(keep[f.key] ?? '')}"></label>`).join('');
  $('hookHint').textContent = fmt === 'reel' ? '릴스 첫 자막' : '카드뉴스 표지 문구';
}

function suggestType() {
  const hook = $('f-hook').value;
  const { key, matched } = classify(hook, compiled);
  if (!typeTouched) $('f-type').value = key;
  if (!hook.trim()) { $('typeNote').textContent = ''; return; }
  if (typeTouched && $('f-type').value !== key) {
    $('typeNote').innerHTML = `직접 고름 · 자동 추천은 ${escapeHtml(typeLabel(key))} <button type="button" class="btn small" id="useAuto">추천대로</button>`;
  } else {
    $('typeNote').innerHTML = matched ? `자동 추천 · <mark>${escapeHtml(matched)}</mark> 때문이에요` : '자동 추천 · 맞는 유형이 없어 기타로 뒀어요';
  }
}

function resetForm() {
  editingId = null; typeTouched = false;
  $('form').reset();
  $('f-date').value = new Date().toISOString().slice(0, 10);
  renderNumberFields();
  $('numbers').querySelectorAll('input').forEach((i) => { i.value = ''; });
  suggestType();
  $('save').textContent = '기록 저장';
  $('delete').hidden = true;
  renderPosts();
}

function fillForm(p) {
  editingId = p.id; typeTouched = !p.typeAuto;
  $('f-date').value = p.date || '';
  document.querySelector(`input[name="format"][value="${p.format}"]`).checked = true;
  $('f-hook').value = p.hook || '';
  $('f-topic').value = p.topic || '';
  renderNumberFields();
  $('numbers').querySelectorAll('input').forEach((i) => { i.value = p[i.dataset.key] ?? ''; });
  $('f-type').value = p.type;
  suggestType();
  $('save').textContent = '고친 내용 저장';
  $('delete').hidden = false;
  $('formMsg').textContent = '';
  renderPosts();
  $('form').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function readForm() {
  const p = {
    id: editingId || `p-${Date.now()}`,
    date: $('f-date').value,
    format: currentFormat(),
    hook: $('f-hook').value.trim(),
    topic: $('f-topic').value.trim(),
    type: $('f-type').value,
    typeAuto: !typeTouched || $('f-type').value === classify($('f-hook').value, compiled).key,
  };
  for (const f of FIELDS) p[f.key] = null;
  $('numbers').querySelectorAll('input').forEach((i) => { p[i.dataset.key] = i.value === '' ? null : Number(i.value); });
  return p;
}

function onSubmit(e) {
  e.preventDefault();
  const p = readForm();
  if (!p.hook) return;
  if (p.format === 'reel' && p.hook3 !== null && (p.hook3 < 0 || p.hook3 > 100)) {
    $('formMsg').textContent = '3초 재생률은 0~100 사이 숫자로 적어 주세요.'; return;
  }
  let cleared = false;
  if (localStorage.getItem(SAMPLE_FLAG) === '1' && !p.id.startsWith('sample-')) {
    if (!confirm('가상 예시 데이터를 지우고 내 첫 기록을 저장할까요?')) return;
    // 내 첫 기록을 남기면 가상 예시는 지운다 (내 숫자와 섞이지 않게)
    posts = []; picks = []; localStorage.removeItem(SAMPLE_FLAG); cleared = true;
  }
  const i = posts.findIndex((x) => x.id === p.id);
  if (i >= 0) posts[i] = p; else posts.push(p);
  save();
  $('formMsg').textContent = cleared ? '가상 예시는 지우고 첫 기록을 저장했어요.' : i >= 0 ? '고쳤어요.' : '저장했어요.';
  const tip = nextStep(p, posts.filter((x) => x.format === p.format && x.id !== p.id));
  if (tip) $('formMsg').textContent += ` ${tip}`;
  editingId = null; typeTouched = false;
  const keepFormat = p.format;
  $('form').reset();
  document.querySelector(`input[name="format"][value="${keepFormat}"]`).checked = true;
  $('f-date').value = new Date().toISOString().slice(0, 10);
  renderNumberFields();
  $('numbers').querySelectorAll('input').forEach((x) => { x.value = ''; });
  suggestType();
  $('save').textContent = '기록 저장';
  $('delete').hidden = true;
  renderAll();
}

// ── 유형별 성과 ──────────────────────────────────────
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
  const max = {};
  for (const m of METRICS) max[m.key] = Math.max(0, ...rows.map((r) => r[m.key] ?? 0));
  $('sumBody').innerHTML = rows.length ? rows.map((r) => `
    <tr><td>${escapeHtml(r.label)}</td><td>${r.count}개</td>${METRICS.map((m) => metricCell(r, m, max[m.key], best)).join('')}</tr>`).join('')
    : '<tr><td colspan="5" class="few">아직 기록이 없어요.</td></tr>';

  const cards = [];
  for (const m of METRICS) {
    if (!best[m.key]) continue;
    const r = rows.find((x) => x.key === best[m.key]);
    const others = rows.filter((x) => x.key !== r.key && x[m.key] !== null && x[`${m.key}Posts`] >= MIN_POSTS);
    const avgOthers = others.length ? others.reduce((s, x) => s + x[m.key], 0) / others.length : null;
    const times = avgOthers ? (r[m.key] / avgOthers) : null;
    cards.push(`<div class="card">${escapeHtml(m.label)}은 <b>${escapeHtml(r.label)}</b>이 가장 높아요 (${pct(r[m.key])}, 게시물 ${r[`${m.key}Posts`]}개)${times && times >= 1.05 ? ` · 다른 유형 평균의 ${times.toFixed(1)}배` : ''}<small>${escapeHtml(m.what)}를 보는 숫자예요.</small></div>`);
  }
  if (!cards.length) {
    cards.push(`<div class="card muted">${total ? `유형마다 게시물이 ${MIN_POSTS}개 이상 쌓이면 어떤 훅이 잘 되는지 알려 드려요.` : '왼쪽에서 첫 기록을 남겨 보세요.'}</div>`);
  }
  $('insight').innerHTML = cards.join('');
}

// ── 기록 목록 ────────────────────────────────────────
function renderPosts() {
  const list = [...posts].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  $('postCount').textContent = posts.length ? `${posts.length}개` : '';
  const now = today();
  $('postBody').innerHTML = list.length ? list.map((p) => {
    const pickIdx = picks.indexOf(p.id);
    const pending = needsNumbers(p);
    const cls = [p.id === editingId ? 'editing' : '', pending ? 'pending' : ''].filter(Boolean).join(' ');
    const ready = readyDate(p.date);
    const numCells = pending
      ? `<td class="num" colspan="4">${ready && ready > now ? `<span class="need wait">${ready.slice(5).replace('-', '/')}부터 숫자 적기</span>` : '<span class="need">숫자 적기</span>'}</td>`
      : `<td class="num">${fmtNum(p.reach)}</td>
      <td class="num">${p.format === 'reel' && p.hook3 !== null ? `${p.hook3}%` : '–'}</td>
      <td class="num">${pct(rate(p, 'saves'))}</td>
      <td class="num">${pct(rate(p, 'shares'))}</td>`;
    return `<tr data-id="${escapeHtml(p.id)}"${cls ? ` class="${cls}"` : ''}>
      <td><input type="checkbox" class="pick" aria-label="비교에 넣기" ${pickIdx >= 0 ? 'checked' : ''}>${pickIdx >= 0 ? `<span class="ab-tag">${pickIdx ? 'B' : 'A'}</span>` : ''}</td>
      <td class="date">${escapeHtml(p.date)}</td>
      <td><span class="chip ${p.format}">${FORMATS[p.format]}</span></td>
      <td class="hook">${escapeHtml(p.hook)}</td>
      <td><span class="chip type">${escapeHtml(typeLabel(p.type))}</span></td>
      ${numCells}
    </tr>`;
  }).join('') : '<tr><td colspan="9" class="few">아직 기록이 없어요.</td></tr>';

  const todo = posts.filter(needsNumbers);
  const readyNow = todo.filter((p) => !(readyDate(p.date) > now));
  $('todo').hidden = !todo.length;
  $('todo').textContent = todo.length
    ? `숫자를 아직 안 적은 기록이 ${todo.length}개예요${readyNow.length ? ` (지금 적어도 되는 것 ${readyNow.length}개)` : ''}. 올린 지 이틀쯤 지나 숫자가 자리 잡은 뒤에 적으면 좋아요.`
    : '';
}

// ── A/B 비교 ─────────────────────────────────────────
function renderAB() {
  const [a, b] = picks.map((id) => posts.find((p) => p.id === id)).filter(Boolean);
  if (!a || !b) {
    $('ab').innerHTML = `<p class="ab-empty">기록 목록에서 <b>비교</b> 칸을 두 개 골라 주세요. 같은 형식끼리, 훅 말고는 조건이 같은 게시물을 고를수록 정확해요.${a ? ` 지금 A안: ${escapeHtml(a.hook)}` : ''}</p>`;
    return;
  }
  const r = compare(a, b, [...diffConds]);
  const side = (p, who) => `<div class="ab-card"><div class="who">${who} · ${escapeHtml(p.date)} · ${FORMATS[p.format]} · ${escapeHtml(typeLabel(p.type))}</div><div class="h">${escapeHtml(p.hook)}</div><div class="m">도달 ${fmtNum(p.reach)} · 조회수 ${fmtNum(p.views)}</div></div>`;
  const resText = { diff: '차이 있음', chance: '우연일 수 있음', few: '숫자가 적어 판단 못 함', missing: '숫자 없음' };
  $('ab').innerHTML = `
    <div class="ab-grid">${side(a, 'A안')}${side(b, 'B안')}</div>
    <div class="conds"><b>훅 말고 달랐던 조건이 있나요?</b>${CONDITIONS.map((c) => `<label><input type="checkbox" class="cond" value="${escapeHtml(c)}" ${diffConds.has(c) ? 'checked' : ''}> ${escapeHtml(c)}</label>`).join('')}</div>
    ${r.metrics.length ? `<div class="table-wrap"><table><thead><tr><th>숫자</th><th>A안</th><th>B안</th><th>판단</th></tr></thead><tbody>
      ${r.metrics.map((m) => `<tr><td>${escapeHtml(m.label)}</td><td>${pct(m.a)}</td><td>${pct(m.b)}</td><td><span class="res ${m.result}">${resText[m.result]}</span></td></tr>`).join('')}
    </tbody></table></div>` : ''}
    <div class="verdict ${r.kind}"><div class="v">결론: ${escapeHtml(r.verdict)}</div><p>${escapeHtml(r.reason)}</p></div>
    <p class="meta">두 비율의 차이가 우연인지 통계로 거칠게 확인해요(95% 기준). 올린 지 이틀이 안 된 게시물은 숫자가 더 바뀔 수 있어요.</p>`;
}

function renderAll() {
  renderSummary();
  renderPosts();
  renderAB();
  $('sampleBanner').hidden = localStorage.getItem(SAMPLE_FLAG) !== '1' || !posts.length;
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
  $('f-type').innerHTML = types.map((t) => `<option value="${t.key}" title="${escapeHtml(t.desc)}">${escapeHtml(t.label)}</option>`).join('');

  const saved = load();
  if (saved === null) await loadSample(); else posts = saved;

  resetForm();
  renderAll();

  $('form').addEventListener('submit', onSubmit);
  $('f-hook').addEventListener('input', suggestType);
  $('f-type').addEventListener('change', () => { typeTouched = true; suggestType(); });
  $('typeNote').addEventListener('click', (e) => {
    if (e.target.id === 'useAuto') { typeTouched = false; suggestType(); }
  });
  document.querySelectorAll('input[name="format"]').forEach((r) => r.addEventListener('change', renderNumberFields));
  $('newPost').addEventListener('click', () => { $('formMsg').textContent = ''; resetForm(); });
  $('delete').addEventListener('click', () => {
    if (!editingId || !confirm('이 기록을 지울까요?')) return;
    posts = posts.filter((p) => p.id !== editingId);
    picks = picks.filter((id) => id !== editingId);
    save(); $('formMsg').textContent = '지웠어요.'; resetForm(); renderAll();
  });

  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
    filter = t.dataset.format;
    document.querySelectorAll('.tab').forEach((x) => x.setAttribute('aria-selected', String(x === t)));
    renderSummary();
  }));

  $('postBody').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    const { id } = tr.dataset;
    if (e.target.classList.contains('pick')) {
      if (e.target.checked) { picks = [...picks.filter((x) => x !== id), id].slice(-2); } else picks = picks.filter((x) => x !== id);
      renderPosts(); renderAB();
      if (picks.length === 2) $('abWrap').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    const p = posts.find((x) => x.id === id);
    if (p) fillForm(p);
  });

  $('ab').addEventListener('change', (e) => {
    if (!e.target.classList.contains('cond')) return;
    if (e.target.checked) diffConds.add(e.target.value); else diffConds.delete(e.target.value);
    renderAB();
  });

  $('exportCsv').addEventListener('click', () => download(`훅성과_${new Date().toISOString().slice(0, 10)}.csv`, toCSV(posts, types)));
  $('importCsv').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const added = fromCSV(await file.text(), types, compiled);
    e.target.value = '';
    if (!added.length) { alert('불러올 기록을 찾지 못했어요. 첫 줄에 날짜, 형식, 훅 같은 머리글이 있는지 확인해 주세요.'); return; }
    if (localStorage.getItem(SAMPLE_FLAG) === '1') { posts = []; localStorage.removeItem(SAMPLE_FLAG); }
    posts.push(...added); save(); renderAll();
    alert(`${added.length}개를 불러왔어요.`);
  });
  $('importFolder').addEventListener('change', (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    const found = parseBotFolders(files.map((f) => f.webkitRelativePath || f.name));
    if (!found.length) { alert('날짜로 시작하는 게시물 폴더(예: 2026-11-10_표지 문구_주제)를 찾지 못했어요. 카드뉴스 봇의 output 폴더를 골라 주세요.'); return; }
    if (localStorage.getItem(SAMPLE_FLAG) === '1') { posts = []; picks = []; localStorage.removeItem(SAMPLE_FLAG); }
    const seen = new Set(posts.map((p) => `${p.date}|${p.hook}|${p.format}`));
    let added = 0;
    found.forEach((f, n) => {
      if (seen.has(`${f.date}|${f.hook}|${f.format}`)) return;
      const p = { id: `bot-${Date.now()}-${n}`, ...f, type: classify(f.hook, compiled).key, typeAuto: true };
      for (const k of FIELDS) p[k.key] = null;
      posts.push(p); added += 1;
    });
    save(); resetForm(); renderAll();
    alert(added ? `게시물 ${added}개를 불러왔어요. 숫자는 목록에서 줄을 눌러 적어 주세요.${found.length > added ? ` (이미 있는 ${found.length - added}개는 건너뛰었어요)` : ''}` : '새로 불러올 게시물이 없어요. 모두 이미 기록돼 있어요.');
  });
  $('loadSample').addEventListener('click', async () => {
    if (posts.length && localStorage.getItem(SAMPLE_FLAG) !== '1' && !confirm('지금 기록을 지우고 가상 예시 데이터를 넣을까요? 먼저 CSV로 내보내 두면 안전해요.')) return;
    await loadSample(); resetForm(); renderAll();
  });
  $('clearSample').addEventListener('click', () => {
    posts = []; picks = []; localStorage.removeItem(SAMPLE_FLAG); save(); resetForm(); renderAll();
    $('f-hook').focus();
  });
}

init();
