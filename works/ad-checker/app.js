import { compileRules, findMatches, groupByRule } from './checker.js';

const $ = (id) => document.getElementById(id);
const STORAGE_KEY = 'ad-checker:text';

const SAMPLE = `피부과 전문의가 추천한 진정 크림이에요!
여드름 치료와 피부 재생에 탁월하고, 단 7일 만에 주름 개선 효과 95%를 확인했어요.
부작용 없는 최고의 저자극 포뮬러로 기미까지 싹 제거해 줘요.
천연 화장품 인증 원료만 담았고, 재생 플라스틱 용기를 썼어요.`;

let data = null;
let rules = [];
let lastGroups = [];

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function levelLabel(level) {
  return data.levels[level].label;
}

function render() {
  const text = $('input').value;
  $('charCount').textContent = `${text.length.toLocaleString('ko-KR')}자`;
  try { localStorage.setItem(STORAGE_KEY, text); } catch { /* 저장이 막힌 브라우저는 그냥 넘어감 */ }

  const showCheck = $('showCheck').checked;
  const matches = findMatches(text, rules).filter((m) => showCheck || m.rule.level === 'block');
  const groups = groupByRule(matches);
  lastGroups = groups;

  renderSummary(text, matches);
  renderHighlight(text, matches);
  renderFindings(groups);
  $('copy').disabled = groups.length === 0;
}

function renderSummary(text, matches) {
  const el = $('summary');
  el.classList.remove('error');
  if (!text.trim()) {
    el.innerHTML = '문구를 입력하면 바로 검사해요.';
    return;
  }
  const block = matches.filter((m) => m.rule.level === 'block').length;
  const check = matches.length - block;
  if (matches.length === 0) {
    el.innerHTML = '<span class="ok">걸리는 표현을 찾지 못했어요.</span> 그래도 올리기 전에 한 번 더 직접 확인해 주세요.';
    return;
  }
  const parts = [];
  if (block) parts.push(`<span class="count block">금지 ${block}곳</span>`);
  if (check) parts.push(`<span class="count check">조건부 ${check}곳</span>`);
  el.innerHTML = parts.join('') + '<span>표시된 부분을 누르면 설명으로 이동해요.</span>';
}

function renderHighlight(text, matches) {
  const el = $('highlight');
  if (!text.trim()) {
    el.hidden = true;
    el.innerHTML = '';
    return;
  }
  let html = '';
  let pos = 0;
  matches.forEach((m, i) => {
    html += escapeHtml(text.slice(pos, m.start));
    html += `<mark class="${m.rule.level}" data-rule="${m.rule.id}" data-index="${i}" title="${escapeHtml(levelLabel(m.rule.level) + ' · ' + m.rule.title)}">${escapeHtml(m.text)}</mark>`;
    pos = m.end;
  });
  html += escapeHtml(text.slice(pos));
  el.innerHTML = html;
  el.hidden = false;
}

function renderFindings(groups) {
  const list = $('findings');
  list.innerHTML = groups
    .map(({ rule, words }) => {
      const wordItems = [...words.entries()]
        .map(([w, n]) => `<li><button type="button" class="word" data-rule="${rule.id}">${escapeHtml(w)}${n > 1 ? `<small>×${n}</small>` : ''}</button></li>`)
        .join('');
      const fixes = rule.fix.map((f) => `<li>${escapeHtml(f)}</li>`).join('');
      const sources = rule.sources.map((s) => escapeHtml(data.sources[s] || s)).join(' · ');
      return `<li class="finding ${rule.level}" id="rule-${rule.id}">
        <div class="finding-head">
          <span class="badge ${rule.level}">${levelLabel(rule.level)}</span>
          <h3>${escapeHtml(rule.title)}</h3>
          <span class="category">${escapeHtml(data.categories[rule.category] || '')}</span>
        </div>
        <ul class="words" aria-label="걸린 표현">${wordItems}</ul>
        <p>${escapeHtml(rule.why)}</p>
        <p class="fix-label">이렇게 바꿔 보세요</p>
        <ul class="fix">${fixes}</ul>
        <p class="sources">근거: ${sources}</p>
      </li>`;
    })
    .join('');
}

function focusFinding(ruleId) {
  const card = document.getElementById(`rule-${ruleId}`);
  if (!card) return;
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  card.classList.remove('flash');
  void card.offsetWidth; // 애니메이션을 다시 시작하기 위해
  card.classList.add('flash');
}

function focusMarks(ruleId) {
  const marks = document.querySelectorAll('#highlight mark');
  let first = null;
  marks.forEach((m) => {
    const on = m.dataset.rule === ruleId;
    m.classList.toggle('active', on);
    if (on && !first) first = m;
  });
  if (first) first.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function buildReport() {
  const lines = ['[화장품 광고 문구 검사 결과]', ''];
  for (const { rule, words } of lastGroups) {
    lines.push(`■ ${levelLabel(rule.level)} · ${rule.title}`);
    lines.push(`  걸린 표현: ${[...words.keys()].join(', ')}`);
    lines.push(`  이유: ${rule.why}`);
    lines.push(`  바꿔 쓰기: ${rule.fix.join(' / ')}`);
    lines.push('');
  }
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
    const res = await fetch('rules.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
    rules = compileRules(data.rules);
  } catch (err) {
    const el = $('summary');
    el.classList.add('error');
    el.textContent = `규칙을 불러오지 못했어요 (${err.message}). 파일을 직접 열었다면 GitHub Pages나 로컬 서버 주소로 열어 주세요.`;
    $('input').disabled = true;
    return;
  }

  $('ruleCount').textContent = data.rules.length;
  $('ruleVersion').textContent = data.version;
  $('notice').textContent = data.notice;

  let saved = null;
  try { saved = localStorage.getItem(STORAGE_KEY); } catch { /* 무시 */ }
  $('input').value = saved ?? '';

  $('input').addEventListener('input', scheduleRender);
  $('showCheck').addEventListener('change', render);
  $('sample').addEventListener('click', () => { $('input').value = SAMPLE; render(); $('input').focus(); });
  $('clear').addEventListener('click', () => { $('input').value = ''; render(); $('input').focus(); });

  $('highlight').addEventListener('click', (e) => {
    const mark = e.target.closest('mark');
    if (mark) focusFinding(mark.dataset.rule);
  });
  $('findings').addEventListener('click', (e) => {
    const word = e.target.closest('.word');
    if (word) focusMarks(word.dataset.rule);
  });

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
