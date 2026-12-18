import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { Creds, SendResult } from "../utility/types";
import { TIMEOUT_MS } from "../utility/constance";




function isPrivateIp(ip: string): boolean {
  if (ip.includes(":")) {
    const v = ip.toLowerCase();
    if (v === "::1" || v === "::") return true;
    if (v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80")) return true;
    if (v.startsWith("::ffff:")) return isPrivateIp(v.slice(7));
    return false;
  }
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

/**
 * The provider URL is typed by the tenant, so the server must never be tricked into calling
 * internal addresses (SSRF). https only, no localhost / private IPs.
 * Also call this when the tenant SAVES its settings (routes/tenant.ts), not only when sending.
 */
export async function assertSafeUrl(raw: string) {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("Invalid provider URL");
  }
  if (u.protocol !== "https:") throw new Error("Provider URL must use https");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("Provider URL is not allowed");
  }
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (addrs.some((a) => isPrivateIp(a.address))) throw new Error("Provider URL is not allowed");
}

/**
 * Local or international number -> digits with country code, no "+":
 *   +971501234567 -> 971501234567      00971501234567 -> 971501234567
 *   01012345678 (cc 20) -> 201012345678      0501234567 (cc 966) -> 966501234567
 * `countryCode` is the company's default calling code (Tenant.defaultCountryCode).
 */
export function toInternationalDigits(phone: string, countryCode = "20"): string {
  const digits = phone.replace(/\D/g, "");
  if (phone.trim().startsWith("+")) return digits;
  if (digits.startsWith("00")) return digits.slice(2);
  if (digits.startsWith("0")) return countryCode + digits.slice(1);
  return digits.startsWith(countryCode) ? digits : countryCode + digits;
}

/** https://wa.me/<number>?text=<message> : opens a WhatsApp chat (no API needed). */
export function whatsappLink(phone: string, countryCode = "20", text?: string): string {
  const base = `https://wa.me/${toInternationalDigits(phone, countryCode)}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

async function post(
  creds: Creds,
  label: string,
  payload: unknown,
  pickRef: (data: unknown) => string | undefined
): Promise<SendResult> {
  if (!creds?.apiUrl || !creds?.apiKey) return { ok: false, error: `${label} is not configured` };
  try {
    await assertSafeUrl(creds.apiUrl);
    const res = await fetch(creds.apiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${creds.apiKey}` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: "error" // never follow redirects to another host
    });
    const data: unknown = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: `${label} provider responded ${res.status}` };
    return { ok: true, providerRef: pickRef(data) };
  } catch (e) {
    const err = e as Error;
    if (err.name === "TimeoutError" || err.name === "AbortError") return { ok: false, error: `${label} provider timed out` };
    return { ok: false, error: err.message };
  }
}

/**
 * Generic JSON SMS gateway: POST { to, message } with a Bearer key.
 * Each real provider (Twilio, Vonage, SMS Misr, Unifonic...) has its own payload: adapt here.
 */
export function sendSms(creds: Creds, to: string, body: string, countryCode = "20"): Promise<SendResult> {
  return post(creds, "SMS", { to: "+" + toInternationalDigits(to, countryCode), message: body }, (d) => (d as { id?: string })?.id);
}

/**
 * WhatsApp Business Cloud API (Meta). apiUrl = https://graph.facebook.com/v20.0/<PHONE_ID>/messages
 * NOTE: free-form text is only delivered inside the 24h customer-service window;
 * outside it Meta requires an approved template message.
 */
export function sendWhatsApp(creds: Creds, to: string, body: string, countryCode = "20"): Promise<SendResult> {
  return post(
    creds,
    "WhatsApp",
    { messaging_product: "whatsapp", to: toInternationalDigits(to, countryCode), type: "text", text: { body } },
    (d) => (d as { messages?: { id: string }[] })?.messages?.[0]?.id
  );
}
