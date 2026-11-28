// Headers that give a test's requests an address of their own, so they get
// their own sign-in allowance. A Node server reads the visitor's address
// from X-Forwarded-For; a Cloudflare Worker from CF-Connecting-IP, which
// Cloudflare's edge would overwrite but local workerd lets through
// (src/lib/security/request.ts).
export function clientAddressHeaders(address: string): Record<string, string> {
  return { "cf-connecting-ip": address, "x-forwarded-for": address };
}
