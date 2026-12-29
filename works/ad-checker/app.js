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
const openRules = new Set(); // 펼쳐 둔 카드는 다시 검사해도 펼친 채로 둔다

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
  syncExpandButton();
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
  if (block) parts.push(`<button type="button" class="count block" data-level="block" title="첫 금지 카드로 이동">금지 ${block}곳</button>`);
  if (check) parts.push(`<button type="button" class="count check" data-level="check" title="첫 조건부 카드로 이동">조건부 ${check}곳</button>`);
  el.innerHTML = parts.join('') + '<span>표시된 부분이나 숫자를 누르면 설명으로 이동해요.</span>';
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
        .map(([w, n]) => `<button type="button" class="word" data-rule="${rule.id}" title="문장에서 위치 보기">${escapeHtml(w)}${n > 1 ? `<small>×${n}</small>` : ''}</button>`)
        .join('');
      const [firstFix, ...moreFixes] = rule.fix;
      const more = moreFixes.length
        ? `<p class="fix-label">다른 표현</p><ul class="fix">${moreFixes.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}</ul>`
        : '';
      const sources = rule.sources.map((s) => escapeHtml(data.sources[s] || s)).join(' · ');
      return `<li class="finding ${rule.level}" id="rule-${rule.id}">
        <details${openRules.has(rule.id) ? ' open' : ''} data-rule="${rule.id}">
          <summary>
            <div class="swap">
              <span class="badge ${rule.level}">${levelLabel(rule.level)}</span>
              <span class="from">${wordItems}</span>
              <span class="arrow" aria-label="이렇게 바꿔 보세요">→</span>
              <span class="to">${escapeHtml(firstFix || '')}</span>
            </div>
            <div class="finding-sub">${escapeHtml(rule.title)} <span class="more">· 이유 보기</span></div>
          </summary>
          <div class="finding-body">
            <p>${escapeHtml(rule.why)}</p>
            ${more}
            <p class="sources">근거: ${sources}</p>
          </div>
        </details>
      </li>`;
    })
    .join('');
}

function syncExpandButton() {
  const all = document.querySelectorAll('#findings details');
  const btn = $('expand');
  btn.disabled = all.length === 0;
  const allOpen = all.length > 0 && [...all].every((d) => d.open);
  btn.textContent = allOpen ? '모두 접기' : '모두 펼치기';
}

function focusFinding(ruleId) {
  const card = document.getElementById(`rule-${ruleId}`);
  if (!card) return;
  const details = card.querySelector('details');
  if (details && !details.open) details.open = true;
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

  // 넓은 화면에서는 결과 칸이 지금 보이는 화면 아래 끝에 딱 맞게 끝나도록 높이를 맞춘다.
  // 그래서 페이지를 내리지 않아도 결과 칸 안에서 카드를 모두 볼 수 있다.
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

  $('summary').addEventListener('click', (e) => {
    const chip = e.target.closest('button.count');
    if (!chip) return;
    const first = document.querySelector(`#findings .finding.${chip.dataset.level}`);
    if (first) focusFinding(first.id.replace(/^rule-/, ''));
  });
  $('highlight').addEventListener('click', (e) => {
    const mark = e.target.closest('mark');
    if (mark) focusFinding(mark.dataset.rule);
  });
  $('findings').addEventListener('click', (e) => {
    const word = e.target.closest('.word');
    if (word) {
      e.preventDefault(); // 표현 칩을 눌렀을 때 카드가 접히거나 펼쳐지지 않게
      focusMarks(word.dataset.rule);
    }
  });
  $('findings').addEventListener('toggle', (e) => {
    const d = e.target;
    if (d.open) openRules.add(d.dataset.rule); else openRules.delete(d.dataset.rule);
    syncExpandButton();
  }, true);
  $('expand').addEventListener('click', () => {
    const all = [...document.querySelectorAll('#findings details')];
    const open = !all.every((d) => d.open);
    all.forEach((d) => { d.open = open; });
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
