/** 을/를 by the last sound of the word. A word that does not end in Hangul keeps "을(를)". */
export function eul(word: string): string {
  const c = word.trim().charCodeAt(word.trim().length - 1) - 0xac00;
  return word + (c >= 0 && c < 11172 ? (c % 28 ? "을" : "를") : "을(를)");
}
