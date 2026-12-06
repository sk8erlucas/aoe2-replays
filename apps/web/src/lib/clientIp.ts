// Who a request comes from, for the limits per address. No `@/` imports, so the
// tests can load it directly.
import { BlockList, isIP } from "node:net";

// https://www.cloudflare.com/ips/ (checked on 06/12/2026; they rarely change). With
// an old list, visitors through a new range share that range's limits again.
const CLOUDFLARE = [
  "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22", "141.101.64.0/18", "108.162.192.0/18",
  "190.93.240.0/20", "188.114.96.0/20", "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
  "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
  "2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32", "2405:8100::/32", "2a06:98c0::/29", "2c0f:f248::/32",
];
const cloudflare = new BlockList();
for (const range of CLOUDFLARE) {
  const [net, bits] = range.split("/");
  cloudflare.addSubnet(net, Number(bits), net.includes(":") ? "ipv6" : "ipv4");
}

const isCloudflare = (ip: string) => isIP(ip) !== 0 && cloudflare.check(ip, isIP(ip) === 6 ? "ipv6" : "ipv4");

/**
 * The client can write any header it wants, so only what the reverse proxy
 * (Traefik) adds is trusted: X-Real-IP, or the last X-Forwarded-For entry. When
 * that is Cloudflare, the visitor is in CF-Connecting-IP, which Cloudflare
 * always overwrites; from anyone else that header is ignored.
 */
export function clientIp(headers: Headers): string | null {
  const proxy = headers.get("x-real-ip")?.trim() || headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || null;
  if (!proxy || !isCloudflare(proxy)) return proxy;
  const visitor = headers.get("cf-connecting-ip")?.trim() ?? "";
  return isIP(visitor) ? visitor : proxy;
}
