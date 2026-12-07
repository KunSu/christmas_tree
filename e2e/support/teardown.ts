import { deleteRunOwners } from './auth';

/** After the whole run: the throwaway owners the workers kept for reuse go. */
export default async function globalTeardown() {
  await deleteRunOwners();
}
