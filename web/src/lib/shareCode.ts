/**
 * The code in a players' link: 12 letters and digits, about a billion billion possible codes, with no l, o, 0 or 1 to mix up.
 * The database wants at least 32 characters, so it stores the code three times over.
 */
const LETTERS = "abcdefghijkmnpqrstuvwxyz23456789"; // 32 of them, so every one is equally likely
const LENGTH = 12, COPIES = 3;

export const newShareToken = () =>
  [...crypto.getRandomValues(new Uint8Array(LENGTH))].map((b) => LETTERS[b % LETTERS.length]).join("").repeat(COPIES);

/** What goes in the link for a stored token. The first links used the whole token, and still work. */
export const codeOf = (token: string) => (token.length === LENGTH * COPIES ? token.slice(0, LENGTH) : token);

/** One link to several teams is their codes joined with dashes. Anything past a handful isn't a link we gave out. */
export const codesIn = (code: string) => [...new Set(code.split("-"))].slice(0, 8);

/** The stored token for what's in a link, or null when it can't be one. */
export function tokenOf(code: string) {
  if (/^[0-9a-f]{48}$/.test(code)) return code;
  return code.length === LENGTH && [...code].every((c) => LETTERS.includes(c)) ? code.repeat(COPIES) : null;
}
