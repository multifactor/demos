// One run: one visitor's pass through the demo (share, one session, a
// result), in a Durable Object of its own. It keeps the portal's id, then the
// account's (the API has no users, R3 u-users), the agent's steps, and the
// result, for the page that started it and no one else: each call names the
// run's token, which only that page holds. It forgets everything when the
// share ends, an hour at most, and logs none of what the agent read.

import { DurableObject } from "cloudflare:workers";
import { launch } from "@cloudflare/playwright";
import {
  Multifactor,
  MultifactorError,
  type StartedSession,
} from "multifactor";
import { AgentStopped, readUpvotes, type Step } from "./agent";
import type { Digest } from "./digest";
import { secret, type Env } from "./env";
import { DEMO_SERVICE } from "./portal";
import type { Phase, RunView } from "./view";

export type { Phase, RunView };

interface Stored {
  /** The SHA-256 of the run's token, in hex. */
  token: string;
  portal: string;
  phase: Phase;
  steps: Step[];
  account?: string;
  share?: RunView["share"];
  session?: string;
  result?: Digest;
  /** The agent has begun: an alarm that fires again never runs it twice. */
  begun?: boolean;
}

/** An unshared run is forgotten after its portal's hour. */
const UNSHARED_FOR_MS = 65 * 60 * 1000;

/** How long Share takes to reach the API after the window says so. */
const CONFIRM_TRIES = 8;
const CONFIRM_EVERY_MS = 500;

/** How long the agent stays on each page it opens, so the visitor watching
 *  its browser sees it: reading one takes a moment, and the live view takes
 *  about a second to connect. */
const WATCH_MS = 3000;

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text)
  );
  return [...new Uint8Array(digest)]
    .map(b => b.toString(16).padStart(2, "0"))
    .join("");
}

/** The demo's own client of the API: its key, sent only in the header. */
export async function multifactor(env: Env): Promise<Multifactor> {
  return new Multifactor({
    apiKey: await secret(env.MULTIFACTOR_API_KEY),
    baseUrl: env.MULTIFACTOR_API_URL,
    maxRetries: 1,
  });
}

/** An API refusal that means the demo is busy: the organization's accounts,
 *  bandwidth, or sessions ran out. */
export function isBusy(error: unknown): boolean {
  if (!(error instanceof MultifactorError)) return false;
  return (
    error.status === 402 ||
    error.status === 429 ||
    error.code === "app_suspended"
  );
}

/** What may be said of an error in a log line: its code, never its words,
 *  which could name something of the request. */
