// 화장품 광고 문구 검사 로직
// 화면(app.js)과 테스트 페이지(tests/index.html)가 함께 씁니다.

const LEVEL_RANK = { block: 2, check: 1 };
// 예외 표현을 찾을 때 걸린 표현 앞뒤로 살펴볼 글자 수
const EXCEPT_WINDOW = 12;

/** rules.json의 규칙 문자열을 정규식으로 바꿉니다. 잘못된 패턴이 있으면 규칙 id와 함께 알려 줍니다. */
export function compileRules(rules) {
  return rules.map((rule) => {
    const make = (source, flags) => {
      try {
        return new RegExp(source, flags);
      } catch (err) {
        throw new Error(`규칙 "${rule.id}"의 패턴 /${source}/ 이 잘못됐어요: ${err.message}`);
      }
    };
    return {
      ...rule,
      _patterns: rule.patterns.map((p) => make(p, 'gi')),
      _except: (rule.except || []).map((p) => make(p, 'i')),
    };
  });
}

function isExcepted(rule, text, start, end) {
  if (rule._except.length === 0) return false;
  const around = text.slice(Math.max(0, start - EXCEPT_WINDOW), Math.min(text.length, end + EXCEPT_WINDOW));
  return rule._except.some((re) => re.test(around));
}

/**
 * 문구에서 걸리는 표현을 모두 찾습니다.
 * 같은 자리에 규칙이 여러 개 걸리면 금지 > 조건부, 그다음 더 긴 표현 하나만 남깁니다.
 * @returns {{rule: object, start: number, end: number, text: string}[]} 앞에서부터 순서대로
 */
export function findMatches(text, compiledRules) {
  const found = [];
  for (const rule of compiledRules) {
    for (const re of rule._patterns) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text)) !== null) {
        if (m[0].length === 0) {
          re.lastIndex += 1;
          continue;
        }
        const start = m.index;
        const end = start + m[0].length;
        if (!isExcepted(rule, text, start, end)) {
          found.push({ rule, start, end, text: m[0] });
        }
      }
    }
  }

  found.sort(
    (a, b) =>
      LEVEL_RANK[b.rule.level] - LEVEL_RANK[a.rule.level] ||
      b.end - b.start - (a.end - a.start) ||
      a.start - b.start,
  );
  const kept = [];
  for (const f of found) {
    if (!kept.some((k) => f.start < k.end && k.start < f.end)) kept.push(f);
  }
  kept.sort((a, b) => a.start - b.start);
  return kept.map((m, i) => extendToWordEnd(text, m, i + 1 < kept.length ? kept[i + 1].start : text.length));
}

const WORD_CHAR = /[\p{L}\p{N}]/u;

/**
 * 패턴은 '부작용 없'처럼 어간까지만 잡는 경우가 있어서,
 * 보여 줄 때는 띄어쓰기·문장부호 전까지(어절 끝까지) 늘립니다. 예: '부작용 없' → '부작용 없는'
 * 다음 걸린 표현과 겹치지 않도록 limit 앞에서 멈춥니다.
 */
function extendToWordEnd(text, match, limit) {
  let end = match.end;
  while (end < limit && WORD_CHAR.test(text[end])) end += 1;
  if (end === match.end) return match;
  return { ...match, end, text: text.slice(match.start, end) };
}

/** 걸린 표현을 규칙별로 묶습니다. 금지 규칙이 먼저, 그 안에서는 문구에 먼저 나온 순서입니다. */
export function groupByRule(matches) {
  const groups = new Map();
  for (const m of matches) {
    if (!groups.has(m.rule.id)) groups.set(m.rule.id, { rule: m.rule, matches: [], words: new Map() });
    const g = groups.get(m.rule.id);
    g.matches.push(m);
    const word = m.text.replace(/\s+/g, ' ').trim();
    g.words.set(word, (g.words.get(word) || 0) + 1);
  }
  return [...groups.values()].sort(
    (a, b) =>
      LEVEL_RANK[b.rule.level] - LEVEL_RANK[a.rule.level] || a.matches[0].start - b.matches[0].start,
  );
}
