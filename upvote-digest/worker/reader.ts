// The reader: what the agent takes from Hacker News's pages. Plain code that
// reads the page's HTML, and nothing else: no model writes any of it.
//
// It keeps only what the result shows, each story's title, points, and
// comments. It never keeps a link, an id, a user's name, or anything from a
// vote link (which carries the account's own token).

/** One upvoted story, as the result shows it. */
export interface Story {
  title: string;
  points: number;
  comments: number;
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/** HTML text as a person reads it: its entities decoded, its spaces joined. */
export function textOf(html: string): string {
  return html
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
      if (name[0] === "#") {
        const code =
          name[1] === "x" || name[1] === "X"
            ? parseInt(name.slice(2), 16)
            : parseInt(name.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : whole;
      }
      return ENTITIES[name.toLowerCase()] ?? whole;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** The signed-in person's user name, from the top bar's `#me` link, or null
 *  when nobody is signed in. Only the agent uses it, to open their page. */
export function signedInUser(html: string): string | null {
  const me = /<a\b[^>]*\bid=["']me["'][^>]*>([\s\S]*?)<\/a>/i.exec(html);
  if (!me) return null;
  const name = textOf(me[1]!);
  // Hacker News user names: letters, digits, dashes, and underscores.
  return /^[A-Za-z0-9_-]{1,32}$/.test(name) ? name : null;
}

/** A count in a line such as "103 points" or "1,184 comments"; "discuss" and
 *  a missing line are 0. */
function count(text: string | undefined): number {
  const digits = /(\d[\d,]*)/.exec(text ?? "");
  return digits ? Number(digits[1]!.replaceAll(",", "")) : 0;
}

/**
 * The stories on one page of Hacker News's list of upvoted stories
 * (`/upvoted?id=<user>`), newest upvote first, as the page lists them. Each
 * story is a `tr.athing` row with its title, then a row with its subtext: the
 * score (none for a job post) and the comments link ("discuss" for none).
 */
export function readStories(html: string): Story[] {
  const stories: Story[] = [];
  const rows = html.split(/<tr\b(?=[^>]*\bclass=["'][^"']*\bathing\b)/i);
  // rows[0] is the page before the first story.
  for (const row of rows.slice(1)) {
    const titleLine =
      /<span\b[^>]*\bclass=["']titleline["'][^>]*>\s*<a\b[^>]*>([\s\S]*?)<\/a>/i.exec(
        row
      );
    if (!titleLine) continue;
    const title = textOf(titleLine[1]!);
    if (title === "") continue;
    // The story's own subtext, before the next story's row.
    const subtext =
      /<td\b[^>]*\bclass=["']subtext["'][^>]*>([\s\S]*?)<\/td>/i.exec(
        row
      )?.[1] ?? "";
    const score =
      /<span\b[^>]*\bclass=["']score["'][^>]*>([\s\S]*?)<\/span>/i.exec(
        subtext
      )?.[1];
    const links = [...subtext.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)].map(
      link => textOf(link[1]!)
    );
    const comments = links.find(text =>
      /^(\d[\d,]*\s+comments?|discuss)$/i.test(text)
    );
    stories.push({
      title,
      points: count(score === undefined ? undefined : textOf(score)),
      comments: count(comments),
    });
  }
  return stories;
}
