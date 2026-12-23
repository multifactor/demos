// Every word the demo's page shows. The approved words (#3777, screens
// 235-247, items 1 to 7 of the DEMOS spec) are used exactly. The ones marked
// DRAFT are for cases no screen drew; each is listed in the pull request.

export const WORDS = {
  name: "Hacker News Upvote Digest",
  summary: "Reads and summarizes the stories you upvoted on Hacker News.",
  connect: "Connect with Multifactor",
  code: "View the code",
  busy: "This demo is busy right now. Try again later.",
  /** DRAFT: a fault of the demo's own (its key, or what it asks for). */
  broken: "This demo isn’t working right now. Try again later.",
  /** Before a run that needs the robot check: Lite's own line for it
   *  (CHALLENGE_LINE, apps/lite, D973). */
  check: "A quick check is needed before you continue.",
  /** DRAFT: the robot check failed, or its script is blocked. */
  checkFailed:
    "The security check couldn’t load. Reload the page to try again.",

  doing: "What the agent is doing",
  did: "What the agent did",
  steps: {
    started: "Started a session",
    opened: "Opened your upvoted stories",
    reading: "Reading your upvoted stories...",
    /** DRAFT for 1: "Read 1 story". */
    read: (n: number) => (n === 1 ? "Read 1 story" : `Read ${n} stories`),
    wrote: "Wrote your digest",
    ended: "Ended the session",
    /** DRAFT: the agent could not finish (the browser failed, or the account
     *  was signed out of Hacker News). */
    stopped: "Stopped before it finished",
  },

  result: {
    label: "Result",
    title: "Your upvoted stories, in short",
    line: (read: number, mostComments: number) => {
      // DRAFT for fewer than five stories; the approved line otherwise.
      if (read === 0) return "The agent found no stories you upvoted.";
      if (read === 1)
        return `The agent read the last story you upvoted. It has ${comments(mostComments)}.`;
      const last =
        read >= 5
          ? "five"
          : (["", "", "two", "three", "four"][read] ?? String(read));
      return `The agent read the last ${read.toLocaleString("en-US")} stories you upvoted. The most discussed has ${comments(mostComments)}. These are the last ${last}.`;
    },
    meta: (points: number, n: number) =>
      `${plural(points, "point")} · ${comments(n)}`,
  },

  after: {
    title: "Sharing ends by itself",
    line: "This demo can read your account for one hour, and then its access ends. You can stop it sooner in Multifactor. Your Hacker News sign-in stays in your Multifactor account until you delete it there.",
    service: "Hacker News",
    level: "Read only",
    /** "Expires today at 3:41 PM"; DRAFT: "tomorrow" when the hour runs past
     *  midnight. */
    expires: (at: Date, now?: Date) => `Expires ${dayAndTime(at, now)}`,
    open: "Open Multifactor",
  },
} as const;

/** "today at 3:41 PM", or "tomorrow at 12:10 AM". */
function dayAndTime(at: Date, now: Date = new Date()): string {
  return `${sameDay(at, now) ? "today" : "tomorrow"} at ${at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
}

/** "1 point", "103 points": DRAFT for the singular. */
function plural(n: number, word: string): string {
  return `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
}

/** "21 comments", "1,184 comments", and DRAFT "1 comment". */
function comments(n: number): string {
  return plural(n, "comment");
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}
