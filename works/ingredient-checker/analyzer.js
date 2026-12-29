// 전성분 글을 성분 하나하나로 나누고, ingredients.json의 성분과 맞춰 본다.

const LABEL_PREFIX = /^\s*[\[【(]?\s*(?:전\s*성분|성분|ingredients?|full\s+ingredients?)\s*[\]】)]?\s*[:：]?\s*/i;

// 실제 라벨에서 섞여 쓰이는 표기를 하나로 맞춘다. (메틸/메칠, 에틸/에칠, 애시드/애씨드 …)
const SPELLING = [
  [/메틸/g, '메칠'],
  [/에틸/g, '에칠'],
  [/애시드/g, '애씨드'],
  [/에시드/g, '애씨드'],
  [/에씨드/g, '애씨드'],
  [/(?<!아)이소/g, '아이소'],
  [/히드록시/g, '하이드록시'],
  [/알콜/g, '알코올'],
  [/글리콜/g, '글라이콜'],
  [/디/g, '다이'],
  [/트라이/g, '트리'],
  [/롤$/, '올'],
];

/** 비교용 이름: 공백·하이픈·가운뎃점·괄호를 지우고 표기를 통일한다. */
export function normalize(name) {
  let s = String(name).toLowerCase().normalize('NFC');
  s = s.replace(/[\s\-‐‑–—·ㆍ・.'’"“”*※†‡#]/g, '');
  for (const [from, to] of SPELLING) s = s.replace(from, to);
  return s;
}

/** 괄호 깊이를 지키면서, 숫자 사이(1,2-헥산다이올)가 아닌 쉼표·줄바꿈에서 자른다. */
function splitTopLevel(text) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if ('([{（［【'.includes(ch)) depth += 1;
    if (')]}）］】'.includes(ch)) depth = Math.max(0, depth - 1);
    const isComma = ch === ',' || ch === '，' || ch === '、';
    const betweenDigits = isComma && /\d/.test(text[i - 1] || '') && /\d/.test(text[i + 1] || '');
    const isBreak = ch === '\n' || ch === '\r' || ch === ';' || ch === '；' || ch === '/' ;
    if (depth === 0 && ((isComma && !betweenDigits) || isBreak)) {
      parts.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  parts.push(cur);
  return parts;
}

const AMOUNT = /(\d+(?:[.,]\d+)?\s*(?:%|ppm|ppb|iu\/g|IU\/g|mg|㎎))/;

/**
 * 전성분 글 → [{ index, raw, name, amount, subs: [이름…] }]
 * index는 라벨에 적힌 순서(1부터).
 */
export function parseIngredients(text) {
  const body = String(text).replace(LABEL_PREFIX, '');
  const items = [];
  for (const piece of splitTopLevel(body)) {
    let raw = piece.trim().replace(/^[-•·\d]+[.)]\s+/, '').replace(/[.。]+$/, '').trim();
    if (!raw) continue;

    // 괄호 안: 함량(2%)이거나, 혼합 원료의 구성 성분(향료(리모넨, 리날룰))이다.
    const subs = [];
    let amount = '';
    let name = raw.replace(/[(（［\[]([^()（）［］\[\]]*)[)）］\]]/g, (whole, inner) => {
      const a = inner.match(AMOUNT);
      if (a && inner.replace(AMOUNT, '').replace(/[\s~～\-]/g, '').length <= 2) {
        amount = inner.trim();
      } else {
        for (const s of inner.split(/[,，、]/)) if (s.trim()) subs.push(s.trim());
      }
      return '';
    }).trim();

    // 괄호 없이 뒤에 붙은 함량: "나이아신아마이드 5%"
    const tail = name.match(new RegExp(`\\s+${AMOUNT.source}\\s*$`));
    if (tail) {
      amount = amount || tail[1];
      name = name.slice(0, tail.index).trim();
    }
    if (!name && subs.length) name = subs.shift();
    if (!name) continue;
    items.push({ index: items.length + 1, raw, name, amount, subs });
  }
  return items;
}

/** ingredients.json → 이름(정규화) → 성분 정보 목록 */
export function buildIndex(entries) {
  const map = new Map();
  for (const entry of entries) {
    for (const n of [...entry.names, ...(entry.inci || [])]) {
      const key = normalize(n);
      if (!key) continue;
      if (!map.has(key)) map.set(key, []);
      if (!map.get(key).includes(entry)) map.get(key).push(entry);
    }
  }
  return map;
}

/**
 * 나눈 성분을 기준표와 맞춘다.
 * 결과: [{ item, entry, via }] — via는 실제로 맞은 이름(괄호 속 구성 성분이면 그 이름).
 */
export function analyze(items, index) {
  const hits = [];
  for (const item of items) {
    const tried = [{ name: item.name, sub: false }, ...item.subs.map((s) => ({ name: s, sub: true }))];
    for (const t of tried) {
      for (const entry of index.get(normalize(t.name)) || []) {
        hits.push({ item, entry, via: t.name, sub: t.sub });
      }
    }
  }
  return hits;
}
