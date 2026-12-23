// The digest: plain counting over the stories the agent read (R6 ship-demos:
// "the results are plain counting, with no model's words").

import type { Story } from "./reader";

/** How many of the newest stories the result lists. */
export const SHOWN = 5;

export interface Digest {
  /** How many upvoted stories the agent read. */
  read: number;
  /** The most comments any of them has. */
  mostComments: number;
  /** The newest few, newest first. */
  stories: Story[];
}

export function digest(stories: readonly Story[]): Digest {
  return {
    read: stories.length,
    mostComments: stories.reduce((most, s) => Math.max(most, s.comments), 0),
    stories: stories.slice(0, SHOWN).map(s => ({ ...s })),
  };
}
