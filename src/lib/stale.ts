import { DAY_MS } from "../utility/constance";
import { StaleInfo, StaleInput } from "../utility/types";

/**
 * "Forgotten deal" rule. Pure functions only (no database), so it is trivial to test.
 *
 * An OPEN deal (not Won / Lost) is stale when BOTH are true for `thresholdDays` days:
 *   - it has not moved to another stage, and
 *   - nobody contacted the customer (call / note / email / message; system events do NOT count).
 * So a deal that sits in "Proposal" for 10 days but was called yesterday is NOT stale.
 */


export function computeStale(i: StaleInput, now: Date = new Date()): StaleInfo {
  const n = now.getTime();
  const lastTouch = i.lastContactAt && i.lastContactAt > i.stageChangedAt ? i.lastContactAt : i.stageChangedAt;
  return {
    daysInStage: Math.max(0, Math.floor((n - i.stageChangedAt.getTime()) / DAY_MS)),
    daysSinceContact: i.lastContactAt ? Math.max(0, Math.floor((n - i.lastContactAt.getTime()) / DAY_MS)) : null,
    isStale: i.isOpen && n - lastTouch.getTime() >= i.thresholdDays * DAY_MS,
    staleThresholdDays: i.thresholdDays
  };
}