export function errorCode(error: unknown): string {
  if (error instanceof MultifactorError) return `api:${error.code}`;
  if (error instanceof AgentStopped) return `${error.name}:${error.reason}`;
  if (error instanceof Error) return error.name;
  return "unknown";
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export class DemoRun extends DurableObject<Env> {
  async #stored(token: string): Promise<Stored | null> {
    // Hashed first: nothing comes between the read and the caller's write.
    const hash = await sha256Hex(token);
    const stored = await this.ctx.storage.get<Stored>("run");
    return stored?.token === hash ? stored : null;
  }

  async #save(stored: Stored): Promise<void> {
    await this.ctx.storage.put("run", stored);
  }

  #view(stored: Stored): RunView {
    return {
      phase: stored.phase,
      steps: stored.steps,
      session: stored.session ?? null,
      share: stored.share ?? null,
      result: stored.result ?? null,
    };
  }

  /** A new run, for a portal the Worker just made. */
  async init(token: string, portal: string): Promise<void> {
    await this.#save({
      token: await sha256Hex(token),
      portal,
      phase: "waiting",
      steps: [],
    });
    await this.ctx.storage.setAlarm(Date.now() + UNSHARED_FOR_MS);
  }

  /** The run, for the page that holds its token; null for anyone else. */
  async view(token: string): Promise<RunView | null> {
    const stored = await this.#stored(token);
    return stored ? this.#view(stored) : null;
  }

  /**
   * The window said "shared": confirm it with the API, which knows, and
   * start the agent. Runs once: a second call answers where the run is.
   */
  async begin(token: string): Promise<RunView | null> {
    const stored = await this.#stored(token);
    if (!stored) return null;
    if (stored.phase !== "waiting") return this.#view(stored);

    const mf = await multifactor(this.env);
    let account: string | null = null;
    for (let tries = 0; tries < CONFIRM_TRIES; tries++) {
      const portal = await mf.portals.get(stored.portal);
      if (portal.status === "completed" && portal.account !== null) {
        account = portal.account;
        break;
      }
      if (portal.status !== "open") break;
      await sleep(CONFIRM_EVERY_MS);
    }
    // Nothing was shared: the page shows its button again.
    if (account === null) return this.#view(stored);

    const shared = await mf.accounts.get(account);
    const expiresAt =
      shared.expires_at === null ? null : Date.parse(shared.expires_at);
    // The least access, for one hour, on Hacker News (R5 demo-what's
    // guards): anything else is not this demo's share.
    const ours =
      shared.service.domain === DEMO_SERVICE &&
      shared.access === "read_only" &&
      expiresAt !== null &&
      expiresAt <= Date.now() + 61 * 60 * 1000;
    if (!ours) {
      console.error("run refused", "other_share");
      stored.phase = "broken";
      await this.#save(stored);
      return this.#view(stored);
    }

    stored.account = account;
    stored.share = {
      identifier: shared.identifier,
      access: shared.access,
      expires_at: shared.expires_at!,
    };
    await this.#start(stored);
    return this.#view(stored);
  }

  /**
   * Try again: the agent once more, on the share there is, after a run that
   * stopped with no result. Anything else answers where the run is.
   */
  async again(token: string): Promise<RunView | null> {
    const stored = await this.#stored(token);
    if (!stored) return null;
    if (
      stored.phase === "stopped" &&
      Date.parse(stored.share!.expires_at) > Date.now()
    ) {
      stored.steps = [];
      delete stored.session;
      await this.#start(stored);
    }
    return this.#view(stored);
  }

  /** The agent runs in the alarm, which may take minutes: every secret it
   *  uses stays in that one call, and nothing is stored but its steps. The run
   *  and its alarm are written as one: a restart leaves both or neither. */
  async #start(stored: Stored): Promise<void> {
    stored.phase = "working";
    stored.begun = false;
    await Promise.all([
      this.#save(stored),
      this.ctx.storage.setAlarm(Date.now()),
    ]);
  }

  /** A viewer token for the run's session, made just before the live view
   *  needs it; null before the session or for anyone else. */
  async viewerToken(token: string): Promise<string | null> {
    const stored = await this.#stored(token);
    if (!stored?.session) return null;
    const mf = await multifactor(this.env);
    try {
      return (await mf.sessions.viewerTokens.create(stored.session)).token;
    } catch (error) {
      console.warn("viewer token refused", errorCode(error));
      return null;
    }
  }

  override async alarm(): Promise<void> {
    const stored = await this.ctx.storage.get<Stored>("run");
    if (stored?.phase !== "working") {
      // Past the share's end, or never shared: forget the run. Before it, the
      // Worker restarted just as the run finished: its result stays.
      const end = Date.parse(stored?.share?.expires_at ?? "");
      if (end > Date.now()) await this.ctx.storage.setAlarm(end);
      else await this.ctx.storage.deleteAll();
      return;
    }
    if (stored.begun) await this.#cutShort(stored);
    else {
      stored.begun = true;
      await this.#save(stored);
      try {
        await this.#agent(stored);
      } catch (error) {
        // An alarm that throws is tried again: the agent never runs twice.
        console.error("run failed", errorCode(error));
        stored.phase = stored.phase === "working" ? "stopped" : stored.phase;
        await this.#save(stored);
      }
    }
    const end = stored.share ? Date.parse(stored.share.expires_at) : Date.now();
    await this.ctx.storage.setAlarm(Math.max(end, Date.now() + 1000));
  }

  /** The Worker restarted in the middle of the run (a deploy, or Cloudflare
   *  moved it), so its alarm fires again and its agent is gone. The run says
   *  so, and the session the agent left is ended. */
  async #cutShort(stored: Stored): Promise<void> {
    console.warn("run cut short", stored.steps.at(-1)?.id ?? "no step");
    stored.steps.push({ id: "stopped" });
    if (stored.session) {
      try {
        const mf = await multifactor(this.env);
        await mf.sessions.end(stored.session);
        stored.steps.push({ id: "ended" });
      } catch (error) {
        // It ends by itself, once its last tab closes.
        console.error("session not ended", errorCode(error));
      }
    }
    stored.phase = "stopped";
    await this.#save(stored);
  }

  async #agent(stored: Stored): Promise<void> {
    const step = async (next: Step) => {
      // The reading step becomes "Read 29 stories" when it is done.
      if (next.id === "read" && stored.steps.at(-1)?.id === "reading")
        stored.steps.pop();
      stored.steps.push(next);
      await this.#save(stored);
      if (next.id === "started" || next.id === "opened") await sleep(WATCH_MS);
    };

    const mf = await multifactor(this.env);
    let session: StartedSession;
    try {
      // One hour, and never past the share's end (the API's own rule).
      session = await mf.sessions.start({ account: stored.account! });
    } catch (error) {
      console.warn("session refused", errorCode(error));
      stored.phase = isBusy(error) ? "busy" : "stopped";
      await this.#save(stored);
      return;
    }
    stored.session = session.id;
    await this.#save(stored);

    let browser: Awaited<ReturnType<typeof launch>> | undefined;
    try {
      if (!this.env.BROWSER) throw new Error("No browser binding");
      browser = await launch(this.env.BROWSER);
      const page = await browser.newPage();
      // The session's cookie, then its address: one visit, by this browser.
      await session.attach(page);
      await step({ id: "started" });
      stored.result = await readUpvotes(page, session.address, step);
    } catch (error) {
      console.warn("agent stopped", errorCode(error));
      await step({ id: "stopped" });
    } finally {
      await browser?.close().catch(() => undefined);
      await session.end().catch(() => undefined);
    }
    await step({ id: "ended" });
    stored.phase = stored.result ? "done" : "stopped";
    await this.#save(stored);
  }
}
