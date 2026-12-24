// The demo's page (#3777, screens 236-240 and 247). One button opens the
// real Multifactor window with the TypeScript SDK; once the visitor has shared
// and the window has closed, the page starts the run, asks its server where it
// is, once a second, and shows the agent's browser live, its steps newest
// first, the result, and what stays.

import { openPortal, type PortalForPage } from "multifactor/browser";
import { mountViewer, type Viewer } from "multifactor/viewer";
import type { RunView } from "../worker/view";
import { stepLines } from "./steps";
import { WORDS } from "./words";

interface Status {
  /** The robot check comes before this browser's next run. */
  check: boolean;
  siteKey: string;
  connectOrigin: string;
  viewerOrigin: string;
  liteOrigin: string;
}

interface Made {
  run: string;
  token: string;
  portal: PortalForPage;
}

/** Why the server made no run: the robot check comes first, the demo is busy,
 *  or it is not working. */
class NoRun extends Error {
  constructor(readonly why: "check" | "busy" | "broken") {
    super(why);
  }
}

declare global {
  interface Window {
    turnstile?: {
      render(element: HTMLElement, options: Record<string, unknown>): string;
      reset(widget?: string): void;
    };
  }
}

const $ = <T extends Element = HTMLElement>(selector: string) =>
  document.querySelector(selector) as T;

const button = $<HTMLButtonElement>(".connect");
const refusal = $(".busy");
const check = $(".check");

// This stage's sites, which the Worker writes on the page, so the button
// works from the first press; /api/status adds the robot check.
const sites = document.documentElement.dataset;
let status: Status = {
  check: false,
  siteKey: "",
  connectOrigin: sites.connect ?? "https://connect.multifactor.com",
  viewerOrigin: sites.viewer ?? "https://multifactor.tv",
  liteOrigin: sites.lite ?? "https://app.multifactor.com",
};
let checkToken = "";
let checkWidget: string | undefined;

function setState(state: "before" | "working" | "done") {
  document.body.dataset.state = state;
  $(".run").hidden = state === "before";
}

/** The line under the button: why there was no run, or none. */
function showRefusal(why: "busy" | "broken" | null) {
  refusal.textContent = why && WORDS[why];
  refusal.hidden = why === null;
}

/** The page before a run: its button, and the robot check when the next run
 *  needs one. Once a browser's runs need it, each one does. */
async function before() {
  setState("before");
  if (!status.check) {
    const { status: code, body } = await api<Status>("/api/status");
    if (code !== 200) return;
    status = { ...status, ...body };
  }
  if (status.check) showCheck();
}

/** A new robot check (Turnstile), whose answer is good for one run: the button
 *  waits for it. Never on staging, where the server never asks for it. */
function showCheck() {
  const line = $(".check .line");
  const answer = (token: string) => {
    line.textContent = WORDS.check;
    checkToken = token;
    button.disabled = token === "";
  };
  const failed = () => {
    line.textContent = WORDS.checkFailed;
  };
  answer("");
  check.hidden = false;
  const render = () => {
    if (checkWidget !== undefined) return window.turnstile!.reset(checkWidget);
    checkWidget = window.turnstile!.render($(".check .widget"), {
      sitekey: status.siteKey,
      callback: answer,
      "expired-callback": () => answer(""),
      "error-callback": failed,
    });
  };
  if (window.turnstile) return render();
  const script = document.createElement("script");
  script.src =
    "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  script.async = true;
  script.onload = render;
  script.onerror = failed;
  document.head.append(script);
}

async function api<T>(
  path: string,
  init: RequestInit = {},
  token?: string
): Promise<{ status: number; body: T }> {
  const headers = new Headers(init.headers);
  if (token) headers.set("x-run-token", token);
  if (init.body) headers.set("content-type", "application/json");
  const response = await fetch(path, {
    ...init,
    headers,
    credentials: "same-origin",
  });
  const body = (await response.json().catch(() => ({}))) as T;
  return { status: response.status, body };
}

/** The server makes the portal when the button is pressed. */
async function makeRun(): Promise<Made> {
  const { status: code, body } = await api<
    Partial<Made> & { check?: boolean; busy?: boolean }
  >("/api/runs", {
    method: "POST",
    body: JSON.stringify({ check: checkToken }),
  });
  if (code === 403 && body.check) throw new NoRun("check");
  if (code !== 201 || !body.run || !body.token || !body.portal)
    throw new NoRun(body.busy ? "busy" : "broken");
  return body as Made;
}

