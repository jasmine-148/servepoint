// Vercel Function: receives the request form (src/components/RequestForm.astro) and emails it to the office
// through Resend (https://resend.com). See docs/16-deploy-vercel.md section 5.
//
// Environment variables (Vercel, Settings, Environment Variables):
//   RESEND_API_KEY   required. The Resend API key
//   FORM_TO_EMAIL    where requests are sent. Default: serve@servepointcanada.com. Several addresses: comma separated,
//                    each gets its own copy
//   FORM_FROM_EMAIL  the sender. Default: "ServePoint website <onboarding@resend.dev>", which Resend only delivers to the
//                    address that owns the Resend account. Verify the domain in Resend and use for example
//                    "ServePoint website <website@servepointcanada.com>" to send to any address.

const DEFAULT_TO = "serve@servepointcanada.com";
const DEFAULT_FROM = "ServePoint website <onboarding@resend.dev>";
const PHONE = "778-238-2797";
const REF_RE = /^SP-\d{6}-[A-Z0-9]{4}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_FIELD = 5000;

// Labels in the order they appear on the form. Fields of the services not chosen are disabled in the browser and not sent.
const LABELS: [string, string][] = [
  ["firm", "Firm or organization"],
  ["name", "Name"],
  ["email", "Email"],
  ["phone", "Phone"],
  ["court", "Court file number"],
  ["matter", "Matter or file reference"],
  ["service", "Service"],
  ["urgency", "Urgency"],
  ["recipient", "Person or company to be served"],
  ["address", "Service address"],
  ["deadline", "Deadline"],
  ["notes", "Details"],
  ["court_documents", "Documents to file or retrieve"],
  ["court_registry", "Registry"],
  ["court_deadline", "Deadline"],
  ["court_return", "Return documents by"],
  ["court_notes", "Details"],
  ["search_company", "Company name or incorporation number"],
  ["search_types", "Searches needed"],
  ["search_deadline", "Deadline"],
  ["search_notes", "Details"],
  ["help_need", "What they need"],
  ["help_party", "Person or company involved"],
  ["help_deadline", "Deadline"],
  ["help_address", "Service address"],
  ["help_notes", "Details"],
  ["topic", "Asked about"],
  ["city", "City"],
];

const SERVICE_NAMES: Record<string, string> = {
  "process-serving": "Process serving",
  "court-filing": "Court filing",
  "corporate-search": "Corporate search",
  "not-sure": "Not sure, please advise",
};

function clean(v: string): string {
  return v.replace(/\r\n?/g, "\n").trim().slice(0, MAX_FIELD);
}

function makeReference(now = new Date()): string {
  const yy = String(now.getUTCFullYear()).slice(2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(now.getUTCDate()).padStart(2, "0");
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return `SP-${yy}${mm}${dd}-${Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("")}`;
}

function page(status: number, heading: string, text: string, code = ""): Response {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${heading} | ServePoint Canada</title></head><body style="font-family:system-ui,sans-serif;max-width:40rem;margin:3rem auto;padding:0 1rem;line-height:1.5"><h1>${heading}</h1><p>${text}</p><p>Email <a href="mailto:${DEFAULT_TO}">${DEFAULT_TO}</a> or call <a href="tel:+17782382797">${PHONE}</a>.</p><p><a href="/request-service/">Back to the request form</a></p>${code ? `<p style="color:#555;font-size:0.85rem">Error code: ${code}</p>` : ""}</body></html>`;
  const headers: Record<string, string> = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" };
  if (code) headers["X-Error-Code"] = code;
  return new Response(html, { status, headers });
}

function redirectTo(request: Request, ref: string): Response {
  const url = new URL(`/request-service/received/?ref=${encodeURIComponent(ref)}`, request.url);
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Request received</title></head><body><p><a href="${url}">Continue</a></p></body></html>`;
  return new Response(html, { status: 303, headers: { Location: url.toString(), "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

// The form's script sends Accept: application/json and gets JSON back, then opens the received page itself.
// Without script the browser gets HTML: a 303 to the received page, or the error page.
function wantsJson(request: Request): boolean {
  return (request.headers.get("accept") ?? "").includes("application/json");
}

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}

export async function POST(request: Request): Promise<Response> {
  const res = await handle(request);
  if (!wantsJson(request)) return res;
  if (res.status === 303) {
    const ref = new URL(res.headers.get("location")!).searchParams.get("ref");
    return json(200, { ok: true, ref });
  }
  return json(res.status, { ok: false, code: res.headers.get("x-error-code") || `http-${res.status}` });
}

async function handle(request: Request): Promise<Response> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 100_000) return page(413, "Request too large", "The request could not be sent.");

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return page(400, "Request not sent", "The form could not be read.", "unreadable");
  }

  const one = (k: string) => clean(String(form.get(k) ?? ""));
  const all = (k: string) => form.getAll(k).map((v) => clean(String(v))).filter(Boolean);

  const submittedRef = one("reference");
  const ref = REF_RE.test(submittedRef) ? submittedRef : makeReference();

  // Honeypot: a person never fills it. Answer as if it worked, and send nothing.
  if (one("bot-field")) return redirectTo(request, ref);

  const firm = one("firm");
  const name = one("name");
  const email = one("email");
  if (!firm || !name || !EMAIL_RE.test(email)) {
    return page(400, "Request not sent", "Your firm, your name and a valid email address are needed. Go back and check those fields.", "invalid-fields");
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error("request-service: RESEND_API_KEY is not set");
    return page(503, "Request not sent", "The form is not working right now, and your request was not received.", "missing-key");
  }

  const lines = [`Reference: ${ref}`, ""];
  for (const [key, label] of LABELS) {
    const values = key === "search_types" ? all(key) : [one(key)].filter(Boolean);
    if (!values.length) continue;
    let value = values.join(", ");
    if (key === "service") value = SERVICE_NAMES[value] ?? value;
    lines.push(value.includes("\n") ? `${label}:\n${value}` : `${label}: ${value}`);
  }
  const service = SERVICE_NAMES[one("service")] ?? "Service request";
  const urgency = one("urgency");
  const subject = `${service}${urgency && urgency !== "Standard" ? ` (${urgency})` : ""}: ${firm}, ${ref}`.replace(/[\r\n]+/g, " ");

  const to = (process.env.FORM_TO_EMAIL || DEFAULT_TO).split(",").map((s) => s.trim()).filter(Boolean);
  const from = process.env.FORM_FROM_EMAIL || DEFAULT_FROM;

  // One email per recipient, so an address Resend refuses (for example before the domain is verified) does not stop
  // the others. The request counts as received when at least one email was accepted.
  const text = lines.join("\n");
  const results = await Promise.all(
    to.map(async (recipient) => {
      try {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from, to: [recipient], reply_to: email, subject, text }),
        });
        if (!res.ok) console.error(`request-service: Resend answered ${res.status} for ${recipient}: ${await res.text()}`);
        return res.ok ? 0 : res.status;
      } catch (err) {
        console.error(`request-service: could not reach Resend for ${recipient}`, err);
        return -1;
      }
    }),
  );
  // 0 is a sent copy, -1 a network failure, anything else Resend's HTTP status. The code helps diagnose without the logs.
  if (!results.includes(0)) {
    const code = [...new Set(results)].map((r) => (r === -1 ? "resend-unreachable" : `resend-${r}`)).join(" ");
    return page(502, "Request not sent", "The form is not working right now, and your request was not received.", code);
  }

  return redirectTo(request, ref);
}
