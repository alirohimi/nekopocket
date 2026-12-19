import { useRef, useState } from 'react';
import { IClose } from '../icons';
import { CoachView } from '../views/CoachView';
import { ErrorBoundary } from './ErrorBoundary';
import { ToastProvider } from './Toast';

export function FloatingAgent() {
  const [visited, setVisited] = useState(false);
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

  return (
    <>
      <button
        ref={launcher}
        type="button"
        className="agent-launcher"
        aria-label="Open NekoPocket Agent"
        aria-haspopup="dialog"
        onClick={launch}
      >
        <img src={`${import.meta.env.BASE_URL}nekopocket-chat-cat.svg`} width="38" height="38" alt="" />
      </button>
      <dialog
        ref={dialog}
        className="agent-dialog"
        aria-label="NekoPocket Agent"
        onCancel={(event) => { event.preventDefault(); close(); }}
      >
        <div className="agent-dialog-bar">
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
