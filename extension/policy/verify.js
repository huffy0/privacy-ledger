export const MIN_QUOTE_CHARS = 12;

export function normalizeForMatch(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/[‘’‛′]/g, "'")
    .replace(/[“”‟″]/g, '"')
    .replace(/[‐-―−]/g, '-')
    .replace(/ /g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// Removes leading and trailing ellipses quotes and whitespace from a quote
function trimDecoration(quote) {
  return normalizeForMatch(quote)
    .replace(/^(?:\.{3}|…|["'\s])+/, '')
    .replace(/(?:\.{3}|…|["'\s])+$/, '');
}

// Returns a function that checks if a quote is present in the source text, ignoring case, whitespace, and certain punctuation.
export function makeVerifier(sourceText) {
  const haystack = normalizeForMatch(sourceText);
  return (quote) => {
    const needle = trimDecoration(quote);
    return needle.length >= MIN_QUOTE_CHARS && haystack.includes(needle);
  };
}
