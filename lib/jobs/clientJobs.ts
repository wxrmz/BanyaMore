import { announcePosts, runWatches } from '../clientAlerts.ts';
import { registerJob } from '../scheduler.ts';
import { runWindowJob } from '../clientWindows.ts';
import { runDueNotifications } from '../clientNotifications.ts';

export function registerClientJobs() {
  registerJob('client-app:watch', 15_000, runWatches);
  registerJob('client-app:publish', 15_000, announcePosts);
  registerJob('client-app:free-windows', 3 * 60_000, runWindowJob);
  registerJob('client-app:scheduled-notifications', 60_000, () => runDueNotifications());
}
