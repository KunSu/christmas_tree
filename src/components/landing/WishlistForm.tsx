'use client';

import React, { useState } from 'react';
import { createClient } from '../../lib/supabase/client';
import { recordEvent } from '../../events/client';
import { COUNTRIES } from '../../lib/countries';
import { GLASS_PILL } from '../glass';
import { WISHLIST_COPY } from './wishlistCopy';

const CHEVRON = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='%23ffffff' stroke-opacity='.6' stroke-width='2'%3E%3Cpath d='M5 8l5 5 5-5'/%3E%3C/svg%3E")`;

const FIELD =
  'h-11 w-full rounded-full border border-white/20 bg-white/10 px-4 text-base font-light text-white placeholder:text-white/40 backdrop-blur-md focus:border-white/50 focus:outline-none';

/**
 * The wish list form. Joining goes through the RPC join_wishlist; an email
 * that is already on the list gets the same answer as a new one. A filled
 * honeypot (a field people never see) is answered with the thanks and no
 * call, so a bot learns nothing. The database's throttle (wishlist_busy,
 * wishlist_full) gets one answer: try again in a minute.
 */
const THROTTLED = ['wishlist_busy', 'wishlist_full'];

export default function WishlistForm({ onDone, onClose }: { onDone?: () => void; onClose: () => void }) {
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'failed' | 'busy'>('idle');

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    if (String(data.get('website') ?? '') !== '') {
      setState('done');
      onDone?.();
      return;
    }
    setState('sending');
    const { error } = await createClient()
      .schema('christmas_tree')
      .rpc('join_wishlist', {
        first_name: String(data.get('first_name') ?? ''),
        last_name: String(data.get('last_name') ?? ''),
        email: String(data.get('email') ?? ''),
        country: String(data.get('country') ?? ''),
      });
    // Read the database's own error code before it turns into UI text.
    recordEvent('wishlist_result', {
      result: !error ? 'ok' : error.message === 'wishlist_busy' ? 'busy' : error.message === 'wishlist_full' ? 'full' : 'failed',
    });
    setState(!error ? 'done' : THROTTLED.includes(error.message) ? 'busy' : 'failed');
    if (!error) onDone?.();
  };

  if (state === 'done') {
    return (
      <div className="flex flex-col items-center gap-5">
        <p role="status" className="text-center text-base font-light leading-relaxed text-white/85">
          {WISHLIST_COPY.thanks}
        </p>
        <button type="button" onClick={onClose} className={`${GLASS_PILL} h-11 px-7 text-base`}>
          Close
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mx-auto flex w-full max-w-[420px] flex-col gap-3" aria-label="Wish list">
      <div className="grid grid-cols-2 gap-3">
        <input name="first_name" required maxLength={50} autoComplete="given-name" placeholder="First name" aria-label="First name" className={FIELD} />
        <input name="last_name" required maxLength={50} autoComplete="family-name" placeholder="Last name" aria-label="Last name" className={FIELD} />
      </div>
      <input name="email" type="email" required maxLength={254} autoComplete="email" placeholder="Email" aria-label="Email" className={FIELD} />
      <select
        name="country"
        required
        defaultValue=""
        autoComplete="country"
        aria-label="Country"
        className={`${FIELD} appearance-none bg-[length:1rem] bg-[position:right_1rem_center] bg-no-repeat invalid:text-white/40 [&>option]:bg-[#06251c] [&>option]:text-white`}
        style={{ backgroundImage: CHEVRON }}>
        <option value="" disabled>
          Select your country
        </option>
        {COUNTRIES.map((c) => (
          <option key={c.code} value={c.code}>
            {c.name}
          </option>
        ))}
      </select>
      {/* Honeypot: off screen, out of the tab order and hidden from screen readers. */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <input name="website" tabIndex={-1} autoComplete="off" />
      </div>
      <button type="submit" disabled={state === 'sending'} className={`${GLASS_PILL} h-11 px-7 text-base disabled:opacity-70`}>
        {state === 'sending' ? 'Joining…' : 'Join the wish list'}
      </button>
      {(state === 'failed' || state === 'busy') && (
        <p role="alert" className="text-center text-sm font-light text-[#ffb4a8]">
          {state === 'busy' ? WISHLIST_COPY.busy : WISHLIST_COPY.failed}
        </p>
      )}
    </form>
  );
}
