import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("expire stale signals", { minutes: 5 }, internal.maintenance.expireSignals, {});
crons.daily("prune old candles", { hourUTC: 2, minuteUTC: 17 }, internal.maintenance.pruneCandles, {});

crons.daily("prune old notifications", { hourUTC: 2, minuteUTC: 41 }, internal.notifications.prune, {});

export default crons;
