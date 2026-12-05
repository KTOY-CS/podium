const SOUND_FILLER_RE =
  /\b(um+|uh+|uhm+|er+|erm+|ah+|hmm+|you know|sort of|kind of|i mean|so yeah|okay so|actually|basically|literally)\b/gi;

export function stripVocalTags(text: string): string {
  return text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export function normalizeWords(text: string): string[] {
  const cleaned = stripVocalTags(text)
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^a-z0-9'%]+/g, " ")
    .trim();
  if (!cleaned) return [];
  return cleaned
    .split(/\s+/)
    .map((w) => w.replace(/^'+|'+$/g, ""))
    .filter(Boolean);
}

export function countSoundFillers(transcript: string): string[] {
  const out: string[] = [];
  const matches = transcript.matchAll(SOUND_FILLER_RE);
  for (const m of matches) {
    if (m[1]) {
      out.push(m[1].toLowerCase());
    }
  }
  return out;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function countWordUses(transcript: string, wordOfDay: string): number {
  const target = wordOfDay.trim();
  if (!target || !transcript.trim()) return 0;

  const targetWords = normalizeWords(target);
  if (targetWords.length === 0) return 0;

  const haystack = normalizeWords(transcript).join(" ");
  const needle = targetWords.join(" ");
  const re = new RegExp(`(?:^|\\s)${escapeRegExp(needle)}(?:$|\\s)`, "g");
  let count = 0;
  while (re.exec(haystack) !== null) {
    count += 1;
  }
  return count;
}

/**
 * Computes token coverage of `quote` inside `source` in [0, 1].
 * Exact normalized phrase match yields 1.0; otherwise multiset token recall.
 */
export function coverage(quote: string, source: string): number {
  const quoteTokens = normalizeWords(quote);
  if (quoteTokens.length === 0) return 0;
  const sourceTokens = normalizeWords(source);
  if (sourceTokens.length === 0) return 0;

  const joinedQuote = quoteTokens.join(" ");
  const joinedSource = sourceTokens.join(" ");
  if (joinedSource.includes(joinedQuote)) {
    return 1;
  }

  const counts = new Map<string, number>();
  for (const tok of sourceTokens) {
    counts.set(tok, (counts.get(tok) ?? 0) + 1);
  }

  let matched = 0;
  for (const tok of quoteTokens) {
    const remaining = counts.get(tok) ?? 0;
    if (remaining > 0) {
      matched += 1;
      counts.set(tok, remaining - 1);
    }
  }

  return matched / quoteTokens.length;
}

export interface WindowMatchResult {
  coverage: number;
  timestampSec: number | null;
  windowIndex: number;
}

export function findBestWindowMatch(
  quote: string,
  windows: ReadonlyArray<{ startSec: number; endSec: number; transcript: string }>
): WindowMatchResult {
  if (!quote.trim() || windows.length === 0) {
    return { coverage: 0, timestampSec: null, windowIndex: -1 };
  }

  let best: WindowMatchResult = {
    coverage: 0,
    timestampSec: null,
    windowIndex: -1,
  };

  for (let i = 0; i < windows.length; i += 1) {
    const w = windows[i];
    const score = coverage(quote, w.transcript);
    if (score > best.coverage) {
      best = {
        coverage: score,
        timestampSec: Math.round(w.startSec * 10) / 10,
        windowIndex: i,
      };
      if (score === 1) return best;
    }

    // Check straddling adjacent windows
    if (i + 1 < windows.length) {
      const combined = `${w.transcript} ${windows[i + 1].transcript}`;
      const pairScore = coverage(quote, combined);
      if (pairScore > best.coverage) {
        best = {
          coverage: pairScore,
          timestampSec: Math.round(w.endSec * 10) / 10,
          windowIndex: i,
        };
      }
    }
  }

  return best;
}

/**
 * Lesson 8: Trim stage bubbles to at most 5 words for split-second peripheral reading.
 */
export function trimStageBubble(text: string, maxWords = 5): string {
  const cleaned = stripVocalTags(text).replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  const words = cleaned.split(" ");
  if (words.length <= maxWords) return cleaned;
  return words
    .slice(0, maxWords)
    .join(" ")
    .replace(/[,;:\-]+$/, "");
}
