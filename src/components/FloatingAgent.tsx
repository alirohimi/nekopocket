import { useEffect, useRef, useState } from 'react';
import './floating-agent-presence.css';
import type { NekoPresence } from './nekoPresence';
import { IClose, IPlus, IScan } from '../icons';
import { CoachView } from '../views/CoachView';
import { ErrorBoundary } from './ErrorBoundary';
import { ToastProvider } from './Toast';
import type { ExpenseShortcut } from '../views/ExpensesView';

export function FloatingAgent({ onCapture }: { onCapture: (mode: ExpenseShortcut['mode']) => void }) {
  const [visited, setVisited] = useState(false);
  const [presence, setPresence] = useState<NekoPresence>('limited');
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  const offline = !online || presence === 'offline';
  const live = !offline && presence === 'live';
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  // Safari can open the keyboard without shrinking the layout viewport.
  // Size the mobile sheet to the visible viewport rather than burying the composer.
  useEffect(() => {
    const panel = dialog.current;
    const viewport = window.visualViewport;
    if (!open || !panel || !viewport) return;
    const syncBounds = () => {
      const occludedBottom = Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop));
      panel.style.setProperty('--agent-visible-height', `${Math.round(viewport.height)}px`);
      panel.style.setProperty('--agent-keyboard-inset', `${occludedBottom}px`);
    };
    syncBounds();
    viewport.addEventListener('resize', syncBounds);
    viewport.addEventListener('scroll', syncBounds);
    return () => {
      viewport.removeEventListener('resize', syncBounds);
      viewport.removeEventListener('scroll', syncBounds);
      panel.style.removeProperty('--agent-visible-height');
      panel.style.removeProperty('--agent-keyboard-inset');
    };
  }, [open]);

  const launch = () => {
    if (dialog.current?.open) return;
    dialog.current?.showModal();
    closeButton.current?.focus();
    setVisited(true);
    setOpen(true);
  };
  const close = () => {
    dialog.current?.close();
    setOpen(false);
    launcher.current?.focus();
  };

  const capture = (mode: ExpenseShortcut['mode']) => {
    dialog.current?.close();
    setOpen(false);
    onCapture(mode);
  };

  return (
    <>
      <button
        ref={launcher}
        type="button"
        className="agent-launcher"
        aria-label="Ask Neko: open NekoPocket Agent"
        aria-description={offline ? 'Offline. On-device answers still available.' : undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={launch}
      >
        <img src={`${import.meta.env.BASE_URL}nekopocket-chat-cat.svg`} width="38" height="38" alt="" />
        <span className="agent-launcher-label">
          <span className="agent-launcher-live" aria-hidden="true" title={live ? 'AI replied in the last minute' : undefined} data-verified={live || undefined}>
            {live && <span className="agent-ai-dot" />}Live chat{offline && ' · Offline'}
          </span>
          <strong>Ask Neko</strong>
        </span>
      </button>
      <dialog
        ref={dialog}
        className={`agent-dialog${expanded ? ' expanded' : ''}`}
        aria-label="NekoPocket Agent"
        onClose={() => { if (!dialog.current?.open) setOpen(false); }}
        onCancel={(event) => { event.preventDefault(); close(); }}
      >
        <div className="agent-dialog-bar">
          <div className="agent-quick-actions" role="group" aria-label="Expense shortcuts">
            <button className="agent-shortcut" type="button" onClick={() => capture('ocr')}>
              <IScan size={17} /> <span>Scan receipt</span>
            </button>
            <button className="agent-shortcut" type="button" onClick={() => capture('manual')}>
              <IPlus size={17} /> <span>Log expense</span>
            </button>
          </div>
          <button type="button" className="gem-icon-btn agent-expand"
            aria-label={expanded ? 'Collapse chat' : 'Expand chat'}
            title={expanded ? 'Collapse chat' : 'Expand chat'}
            onClick={() => setExpanded(current => !current)}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
              strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={expanded ? 'M5 9h4V5m10 4h-4V5M5 15h4v4m10-4h-4v4' : 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5'} />
            </svg>
          </button>
          <button ref={closeButton} type="button" className="gem-icon-btn"
            aria-label="Close NekoPocket Agent" onClick={close}>
            <IClose size={20} />
          </button>
        </div>
        {visited && (
          <ToastProvider><ErrorBoundary context="NekoPocket Agent" className="agent-dialog-body"><CoachView compact onPresenceChange={setPresence} /></ErrorBoundary></ToastProvider>
        )}
      </dialog>
    </>
  );
}
