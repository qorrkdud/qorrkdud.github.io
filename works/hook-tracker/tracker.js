// 훅 성과 기록장 계산 로직. 화면과 따로 두어 tests/에서 그대로 시험한다.

export const FORMATS = { reel: '릴스', carousel: '카드뉴스' };

/** 숫자 칸: 화면 이름, CSV 머리글, 어떤 형식에서 쓰는지 */
export const FIELDS = [
  { key: 'reach', label: '도달', formats: ['reel', 'carousel'], hint: '본 계정 수' },
  { key: 'views', label: '조회수', formats: ['reel', 'carousel'], hint: '' },
  { key: 'hook3', label: '3초 재생률(%)', formats: ['reel'], hint: '릴스만' },
  { key: 'saves', label: '저장', formats: ['reel', 'carousel'], hint: '' },
  { key: 'shares', label: '공유', formats: ['reel', 'carousel'], hint: '' },
  { key: 'likes', label: '좋아요', formats: ['reel', 'carousel'], hint: '' },
  { key: 'comments', label: '댓글', formats: ['reel', 'carousel'], hint: '' },
];

/** 판단에 쓰는 비율 */
export const METRICS = [
  { key: 'hook3', label: '3초 재생률', base: 'views', formats: ['reel'], what: '첫 문구와 첫 장면이 통했는지' },
  { key: 'saves', label: '저장률', base: 'reach', formats: ['reel', 'carousel'], what: '다시 볼 만한 내용이었는지' },
  { key: 'shares', label: '공유율', base: 'reach', formats: ['reel', 'carousel'], what: '남에게 보여 줄 만했는지' },
];

/** 이만큼 모이기 전에는 유형 순위를 참고로만 본다 */
export const MIN_POSTS = 3;

export function compileTypes(types) {
  return types.map((t) => ({ ...t, regexes: (t.patterns || []).map((p) => new RegExp(p, 'i')) }));
}

/** 훅 문구로 유형을 추천한다. 위에서부터 처음 맞은 유형, 없으면 마지막(기타). */
export function classify(text, compiled) {
  const s = String(text || '').trim();
  for (const t of compiled) {
    const hit = t.regexes.find((r) => r.test(s));
    if (hit) return { key: t.key, matched: s.match(hit)[0] };
  }
  return { key: compiled[compiled.length - 1].key, matched: '' };
}

const num = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

/** 게시물 하나의 비율(0~1). 계산할 수 없으면 null */
export function rate(post, metricKey) {
  const m = METRICS.find((x) => x.key === metricKey);
  if (!m.formats.includes(post.format)) return null;
  if (metricKey === 'hook3') {
    const h = num(post.hook3);
    return h === null ? null : h / 100;
  }
  const n = num(post[m.base]); const x = num(post[metricKey]);
  if (!n || x === null) return null;
  return x / n;
}

/** 비율과 그 비율의 바탕 수(분모) */
function counted(post, metricKey) {
  const m = METRICS.find((x) => x.key === metricKey);
  const r = rate(post, metricKey);
  // 3초 재생률의 바탕 수는 조회수, 조회수를 안 적었으면 도달로 대신한다
  const n = num(post[m.base]) || (m.base === 'views' ? num(post.reach) : null);
  if (r === null || !n) return null;
  return { r, n, x: r * n };
}

/**
 * 유형별로 묶어 비율을 낸다. 비율은 게시물마다 평균 내지 않고 합쳐서 낸다(도달이 큰 게시물에 더 무게).
 * format: 'all' | 'reel' | 'carousel'
 */
export function summarize(posts, types, format = 'all') {
  const list = posts.filter((p) => format === 'all' || p.format === format);
  const rows = types.map((t) => {
    const mine = list.filter((p) => p.type === t.key);
    const row = { key: t.key, label: t.label, count: mine.length, reach: 0 };
    for (const m of METRICS) {
      let x = 0; let n = 0; let used = 0;
      for (const p of mine) {
        const c = counted(p, m.key);
        if (c) { x += c.x; n += c.n; used += 1; }
      }
      row[m.key] = n ? x / n : null;
      row[`${m.key}Posts`] = used;
    }
    row.reach = mine.reduce((s, p) => s + (num(p.reach) || 0), 0);
    return row;
  }).filter((r) => r.count > 0);

  // 비율마다 가장 높은 유형. 게시물이 MIN_POSTS개 넘는 유형 중에서만 고른다.
  const best = {};
  for (const m of METRICS) {
    const ok = rows.filter((r) => r[m.key] !== null && r[`${m.key}Posts`] >= MIN_POSTS);
    if (ok.length >= 2) best[m.key] = ok.reduce((a, b) => (b[m.key] > a[m.key] ? b : a)).key;
  }
  rows.sort((a, b) => (b.saves ?? -1) - (a.saves ?? -1) || b.count - a.count);
  return { rows, best, total: list.length };
}

