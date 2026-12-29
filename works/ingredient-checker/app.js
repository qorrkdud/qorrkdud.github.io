import { parseIngredients, buildIndex, analyze } from './analyzer.js';

const $ = (id) => document.getElementById(id);
const STORAGE_KEY = 'ingredient-checker:text';
const GROUP_ORDER = ['functional', 'allergen', 'restricted', 'banned'];
const CHIP_PRIORITY = ['banned', 'functional', 'restricted', 'allergen'];

// 실제 제품이 아닌, 설명용으로 꾸민 전성분
const SAMPLE = `전성분: 정제수, 글리세린, 부틸렌글라이콜, 나이아신아마이드, 1,2-헥산다이올, 판테놀, 에칠헥실메톡시신나메이트, 소듐하이알루로네이트, 아데노신, 카보머, 트로메타민, 알란토인, 다이소듐이디티에이, 페녹시에탄올, 향료, 리모넨, 리날룰, 시트로넬올`;

let data = null;
let index = null;
let lastCards = [];
const closedCards = new Set(); // 카드는 처음부터 펼쳐 두고, 사용자가 접은 카드만 다시 분석해도 접힌 채로 둔다

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function sourceText(keys = []) {
  return keys.map((k) => escapeHtml(data.sources[k] || k)).join(' · ');
}

/** 맞은 성분을 카드 단위로 묶는다. 기능성은 효능별, 알레르기는 한 장, 나머지는 성분별. */
function buildCards(hits) {
  const cards = [];
  const byKey = new Map();
  const add = (key, make, hit) => {
    if (!byKey.has(key)) { const c = { ...make(), key }; byKey.set(key, c); cards.push(c); }
    const card = byKey.get(key);
    if (!card.hits.some((h) => h.item.index === hit.item.index && h.entry.id === hit.entry.id)) card.hits.push(hit);
  };
  for (const hit of hits) {
    const { entry } = hit;
    if (entry.group === 'functional') {
      add(`functional:${entry.category}`, () => ({ group: 'functional', category: entry.category, hits: [] }), hit);
    } else if (entry.group === 'allergen') {
      add('allergen', () => ({ group: 'allergen', hits: [] }), hit);
    } else {
      add(`${entry.group}:${entry.id}`, () => ({ group: entry.group, entry, hits: [] }), hit);
    }
  }
  cards.forEach((c, i) => { c.id = `card-${i}`; });
  return cards.sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group));
}

function render() {
  const text = $('input').value;
  try { localStorage.setItem(STORAGE_KEY, text); } catch { /* 저장이 막힌 브라우저는 그냥 넘어감 */ }

  const items = parseIngredients(text);
  $('ingCount').textContent = `${items.length}개 성분`;
  const hits = analyze(items, index);
  const cards = buildCards(hits);
  lastCards = cards;

  renderSummary(text, cards);
  renderList(items, hits, cards);
  renderCards(cards);
  syncExpandButton();
  $('copy').disabled = items.length === 0;
}

function renderSummary(text, cards) {
  const el = $('summary');
  el.classList.remove('error');
  if (!text.trim()) {
    el.innerHTML = '전성분을 붙여 넣으면 바로 분석해요.';
    return;
  }
  const counts = {};
  for (const c of cards) counts[c.group] = (counts[c.group] || 0) + c.hits.length;
  const parts = GROUP_ORDER.filter((g) => counts[g]).map((g) => `<button type="button" class="count ${g}" data-group="${g}" title="첫 카드로 이동">${escapeHtml(data.groups[g].label)} ${counts[g]}개</button>`);
  if (!parts.length) {
    el.innerHTML = '<span>기능성 주성분이나 주의 성분을 찾지 못했어요.</span> 성분 이름이 라벨과 다르게 적혔는지 확인해 주세요.';
    return;
  }
  el.innerHTML = parts.join('');
}

function renderList(items, hits, cards) {
  const wrap = $('listWrap');
  if (!items.length) { wrap.hidden = true; $('ingredients').innerHTML = ''; return; }
  wrap.hidden = false;
  const cardOf = new Map();
  for (const c of cards) for (const h of c.hits) if (!cardOf.has(h.item.index) || CHIP_PRIORITY.indexOf(c.group) < CHIP_PRIORITY.indexOf(cardOf.get(h.item.index).group)) cardOf.set(h.item.index, c);
  $('ingredients').innerHTML = items.map((it) => {
    const c = cardOf.get(it.index);
    const inner = `<span class="no">${it.index}</span>${escapeHtml(it.name)}${it.amount ? `<span class="amt">${escapeHtml(it.amount)}</span>` : ''}${it.subs.length ? `<span class="amt">(${escapeHtml(it.subs.join(', '))})</span>` : ''}`;
    return c
      ? `<li><button type="button" class="ing ${c.group}" data-card="${c.id}" data-index="${it.index}" title="${escapeHtml(data.groups[c.group].label)}">${inner}</button></li>`
      : `<li><span class="ing">${inner}</span></li>`;
  }).join('');
}

