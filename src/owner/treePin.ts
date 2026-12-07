import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '../lib/supabase/client';
import { isPin } from '../tree/pin';
import type { Result } from './photos';

const NOT_DIGITS = 'A PIN is 4 digits.';
const NOT_SAVED = 'Couldn’t save the PIN. Please try again.';

/** The owner's new PIN, typed twice in the drawer. */
export function checkNewPin(pin: string, again: string): { ok: true; pin: string } | { ok: false; message: string } {
  if (!isPin(pin)) return { ok: false, message: NOT_DIGITS };
  if (again === '') return { ok: false, message: 'Type the PIN again to confirm it.' };
  if (again !== pin) return { ok: false, message: 'The two PINs don’t match.' };
  return { ok: true, pin };
}

/** set_tree_pin failures (supabase/README.md) in words; never the raw error. */
export function setPinErrorMessage(error: { code?: string; message?: string }): string {
  return error.message === 'invalid_pin' ? NOT_DIGITS : NOT_SAVED;
}

/** Sets, changes or (null) removes the tree's PIN. Owner only (the RPC checks). Browser only by default. */
export async function setTreePin(treeId: string, pin: string | null, client: SupabaseClient = createClient()): Promise<Result<null>> {
  const { error } = await client.schema('christmas_tree').rpc('set_tree_pin', { tree_id: treeId, pin });
  if (error) {
    console.error(`could not set the PIN of tree ${treeId}`, error);
    return { ok: false, message: setPinErrorMessage(error) };
  }
  return { ok: true, value: null };
}
