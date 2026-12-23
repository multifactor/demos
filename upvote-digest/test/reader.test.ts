/**
 * @jest-environment node
 */
// The reader and the digest on a sanitized copy of Hacker News's upvoted
// stories page (test/upvoted.html: Hacker News's own markup, made-up stories
// and user, every vote link's token zeros). #3777, lane DEMOS: "Reader tests.
// Use a sanitized upvoted-stories page. Verify the digest and count and that
// no account data or result leaks between runs."
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { digest } from "../worker/digest";
import { readStories, signedInUser, textOf } from "../worker/reader";
import { WORDS } from "../page/words";

const page = readFileSync(join(__dirname, "upvoted.html"), "utf8");

describe("the reader, on Hacker News's upvoted stories page", () => {
  const stories = readStories(page);

  it("reads every story on the page, newest upvote first, with its title, points, and comments", () => {
    expect(stories).toHaveLength(29);
    expect(stories.slice(0, 5)).toEqual([
      {
        title:
          "CVE-2026-146431: Dropbear SSH Timing Leak Allows Extraction of Ecdsa Private Key",
        points: 103,
        comments: 21,
      },
      { title: "Why I Am Leaving Canonical", points: 157, comments: 33 },
      {
        title:
          "Linux for M4 Macs with Vulkan 1.4; M5 Launch Imminent; Gravity Linux Release",
        points: 383,
        comments: 176,
      },
      {
        title: "A small compiler for a toy language, in 500 lines",
        points: 15,
        comments: 2,
      },
      {
        title: "Ask HN: What are you working on? (December 2026)",
        points: 168,
        comments: 575,
      },
    ]);
  });

  it("decodes the page's entities, as a person reads the title", () => {
    const titles = stories.map(s => s.title);
    expect(titles).toContain(
      "The SØPHIA Android app can spot undercover cop cars using WiFi and Bluetooth"
    );
    expect(titles).toContain(
      "AI agent cracks HDMI's HDCP 2.x encryption with keys from 303 monitors"
    );
    expect(titles).toContain("Show HN: Q&A over a tiny database in one file");
    expect(titles).toContain(
      "<blink> is back, and other stories from the 1990s web"
    );
  });

  it('counts thousands, one comment, and "discuss" (none)', () => {
    const by = (title: string) => stories.find(s => s.title === title)!;
    expect(by("Ask HN: What are you optimistic about?")).toEqual({
      title: "Ask HN: What are you optimistic about?",
      points: 1302,
      comments: 1184,
    });
    expect(by("Show HN: Multiplayer chess in the terminal").comments).toBe(1);
    expect(by("Why the bus is late")).toEqual({
      title: "Why the bus is late",
      points: 1,
      comments: 0,
    });
  });

  it("keeps nothing of the account: no user name, no vote token, no link", () => {
    const kept = JSON.stringify(stories);
    expect(kept).not.toContain("priya_s");
    expect(kept).not.toContain("0".repeat(40));
    expect(kept).not.toMatch(/auth|https?:|item\?id|example_\d/);
    for (const story of stories)
      expect(Object.keys(story).sort()).toEqual([
        "comments",
        "points",
        "title",
      ]);
  });

  it("finds the signed-in person's name in the top bar, and none on a signed-out page", () => {
    expect(signedInUser(page)).toBe("priya_s");
    expect(
      signedInUser(
        page.replace(
          /<a id="me"[\s\S]*?<\/a>/,
          '<a href="login?goto=news">login</a>'
        )
      )
    ).toBeNull();
  });

  it("reads no stories from a page that has none", () => {
    expect(readStories("<html><body><table></table></body></html>")).toEqual(
      []
    );
  });
});

describe("the digest: plain counting", () => {
  it("counts what the agent read, the most comments, and lists the last five, as the approved result says", () => {
    const result = digest(readStories(page));
    expect(result.read).toBe(29);
    expect(result.mostComments).toBe(1184);
    expect(result.stories.map(s => s.title)).toEqual([
      "CVE-2026-146431: Dropbear SSH Timing Leak Allows Extraction of Ecdsa Private Key",
      "Why I Am Leaving Canonical",
      "Linux for M4 Macs with Vulkan 1.4; M5 Launch Imminent; Gravity Linux Release",
      "A small compiler for a toy language, in 500 lines",
      "Ask HN: What are you working on? (December 2026)",
    ]);
    expect(WORDS.result.line(result.read, result.mostComments)).toBe(
      "The agent read the last 29 stories you upvoted. The most discussed has 1,184 comments. These are the last five."
    );
    expect(
      result.stories.map(s => WORDS.result.meta(s.points, s.comments))
    ).toEqual([
      "103 points · 21 comments",
      "157 points · 33 comments",
      "383 points · 176 comments",
      "15 points · 2 comments",
      "168 points · 575 comments",
    ]);
    expect(WORDS.steps.read(result.read)).toBe("Read 29 stories");
  });

  it("is each run's own: a second page's digest holds none of the first's stories", () => {
    const first = digest(readStories(page));
    const other = page
      .replaceAll("CVE-2026-146431", "Another story")
      .replace(/<tr class=["']athing[\s\S]*$/, "</table></body></html>");
    const second = digest(readStories(other));
    expect(second).toEqual({ read: 0, mostComments: 0, stories: [] });
    // The first run's digest is untouched by the second, and shares nothing
    // with it: each is a new object.
    expect(first.read).toBe(29);
    expect(first.stories[0]).not.toBe(readStories(page)[0]);
  });

  it("textOf reads a fragment as text", () => {
    expect(textOf("21&nbsp;comments")).toBe("21 comments");
    expect(textOf("<b>Hacker</b>  News")).toBe("Hacker News");
  });
});
