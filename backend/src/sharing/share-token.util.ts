/** Builds a short random token for a public share URL. */
export function generateShareToken(): string {
  let token = '';
  while (token.length < 12) {
    token += Math.random().toString(36).slice(2);
  }
  return token.slice(0, 12);
}
