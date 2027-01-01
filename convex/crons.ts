import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("expire stale signals", { minutes: 5 }, internal.maintenance.expireSignals, {});
crons.interval("DCA cycle: crypto", { hours: 1 }, internal.cycle.refreshCrypto, {});
crons.interval("DCA cycle: US and NSE stocks", { hours: 1 }, internal.cycle.refreshStocks, {});
// Every morning at 08:00 in Nairobi (05:00 UTC, no daylight saving). The owner asked for 8:00 exactly, so these do sit on the hour.
crons.daily("markets and plans, 8am", { hourUTC: 5, minuteUTC: 0 }, internal.plans.remind, {});
crons.daily("morning brief: send, 8am", { hourUTC: 5, minuteUTC: 0 }, internal.brief.send, {});
// Made beforehand so it is ready. The second run does nothing if the first worked.
crons.daily("morning brief: prepare", { hourUTC: 4, minuteUTC: 40 }, internal.brief.prepare, {});
crons.daily("morning brief: prepare again", { hourUTC: 4, minuteUTC: 52 }, internal.brief.prepare, {});
// Central banks publish at different times of day, so new exchange rates are looked for around the clock.
crons.interval("exchange rates", { minutes: 15 }, internal.fx.refresh, {});
crons.interval("data health", { hours: 6 }, internal.cycle.health, {});
crons.daily("prune old candles", { hourUTC: 2, minuteUTC: 17 }, internal.maintenance.pruneCandles, {});

crons.daily("prune old notifications", { hourUTC: 2, minuteUTC: 41 }, internal.notifications.prune, {});

export default crons;
