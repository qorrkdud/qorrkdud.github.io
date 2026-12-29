// 리뷰 키워드 분석기: 문장 나누기, 키워드 찾기, 리뷰 읽기(붙여 넣기·CSV)

/** 키워드 앞에 붙으면 뜻이 뒤집히는 말 (예: 안 당겨요, 전혀 끈적이지) */
const PRE_NEG = /(^|\s)(안|전혀|하나도|덜)\s?$/;
/** 키워드 뒤 같은 마디 안에 붙으면 뜻이 뒤집히는 말 (예: 건조하지 않아요, 끈적임 없이) */
const POST_NEG = /^.{0,6}?(않|없|안 ?(느껴|느낌|남|나|생|들|보|올라|당|땡|돼|되|밀|뜨|끈|할|살|사|쓸|써)|덜|적어|적고|적은|적음|적었|하나도|전혀|싶었|줄 알았|걱정했|걱정 했|못 ?(느|봤|보))/;
/** 마디가 끝나는 곳. 이 뒤의 '않·없'은 다른 말에 붙은 것이라 보지 않는다 (예: 순해서 자극 없어요) */
const CLAUSE_END = /(서|고|며|면|는데|지만|니까)[\s,]/;
/** 키워드 자체가 이미 부정을 품은 경우 (예: 안 당겨요, 끈적임 없이) */
const SELF_NEG = /않|없|안 |^안/;

export function compileKeywords(list) {
  return list.map((k) => ({
    ...k,
    rx: new RegExp(k.re, 'g'),
    skipRx: k.skip ? new RegExp(k.skip, 'g') : null,
  }));
}

/** 리뷰 하나를 문장으로 나눈다. 마침표가 없는 긴 글은 '~요 ~다' 같은 끝말에서 자른다 */
export function splitSentences(text) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!flat) return [];
  const parts = flat.split(/(?<=[.!?。~♡♥])\s*|(?<=[ㅠㅜㅋㅎ]{2,})\s+|(?<=\))\s+/);
  const out = [];
  for (let p of parts) {
    p = p.trim();
    if (!p) continue;
    if (p.length > 60) {
      out.push(...p.split(/(?<=(?:요|다|음|함|듯|네|임|죠|용))[\s,]+/).map((s) => s.trim()).filter(Boolean));
    } else out.push(p);
  }
  return out.filter((s) => /[가-힣A-Za-z]/.test(s));
}

/** 이 자리의 키워드가 부정되었는지 */
export function isNegated(sentence, start, end) {
  const matched = sentence.slice(start, end);
  if (SELF_NEG.test(matched)) return false;
  if (PRE_NEG.test(sentence.slice(Math.max(0, start - 6), start))) return true;
  let tail = sentence.slice(end, end + 10);
  const cut = tail.search(CLAUSE_END);
  if (cut >= 0) tail = tail.slice(0, cut + 1);
  return POST_NEG.test(tail);
}

/** 문장 하나에서 찾은 키워드 [{key, matched}] */
export function matchSentence(sentence, compiled) {
  const found = [];
  for (const k of compiled) {
    const skips = [];
    if (k.skipRx) {
      k.skipRx.lastIndex = 0;
      for (const m of sentence.matchAll(k.skipRx)) skips.push([m.index, m.index + m[0].length]);
    }
    k.rx.lastIndex = 0;
    for (const m of sentence.matchAll(k.rx)) {
      const s = m.index; const e = s + m[0].length;
      if (skips.some(([a, b]) => s >= a && s < b)) continue;
      if (isNegated(sentence, s, e)) continue;
      found.push({ key: k.key, matched: m[0] });
      break;
    }
  }
  return found;
}

/** 별점 글자를 1~5 숫자로 (5점, ★★★★☆, 4.0, 100점 만점 80 → 4) */
export function parseRating(v) {
  const s = String(v ?? '').trim();
  if (!s) return null;
  const stars = (s.match(/★/g) || []).length;
  if (stars) return Math.min(5, stars);
  const n = parseFloat(s.replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(n)) return null;
  if (n > 5 && n <= 100) return Math.max(1, Math.round(n / 20));
  if (n < 1 || n > 5) return null;
  return Math.round(n);
}

