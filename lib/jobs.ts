import { registerClientJobs } from './jobs/clientJobs.ts';
import { registerWorkerJobs } from './jobs/workerJobs.ts';
import { registerTeamJobs } from './jobs/teamJobs.ts';

export function registerAllJobs() {
  registerWorkerJobs();
  registerClientJobs();
  registerTeamJobs();
}
