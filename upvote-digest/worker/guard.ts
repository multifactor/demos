// A day's counts (#3777, R5 demo-what; #5691, D1323), in one Durable Object
// named `day:<YYYY-MM-DD>` (UTC), so every count is exact: the runs each
// browser has started, and the runs started from each network address, kept as
// a hash of the address and the day, never the address itself. No count stops
// a run: past its number, each further run passes the robot check first. The
// object forgets the day an hour after it ends.

import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";

/** Runs in a day before each further one needs the robot check: of one
 *  browser, and from one network address. */
export const RUNS_BEFORE_CHECK = { browser: 3, address: 10 };

const DAY_MS = 24 * 60 * 60 * 1000;

/** Today's name for the day's object, and when it can be forgotten. */
export function today(now = Date.now()): { name: string; forgetAt: number } {
  const start = now - (now % DAY_MS);
  return {
    name: `day:${new Date(start).toISOString().slice(0, 10)}`,
    forgetAt: start + DAY_MS + 60 * 60 * 1000,
  };
}

export class DemoGuard extends DurableObject<Env> {
  /** The count under `key` today. */
  async count(key: string): Promise<number> {
    return (await this.ctx.storage.get<number>(key)) ?? 0;
  }

  /** Adds one to the count under `key`. */
  async add(key: string, forgetAt: number): Promise<void> {
    await this.ctx.storage.put(key, (await this.count(key)) + 1);
    await this.ctx.storage.setAlarm(forgetAt);
  }

  override async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}
