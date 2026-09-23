import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';

const crons = cronJobs();

// Govee hygrometer: 10-minute polling stays far below the 30 req/min/device limit.
crons.interval('poll govee hygrometer', { minutes: 10 }, internal.govee.poll, {});

// Check-ins are generated server-side so pushes arrive even on days the app is never opened.
crons.interval('ensure today\'s check-ins', { minutes: 30 }, internal.checkins.ensureToday, {});

export default crons;
