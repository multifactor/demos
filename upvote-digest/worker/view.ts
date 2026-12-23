// What the page sees of a run (GET /api/runs/:id), shared by the Worker and
// the page. Plain types only.

import type { Step } from "./agent";
import type { Digest } from "./digest";

/** Where the run is, as the page asks once a second. */
export type Phase =
  /** The window is open; nothing is shared yet. */
  | "waiting"
  /** Shared: the agent is starting its session, or working in it. */
  | "working"
  /** The agent finished: the result is ready. */
  | "done"
  /** The agent stopped before it finished. */
  | "stopped"
  /** Refused: the organization's numbers ran out. */
  | "busy"
  /** Refused by a fault of the demo's own: the share isn't the one it asks
   *  for. The page never calls that busy. */
  | "broken";

export interface RunView {
  phase: Phase;
  /** Newest last. */
  steps: Step[];
  /** The session's id, once it started, for the page's live view. */
  session: string | null;
  /** The share's row: its masked sign-in name, its level, and its end. */
  share: { identifier: string; access: string; expires_at: string } | null;
  result: Digest | null;
}