function chips(card) {
  return card.hits.map((h) => {
    const label = h.sub ? `${h.via} (${h.item.name} 속)` : h.item.name;
    return `<button type="button" class="word" data-index="${h.item.index}" title="전성분 ${h.item.index}번째">${escapeHtml(label)}</button>`;
  }).join('');
}

/** 카드 한 줄: [표시] 찾은 성분 → 핵심 한 마디, 아랫줄: 카드 이름 */
function cardParts(card) {
  const g = data.groups[card.group];
  if (card.group === 'functional') {
    const cat = data.functionalCategories[card.category];
    const facts = card.hits.map((h) => `<li><b>${escapeHtml(h.entry.names[0])}</b>고시 함량 ${escapeHtml(h.entry.amount || '미확인')}${h.entry.note ? ` · ${escapeHtml(h.entry.note)}` : ''}</li>`).join('');
    return { to: `「${cat.claim}」`, sub: `${cat.label} 기능성 주성분 · 쓸 수 있는 효능 표현`, body: `<ul class="facts">${facts}</ul><p>${escapeHtml(g.why)}</p>` };
  }
  if (card.group === 'allergen') {
    const notes = card.hits.filter((h) => h.entry.note).map((h) => `<li><b>${escapeHtml(h.entry.names[0])}</b>${escapeHtml(h.entry.note)}</li>`).join('');
    return { to: g.to, sub: g.title, body: `${notes ? `<ul class="facts">${notes}</ul>` : ''}<p>${escapeHtml(g.why)}</p>` };
  }
  const e = card.entry;
  const facts = [
    e.conditions ? `<li><b>조건</b>${escapeHtml(e.conditions)}</li>` : '',
    e.note ? `<li><b>참고</b>${escapeHtml(e.note)}</li>` : '',
  ].join('');
  const to = card.group === 'banned' ? g.to : `${e.amount || '한도 미확인'}${e.conditions ? ' · 조건 있음' : ''}`;
  return { to, sub: `${g.title} · ${e.names[0]}`, body: `${facts ? `<ul class="facts">${facts}</ul>` : ''}<p>${escapeHtml(g.why)}</p>` };
}

function renderCards(cards) {
  $('findings').innerHTML = cards.map((card) => {
    const g = data.groups[card.group];
    const { to, sub, body } = cardParts(card);
    const srcKeys = [...new Set(card.hits.flatMap((h) => h.entry.sources || []))];
    return `<li class="finding ${card.group}" id="${card.id}">
      <details${closedCards.has(card.key) ? '' : ' open'} data-key="${escapeHtml(card.key)}">
        <summary>
          <div class="swap">
            <span class="badge ${card.group}">${escapeHtml(g.label)}</span>
            <span class="from">${chips(card)}</span>
            <span class="arrow" aria-hidden="true">→</span>
            <span class="to">${escapeHtml(to)}</span>
          </div>
          <div class="finding-sub">${escapeHtml(sub)} <span class="more">· 자세히 보기</span></div>
        </summary>
        <div class="finding-body">
          ${body}
          <p class="sources">근거: ${sourceText(srcKeys)}</p>
        </div>
      </details>
    </li>`;
  }).join('');
}

function syncExpandButton() {
  const all = document.querySelectorAll('#findings details');
  const btn = $('expand');
  btn.disabled = all.length === 0;
  btn.textContent = all.length > 0 && [...all].every((d) => d.open) ? '모두 접기' : '모두 펼치기';
}

function focusCard(id) {
  const card = document.getElementById(id);
  if (!card) return;
  const details = card.querySelector('details');
  if (details && !details.open) details.open = true;
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  card.classList.remove('flash');
  void card.offsetWidth; // 애니메이션을 다시 시작하기 위해
  card.classList.add('flash');
}

