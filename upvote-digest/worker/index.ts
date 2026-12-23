// Hacker News Upvote Digest's Worker (#3777, lane DEMOS): the demo's page,
// its server, and its agent, alone on their own subdomain. It uses only the
// public API, through the TypeScript SDK, as any developer's app does.
//
//   GET  /                          the page (./public)
//   GET  /api/status                whether the robot check comes before a run
//   POST /api/runs                  a run: its portal, for the window
//   POST /api/runs/:id/begin        the window said "shared": start the agent
//   POST /api/runs/:id/again        the agent once more, after a run that stopped
//   GET  /api/runs/:id              where the run is (the page asks once a second)
//   POST /api/runs/:id/viewer-token a viewer token, for the live view
//
// A run's calls carry its token in the X-Run-Token header, never in an
// address (D011). The API key is sent only in the API's own header.

import { DemoGuard, RUNS_BEFORE_CHECK, today } from "./guard";
import { secret, type Env } from "./env";
import { releaseResponse } from "./release";
import { makePortal } from "./portal";
import { DemoRun, errorCode, isBusy, multifactor, sha256Hex } from "./run";

export { DemoGuard, DemoRun };
export type { Env };

/** The browser's own id, for its daily runs: random, and nothing else. */
const BROWSER_COOKIE = "__Host-demo-browser";
const RUN_PATH =
  /^\/api\/runs\/([0-9a-f]{64})(\/begin|\/again|\/viewer-token)?$/;

const json = (body: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...headers,
    },
  });

/** The API refused, and why the page may say: the demo is busy, or, for
 *  anything else (its key, its site, a level the service doesn't offer), it is
 *  not working, which is an error in the logs, never "busy" (#5691). Only the
 *  error's code: never its words, which could name the request. */
function refused(what: string, error: unknown, headers?: HeadersInit) {
  const busy = isBusy(error);
  console[busy ? "warn" : "error"](what, errorCode(error));
  return json({ busy }, busy ? 503 : 502, headers);
}

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

function browserOf(request: Request): string | null {
  const cookie = request.headers.get("cookie") ?? "";
  const found = new RegExp(
    `(?:^|;\\s*)${BROWSER_COOKIE}=([A-Za-z0-9_-]{43})`
  ).exec(cookie);
  return found ? found[1]! : null;
}

const browserCookie = (id: string) =>
  `${BROWSER_COOKIE}=${id}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`;

/** The network address's key in the day's counts: a hash with the day, so
 *  no address is kept. */
async function addressKey(request: Request, day: string): Promise<string> {
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  return `address:${await sha256Hex(`${day}\n${ip}`)}`;
}

/** Today's counts of this browser and its address: whether the robot check
 *  comes before the next run, and `add`, which counts one more. The check is
 *  off on staging, as every challenge of ours is (D988,
 *  apps/api/v1/endpoints/auth/risk.ts). */
async function todaysRuns(request: Request, env: Env, browser: string) {
  const day = today();
  const guard = env.GUARDS.get(env.GUARDS.idFromName(day.name));
  const keys = {
    browser: `browser:${browser}`,
    address: await addressKey(request, day.name),
  };
  const [ofBrowser, ofAddress] = await Promise.all([
    guard.count(keys.browser),
    guard.count(keys.address),
  ]);
  return {
    check:
      env.STAGE !== "staging" &&
      (ofBrowser >= RUNS_BEFORE_CHECK.browser ||
        ofAddress >= RUNS_BEFORE_CHECK.address),
    add: (of: keyof typeof keys) => guard.add(keys[of], day.forgetAt),
  };
}

/** Turnstile's answer for the page's robot check. */
async function passesCheck(
  env: Env,
  token: unknown,
  request: Request
): Promise<boolean> {
  if (typeof token !== "string" || token === "" || token.length > 2048)
    return false;
  const form = new FormData();
  form.append("secret", await secret(env.TURNSTILE_SECRET_KEY));
  form.append("response", token);
  const ip = request.headers.get("cf-connecting-ip");
  if (ip) form.append("remoteip", ip);
  try {
    const answer = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      { method: "POST", body: form }
    );
    const outcome = (await answer.json()) as { success?: unknown };
    return outcome.success === true;
  } catch {
    return false;
  }
}

/** GET /api/status: what the page needs before its button. */
async function status(request: Request, env: Env): Promise<Response> {
  const known = browserOf(request);
  const browser = known ?? randomToken();
  return json(
    {
      check: (await todaysRuns(request, env, browser)).check,
      siteKey: env.TURNSTILE_SITE_KEY,
      connectOrigin: env.CONNECT_ORIGIN,
      viewerOrigin: env.VIEWER_ORIGIN,
      liteOrigin: env.LITE_ORIGIN,
    },
    200,
    known ? {} : { "set-cookie": browserCookie(browser) }
  );
}

