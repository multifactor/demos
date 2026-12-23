// A copy of the monorepo's packages/shared/lib/release-evidence.ts, as Parallax keeps one: the
// demo's public copy can't import the monorepo's packages.
//
// `GET /.well-known/multifactor-release`: what this Worker runs, and the proof (#5412, part 7;
// docs/release-evidence.md). Every Worker of ours with an address answers it through this one
// helper, which Parallax copies. It answers with:
//   - the evidence the deploy gave this version (the RELEASE_EVIDENCE variable);
//   - the version's attested record, from the public record store, by the version's own id;
//   - a fresh token Cloudflare signs, which names this Worker and this version.
// `scripts/release/verify.mjs` checks them all.
//
// Nothing in it is a secret. The token is made out to an audience no account trusts, so it
// unlocks nothing. A version deployed without evidence (a local run, or a deploy that had none to
// give) answers 404 in JSON and reads nothing.

export const RELEASE_PATH = "/.well-known/multifactor-release";

/** The bindings a deploy with evidence adds (scripts/release/evidence-plan.mjs). */
export interface ReleaseEnv {
  RELEASE_EVIDENCE?: string;
  CF_VERSION_METADATA?: { id: string };
  RELEASE_OIDC?: { getToken(): Promise<string> };
  RELEASE_EVIDENCE_RL?: {
    limit(options: { key: string }): Promise<{ success: boolean }>;
  };
}

/** This version's record, once it was found: it never changes, and a version is one isolate's. */
let kept: { id: string; record: unknown } | null = null;

const answer = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      // The token lives five minutes, and the record may be seconds away.
      "cache-control": "no-store",
      "access-control-allow-origin": "*",
      "x-content-type-options": "nosniff",
    },
  });

/** The record store's answer, or null when it has none yet or can't be reached. */
async function readRecord(address: string): Promise<unknown> {
  try {
    const response = await fetch(address, {
      signal: AbortSignal.timeout(3000),
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

/**
 * The answer to a request for RELEASE_PATH, or null for any other request, which the Worker then
 * answers as it always has. `path` is where this Worker serves it, when not at the root.
 */
export async function releaseResponse(
  request: Request,
  env: ReleaseEnv,
  path = RELEASE_PATH
): Promise<Response | null> {
  if (new URL(request.url).pathname !== path) return null;
  if (request.method !== "GET" && request.method !== "HEAD")
    return answer(405, { error: "GET only" });
  if (!env.RELEASE_EVIDENCE)
    return answer(404, { error: "This version has no release evidence." });

  const who = request.headers.get("cf-connecting-ip") ?? "unknown";
  const allowed = await env.RELEASE_EVIDENCE_RL?.limit({ key: who });
  if (allowed && !allowed.success)
    return answer(429, { error: "Too many requests. Try again in a minute." });

  const { worker, records } = JSON.parse(env.RELEASE_EVIDENCE) as {
    worker: string;
    records: string;
  };
  const id = env.CF_VERSION_METADATA?.id ?? null;
  const [record, token] = await Promise.all([
    id === null || kept?.id === id
      ? (kept?.record ?? null)
      : readRecord(`${records}/records/${worker}/${id}.json`),
    // Never logged: the message can't hold the token, and nothing else is needed.
    env.RELEASE_OIDC?.getToken().catch(() => null),
  ]);
  if (id !== null && record) kept = { id, record };
  return answer(200, {
    status: record ? "recorded" : "record pending",
    evidence: env.RELEASE_EVIDENCE,
    version_id: id,
    record,
    cloudflare_token: token ?? null,
  });
}