function focusChip(indexNo) {
  let first = null;
  document.querySelectorAll('#ingredients .ing').forEach((el) => {
    const on = el.dataset.index === String(indexNo);
    el.classList.toggle('active', on);
    if (on && !first) first = el;
  });
  if (first) first.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function buildReport() {
  const items = parseIngredients($('input').value);
  const lines = ['[전성분 분석 결과]', `성분 ${items.length}개`, ''];
  for (const card of lastCards) {
    const g = data.groups[card.group];
    const names = card.hits.map((h) => `${h.sub ? h.via : h.item.name}(${h.item.index}번째)`).join(', ');
    if (card.group === 'functional') {
      const cat = data.functionalCategories[card.category];
      lines.push(`■ ${cat.label} 기능성 주성분: ${names}`);
      lines.push(`  쓸 수 있는 효능 표현: ${cat.claim} (기능성화장품으로 심사·보고된 경우만)`);
    } else if (card.group === 'allergen') {
      lines.push(`■ ${g.title}: ${names}`);
    } else {
      lines.push(`■ ${g.label} · ${card.entry.names[0]}: ${names}`);
      if (card.entry.amount) lines.push(`  ${card.group === 'banned' ? '기준' : '사용 한도'}: ${card.entry.amount}`);
      if (card.entry.conditions) lines.push(`  조건: ${card.entry.conditions}`);
    }
    lines.push('');
  }
  if (!lastCards.length) lines.push('기능성 주성분이나 주의 성분을 찾지 못했어요.', '');
  lines.push(data.notice);
  return lines.join('\n');
}

let timer = null;
function scheduleRender() {
  clearTimeout(timer);
  timer = setTimeout(render, 120);
}

async function init() {
  try {
    const res = await fetch('ingredients.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
    index = buildIndex(data.entries);
  } catch (err) {
    const el = $('summary');
    el.classList.add('error');
    el.textContent = `성분 기준을 불러오지 못했어요 (${err.message}). 파일을 직접 열었다면 GitHub Pages나 로컬 서버 주소로 열어 주세요.`;
    $('input').disabled = true;
    return;
  }

  $('entryCount').textContent = data.entries.length;
  $('dataVersion').textContent = data.version;
  $('notice').textContent = data.notice;

  let saved = null;
  try { saved = localStorage.getItem(STORAGE_KEY); } catch { /* 무시 */ }
  $('input').value = saved ?? '';

  $('input').addEventListener('input', scheduleRender);
  $('sample').addEventListener('click', () => { $('input').value = SAMPLE; render(); $('input').focus(); });
  $('clear').addEventListener('click', () => { $('input').value = ''; render(); $('input').focus(); });

  $('ingredients').addEventListener('click', (e) => {
    const chip = e.target.closest('button.ing');
    if (chip) focusCard(chip.dataset.card);
  });
  $('findings').addEventListener('click', (e) => {
    const word = e.target.closest('.word');
    if (word) {
      e.preventDefault(); // 성분 칩을 눌렀을 때 카드가 접히거나 펼쳐지지 않게
      focusChip(word.dataset.index);
    }
  });
  $('findings').addEventListener('toggle', (e) => {
    const d = e.target;
    if (d.open) closedCards.delete(d.dataset.key); else closedCards.add(d.dataset.key);
    syncExpandButton();
  }, true);
  $('expand').addEventListener('click', () => {
    const all = [...document.querySelectorAll('#findings details')];
    const open = !all.every((d) => d.open);
    all.forEach((d) => { d.open = open; });
  });
  $('summary').addEventListener('click', (e) => {
    const chip = e.target.closest('button.count');
    if (!chip) return;
    const first = document.querySelector(`#findings .finding.${chip.dataset.group}`);
    if (first) focusCard(first.id);
  });

  // 넓은 화면에서는 결과 칸이 지금 보이는 화면 아래 끝에 맞춰 끝나게 한다 (광고 문구 검사기와 같은 방식)
  const wide = window.matchMedia('(min-width: 861px)');
  const resultPanel = document.querySelector('.panel.result');
  let fitQueued = false;
  const fitResult = () => {
    fitQueued = false;
    if (!wide.matches) { resultPanel.style.maxHeight = ''; return; }
    const top = Math.max(resultPanel.getBoundingClientRect().top, 12);
    resultPanel.style.maxHeight = `${Math.max(360, window.innerHeight - top - 12)}px`;
  };
  const queueFit = () => { if (!fitQueued) { fitQueued = true; requestAnimationFrame(fitResult); } };
  window.addEventListener('resize', queueFit);
  window.addEventListener('scroll', queueFit, { passive: true });
  wide.addEventListener('change', queueFit);
  queueFit();

  $('copy').addEventListener('click', async () => {
    const btn = $('copy');
    try {
      await navigator.clipboard.writeText(buildReport());
      btn.textContent = '복사했어요';
    } catch {
      btn.textContent = '복사 실패';
    }
    setTimeout(() => { btn.textContent = '결과 복사'; }, 1500);
  });

  render();
}

init();
