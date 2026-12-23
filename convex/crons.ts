import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("expire stale signals", { minutes: 5 }, internal.maintenance.expireSignals, {});
crons.interval("DCA cycle: crypto", { hours: 1 }, internal.cycle.refreshCrypto, {});
crons.interval("DCA cycle: US and NSE stocks", { hours: 1 }, internal.cycle.refreshStocks, {});
crons.weekly("DCA plan reminder", { dayOfWeek: "monday", hourUTC: 5, minuteUTC: 12 }, internal.plans.remind, {}); // 08:12 in Nairobi
crons.interval("data health", { hours: 6 }, internal.cycle.health, {});
crons.daily("prune old candles", { hourUTC: 2, minuteUTC: 17 }, internal.maintenance.pruneCandles, {});

crons.daily("prune old notifications", { hourUTC: 2, minuteUTC: 41 }, internal.notifications.prune, {});

export default crons;