async function connect() {
  showRefusal(null);
  let making: Promise<Made> | undefined;
  let answer: string;
  let made: Made;
  let onClose!: () => void;
  const closed = new Promise<void>(resolve => (onClose = resolve));
  try {
    answer = await openPortal(
      () => {
        making = makeRun();
        return making.then(run => run.portal);
      },
      { connectOrigin: status.connectOrigin, onClose }
    );
    // Cancelled, or the window failed: the button again.
    if (answer !== "shared" || !making) return before();
    made = await making;
    // The run is short: it starts once the visitor is back on this page.
    await closed;
  } catch (error) {
    const why = error instanceof NoRun ? error.why : "broken";
    showRefusal(why === "check" ? null : why);
    return before();
  }

  setState("working");
  onPage = made;
  const { body } = await api<RunView & { busy?: boolean }>(
    `/api/runs/${made.run}/begin`,
    { method: "POST" },
    made.token
  ).catch(() => ({ body: undefined }));
  if (show(body, made)) follow(made);
}

/** Try again: the agent once more, on the share there is. When that can't be
 *  (the share ended, or the robot check comes first), the page from its start. */
async function again(button: HTMLButtonElement) {
  if (!onPage) return location.reload();
  const made = onPage;
  button.disabled = true;
  const { body } = await api<Partial<RunView>>(
    `/api/runs/${made.run}/again`,
    { method: "POST" },
    made.token
  ).catch(() => ({ body: {} as Partial<RunView> }));
  if (body.phase !== "working") return location.reload();
  button.disabled = false;
  $(".stopped").hidden = true;
  $(".after").hidden = true;
  setState("working");
  show(body as RunView, made);
  follow(made);
}

/** Asks where the run is, once a second, until it has finished. */
function follow(made: Made) {
  const tick = async () => {
    const { status: code, body } = await api<RunView>(
      `/api/runs/${made.run}`,
      {},
      made.token
    ).catch(() => ({
      status: 0,
      body: null as unknown as RunView,
    }));
    // The run is gone (the demo lost it, or its share ended): no more to ask.
    if (code === 404) return showStopped();
    if (code === 200 && !show(body, made)) return;
    setTimeout(tick, 1000);
  };
  setTimeout(tick, 1000);
}

/** The run on the page, and the live view of its session. */
let onPage: Made | null = null;
let viewing: string | null = null;
let viewer: Viewer | undefined;

/** Draws the run. Answers whether to keep asking. */
function show(
  view: (RunView & { busy?: boolean }) | undefined,
  made: Made
): boolean {
  if (!view?.phase || view.phase === "busy" || view.phase === "broken") {
    showRefusal(view?.busy || view?.phase === "busy" ? "busy" : "broken");
    void before();
    return false;
  }
  if (view.phase === "waiting") {
    // Nothing was shared after all.
    void before();
    return false;
  }

  const finished = view.phase === "done" || view.phase === "stopped";
  $(".steps .label").textContent = finished ? WORDS.did : WORDS.doing;
  const list = $(".steps ol");
  list.replaceChildren(
    ...stepLines(view.steps, !finished).map(({ text, now }) => {
      const item = document.createElement("li");
      item.textContent = text;
      if (now) item.className = "now";
      return item;
    })
  );

  if (view.session && viewing !== view.session) {
    viewing = view.session;
    viewer?.destroy();
    viewer = mountViewer($(".viewer"), {
      session: view.session,
      origin: status.viewerOrigin,
      theme: "light",
      getToken: async () => {
        const { status: code, body } = await api<{ token?: string }>(
          `/api/runs/${made.run}/viewer-token`,
          { method: "POST" },
          made.token
        );
        return code === 200 ? body.token : null;
      },
    });
  }

  if (!finished) return true;
  if (view.result) {
    setState("done");
    showResult(view.result);
  } else showStopped();
  if (view.share) showAfter(view.share);
  return false;
}

/** The run is over, and there is no result. */
function showStopped() {
  setState("done");
  $(".steps .label").textContent = WORDS.did;
  $(".stopped").hidden = false;
}

function showResult(result: NonNullable<RunView["result"]>) {
  $(".result").hidden = false;
  $(".result .line").textContent = WORDS.result.line(
    result.read,
    result.mostComments
  );
  $(".result .stories").replaceChildren(
    ...result.stories.map((story, i) => {
      const item = document.createElement("li");
      const n = document.createElement("span");
      n.className = "n";
      n.textContent = String(i + 1);
      const title = document.createElement("span");
      title.className = "title";
      title.textContent = story.title;
      title.title = story.title;
      const meta = document.createElement("span");
      meta.className = "meta";
      meta.textContent = WORDS.result.meta(story.points, story.comments);
      item.append(n, title, meta);
      return item;
    })
  );
}

function showAfter(share: NonNullable<RunView["share"]>) {
  $(".after").hidden = false;
  $(".after .identifier").textContent = share.identifier;
  $(".after .expires").textContent = WORDS.after.expires(
    new Date(share.expires_at)
  );
  $<HTMLAnchorElement>(".after .open").href = `${status.liteOrigin}/`;
}

async function start() {
  button.addEventListener("click", () => void connect());
  const tryAgain = $<HTMLButtonElement>(".again");
  tryAgain.addEventListener("click", () => void again(tryAgain));
  await before();
}

void start();
