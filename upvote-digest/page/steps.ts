// The agent's steps as the page lists them: newest first, the newest
// marked while the agent works (238), and none marked once it has finished
// (247).

import type { Step } from "../worker/agent";
import { WORDS } from "./words";

export function stepText(step: Step): string {
  switch (step.id) {
    case "read":
      return WORDS.steps.read(step.n);
    default:
      return WORDS.steps[step.id];
  }
}

export function stepLines(
  steps: readonly Step[],
  working: boolean
): { text: string; now: boolean }[] {
  return [...steps]
    .reverse()
    .map((step, i) => ({ text: stepText(step), now: working && i === 0 }));
}
