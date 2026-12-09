'use client';

import { useRouter } from 'next/navigation';
import React, { useEffect, useRef, useState, useTransition } from 'react';
import { currentTheme } from '../config/theme';
import { recordEvent } from '../events/client';
import { PIN_LENGTH, pinNotice } from '../tree/pin';
import { forgetTreePin, submitTreePin } from '../tree/pinActions';
import { GLASS_PANEL } from './glass';
import GradientTitle from './GradientTitle';

const empty = () => Array.from({ length: PIN_LENGTH }, () => '');

/**
 * What a visitor sees of a tree with a PIN until they type the right one:
 * four digit boxes, nothing of the tree. Deliberately no 3D scene, photos,
 * video or tree fonts here; the page swaps this for the tree once the server
 * has the PIN (from the cookie the action sets).
 *
 * Records `pin_result` with the slug: `shown` when it is displayed, then
 * `ok`, `wrong` or `locked` for each try. Never the PIN or how many tries.
 */
export default function PinGate({
  slug,
  lockedUntil: initialLock,
  staleCookie = false,
}: {
  slug: string;
  /** The tree is locked after too many wrong tries, until then (ISO). */
  lockedUntil: string | null;
  /** The saved PIN no longer opens the tree: forget it. */
  staleCookie?: boolean;
}) {
  const router = useRouter();
  const [digits, setDigits] = useState(empty);
  const [wrong, setWrong] = useState(false);
  const [lockedUntil, setLockedUntil] = useState(initialLock);
  const [now, setNow] = useState(() => new Date());
  const [checking, startChecking] = useTransition();
  const boxes = useRef<(HTMLInputElement | null)[]>([]);

  const notice = pinNotice({ wrong, lockedUntil }, now);
  const locked = notice !== null && lockedUntil !== null && Date.parse(lockedUntil) > now.getTime();

  useEffect(() => {
    if (staleCookie) forgetTreePin(slug).catch(() => {});
  }, [slug, staleCookie]);

  // Once per mount, also under Strict Mode's double effect in development.
  const shown = useRef(false);
  useEffect(() => {
    if (shown.current) return;
    shown.current = true;
    recordEvent('pin_result', { result: 'shown' }, { slug });
  }, [slug]);

  // An iPhone's keyboard scrolls the page up to the boxes; the tree that replaces this page starts at the top.
  useEffect(() => () => window.scrollTo(0, 0), []);

  // While locked, keep the minutes current and open up again when the lock runs out.
  useEffect(() => {
    if (!lockedUntil) return;
    const tick = setInterval(() => setNow(new Date()), 5_000);
    return () => clearInterval(tick);
  }, [lockedUntil]);

  // Ready for typing: on arrival, after a wrong try (the boxes are disabled while checking) and when a lock ends.
  useEffect(() => {
    if (!locked && !checking) boxes.current[0]?.focus();
  }, [locked, checking]);

  const check = (pin: string) =>
    startChecking(async () => {
      const result = await submitTreePin(slug, pin);
      recordEvent('pin_result', { result: result.ok ? 'ok' : result.lockedUntil ? 'locked' : 'wrong' }, { slug });
      if (result.ok) {
        router.refresh();
        return;
      }
      setNow(new Date());
      setWrong(result.wrong);
      setLockedUntil(result.lockedUntil);
      setDigits(empty());
    });

  const fill = (index: number, typed: string) => {
    const next = [...digits];
    if (typed === '') {
      next[index] = '';
      setDigits(next);
      return;
    }
    const incoming = typed.replace(/[^0-9]/g, '');
    if (!incoming) return;
    // Typing over a box, or pasting the whole PIN into one.
    [...incoming].slice(0, PIN_LENGTH - index).forEach((d, k) => (next[index + k] = d));
    setDigits(next);
    setWrong(false);
    const filled = Math.min(index + incoming.length, PIN_LENGTH);
    if (next.every(Boolean)) {
      boxes.current[filled - 1]?.blur();
      check(next.join(''));
    } else {
      boxes.current[filled]?.focus();
    }
  };

  const onKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      e.preventDefault();
      const next = [...digits];
      next[index - 1] = '';
      setDigits(next);
      boxes.current[index - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      boxes.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < PIN_LENGTH - 1) {
      boxes.current[index + 1]?.focus();
    }
  };

  return (
    <main
      className="fixed inset-0 flex flex-col items-center justify-center px-6 text-center"
      style={{ background: currentTheme.background }}
    >
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-white/5 blur-[120px] rounded-full" />
      </div>
      <div className={`relative flex w-full max-w-sm flex-col items-center gap-6 rounded-3xl px-6 py-8 ${GLASS_PANEL}`}>
        <GradientTitle className="text-4xl sm:text-5xl">Merry Christmas</GradientTitle>
        <p className="font-light text-white/70">Enter the 4-digit PIN to open this tree.</p>
        <form
          className="flex gap-3"
          aria-label="PIN"
          onSubmit={(e) => {
            e.preventDefault();
            if (digits.every(Boolean) && !locked) check(digits.join(''));
          }}
        >
          {digits.map((d, i) => (
            <input
              key={i}
              ref={(el) => {
                boxes.current[i] = el;
              }}
              value={d}
              onChange={(e) => fill(i, (d && e.target.value.slice(1)) || e.target.value)}
              onKeyDown={(e) => onKeyDown(i, e)}
              onFocus={(e) => e.target.select()}
              disabled={locked || checking}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete={i === 0 ? 'one-time-code' : 'off'}
              maxLength={PIN_LENGTH}
              aria-label={`PIN digit ${i + 1} of ${PIN_LENGTH}`}
              aria-invalid={wrong || undefined}
              className={`h-16 w-14 rounded-2xl border bg-black/25 text-center text-3xl font-light text-white caret-[#FFD700] outline-none transition focus:border-[#FFD700] focus:bg-white/10 disabled:opacity-40 ${
                wrong ? 'border-[#ff9b9b]/70' : 'border-white/25'
              }`}
            />
          ))}
        </form>
        <div className="min-h-6 text-sm font-light">
          {checking ? (
            <p role="status" className="text-white/60">
              Checking…
            </p>
          ) : (
            <p role="alert" className="text-[#ffc9c9]">
              {notice}
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