/** 붙여 넣은 글: 빈 줄이 있으면 빈 줄로, 없으면 한 줄에 리뷰 하나 */
export function parsePaste(text) {
  const t = String(text ?? '').replace(/\r/g, '').trim();
  if (!t) return [];
  const blocks = /\n\s*\n/.test(t) ? t.split(/\n\s*\n/) : t.split('\n');
  return blocks.map((b) => b.trim()).filter((b) => b.length >= 2).map((b) => ({ text: b, rating: null }));
}

/** 따옴표를 지키는 CSV 읽기 (쉼표나 탭) */
export function readCSVRows(text) {
  const src = String(text ?? '').replace(/^\uFEFF/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] || '';
  const delim = (firstLine.match(/\t/g) || []).length > (firstLine.match(/,/g) || []).length ? '\t' : ',';
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (q) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i += 1;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

const TEXT_COL = /리뷰|내용|후기|본문|review|content|text|comment|body/i;
const RATING_COL = /별점|평점|점수|평가|만족도|rating|score|star/i;

/** CSV에서 리뷰 글과 별점 칸을 찾아 읽는다. 찾은 칸 이름도 돌려준다 */
export function parseCSV(text) {
  const rows = readCSVRows(text);
  if (!rows.length) return { reviews: [], textCol: null, ratingCol: null };
  const head = rows[0].map((h) => h.trim());
  let ti = head.findIndex((h) => TEXT_COL.test(h));
  const ri = head.findIndex((h) => RATING_COL.test(h));
  let body = rows.slice(1);
  if (ti < 0 && ri < 0) {
    // 머리글이 없으면 첫 줄도 리뷰로 보고, 글이 가장 긴 칸을 리뷰 글로 쓴다
    body = rows;
    const width = Math.max(...rows.map((r) => r.length));
    let best = 0; let bestLen = -1;
    for (let c = 0; c < width; c += 1) {
      const len = rows.reduce((s, r) => s + (r[c] || '').length, 0);
      if (len > bestLen) { best = c; bestLen = len; }
    }
    ti = best;
  } else if (ti < 0) {
    const width = head.length;
    let best = 0; let bestLen = -1;
    for (let c = 0; c < width; c += 1) {
      if (c === ri) continue;
      const len = body.reduce((s, r) => s + (r[c] || '').length, 0);
      if (len > bestLen) { best = c; bestLen = len; }
    }
    ti = best;
  }
  const reviews = body
    .map((r) => ({ text: (r[ti] || '').trim(), rating: ri >= 0 ? parseRating(r[ri]) : null }))
    .filter((r) => r.text.length >= 2);
  return { reviews, textCol: ti >= 0 && (ri >= 0 || TEXT_COL.test(head[ti] || '')) ? head[ti] : null, ratingCol: ri >= 0 ? head[ri] : null };
}

/** 별점으로 거르기: all | high(4~5점) | low(1~3점) */
export function filterReviews(reviews, filter) {
  if (filter === 'high') return reviews.filter((r) => r.rating >= 4);
  if (filter === 'low') return reviews.filter((r) => r.rating !== null && r.rating <= 3);
  return reviews;
}

/**
 * 리뷰 묶음을 분석한다.
 * rows: 키워드마다 {key, label, side, count(언급한 리뷰 수), pct, hits:[{i, rating, sentence, matched}]}
 * none: 아무 키워드도 못 찾은 리뷰 번호
 */
export function analyze(reviews, compiled) {
  const rows = compiled.map((k) => ({ key: k.key, label: k.label, side: k.side, count: 0, pct: 0, hits: [] }));
  const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));
  const none = [];
  reviews.forEach((rv, i) => {
    const seen = new Set();
    for (const sentence of splitSentences(rv.text)) {
      for (const f of matchSentence(sentence, compiled)) {
        const row = byKey[f.key];
        if (!seen.has(f.key)) { row.count += 1; seen.add(f.key); }
        row.hits.push({ i, rating: rv.rating, sentence, matched: f.matched });
      }
    }
    if (!seen.size) none.push(i);
  });
  const total = reviews.length;
  for (const r of rows) r.pct = total ? r.count / total : 0;
  const rated = reviews.filter((r) => r.rating !== null);
  const avg = rated.length ? rated.reduce((s, r) => s + r.rating, 0) / rated.length : null;
  const sort = (a, b) => b.count - a.count;
  return {
    total,
    rated: rated.length,
    avg,
    good: rows.filter((r) => r.side === 'good').sort(sort),
    bad: rows.filter((r) => r.side === 'bad').sort(sort),
    none,
  };
}

export const pct = (v) => `${Math.round(v * 100)}%`;
