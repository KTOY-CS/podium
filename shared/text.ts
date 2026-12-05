export const SOUND_FILLERS = [
  "um",
  "uh",
  "er",
  "erm",
  "ah",
  "hmm",
  "uhm",
  "mm",
] as const;

export const CRUTCH_FILLERS = [
  "you know",
  "actually",
  "basically",
  "literally",
  "sort of",
  "kind of",
  "i mean",
  "so yeah",
  "okay so",
] as const;

export type SoundFiller = (typeof SOUND_FILLERS)[number];
export type CrutchFiller = (typeof CRUTCH_FILLERS)[number];

const CJK_CHAR_TEST = /[\u4e00-\u9fff]/;

export function stripVocalTags(text: string): string {
  if (!text) return "";
  return text
    .replace(/<[^<>]{1,48}>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalize(text: string): string {
  if (!text) return "";
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019\u201C\u201D]/g, "'")
    .replace(/[^a-z0-9\u4e00-\u9fff\s']/g, " ")
    .replace(/(^|\s)'+|'+(\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(text: string): string[] {
  const norm = normalize(text);
  if (!norm) return [];
  const tokens: string[] = [];
  for (const part of norm.split(" ")) {
    if (!part) continue;
    if (CJK_CHAR_TEST.test(part)) {
      let latinBuf = "";
      for (const ch of part) {
        if (CJK_CHAR_TEST.test(ch)) {
          if (latinBuf) {
            tokens.push(latinBuf);
            latinBuf = "";
          }
          tokens.push(ch);
        } else {
          latinBuf += ch;
        }
      }
      if (latinBuf) tokens.push(latinBuf);
    } else {
      tokens.push(part);
    }
  }
  return tokens;
}

export function countWords(text: string): number {
  return tokenize(text).length;
}

function stripApostropheTail(word: string): string {
  return word.replace(/'s$/, "");
}

function buildInflections(base: string): Set<string> {
  const forms = new Set<string>([base]);
  if (base.length < 3 || CJK_CHAR_TEST.test(base)) return forms;

  forms.add(`${base}s`);
  forms.add(`${base}es`);
  forms.add(`${base}ed`);
  forms.add(`${base}d`);
  forms.add(`${base}ing`);
  forms.add(`${base}er`);
  forms.add(`${base}est`);
  forms.add(`${base}ly`);

  if (base.endsWith("e") && base.length >= 4) {
    const stem = base.slice(0, -1);
    forms.add(`${stem}ing`);
    forms.add(`${stem}ed`);
    forms.add(`${stem}er`);
    forms.add(`${stem}est`);
  }

  if (base.endsWith("y") && base.length >= 4 && !/[aeiou]y$/.test(base)) {
    const stem = base.slice(0, -1);
    forms.add(`${stem}ies`);
    forms.add(`${stem}ied`);
    forms.add(`${stem}ier`);
    forms.add(`${stem}iest`);
    forms.add(`${stem}ily`);
  }

  if (/[bcdfghjklmnpqrstvwxz]$/.test(base) && /[aeiou][bcdfghjklmnpqrstvwxz]$/.test(base)) {
    const last = base[base.length - 1];
    forms.add(`${base}${last}ed`);
    forms.add(`${base}${last}ing`);
    forms.add(`${base}${last}er`);
    forms.add(`${base}${last}est`);
  }

  return forms;
}

export function isFormOf(word: string, target: string): boolean {
  const w = stripApostropheTail(normalize(word));
  const t = stripApostropheTail(normalize(target));
  if (!w || !t) return false;
  if (w === t) return true;
  if (w.includes(" ") || t.includes(" ")) return false;
  if (buildInflections(t).has(w)) return true;
  if (buildInflections(w).has(t)) return true;
  return false;
}

export function countWordUses(text: string, target: string): number {
  const targetTokens = tokenize(target);
  if (targetTokens.length === 0) return 0;

  const textTokens = tokenize(text);
  if (textTokens.length < targetTokens.length) return 0;

  if (targetTokens.length === 1) {
    const single = targetTokens[0];
    let count = 0;
    for (const tok of textTokens) {
      if (isFormOf(tok, single)) count++;
    }
    return count;
  }

  let count = 0;
  let i = 0;
  const len = targetTokens.length;
  while (i <= textTokens.length - len) {
    let matched = true;
    for (let j = 0; j < len; j++) {
      const textTok = textTokens[i + j];
      const targetTok = targetTokens[j];
      const ok =
        j === len - 1 ? isFormOf(textTok, targetTok) : textTok === targetTok;
      if (!ok) {
        matched = false;
        break;
      }
    }
    if (matched) {
      count++;
      i += len;
    } else {
      i++;
    }
  }
  return count;
}

const FILLER_PATTERNS: Array<{ canonical: SoundFiller; regex: RegExp }> = [
  { canonical: "uhm", regex: /^u+h+m+$/ },
  { canonical: "erm", regex: /^e+r+m+$/ },
  { canonical: "um", regex: /^u+m+$/ },
  { canonical: "uh", regex: /^u+h+$/ },
  { canonical: "er", regex: /^e+r+$/ },
  { canonical: "ah", regex: /^a+h+$/ },
  { canonical: "hmm", regex: /^h+m{2,}$/ },
  { canonical: "mm", regex: /^m{2,}$/ },
];

export interface SoundFillerSummary {
  total: number;
  counts: Record<string, number>;
  matches: SoundFiller[];
}

export function countSoundFillers(text: string): SoundFillerSummary {
  const cleaned = stripVocalTags(text);
  const tokens = tokenize(cleaned);
  const counts: Record<string, number> = {};
  const matches: SoundFiller[] = [];

  for (const tok of tokens) {
    for (const { canonical, regex } of FILLER_PATTERNS) {
      if (regex.test(tok)) {
        matches.push(canonical);
        counts[canonical] = (counts[canonical] ?? 0) + 1;
        break;
      }
    }
  }

  return {
    total: matches.length,
    counts,
    matches,
  };
}

export function coverage(quote: string, text: string): number {
  const quoteTokens = tokenize(quote);
  if (quoteTokens.length === 0) return 0;

  const textTokens = tokenize(text);
  if (textTokens.length === 0) return 0;

  const available = new Map<string, number>();
  for (const tok of textTokens) {
    available.set(tok, (available.get(tok) ?? 0) + 1);
  }

  let matched = 0;
  for (const tok of quoteTokens) {
    const left = available.get(tok) ?? 0;
    if (left > 0) {
      matched++;
      available.set(tok, left - 1);
    }
  }

  return matched / quoteTokens.length;
}

export function hasChinese(text: string): boolean {
  return CJK_CHAR_TEST.test(text);
}

const ALL_FILLER_RE =
  /\b(um+|uh+|uhm+|er+|erm+|ah+|hmm+|mm+|you know|sort of|kind of|i mean|so yeah|okay so|actually|basically|literally)\b/gi;

/** Counts both vocalized hesitation sounds (um/uh/er/ah/hmm) and common crutch fillers (like, you know, basically, actually, literally, sort of, kind of, i mean, well, right). */
export function countAllFillers(text: string): {
  total: number;
  byWord: Record<string, number>;
  words: string[];
} {
  const byWord: Record<string, number> = {};
  const words: string[] = [];
  if (!text) return { total: 0, byWord, words };

  for (const m of text.matchAll(ALL_FILLER_RE)) {
    const w = m[1]?.toLowerCase().trim();
    if (!w) continue;
    words.push(w);
    byWord[w] = (byWord[w] ?? 0) + 1;
  }

  return { total: words.length, byWord, words };
}
