// Unit tests for the form email function (api/request-service.ts). Run: npm run test:api
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { POST } from "../../api/request-service.ts";

let sent: { url: string; body: any; headers: Record<string, string> }[] = [];
let resendStatus = 200;
let refuse = new Set<string>();

beforeEach(() => {
  sent = [];
  resendStatus = 200;
  refuse = new Set();
  process.env.RESEND_API_KEY = "test-key";
  delete process.env.FORM_TO_EMAIL;
  delete process.env.FORM_FROM_EMAIL;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    sent.push({ url, body, headers: init.headers as Record<string, string> });
    return new Response("{}", { status: refuse.has(body.to[0]) ? 403 : resendStatus });
  }) as typeof fetch;
});

function post(fields: [string, string][], accept = "text/html"): Promise<Response> {
  const body = new URLSearchParams(fields);
  return POST(new Request("https://servepointcanada.com/api/request-service", { method: "POST", body, headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: accept } }));
}

const base: [string, string][] = [
  ["form-name", "request-service"],
  ["reference", "SP-261220-AB2C"],
  ["bot-field", ""],
  ["firm", "Test Firm LLP"],
  ["name", "A Tester"],
  ["email", "a@firm.ca"],
  ["service", "process-serving"],
  ["urgency", "Rush same day"],
  ["recipient", "Person B"],
  ["address", "1 Example Street\nUnit 2"],
];

test("emails the request and redirects to the received page with the reference", async () => {
  const res = await post(base);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("location"), "https://servepointcanada.com/request-service/received/?ref=SP-261220-AB2C");
  assert.equal(sent.length, 1);
  const { url, body, headers } = sent[0];
  assert.equal(url, "https://api.resend.com/emails");
  assert.equal(headers.Authorization, "Bearer test-key");
  assert.deepEqual(body.to, ["serve@servepointcanada.com"]);
  assert.equal(body.reply_to, "a@firm.ca");
  assert.equal(body.subject, "Process serving (Rush same day): Test Firm LLP, SP-261220-AB2C");
  assert.match(body.text, /Reference: SP-261220-AB2C/);
  assert.match(body.text, /Person or company to be served: Person B/);
  assert.match(body.text, /Service address:\n1 Example Street\nUnit 2/);
  assert.doesNotMatch(body.text, /bot-field|form-name/);
});

test("uses FORM_TO_EMAIL and FORM_FROM_EMAIL, and lists every search type", async () => {
  process.env.FORM_TO_EMAIL = "one@example.com, two@example.com";
  process.env.FORM_FROM_EMAIL = "Site <web@example.com>";
  await post([...base.filter(([k]) => k !== "service"), ["service", "corporate-search"], ["search_types", "Company summary"], ["search_types", "Historical search"]]);
  assert.deepEqual(sent.map((s) => s.body.to), [["one@example.com"], ["two@example.com"]]);
  assert.equal(sent[0].body.from, "Site <web@example.com>");
  assert.match(sent[0].body.text, /Searches needed: Company summary, Historical search/);
});

test("makes a reference when the browser sent none (no script)", async () => {
  const res = await post(base.map(([k, v]) => (k === "reference" ? [k, ""] : [k, v])));
  assert.equal(res.status, 303);
  assert.match(res.headers.get("location")!, /\?ref=SP-\d{6}-[A-Z0-9]{4}$/);
});

test("a filled honeypot redirects without sending", async () => {
  const res = await post(base.map(([k, v]) => (k === "bot-field" ? [k, "spam"] : [k, v])));
  assert.equal(res.status, 303);
  assert.equal(sent.length, 0);
});

test("missing required fields are refused", async () => {
  const res = await post(base.map(([k, v]) => (k === "email" ? [k, "not-an-email"] : [k, v])));
  assert.equal(res.status, 400);
  assert.equal(sent.length, 0);
});

test("says the request was not sent when Resend fails or the key is missing", async () => {
  resendStatus = 500;
  const failed = await post(base);
  assert.equal(failed.status, 502);
  assert.match(await failed.text(), /Error code: resend-500/);
  delete process.env.RESEND_API_KEY;
  const res = await post(base);
  assert.equal(res.status, 503);
  const html = await res.text();
  assert.match(html, /was not received/);
  assert.match(html, /Error code: missing-key/);
});

test("one refused recipient does not stop the others", async () => {
  process.env.FORM_TO_EMAIL = "office@example.com,owner@example.com";
  refuse.add("office@example.com");
  const res = await post(base);
  assert.equal(res.status, 303);
  assert.equal(sent.length, 2);
  refuse.add("owner@example.com");
  assert.equal((await post(base)).status, 502);
});

test("answers JSON to the form script: the reference on success, a code on failure", async () => {
  const ok = await post(base, "application/json");
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("content-type"), "application/json; charset=utf-8");
  assert.deepEqual(await ok.json(), { ok: true, ref: "SP-261220-AB2C" });
  resendStatus = 403;
  const failed = await post(base, "application/json");
  assert.equal(failed.status, 502);
  assert.deepEqual(await failed.json(), { ok: false, code: "resend-403" });
  const invalid = await post(base.map(([k, v]) => (k === "email" ? [k, "x"] : [k, v])), "application/json");
  assert.deepEqual(await invalid.json(), { ok: false, code: "invalid-fields" });
});

test("the no-script redirect carries an HTML body and content type", async () => {
  const res = await post(base);
  assert.equal(res.status, 303);
  assert.match(res.headers.get("content-type")!, /^text\/html/);
});
