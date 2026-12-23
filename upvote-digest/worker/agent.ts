// The agent: a short script in plain code, with no model (#3777, DEMOS item
// 10). In a session on the visitor's Hacker News account, it opens their
// upvoted stories, reads them, and counts. It only reads: it opens two pages
// and presses nothing.

import { digest, type Digest } from "./digest";
import { readStories, signedInUser } from "./reader";

/** What the agent says it did, newest last; the page shows them newest
 *  first. `reading` is replaced by `read` when the reading is done. */
export type Step =
  | { id: "started" }
  | { id: "opened" }
  | { id: "reading" }
  | { id: "read"; n: number }
  | { id: "wrote" }
  | { id: "ended" }
  | { id: "stopped" };

/** The parts of a browser's page the agent uses (Playwright's). */
export interface AgentPage {
  goto(url: string): Promise<{ status(): number } | null>;
  content(): Promise<string>;
}

/** Why the agent stopped early, said without anything it read. */
export class AgentStopped extends Error {
  constructor(readonly reason: "signed_out" | "refused" | "no_page") {
    super(`The agent stopped: ${reason}.`);
    this.name = "AgentStopped";
  }
}

/**
 * Reads the upvoted stories, on a page already in the session (the SDK's
 * `attach` opened the session's address, Hacker News's front page). `address`
 * is the session's own address: every page the agent opens is on it, the
 * page's whole address after the session's.
 */
export async function readUpvotes(
  page: AgentPage,
  address: string,
  step: (step: Step) => Promise<void>
): Promise<Digest> {
  // The account's name, from the top bar, to open its own list.
  const user = signedInUser(await page.content());
  if (user === null) throw new AgentStopped("signed_out");

  const upvoted = new URL("https://news.ycombinator.com/upvoted");
  upvoted.searchParams.set("id", user);
  const opened = await page.goto(`${new URL(address).origin}/${upvoted}`);
  // The share doesn't allow the page: Multifactor answers in its place.
  if (opened?.status() === 403) throw new AgentStopped("refused");
  await step({ id: "opened" });

  await step({ id: "reading" });
  const html = await page.content();
  if (signedInUser(html) === null) throw new AgentStopped("no_page");
  const stories = readStories(html);
  await step({ id: "read", n: stories.length });

  const result = digest(stories);
  await step({ id: "wrote" });
  return result;
}
