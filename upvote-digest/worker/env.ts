// The Worker's bindings (wrangler.jsonc). Its two secrets come from Secrets
// Store on Cloudflare (`get()`), and as plain values in a local run and the
// tests.

import type { DemoGuard } from "./guard";
import type { ReleaseEnv } from "./release";
import type { DemoRun } from "./run";

/** A secret: Secrets Store's binding, or a plain value locally. */
export type Secret = string | { get(): Promise<string> };

export interface Env extends ReleaseEnv {
  /** The page, its script, and its fonts (./public, built by build.mjs). */
  ASSETS: Fetcher;
  /** Cloudflare Browser Rendering: the agent's browser (decision 7). */
  BROWSER?: Fetcher;
  /** Each run's state, one object per run. */
  RUNS: DurableObjectNamespace<DemoRun>;
  /** The day's counts of runs. */
  GUARDS: DurableObjectNamespace<DemoGuard>;

  /** The demo app's API key. Sent only in the API's header (D011). */
  MULTIFACTOR_API_KEY: Secret;
  /** The API's address: https://api.multifactor.com/v1 in production. */
  MULTIFACTOR_API_URL: string;
  /** The window's site, the viewer's, and Lite, for this stage. */
  CONNECT_ORIGIN: string;
  VIEWER_ORIGIN: string;
  LITE_ORIGIN: string;
  /** "staging" on staging, and unset elsewhere. The robot check is off on
   *  staging, as every challenge of ours is (D988). */
  STAGE?: string;
  /** Turnstile's public site key, and its secret (a secret binding). */
  TURNSTILE_SITE_KEY: string;
  TURNSTILE_SECRET_KEY?: Secret;
}

export async function secret(value: Secret | undefined): Promise<string> {
  if (value === undefined) return "";
  return typeof value === "string" ? value : value.get();
}
