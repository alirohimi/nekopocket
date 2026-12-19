import { useRef, useState } from 'react';
import { IClose, IPlus, IScan } from '../icons';
import { CoachView } from '../views/CoachView';
import { ErrorBoundary } from './ErrorBoundary';
import { ToastProvider } from './Toast';
import type { ExpenseShortcut } from '../views/ExpensesView';

export function FloatingAgent({ onCapture }: { onCapture: (mode: ExpenseShortcut['mode']) => void }) {
  const [visited, setVisited] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  const launch = () => {
    if (dialog.current?.open) return;
    dialog.current?.showModal();
    closeButton.current?.focus();
    setVisited(true);
  };
  const close = () => {
    dialog.current?.close();
    launcher.current?.focus();
  };

  const capture = (mode: ExpenseShortcut['mode']) => {
    dialog.current?.close();
    onCapture(mode);
  };

  return (
    <>
      <button
        ref={launcher}
        type="button"
        className="agent-launcher"
        aria-label="Ask Neko: open NekoPocket Agent"
        aria-haspopup="dialog"
        onClick={launch}
      >
        <img src={`${import.meta.env.BASE_URL}nekopocket-chat-cat.svg`} width="38" height="38" alt="" />
        <span className="agent-launcher-label">Ask Neko</span>
      </button>
      <dialog
        ref={dialog}
        className={`agent-dialog${expanded ? ' expanded' : ''}`}
        aria-label="NekoPocket Agent"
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
          <ToastProvider><ErrorBoundary context="NekoPocket Agent"><CoachView compact /></ErrorBoundary></ToastProvider>
        )}
      </dialog>
    </>
  );
}