/** POST /api/runs: the robot check when it is due, then a portal for the
 *  window. */
async function startRun(request: Request, env: Env): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as { check?: unknown };
  const known = browserOf(request);
  const browser = known ?? randomToken();
  const cookie: HeadersInit = known
    ? {}
    : { "set-cookie": browserCookie(browser) };
  const runs = await todaysRuns(request, env, browser);
  if (runs.check && !(await passesCheck(env, body.check, request)))
    return json({ check: true }, 403, cookie);
  await runs.add("address");

  let portal;
  try {
    portal = await makePortal(await multifactor(env));
  } catch (error) {
    return refused("portal refused", error, cookie);
  }
  // Only now: a start the API refused is not one of the browser's runs.
  await runs.add("browser");

  const run = env.RUNS.newUniqueId();
  const token = randomToken();
  await env.RUNS.get(run).init(token, portal.id);
  return json(
    {
      run: run.toString(),
      token,
      portal: { id: portal.id, page_half: portal.page_half },
    },
    201,
    cookie
  );
}

/** A run's own calls, for the page that holds its token. */
async function runCall(
  request: Request,
  env: Env,
  id: string,
  call: string | undefined
): Promise<Response> {
  const token = request.headers.get("x-run-token") ?? "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return json({ found: false }, 404);
  let stub;
  try {
    stub = env.RUNS.get(env.RUNS.idFromString(id));
  } catch {
    return json({ found: false }, 404);
  }
  if (call === undefined && request.method === "GET") {
    const view = await stub.view(token);
    return view ? json(view) : json({ found: false }, 404);
  }
  if (request.method !== "POST") return json({ found: false }, 405);
  if (call === "/begin") {
    try {
      const view = await stub.begin(token);
      return view ? json(view) : json({ found: false }, 404);
    } catch (error) {
      return refused("begin failed", error);
    }
  }
  if (call === "/again") {
    // One more run, as any other: counted, and after the robot check when it
    // is due, which the page has from its start.
    const runs = await todaysRuns(
      request,
      env,
      browserOf(request) ?? randomToken()
    );
    if (runs.check) return json({ check: true }, 403);
    const view = await stub.again(token);
    if (view?.phase === "working")
      await Promise.all([runs.add("address"), runs.add("browser")]);
    return view ? json(view) : json({ found: false }, 404);
  }
  const viewer = await stub.viewerToken(token);
  return viewer ? json({ token: viewer }) : json({ found: false }, 404);
}

/** The page's own rules: its scripts are its own and Turnstile's, and it
 *  frames only the viewer and Turnstile. */
function pageHeaders(response: Response, env: Env): Response {
  const type = response.headers.get("content-type") ?? "";
  if (!type.includes("text/html")) return response;
  const headers = new Headers(response.headers);
  headers.set(
    "content-security-policy",
    [
      "default-src 'self'",
      "script-src 'self' https://challenges.cloudflare.com",
      `frame-src ${env.VIEWER_ORIGIN} https://challenges.cloudflare.com`,
      // The SDK's window prompt draws its own styles, in a shadow root.
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "font-src 'self'",
      "connect-src 'self'",
      `form-action ${env.CONNECT_ORIGIN}`,
      "frame-ancestors 'none'",
      "base-uri 'none'",
      "object-src 'none'",
    ].join("; ")
  );
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  headers.set("x-content-type-options", "nosniff");
  // This stage's sites, on the page itself, so its button opens the window
  // from the first press, before any call has answered.
  const page = new Response(response.body, {
    status: response.status,
    headers,
  });
  return new HTMLRewriter()
    .on("html", {
      element(html) {
        html.setAttribute("data-connect", env.CONNECT_ORIGIN);
        html.setAttribute("data-viewer", env.VIEWER_ORIGIN);
        html.setAttribute("data-lite", env.LITE_ORIGIN);
      },
    })
    .transform(page);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    // What this Worker runs, and the proof (#5412): every Worker of ours with an address.
    const release = await releaseResponse(request, env);
    if (release) return release;
    const url = new URL(request.url);
    try {
      if (url.pathname === "/api/status" && request.method === "GET")
        return await status(request, env);
      if (url.pathname === "/api/runs" && request.method === "POST")
        return await startRun(request, env);
      const run = RUN_PATH.exec(url.pathname);
      if (run) return await runCall(request, env, run[1]!, run[2]);
      if (url.pathname.startsWith("/api/")) return json({ found: false }, 404);
    } catch (error) {
      // Only the error's kind: never its words, which could name the request.
      console.error("demo request failed", errorCode(error));
      return json({ busy: false }, 500);
    }
    if (request.method !== "GET" && request.method !== "HEAD")
      return new Response(null, { status: 405 });
    return pageHeaders(await env.ASSETS.fetch(request), env);
  },
} satisfies ExportedHandler<Env>;