/** 두 비율의 차이가 우연이 아닐 가능성이 큰지 (두 비율 z 검정, 기준 1.96). 숫자가 적으면 판단하지 않는다. */
export function testDiff(a, b) {
  const p = (a.x + b.x) / (a.n + b.n);
  if (Math.min(a.n * p, b.n * p, a.n * (1 - p), b.n * (1 - p)) < 5) return 'few';
  const z = Math.abs(a.r - b.r) / Math.sqrt(p * (1 - p) * (1 / a.n + 1 / b.n));
  return z >= 1.96 ? 'diff' : 'chance';
}

/**
 * A안과 B안 비교. different: 훅 말고 달랐던 조건 목록.
 * 결론 kind: better | unclear | split | unknown
 */
export function compare(a, b, different = []) {
  if (a.format !== b.format) {
    return { metrics: [], kind: 'unknown', verdict: '아직 모른다', reason: '릴스와 카드뉴스는 보는 숫자가 달라 비교하지 않아요.' };
  }
  const metrics = []; const wins = [];
  for (const m of METRICS) {
    if (!m.formats.includes(a.format)) continue;
    const ca = counted(a, m.key); const cb = counted(b, m.key);
    if (!ca || !cb) { metrics.push({ key: m.key, label: m.label, a: ca?.r ?? null, b: cb?.r ?? null, result: 'missing' }); continue; }
    const result = testDiff(ca, cb);
    metrics.push({ key: m.key, label: m.label, a: ca.r, b: cb.r, result });
    if (result === 'diff') wins.push({ label: m.label, side: ca.r > cb.r ? 'A안' : 'B안' });
  }
  const judged = metrics.filter((m) => m.result === 'diff' || m.result === 'chance');
  if (different.length) {
    return { metrics, kind: 'unknown', verdict: '아직 모른다', reason: `훅 말고도 ${different.join(', ')}이(가) 달라서, 차이가 훅 때문인지 알 수 없어요.` };
  }
  if (!judged.length) {
    return { metrics, kind: 'unknown', verdict: '아직 모른다', reason: '비교할 숫자가 없거나 너무 적어요.' };
  }
  if (!wins.length) {
    return { metrics, kind: 'unclear', verdict: '차이를 말하기 어렵다', reason: '숫자 차이가 우연일 수 있는 정도예요.' };
  }
  if (new Set(wins.map((w) => w.side)).size > 1) {
    return { metrics, kind: 'split', verdict: '갈렸다', reason: wins.map((w) => `${w.label}은 ${w.side}`).join(', ') + '이 높아요.' };
  }
  return { metrics, kind: 'better', verdict: `${wins[0].side}이 나았다`, reason: `${wins.map((w) => w.label).join(', ')}에서 우연으로 보기 어려운 차이가 났어요.` };
}

/** 다음에 바꿀 것 하나 (가장 앞 단계에서 막힌 곳) */
export function nextStep(post, peers) {
  const avg = (k) => {
    const rs = peers.map((p) => rate(p, k)).filter((v) => v !== null);
    return rs.length ? rs.reduce((s, v) => s + v, 0) / rs.length : null;
  };
  const checks = [
    ['hook3', '첫 문구나 첫 장면을 바꿔 보세요.'],
    ['saves', '다시 볼 이유(순서, 기준표, 정리 카드)를 더해 보세요.'],
    ['shares', '친구에게 보낼 만한 한 줄(“이거 너 얘기”)을 넣어 보세요.'],
  ];
  for (const [k, tip] of checks) {
    const mine = rate(post, k); const base = avg(k);
    if (mine !== null && base !== null && mine < base * 0.85) {
      return `${METRICS.find((m) => m.key === k).label}이 평균보다 낮아요. ${tip}`;
    }
  }
  return '';
}

// ── 카드뉴스 봇 폴더 ─────────────────────────────────
const FOLDER_RE = /^(\d{4}-\d{2}-\d{2})_(.+?)(?:_([^_]+))?$/;

