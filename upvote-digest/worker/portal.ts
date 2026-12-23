// What the demo asks for: Hacker News, Read only, for one hour (R5
// demo-what's guards: "the least access the site has, and for one hour").

import type { CreatedPortal, Multifactor } from "multifactor";

export const DEMO_SERVICE = "news.ycombinator.com";
export const SHARE_FOR_MS = 60 * 60 * 1000;

export function makePortal(
  mf: Multifactor,
  now = Date.now()
): Promise<CreatedPortal> {
  return mf.portals.create({
    services: [DEMO_SERVICE],
    access: "read_only",
    expires_at: new Date(now + SHARE_FOR_MS).toISOString(),
  });
}
