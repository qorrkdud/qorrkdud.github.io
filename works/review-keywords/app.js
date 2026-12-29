import {
  compileKeywords, parsePaste, parseCSV, parseRating, filterReviews, analyze, pct,
} from './analyzer.js';

const STORE = 'review-keywords:reviews';
const $ = (id) => document.getElementById(id);
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let keywords = []; let compiled = [];
let reviews = []; let isSample = false;
let filter = 'all';
let selected = null; // 고른 키워드 key
let result = null;

const save = () => localStorage.setItem(STORE, JSON.stringify(reviews));
const load = () => { try { return JSON.parse(localStorage.getItem(STORE) || 'null'); } catch { return null; } };

async function loadSample() {
  const data = await (await fetch('sample-reviews.json', { cache: 'no-cache' })).json();
  reviews = data.reviews.map((r) => ({ text: r.text, rating: parseRating(r.rating) }));
  isSample = true;
}

function setReviews(list, msg) {
  reviews = list;
  isSample = false;
  selected = null;
  save();
  render();
  $('inMsg').textContent = msg;
  $('res-label').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ── 결과 ────────────────────────────────────────────
function rankItem(row, max) {
  const w = max ? Math.round((row.count / max) * 100) : 0;
  const on = row.key === selected;
  return `<li><button type="button" class="rank-row ${row.side}${on ? ' on' : ''}${row.count ? '' : ' zero'}" data-key="${row.key}" aria-pressed="${on}">
    <span class="name">${escapeHtml(row.label)}</span>
    <span class="bar"><span style="width:${w}%"></span></span>
    <span class="num">${row.count}개 <small>${pct(row.pct)}</small></span>
  </button></li>`;
}

function renderRanks() {
  const max = Math.max(1, ...result.good.map((r) => r.count), ...result.bad.map((r) => r.count));
  $('goodList').innerHTML = result.good.map((r) => rankItem(r, max)).join('');
  $('badList').innerHTML = result.bad.map((r) => rankItem(r, max)).join('');
}

function renderHeadline() {
  const g = result.good[0]; const b = result.bad[0];
  const parts = [];
  if (!result.total) {
    $('headline').innerHTML = `<div class="card muted">${filter === 'all' ? '1단계에서 리뷰를 넣어 주세요.' : '이 별점에 해당하는 리뷰가 없어요. 별점은 CSV로 올릴 때만 읽어요.'}</div>`;
    return;
  }
  if (g && g.count) parts.push(`<div class="card good"><small>가장 많이 말한 좋은 점</small><b>${escapeHtml(g.label)}</b> 리뷰 ${g.count}개 · ${pct(g.pct)}</div>`);
  if (b && b.count) parts.push(`<div class="card bad"><small>가장 많이 말한 불만</small><b>${escapeHtml(b.label)}</b> 리뷰 ${b.count}개 · ${pct(b.pct)}</div>`);
  if (!parts.length) parts.push('<div class="card muted">사전에 있는 키워드를 찾지 못했어요. 아래 "키워드를 못 찾은 리뷰"를 열어 보세요.</div>');
  $('headline').innerHTML = parts.join('');
}

function highlight(sentence, matched) {
  const i = sentence.indexOf(matched);
  if (i < 0) return escapeHtml(sentence);
  return `${escapeHtml(sentence.slice(0, i))}<mark>${escapeHtml(matched)}</mark>${escapeHtml(sentence.slice(i + matched.length))}`;
}

const starText = (r) => (r === null || r === undefined ? '' : `<span class="star">${'★'.repeat(r)}<span class="off">${'★'.repeat(5 - r)}</span></span>`);

function renderSentences() {
  const row = [...result.good, ...result.bad].find((r) => r.key === selected);
  if (!row) {
    $('sentTitle').textContent = '리뷰 문장';
    $('sentCount').textContent = '';
    $('sentList').innerHTML = '<li class="empty">위 순위에서 키워드를 누르면 그 말이 나온 문장이 여기에 모여요.</li>';
    return;
  }
  $('sentTitle').innerHTML = `<span class="tag ${row.side}">${row.side === 'good' ? '좋은 점' : '불만'}</span> ${escapeHtml(row.label)}`;
  $('sentCount').textContent = row.count ? `리뷰 ${row.count}개 · 문장 ${row.hits.length}개` : '';
  $('sentList').innerHTML = row.hits.length
    ? row.hits.map((h) => `<li>${starText(h.rating)}<span class="text">${highlight(h.sentence, h.matched)}</span></li>`).join('')
    : '<li class="empty">이 키워드가 나온 리뷰가 없어요.</li>';
}

function renderNone() {
  const list = filterReviews(reviews, filter);
  $('noneCount').textContent = `${result.none.length}개`;
  $('noneList').innerHTML = result.none.length
    ? result.none.slice(0, 100).map((i) => `<li>${starText(list[i].rating)}<span class="text">${escapeHtml(list[i].text)}</span></li>`).join('')
    : '<li class="empty">없어요. 모든 리뷰에서 키워드를 하나 이상 찾았어요.</li>';
}

function render() {
  const list = filterReviews(reviews, filter);
  result = analyze(list, compiled);
  if (!selected || ![...result.good, ...result.bad].some((r) => r.key === selected && r.count)) {
    // 처음에는 가장 많이 나온 불만을 열어 둔다
    selected = (result.bad[0]?.count ? result.bad[0] : result.good[0]?.count ? result.good[0] : null)?.key ?? null;
  }
  $('sampleBanner').hidden = !isSample;
  $('backSample').hidden = isSample;
  const rated = reviews.filter((r) => r.rating !== null);
  const avg = rated.length ? (rated.reduce((s, r) => s + r.rating, 0) / rated.length).toFixed(1) : null;
  $('resMeta').textContent = reviews.length
    ? `리뷰 ${filter === 'all' ? '' : `${result.total}개 / 전체 `}${reviews.length}개${avg ? ` · 평균 별점 ${avg}` : ''}`
    : '';
  renderHeadline();
  renderRanks();
  renderSentences();
  renderNone();
}

// ── CSV 읽기 (UTF-8이 깨지면 EUC-KR로 다시) ─────────
async function readFileText(file) {
  const buf = await file.arrayBuffer();
  const utf8 = new TextDecoder('utf-8').decode(buf);
  const broken = (utf8.match(/\uFFFD/g) || []).length;
  if (broken > 2) {
    try { return new TextDecoder('euc-kr').decode(buf); } catch { /* 그대로 */ }
  }
  return utf8;
}

async function handleCsv(file) {
  if (!file) return;
  if (/\.xlsx?$/i.test(file.name)) { $('inMsg').textContent = '엑셀 파일은 바로 읽지 못해요. 엑셀에서 "다른 이름으로 저장 → CSV"로 저장한 뒤 올려 주세요.'; return; }
  const { reviews: list, textCol, ratingCol } = parseCSV(await readFileText(file));
  if (!list.length) { $('inMsg').textContent = '리뷰를 찾지 못했어요. 첫 줄에 "리뷰"나 "내용" 같은 칸 이름이 있는지 확인해 주세요.'; return; }
  const cols = [textCol ? `리뷰 칸 "${textCol}"` : '가장 글이 긴 칸을 리뷰로', ratingCol ? `별점 칸 "${ratingCol}"` : '별점 칸은 못 찾음'].join(', ');
  setReviews(list, `${file.name}에서 리뷰 ${list.length}개를 읽었어요. (${cols})`);
}

function renderDict() {
  const group = (side) => keywords.filter((k) => k.side === side)
    .map((k) => `<li><b>${escapeHtml(k.label)}</b><code>${escapeHtml(k.re.split('|').slice(0, 8).join(' · '))}${k.re.split('|').length > 8 ? ' …' : ''}</code></li>`).join('');
  $('dict').innerHTML = `<div><h4 class="good">좋은 점</h4><ul>${group('good')}</ul></div><div><h4 class="bad">불만</h4><ul>${group('bad')}</ul></div>`;
}

async function init() {
  const data = await (await fetch('keywords.json', { cache: 'no-cache' })).json();
  keywords = data.keywords;
  compiled = compileKeywords(keywords);
  $('kwCount').textContent = keywords.length;
  $('kwVersion').textContent = data.version;
  renderDict();

  const saved = load();
  if (saved && saved.length) reviews = saved; else await loadSample();
  render();

  // 넣는 방법 탭
  document.querySelectorAll('[data-mode]').forEach((t) => t.addEventListener('click', () => {
    document.querySelectorAll('[data-mode]').forEach((x) => x.setAttribute('aria-selected', String(x === t)));
    $('mode-paste').hidden = t.dataset.mode !== 'paste';
    $('mode-csv').hidden = t.dataset.mode !== 'csv';
  }));

  $('fillExample').addEventListener('click', async () => {
    const { reviews: list } = parseCSV(await (await fetch('sample-toner.csv', { cache: 'no-cache' })).text());
    $('pasteBox').value = list.map((r) => r.text).join('\n');
    $('inMsg').textContent = `가상의 진정 토너 리뷰 ${list.length}개를 채웠어요. 분석하기를 눌러 보세요.`;
    $('runPaste').focus();
  });

  $('runPaste').addEventListener('click', () => {
    const list = parsePaste($('pasteBox').value);
    if (!list.length) { $('inMsg').textContent = '리뷰를 붙여 넣어 주세요.'; $('pasteBox').focus(); return; }
    setReviews(list, `리뷰 ${list.length}개를 분석했어요.`);
  });

  $('backSample').addEventListener('click', async () => {
    localStorage.removeItem(STORE);
    await loadSample(); selected = null; render();
    $('inMsg').textContent = '가상 예시 리뷰로 되돌렸어요.';
  });

  $('csvFile').addEventListener('change', (e) => { handleCsv(e.target.files[0]); e.target.value = ''; });
  const drop = $('drop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); handleCsv(e.dataTransfer.files[0]); });

  // 별점 거르기
  document.querySelectorAll('[data-filter]').forEach((t) => t.addEventListener('click', () => {
    filter = t.dataset.filter;
    document.querySelectorAll('[data-filter]').forEach((x) => x.setAttribute('aria-selected', String(x === t)));
    render();
  }));

  // 키워드 고르기
  document.querySelector('.ranks').addEventListener('click', (e) => {
    const b = e.target.closest('.rank-row');
    if (!b) return;
    selected = b.dataset.key;
    renderRanks(); renderSentences();
    if (window.innerWidth < 860) $('sent-label').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  $('copySent').addEventListener('click', async () => {
    const row = [...result.good, ...result.bad].find((r) => r.key === selected);
    if (!row || !row.hits.length) return;
    const text = row.hits.map((h) => `${h.rating ? `[${h.rating}점] ` : ''}${h.sentence}`).join('\n');
    try { await navigator.clipboard.writeText(text); $('copySent').textContent = '복사했어요'; } catch { $('copySent').textContent = '복사 못 함'; }
    setTimeout(() => { $('copySent').textContent = '문장 모두 복사'; }, 1500);
  });
}

init();