/**
 * 카드뉴스 봇 output 폴더의 파일 경로 목록에서 게시물을 만든다.
 * 폴더 이름 "2026-11-10_크림 발라도 당긴다면_히알루론산 세럼 레시피" → 날짜, 훅(표지 문구), 주제.
 * 이미지나 영상이 없는 폴더(초안)는 건너뛴다. 이미지가 있으면 카드뉴스, 영상이 있으면 릴스 기록을 만든다(둘 다 있으면 둘 다).
 */
export function parseBotFolders(paths) {
  const folders = new Map();
  for (const raw of paths) {
    const parts = String(raw).split(/[\\/]/);
    const i = parts.findIndex((p, k) => k < parts.length - 1 && FOLDER_RE.test(p));
    if (i < 0 || i !== parts.length - 2) continue; // 날짜 폴더 바로 안의 파일만
    const name = parts[i]; const file = parts[i + 1].toLowerCase();
    if (!folders.has(name)) folders.set(name, { img: 0, video: 0 });
    const f = folders.get(name);
    if (/\.(png|jpe?g|webp)$/.test(file)) f.img += 1;
    if (/\.(mp4|mov)$/.test(file)) f.video += 1;
  }
  const out = [];
  for (const [name, f] of folders) {
    if (!f.img && !f.video) continue;
    const [, date, hookRaw, topic] = name.match(FOLDER_RE);
    const hook = !/\s/.test(hookRaw) && hookRaw.includes('-') ? hookRaw.replace(/-/g, ' ') : hookRaw;
    const base = { date, hook: hook.trim(), topic: (topic || '').trim() };
    if (f.img) out.push({ ...base, format: 'carousel' });
    if (f.video) out.push({ ...base, format: 'reel' });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** 숫자가 하나도 없는 기록인지 */
export const needsNumbers = (p) => FIELDS.every((f) => p[f.key] === null || p[f.key] === undefined || p[f.key] === '');

/** 숫자를 적기 좋은 날 (올린 날 + days) */
export function readyDate(date, days = 2) {
  const d = new Date(`${date}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ── CSV ─────────────────────────────────────────────
const CSV_COLS = ['date', 'format', 'hook', 'type', 'topic', ...FIELDS.map((f) => f.key)];
const CSV_HEAD = ['날짜', '형식', '훅', '유형', '주제', ...FIELDS.map((f) => f.label)];

const esc = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCSV(posts, types) {
  const label = (k) => types.find((t) => t.key === k)?.label || k;
  const lines = [CSV_HEAD.join(',')];
  for (const p of posts) {
    lines.push(CSV_COLS.map((c) => {
      if (c === 'format') return esc(FORMATS[p.format] || p.format);
      if (c === 'type') return esc(label(p.type));
      return esc(p[c]);
    }).join(','));
  }
  return '\uFEFF' + lines.join('\n');
}

function parseCSVRows(text) {
  const rows = []; let row = []; let cell = ''; let q = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (q) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i += 1;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/** CSV를 게시물 목록으로. 유형 칸이 비었거나 모르는 이름이면 문구로 다시 추천한다. */
export function fromCSV(text, types, compiled) {
  const [head, ...body] = parseCSVRows(text);
  if (!head) return [];
  const idx = CSV_COLS.map((c, i) => head.findIndex((h) => h.trim() === CSV_HEAD[i] || h.trim() === c));
  const fmt = (v) => (Object.entries(FORMATS).find(([k, l]) => v === k || v === l)?.[0]) || 'reel';
  return body.map((r, n) => {
    const get = (c) => { const i = idx[CSV_COLS.indexOf(c)]; return i >= 0 ? (r[i] || '').trim() : ''; };
    const p = { id: `csv-${Date.now()}-${n}`, date: get('date'), format: fmt(get('format')), hook: get('hook'), topic: get('topic') };
    for (const f of FIELDS) p[f.key] = num(get(f.key).replace(/[,%\s]/g, ''));
    const typeText = get('type');
    const known = types.find((t) => t.label === typeText || t.key === typeText);
    if (known) { p.type = known.key; p.typeAuto = false; } else { p.type = classify(p.hook, compiled).key; p.typeAuto = true; }
    return p;
  }).filter((p) => p.hook);
}

export const pct = (v, digits = 1) => (v === null || v === undefined ? '–' : `${(v * 100).toFixed(digits)}%`);
