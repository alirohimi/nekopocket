// ============================================================================
// SignOutButton — topbar sign-out with the same two-tap arm/confirm idiom as
// DelButton (first tap arms for 2.5s, second confirms). Sign-out discards the
// in-memory vault key, so a stray tap in the header must not end the session.
// The button disarms before firing so a rapid double-tap calls back once.
// ============================================================================

import { useEffect, useRef, useState } from 'react';
import { IExit } from '../icons';

export function SignOutButton({ onSignOut }: { onSignOut: () => void }) {
  const [armed, setArmed] = useState(false);
  const timer = useRef<number>(0);

  useEffect(() => {
    if (!armed) return;
    timer.current = window.setTimeout(() => setArmed(false), 2500);
    return () => window.clearTimeout(timer.current);
  }, [armed]);

  return (
    <button
      type="button"
      className={`signoutbtn${armed ? ' armed' : ''}`}
      title={armed ? 'Tap again' : 'Sign out'}
      aria-label={armed ? 'Confirm: sign out' : 'Sign out'}
      onClick={() => {
        if (!armed) {
          setArmed(true);
          return;
        }
        setArmed(false);
        onSignOut();
      }}
    >
      <IExit size={16} />
      <span className="so-label">{armed ? 'Tap again' : 'Sign out'}</span>
    </button>
  );
}
