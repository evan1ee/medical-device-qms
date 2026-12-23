import { ensure, isTestInstallation, type Db } from '@qms/kernel';

/** No agent gets anything from an installation for official records until OD-7 is settled (AIW-9). The database refuses it too. */
export async function ensureAgentsAllowed(db: Db): Promise<void> {
  ensure(await isTestInstallation(db), 'agents work only on a test installation, because the company has not yet settled its rules for giving them real data', 'AIW-9');
}
