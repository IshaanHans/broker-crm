/**
 * The nightly demo reset (DEMO_DAILY_RESET=true). The API scales to zero, so nothing runs at
 * midnight: instead the first signed-in request of each Sydney day puts the leads back to a fresh
 * sample, dated from today, before it is answered. Their activity and saved AI summaries go with
 * them. Accounts, AI usage counts and saved pipeline questions are left alone.
 */
import { generateSampleLeads } from '../shared/sampleLeads';
import type { Db } from './db/client';
import { demoResets } from './db/schema';
import { replaceLeads } from './leads';

const SYDNEY_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit' });

/** The date in Sydney as YYYY-MM-DD (the server's own clock is UTC on Azure). */
export function sydneyDay(now: Date): string {
  return SYDNEY_DAY.format(now);
}

/**
 * Resets the leads if that hasn't been done yet today (Sydney time). Returns true if it reset.
 * Today's row and the new leads are saved in one transaction: a second request at the same time
 * waits on the row, then finds it there; a failed reset leaves neither, so the next request retries.
 */
export async function resetIfNewDay(db: Db, now: Date): Promise<boolean> {
  return db.transaction(async (tx) => {
    const claimed = await tx.insert(demoResets).values({ day: sydneyDay(now) }).onConflictDoNothing().returning();
    if (!claimed.length) return false;
    await replaceLeads(tx, generateSampleLeads({ asOf: now }));
    return true;
  });
}

export type DemoReset = (db: Db, now: Date) => Promise<void>;

/**
 * The reset as the API uses it. It remembers the day it last checked, so after the first request
 * of a day it costs nothing; requests arriving together share one check.
 */
export function dailyDemoReset(): DemoReset {
  let checkedDay = '';
  let running: { day: string; done: Promise<void> } | null = null;
  return (db, now) => {
    const day = sydneyDay(now);
    if (checkedDay === day) return Promise.resolve();
    if (running?.day === day) return running.done;
    const done = resetIfNewDay(db, now)
      .then((reset) => {
        checkedDay = day;
        if (reset) console.log(`Demo data reset to the sample leads for ${day}.`);
      })
      .finally(() => {
        running = null;
      });
    running = { day, done };
    return done;
  };
}
