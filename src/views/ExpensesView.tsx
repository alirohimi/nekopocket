// ============================================================================
// Expenses — capture pipeline (manual + OCR) + list + auto-categorize.
//
// Mirrors the iOS modules:
//   - "manual" = the Apple Pay automation path (merchant + amount + currency).
//   - "ocr"    = the QR/e-wallet screenshot path (image -> Tesseract).
// Capture uses on-device parsing and dictionary categorization.
// ============================================================================

import { useEffect, useMemo, useRef, useState } from 'react';
import { useVaultStore } from '../store/store';
import { useToast } from '../components/Toast';
import { DelButton } from '../components/DelButton';
import { fxService } from '../services';
import {
  parseReceipt,
  extractPdfText,
  parseStatementText,
  statementDefaultExclusions,
  type ParsedStatementLine,
} from '../services';
import { CURRENCIES, currencyInfo, formatMoney } from '../domain/enums';
import { IReceipt, IScan, ICheck, ISearch, IFilter } from '../icons';
import { statementTextDigest, uniqueStatementMatches, commitReviewedStatement, type ReviewedStatementRow } from '../domain/expenseReconcile';
import { ExpenseCaptureInbox } from '../components/ExpenseCaptureInbox';
import { sortExpenses, type SortKey, type SortDir } from './expensesSort';
import { SpendingBreakdown } from '../components/SpendingBreakdown';
import { ThemedSelect } from '../components/ThemedSelect';
import { TransactionForm, type TransactionDraft } from '../components/TransactionForm';
import type { PendingImport } from '../domain/types';

/** Task 007: direction-toggle chip label, keyed to the active sort key so the
 *  text is never misleading (e.g. "A → Z" on the date key). One concise
 *  label per (key, direction) pair. */
const DIR_LABELS: Record<SortKey, Record<SortDir, string>> = {
  date: { desc: 'Newest first', asc: 'Oldest first' },
  amount: { desc: 'High to low', asc: 'Low to high' },
  merchant: { desc: 'Z → A', asc: 'A → Z' },
  category: { desc: 'Z → A', asc: 'A → Z' },
};

type CaptureTab = 'manual' | 'ocr' | 'pdf' | 'inbox';
export type ActivityEntry = CaptureTab | 'history';
export type ExpenseShortcut = { mode: 'manual' | 'ocr' };

export function ExpensesView({ initialCapture = 'manual', shortcut }: { initialCapture?: ActivityEntry; shortcut?: ExpenseShortcut }) {
  const store = useVaultStore();
  const { toast } = useToast();
  const { vault } = store;
  if (!vault) return null;
  const base = vault.prefs.baseCurrency;
  const sym = currencyInfo(base).symbol;

  const [captureTab, setCaptureTab] = useState<CaptureTab>(initialCapture === 'history' ? 'manual' : vault.pendingImport ? 'pdf' : initialCapture);
  const historyRef = useRef<HTMLHeadingElement>(null);
  const captureRef = useRef<HTMLDivElement>(null);
  const focusedShortcut = useRef<ExpenseShortcut>();
  useEffect(() => {
    if (initialCapture === 'history') historyRef.current?.focus();
  }, [initialCapture]);

  useEffect(() => {
    if (!shortcut || focusedShortcut.current === shortcut) return;
    if (captureTab !== shortcut.mode) {
      setCaptureTab(shortcut.mode);
      return;
    }
    const selector = shortcut.mode === 'ocr' ? '[data-receipt-picker]' : 'input[type="number"]';
    const destination = captureRef.current?.querySelector<HTMLElement>(selector);
    if (destination) {
      destination.focus();
      focusedShortcut.current = shortcut;
    }
  }, [captureTab, shortcut]);

  // Receipt capture populates the same form used for typed entries.
  const fileRef = useRef<HTMLInputElement>(null);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrProgress, setOcrProgress] = useState<number | null>(null);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrResult, setOcrResult] = useState<TransactionDraft | null>(null);
  const [receiptDraft, setReceiptDraft] = useState<{ version: number; fields: TransactionDraft }>();

  // ---- multi-select delete state (History). Two-tap armed delete reuses the
  //      same pattern as single-row DelButton so a mass delete is never
  //      accidental. Selection is a Set of ids so it survives filtering
  //      (Task 003 removed the old 60-row display cap; the list now renders
  //      the full filtered set).
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkArmed, setBulkArmed] = useState(false);
  const bulkTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!bulkArmed) return;
    bulkTimer.current = setTimeout(() => setBulkArmed(false), 2500);
    return () => { if (bulkTimer.current) clearTimeout(bulkTimer.current); };
  }, [bulkArmed]);

  // Drop any selected ids that no longer exist (a row was deleted out-of-band).
  useEffect(() => {
    setSelected((prev) => {
      const ids = new Set(vault.expenses.map((e) => e.id));
      const next = new Set([...prev].filter((id) => ids.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [vault.expenses]);

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => {
    // Toggle: if every visible (filtered) row is already picked, tapping
    // clears the whole selection; otherwise select everything visible.
    // (The previous "early return when all selected" meant the button read
    // as broken.) Operates on `visible` so bulk-delete respects filters.
    const allVisiblePicked =
      visible.length > 0 && visible.every((e) => selected.has(e.id));
    setSelected(allVisiblePicked ? new Set() : new Set(visible.map((e) => e.id)));
  };

  const clearSelection = () => {
    if (selected.size === 0) return;
    setSelected(new Set());
    setBulkArmed(false);
  };

  const bulkDelete = () => {
    const count = selected.size;
    if (count === 0) return;
    store.deleteExpenses([...selected]);
    setSelected(new Set());
    setBulkArmed(false);
    toast(`Deleted ${count} row${count === 1 ? '' : 's'}.`);
  };

  const selectedTotal = useMemo(
    () => [...selected].reduce((sum, id) => {
      const e = vault.expenses.find((x) => x.id === id);
      return sum + (e ? e.baseAmount : 0);
    }, 0),
    [selected, vault.expenses],
  );

  const sorted = useMemo(
    () => [...vault.expenses].sort((a, b) => b.timestamp - a.timestamp),
    [vault.expenses],
  );

  // ---- History filters + search (session-only, compose with AND) ----------
  type HistRange = 'all' | 'month' | '30d' | '90d';
  type HistType = 'all' | 'expense' | 'income';
  const [q, setQ] = useState('');
  const [catF, setCatF] = useState<string>('all'); // category name or 'all'
  const [rangeF, setRangeF] = useState<HistRange>('all');
  const [typeF, setTypeF] = useState<HistType>('all');
  // Task 007 — History sort control. Session-only (like the filters above):
  // the resting state is date-descending (newest first), which is exactly the
  // pre-Task 007 hardcoded behaviour, so an untouched list looks unchanged.
  type SortKeyT = SortKey;
  const [sortKey, setSortKey] = useState<SortKeyT>('date');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  // Collapsible filter bar: closed by default on mobile, force-open whenever
  // a filter/search is active (a closed bar with an active filter would be
  // confusing — the "Showing X of Y" + "clear filters" already signals state).
  const [filtersOpen, setFiltersOpen] = useState(false);

  const rangeStart = useMemo(() => {
    if (rangeF === 'month') {
      const d = new Date();
      d.setDate(1); d.setHours(0, 0, 0, 0);
      return d.getTime();
    }
    if (rangeF === '30d') return Date.now() - 30 * 86_400_000;
    if (rangeF === '90d') return Date.now() - 90 * 86_400_000;
    return 0; // 'all'
  }, [rangeF]);

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const filtered = sorted.filter((e) => {
      if (rangeStart && e.timestamp < rangeStart) return false;
      if (typeF === 'income' ? e.category !== 'Income' : typeF === 'expense' ? e.category === 'Income' : false) return false;
      if (catF !== 'all' && e.category !== catF) return false;
      if (needle) {
        const hay = [e.merchant, e.note ?? '', e.category, e.paymentMethod, e.originalCurrency]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
    // Task 007: filter first, then sort the filtered set — sorting is a pure
    // display concern. "Showing X of Y" and Select-all keep operating on the
    // filtered set; the sort only reorders rows within it. Default state
    // (date desc) reproduces the pre-007 newest-first order exactly.
    return sortExpenses(filtered, sortKey, sortDir);
  }, [sorted, q, catF, rangeF, typeF, rangeStart, sortKey, sortDir]);

  const filtersActive = q.trim() !== '' || catF !== 'all' || rangeF !== 'all' || typeF !== 'all';

  const catOptions = useMemo(
    () => [...new Set(vault.expenses.map((e) => e.category))].sort(),
    [vault.expenses],
  );

  const clearFilters = () => { setQ(''); setCatF('all'); setRangeF('all'); setTypeF('all'); };

  // ---- History pagination: 15 per page (applied over the filtered/sorted
  //      `visible` set, so paging respects any active filter or sort) ----------
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 15;
  const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const pageItems = visible.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  // Clamp the page when the filtered list shrinks (e.g. after delete)
  useEffect(() => {
    if (page >= totalPages) setPage(totalPages - 1);
  }, [totalPages, page]);

  // Drives the "Select all" toolbar button state (check + "All selected").
  // Operates on the VISIBLE (filtered) set, so bulk-delete respects filters.
  const allPicked =
    visible.length > 0 && visible.every((e) => selected.has(e.id));

  const totalMonth = useMemo(() => {
    const start = new Date();
    start.setDate(1);
    start.setHours(0, 0, 0, 0);
    return vault.expenses
      .filter((e) => e.timestamp >= start.getTime() && e.category !== 'Income')
      .reduce((s, e) => s + e.baseAmount, 0);
  }, [vault.expenses]);

  const showSavedTransaction = () => {
    clearFilters();
    clearSelection();
    setSortKey('date');
    setSortDir('desc');
    setPage(0);
    historyRef.current?.focus();
  };

  const runOcr = async (file: File) => {
    setOcrBusy(true); setOcrResult(null); setOcrProgress(0); setOcrError(null);
    try {
      const parsed = await parseReceipt(
        file,
        base,
        (p) => setOcrProgress(Math.round(p * 100)),
      );
      setOcrResult({
        amount: parsed.amount,
        currency: parsed.currency,
        merchant: parsed.merchant,
        note: `OCR: ${parsed.rawText.slice(0, 200)}`,
      });
    } catch (e) {
      setOcrError(`Receipt scan failed: ${e instanceof Error ? e.message : e}`);
    } finally {
      setOcrBusy(false); setOcrProgress(null);
    }
  };

  // ---- PDF statement import state.
  // `vault.pendingImport` (persisted, encrypted) is the source of truth that an
  // import is in flight; the React state below is the snappy editing surface.
  // Two phases survive a refresh: 'parse' (raw text extracted, re-parse on
  // resume) and 'review' (rows derived, restore the review screen directly).
  const pdfRef = useRef<HTMLInputElement>(null);
  const pdfAbort = useRef<AbortController | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfPhase, setPdfPhase] = useState<string | null>(null);
  const [pdfProgress, setPdfProgress] = useState<number | null>(null);
  const [pdfRows, setPdfRows] = useState<ParsedStatementLine[] | null>(null);
  const [pdfMeta, setPdfMeta] = useState<{ parser: 'llm' | 'regex'; fileName: string; llmError?: string } | null>(null);
  const [pdfDisabled, setPdfDisabled] = useState<Set<number>>(new Set());
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pdfImporting, setPdfImporting] = useState(false);
  const [statementAccount, setStatementAccount] = useState('');

  // One-shot refresh rehydration. Runs on mount: if the encrypted blob still
  // holds a pending import (a refresh happened mid-import), restore it. The
  // ref guard means a later render re-applying the effect never re-triggers.
  const rehydrated = useRef(false);
  useEffect(() => {
    if (rehydrated.current) return;
    rehydrated.current = true;
    const p = store.vault?.pendingImport;
    if (!p) return; // no in-flight import: nothing to restore
    if (p.phase === 'review' && p.lines.length > 0) {
      // Rows already derived — restore the review screen as the user left it.
      setPdfRows(p.lines);
      setPdfMeta({ parser: p.parser, fileName: p.fileName, llmError: p.llmError });
      setPdfDisabled(new Set(p.disabled));
    } else if (p.phase === 'parse' && p.text) {
      // Text extracted but not yet parsed — re-derive the rows from it.
      void resumeParsePhase(p);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cancelPdfParse = () => {
    pdfAbort.current?.abort();
  };

  const finishPdfBusy = () => {
    setPdfBusy(false);
    setPdfPhase(null);
    setPdfProgress(null);
    pdfAbort.current = null;
  };

  // Re-parse persisted raw text (a refresh happened between extract and parse).
  const resumeParsePhase = async (p: PendingImport) => {
    setPdfBusy(true);
    setPdfPhase('Resuming import');
    setPdfProgress(null);
    setPdfError(null);
    const ac = new AbortController();
    pdfAbort.current = ac;
    try {
      const result = await parseStatementText(p.text ?? '', {
        categories: store.vault?.categories,
        signal: ac.signal,
        onProgress: (x, ph) => {
          setPdfPhase(ph);
          setPdfProgress(x);
        },
      });
      if (result.lines.length === 0) {
        store.setPendingImport(null);
        setPdfError('No transactions found. If the PDF is a scanned image (no text layer), use the QR / screenshot OCR path instead.');
        return;
      }
      const exclusions = [...new Set([...p.disabled, ...statementDefaultExclusions(result.lines)])];
      // Rows now derived — move the checkpoint to the review phase.
      store.setPendingImport({
        phase: 'review',
        text: p.text,
        fileName: p.fileName,
        parser: result.parser,
        llmError: result.llmError,
        lines: result.lines,
        disabled: exclusions,
        createdAt: p.createdAt,
      });
      setPdfRows(result.lines);
      setPdfMeta({ parser: result.parser, fileName: p.fileName, llmError: result.llmError });
      setPdfDisabled(new Set(exclusions));
    } catch (e) {
      if (ac.signal.aborted) {
        // Cancelled: keep the checkpoint so a later resume can re-parse.
        setPdfError('Import paused. Select Resume import to continue.');
      } else {
        setPdfError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      finishPdfBusy();
    }
  };

  const runPdfImport = async (file: File) => {
    const createdAt = Date.now();
    setPdfBusy(true);
    setPdfRows(null);
    setPdfMeta(null);
    setStatementAccount('');
    setPdfError(null);
    setPdfDisabled(new Set());
    setPdfProgress(null);
    const ac = new AbortController();
    pdfAbort.current = ac;
    setPdfPhase('Reading PDF');
    try {
      // Phase A: extract the text layer. Checkpoint it immediately so a refresh
      // that lands before the file handle closes can resume from text, not
      // by re-picking the file.
      let text: string;
      try {
        text = await extractPdfText(file, () => setPdfPhase('Reading PDF'));
      } catch (e) {
        store.setPendingImport(null);
        throw new Error(
          'Could not read that PDF. ' +
            (e instanceof Error ? e.message : '') +
            ' It may be scanned-image-only (no text layer).',
        );
      }
      store.setPendingImport({
        phase: 'parse',
        text,
        fileName: file.name,
        parser: 'regex', // placeholder; finalized when parsing completes
        lines: [],
        disabled: [],
        createdAt,
      });

      // Phase B: parse + auto-categorize the extracted text.
      setPdfPhase('Parsing');
      const result = await parseStatementText(text, {
        categories: vault.categories,
        signal: ac.signal,
        onProgress: (x, phase) => {
          setPdfPhase(phase);
          setPdfProgress(x);
        },
      });

      if (result.lines.length === 0) {
        store.setPendingImport(null);
        setPdfError(
          'No transactions found. If the PDF is a scanned image (no text layer), ' +
            'use the QR / screenshot OCR path instead.',
        );
        return;
      }

      const exclusions = statementDefaultExclusions(result.lines);
      // Checkpoint: rows derived — a refresh now restores the review screen.
      store.setPendingImport({
        phase: 'review',
        text,
        fileName: file.name,
        parser: result.parser,
        llmError: result.llmError,
        lines: result.lines,
        disabled: exclusions,
        createdAt,
      });
      setPdfRows(result.lines);
      setPdfDisabled(new Set(exclusions));
      setPdfMeta({ parser: result.parser, fileName: file.name, llmError: result.llmError });
    } catch (e) {
      if (ac.signal.aborted) {
        // Keep the extracted text so parsing can resume.
        setPdfError('Import paused. Select Resume import to continue.');
      } else {
        setPdfError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      finishPdfBusy();
    }
  };

  const updateReview = (rows: ParsedStatementLine[], disabled: Set<number>) => {
    setPdfRows(rows);
    setPdfDisabled(disabled);
    const pending = vault.pendingImport;
    if (pending?.phase === 'review') {
      store.setPendingImport({ ...pending, lines: rows, disabled: [...disabled] });
    }
  };

  const patchRow = (index: number, patch: Partial<ParsedStatementLine>) => {
    if (!pdfRows) return;
    updateReview(pdfRows.map((row, i) => i === index ? { ...row, ...patch } : row), pdfDisabled);
  };

  const toggleRow = (index: number) => {
    if (!pdfRows) return;
    const next = new Set(pdfDisabled);
    if (next.has(index)) next.delete(index);
    else next.add(index);
    updateReview(pdfRows, next);
  };

  const discardPdf = () => {
    setPdfRows(null);
    setPdfMeta(null);
    setStatementAccount('');
    setPdfDisabled(new Set());
    setPdfError(null);
    store.setPendingImport(null); // drop the in-flight checkpoint
  };

  const pendingParse = vault.pendingImport?.phase === 'parse' ? vault.pendingImport : null;
  const importIdx = (pdfRows ?? []).flatMap((row, i) =>
    row.direction === 'out' && !pdfDisabled.has(i) ? [i] : [],
  );
  const incomingCount = pdfRows?.filter((row) => row.direction === 'in').length ?? 0;
  const movementsExcluded = pdfRows?.filter((row, i) => row.direction === 'out' && row.categoryReview === 'movement' && pdfDisabled.has(i)).length ?? 0;
  const selectedCount = importIdx.length;
  const importExpenseLabel = `${selectedCount} expense${selectedCount === 1 ? '' : 's'}`;
  const skippedLabel = `${incomingCount} incoming payment${incomingCount === 1 ? '' : 's'} skipped`;
  const reviewSummary = `${importExpenseLabel} selected (exact repeats skipped)${incomingCount ? ` · ${skippedLabel}` : ''}${movementsExcluded ? ` · ${movementsExcluded} transfer or card repayment${movementsExcluded === 1 ? '' : 's'} skipped` : ''}`;

  const captureAccounts = [...new Set((vault.captureInbox ?? []).filter(item => item.state === 'pending').map(item => item.event.accountAlias))];
  const selectedStatementAccount = captureAccounts.includes(statementAccount) ? statementAccount : '';
  const reviewRows = (rates?: Awaited<ReturnType<typeof fxService.latest>>): ReviewedStatementRow[] => importIdx.map(i => {
    const row = pdfRows![i];
    const currency = row.currency || base;
    const fxRate = currency === base ? 1 : rates ? fxService.toBase(1, currency, rates) : NaN;
    return {
      rowIndex: i,
      // Do not link a user-included internal transfer.
      matchEligible: row.categoryReview !== 'movement',
      expense: {
        originalAmount: row.amount,
        originalCurrency: currency,
        fxRate,
        category: row.category && row.category !== 'Income' ? row.category : 'Other',
        aiTier: row.aiTier ?? 'dictionary',
        merchant: row.merchant.trim() || 'Unknown',
        paymentMethod: 'bank',
        source: 'import',
        note: `Imported from ${pdfMeta!.fileName} (${pdfMeta!.parser})` +
          (row.raw ? ` · ${row.raw.slice(0, 120)}` : '') +
          (currency !== base && rates ? ' · FX conversion is indicative; check posted settlement.' : ''),
        timestamp: row.date,
      },
    };
  });
  const suggestedCaptureMatches = uniqueStatementMatches(vault.captureInbox ?? [], pdfRows && pdfMeta ? reviewRows() : [], selectedStatementAccount);

  const importRows = async () => {
    if (!pdfRows || !pdfMeta || !selectedCount || pdfImporting) return;
    setPdfImporting(true);
    setPdfError(null);
    try {
      // Fingerprint the actual document text, not a filename or random import ID:
      // retries and renamed copies must reconcile to the same original row.
      const text = vault.pendingImport?.text;
      if (!text) throw new Error('Re-open the original statement before saving.');
      const documentId = await statementTextDigest(text);
      const foreign = importIdx.some(i => (pdfRows[i].currency || base) !== base);
      const rates = foreign ? await fxService.latest(base) : undefined;
      const rows = reviewRows(rates);
      // Validate against the current review before the single encrypted-store transition.
      commitReviewedStatement(vault.expenses, vault.captureInbox ?? [], documentId, rows, base, selectedStatementAccount, Date.now());
      store.commitStatementReview(documentId, rows, selectedStatementAccount);
      toast('Statement review saved. Repeated statement rows are skipped.');
      setPdfRows(null);
      setPdfMeta(null);
      setPdfDisabled(new Set());
      setStatementAccount('');
    } catch (error) {
      setPdfError(error instanceof Error ? error.message : 'Could not save the statement review.');
    } finally {
      setPdfImporting(false);
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">Activity</h1>
          <p className="page-sub">
            Track spending and income in {base}.
          </p>
        </div>
      </div>

      <div className="page-stack">
      <div className="card activity-capture" ref={captureRef}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 8, flexWrap: 'wrap' }}>
          <div className="subtabs" style={{ marginBottom: 0 }}>
            <button
              type="button"
              className={captureTab === 'manual' ? 'on' : ''}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
              onClick={() => setCaptureTab('manual')}
            >
              <IReceipt size={14} />
              Type it in
            </button>
            <button
              type="button"
              className={captureTab === 'ocr' ? 'on' : ''}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
              onClick={() => setCaptureTab('ocr')}
            >
              <IScan size={14} />
              Scan receipt
            </button>
            <button
              type="button"
              className={captureTab === 'pdf' ? 'on' : ''}
              onClick={() => setCaptureTab('pdf')}
            >
              Import statement
            </button>
            <button type="button" className={captureTab === 'inbox' ? 'on' : ''} onClick={() => setCaptureTab('inbox')}>
              Expense inbox{(vault.captureInbox??[]).some(e=>e.state==='pending'||e.state==='needs-review') ? ` (${(vault.captureInbox??[]).filter(e=>e.state==='pending'||e.state==='needs-review').length})`: ''}
            </button>
          </div>
        </div>

        <div hidden={captureTab !== 'manual'}>
          <TransactionForm key={receiptDraft?.version} draft={receiptDraft?.fields} onSaved={showSavedTransaction} />
        </div>

        {captureTab === 'inbox' && <ExpenseCaptureInbox key={store.scope} />}

        {captureTab === 'ocr' && (
          <div>
            <h3 style={{ marginTop: 4 }}>Scan a receipt or payment screenshot</h3>
            <p className="small muted" style={{ marginTop: 4 }}>
              Reads totals and merchant names right on your device and pre-fills the transaction form.
            </p>
            <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }}
              onChange={(e) => e.target.files?.[0] && void runOcr(e.target.files[0])} />
            <button className="btn ghost sm" data-receipt-picker disabled={ocrBusy} onClick={() => fileRef.current?.click()}>
              <IScan size={15} />
              {ocrBusy ? `OCR ${ocrProgress != null ? ocrProgress + '%' : '…'}` : 'Choose image'}
            </button>
            {ocrError && <p className="transaction-error" role="alert">{ocrError}</p>}
            {ocrResult && (
              <div className="small muted" style={{ marginTop: 10 }}>
                Found: {ocrResult.amount != null ? ocrResult.amount : '?'} {ocrResult.currency} @ {ocrResult.merchant}
                {' — '}
                <button type="button" className="link" onClick={() => {
                  setReceiptDraft((current) => ({ version: (current?.version ?? 0) + 1, fields: ocrResult }));
                  setCaptureTab('manual');
                }}>
                  Review &amp; save
                </button>
              </div>
            )}
          </div>
        )}

        {captureTab === 'pdf' && (
          <div>
            <h3 style={{ marginTop: 4 }}>Import spending from a PDF</h3>
            <p className="small muted" style={{ marginTop: 4 }}>
              Choose a bank, card, or e-wallet statement and review the expenses before adding them.
              Incoming payments such as deposits and refunds are skipped.
            </p>
            <input ref={pdfRef} type="file" accept="application/pdf" style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void runPdfImport(f);
              }} />
            <button className="btn ghost sm" disabled={pdfBusy} onClick={() => pdfRef.current?.click()}>
              <IReceipt size={15} />
              {pdfBusy ? pdfPhase ?? 'Working…' : 'Choose PDF statement'}
            </button>
            {!pdfBusy && pendingParse && (
              <button className="btn sm" type="button" onClick={() => void resumeParsePhase(pendingParse)}>
                Resume import
              </button>
            )}
            {pdfBusy && pdfPhase && (
              <div style={{ marginTop: 8 }}>
                <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                  <div className="spinner sm" aria-hidden />
                  <span className="small muted grow" style={{ minWidth: 0 }}>{pdfPhase}…</span>
                  {pdfProgress != null && (
                    <span className="small mono">{Math.round(pdfProgress * 100)}%</span>
                  )}
                  <button className="btn ghost sm" onClick={cancelPdfParse} type="button">
                    Cancel
                  </button>
                </div>
                {pdfProgress != null && (
                  <div
                    className="bar"
                    role="progressbar"
                    aria-valuenow={Math.round(pdfProgress * 100)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    style={{ marginTop: 8 }}
                  >
                    <i style={{ width: `${Math.round(pdfProgress * 100)}%` }} />
                  </div>
                )}
              </div>
            )}
            {pdfError && <div className="small" style={{ color: 'var(--bad)', marginTop: 8 }}>{pdfError}</div>}

            {pdfRows && pdfMeta && (
              <div style={{ marginTop: 12 }}>
                <div className="row small" style={{ marginBottom: 8 }}>
                  <span role="status">{reviewSummary}</span>
                  <span className={`chip sm ${pdfMeta.parser === 'llm' ? 'ok' : ''}`}>
                    {pdfMeta.parser === 'llm' ? 'AI-extracted' : 'rules-parsed'}
                  </span>
                  <span className="muted">{pdfMeta.fileName}</span>
                </div>
                {pdfMeta.parser === 'llm' && pdfMeta.llmError && (
                  <div className="small muted" style={{ marginBottom: 8 }}>{pdfMeta.llmError}</div>
                )}
                {captureAccounts.length > 0 && (
                  <div className="notice">
                    <label className="field">
                      <span>Match Apple Pay captures to this statement account</span>
                      <ThemedSelect value={selectedStatementAccount} onChange={setStatementAccount}
                        aria-label="Statement account for matching"
                        options={[{value:'',label:'Do not match Apple Pay' },...captureAccounts.map(account=>({value:account,label:account}))]} />
                    </label>
                    <p className="small muted">Select only the account shown on this statement. Check the suggested matches and currency before importing; uncertain captures stay pending.</p>
                  </div>
                )}
                {pdfRows.map((row, i) => {
                  const off = pdfDisabled.has(i);
                  const isRowIncome = row.direction === 'in';
                  return (
                    <div key={i} className="item" style={{ opacity: isRowIncome ? 0.5 : off ? 0.45 : 1 }}>
                      {isRowIncome ? (
                        <span className="chip sm" style={{ flex: 'none', marginTop: 2 }} title="Incoming payments are skipped">Skipped</span>
                      ) : (
                        <input
                          type="checkbox"
                          checked={!off}
                          onChange={() => toggleRow(i)}
                          style={{ width: 18, height: 18, flex: 'none', marginTop: 2 }}
                          aria-label={`Include ${row.merchant}`}
                        />
                      )}
                      <div className="grow" style={{ minWidth: 0 }}>
                        <div className="title" style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}>
                          <input
                            value={row.merchant}
                            onChange={(e) => patchRow(i, { merchant: e.target.value })}
                            style={{ minWidth: 0, flex: 1, padding: '2px 4px', minHeight: 0, fontSize: 14 }}
                            aria-label="Merchant"
                          />
                          <ThemedSelect
                            compact
                            value={row.direction}
                            onChange={(v: string) => patchRow(i, { direction: v as 'in' | 'out', category: v === 'in' ? 'Income' : (row.category === 'Income' ? 'Other' : row.category || 'Other') })}
                            options={[{ value: 'out', label: 'Expense' }, { value: 'in', label: 'Incoming' }]}
                            aria-label="Direction"
                          />
                        </div>
                        {suggestedCaptureMatches.has(i) && (
                          <p className="small" style={{ margin: '2px 0 4px' }}>Matches pending Apple Pay · importing links this payment</p>
                        )}
                        {!isRowIncome && row.categoryReview && (
                          <p className="small muted" style={{ margin: '2px 0 4px' }}>
                            {row.categoryReview === 'movement'
                              ? (off ? 'Transfer or card repayment. Excluded by default.' : 'Transfer or card repayment. Included by your choice.')
                              : 'Category unclear. Choose one if you recognize this purchase.'}
                          </p>
                        )}
                        <div className="meta" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          <input
                            type="number"
                            inputMode="decimal"
                            value={row.amount}
                            onChange={(e) => patchRow(i, { amount: Number(e.target.value) })}
                            style={{ width: 92, padding: '2px 6px', minHeight: 0, fontSize: 12.5 }}
                            aria-label="Amount"
                          />
                          <ThemedSelect
                            compact
                            value={row.currency || base}
                            onChange={(v: string) => patchRow(i, { currency: v })}
                            options={[...new Set([base, ...CURRENCIES.map((c) => c.code)])].map((c) => ({ value: c, label: c }))}
                            aria-label="Currency"
                          />
                          <ThemedSelect
                            compact
                            value={row.category || (isRowIncome ? 'Income' : 'Other')}
                            onChange={(v: string) => patchRow(i, { category: v, categoryReview: row.categoryReview === 'unclear' ? undefined : row.categoryReview })}
                            options={vault.categories.map((c) => ({ value: c.name, label: `${c.icon} ${c.name}` }))}
                            aria-label="Category"
                          />
                          {row.date && (
                            <span>{new Date(row.date).toLocaleDateString()}</span>
                          )}
                        </div>
                      </div>
                      <div className="amt">
                        {isRowIncome ? '+' : ''}{currencyInfo(row.currency || base).symbol}
                        {row.amount.toFixed(2)}
                        {row.currency && row.currency !== base ? (
                          <div className="meta" style={{ textAlign: 'right' }}>in {row.currency}</div>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
                <div className="row" style={{ marginTop: 10, gap: 8 }}>
                  <button
                    className="btn sm"
                    style={{ flex: 1 }}
                    disabled={pdfImporting || !selectedCount}
                    onClick={() => void importRows()}
                  >
                    {pdfImporting
                      ? 'Importing…'
                      : `Import ${importExpenseLabel}`}
                  </button>
                  <button className="btn ghost sm" onClick={discardPdf}>
                    Discard
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Spending breakdown: window selector + category / payment-method /
          merchant aggregation + budget performance. All math lives in the
          `spendingBreakdown` engine so it stays unit-testable; this is pure
          presentation. */}
      <div className="card">
        <SpendingBreakdown
          expenses={vault.expenses}
          budgets={vault.budgets ?? []}
          baseCurrency={base}
        />
      </div>
      </div>

      {/* Task 007: Order-by control — key selector + direction toggle.
          Rendered UNCONDITIONALLY (outside the collapsible filter bar) so the
          sort control is always discoverable in the default no-filter state —
          a sort preference is not a filter and shouldn't be hidden behind
          the "Filters" chip on mobile. Reuses the .seg primitive (no native
          <select>); the direction button is a small .chip. Tapping the
          current key toggles asc/desc; tapping another key keeps direction. */}
      {sorted.length > 0 && (
      <div className="row hist-sort" style={{ gap: 6, flexWrap: 'wrap' }}>
        <div className="seg" role="tablist" aria-label="Order by">
          {([
            ['date', 'Date'],
            ['amount', 'Amount'],
            ['merchant', 'Merchant'],
            ['category', 'Category'],
          ] as [SortKeyT, string][]).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={sortKey === id}
              onClick={() => {
                // Tapping the already-selected key toggles its direction;
                // tapping a new key keeps the current direction.
                if (sortKey === id) {
                  setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                } else {
                  setSortKey(id);
                }
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className={`chip sm${sortDir === 'asc' ? ' on' : ''}`}
          onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
          aria-label={`Sort ${sortKey} ${sortDir === 'asc' ? 'ascending' : 'descending'}, tap to reverse`}
        >
          {DIR_LABELS[sortKey][sortDir]}
        </button>
      </div>
      )}

      <h2 ref={historyRef} tabIndex={-1} className="section-title">History</h2>
      <div className="row muted small" style={{ marginBottom: 8, justifyContent: 'space-between', alignItems: 'center' }}>
        <span>
          {filtersActive
            ? `Showing ${visible.length} of ${sorted.length}`
            : `${sorted.length} total`}
          {filtersActive ? <button type="button" className="hist-clear" onClick={clearFilters}> clear filters</button> : null}
        </span>
        <button
          type="button"
          className={`chip sm${filtersActive ? ' on' : ''}`}
          onClick={() => setFiltersOpen((v) => !v)}
          aria-expanded={filtersOpen}
          aria-label="Toggle filters"
        >
          <IFilter size={13} />
          Filters{filtersActive ? ' · on' : ''}
        </button>
      </div>

      {/* Filter + search bar. Every control is themed (no native browser
          controls); search matches merchant, note, category, payment
          method and currency case-insensitively. Filters compose (AND).
          Collapsible on mobile via the "Filters" chip above; stays open
          when a filter is active (can't trap the user inside a closed bar
          with an active filter). */}
      {(filtersOpen || filtersActive) && (
      <div className="hist-filters">
        <label className="field hist-search">
          <ISearch size={15} />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search merchant, note, category…"
            aria-label="Search transactions"
          />
        </label>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <div className="seg" role="tablist" aria-label="Type">
            {([
              ['all', 'All'],
              ['expense', 'Expenses'],
              ['income', 'Income'],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={typeF === id}
                onClick={() => setTypeF(id)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="seg" role="tablist" aria-label="Date range">
            {([
              ['all', 'All time'],
              ['month', 'This month'],
              ['30d', '30d'],
              ['90d', '90d'],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={rangeF === id}
                onClick={() => setRangeF(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="hist-cats">
          <button type="button" className={`chip sm${catF === 'all' ? ' on' : ''}`} onClick={() => setCatF('all')}>
            All categories
          </button>
          {catOptions.map((c) => (
            <button key={c} type="button" className={`chip sm${catF === c ? ' on' : ''}`} onClick={() => setCatF(c)}>
              {c}
            </button>
          ))}
        </div>
      </div>
      )}

      {/* Multi-select. "Select all" toggles the whole list; "Clear" wipes the
          selection. The bulk delete is the armed two-tap destructive action.
          The row control below is a themed check-chip, not a native checkbox. */}
      {sorted.length > 0 && (
        <div className="selbar">
          <div className="selbar-l">
            <button
              type="button"
              className={`selbar-toggle${allPicked ? ' on' : ''}`}
              onClick={selectAll}
              aria-pressed={allPicked}
            >
              <span className="selbar-box">{allPicked ? <ICheck size={13} /> : null}</span>
              {allPicked ? 'All selected' : 'Select all'}
            </button>
            {selected.size > 0 && (
              <button type="button" className="selbar-clear" onClick={clearSelection}>
                Clear
              </button>
            )}
          </div>
          {selected.size > 0 && (
            <div className="selbar-r">
              <span className="selbar-count">{selected.size} · {sym}{selectedTotal.toFixed(0)}</span>
              <button
                type="button"
                className={`selbar-del${bulkArmed ? ' armed' : ''}`}
                onClick={() => { if (bulkArmed) bulkDelete(); else setBulkArmed(true); }}
                aria-label={bulkArmed ? 'Confirm: delete selected expenses' : `Delete ${selected.size} selected expense(s)`}
              >
                {bulkArmed ? 'Confirm' : `Delete ${selected.size}`}
              </button>
            </div>
          )}
        </div>
      )}

      <div className="list">
        {pageItems.map((e) => {
          const picked = selected.has(e.id);
          const isIncome = e.category === 'Income';
          return (
            <div className={`item sel-row${picked ? ' picked' : ''}`} key={e.id}>
              <button
                type="button"
                className={`selchip${picked ? ' on' : ''}`}
                onClick={() => toggleSelect(e.id)}
                aria-pressed={picked}
                aria-label={`${picked ? 'Deselect' : 'Select'} ${e.merchant}`}
              >
                {picked ? <ICheck size={15} /> : null}
              </button>
              <div className="grow">
                <div className="title">
                  {isIncome ? <span className="hist-inc" title="Income">+</span> : null}
                  {e.merchant}
                </div>
                <div className="meta">
                  {e.category} · {new Date(e.timestamp).toLocaleDateString()}
                </div>
              </div>
              <div className={`amt${isIncome ? ' income' : ''}`}>{isIncome ? '+' : ''}{sym}{e.baseAmount.toFixed(2)}</div>
              <DelButton
                label={`Delete ${e.merchant}`}
                onConfirm={() => {
                  store.deleteExpense(e.id);
                  toast(`Deleted ${e.merchant}`);
                }}
              />
            </div>
          );
        })}
        {visible.length === 0 && sorted.length > 0 && (
          <div className="empty">No transactions match your search / filters. <button type="button" className="hist-clear" onClick={clearFilters}>Clear them</button></div>
        )}
        {sorted.length === 0 && <div className="empty">No transactions yet.</div>}
      </div>

      {/* Pagination controls */}
      {totalPages > 1 && (
        <div className="row" style={{ marginTop: 12, gap: 8, justifyContent: 'center' }}>
          <button className="btn ghost sm" disabled={page === 0} onClick={() => setPage(0)}>«</button>
          <button className="btn ghost sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>‹</button>
          <span className="small muted">{page + 1} / {totalPages}</span>
          <button className="btn ghost sm" disabled={page >= totalPages - 1} onClick={() => setPage((p) => p + 1)}>›</button>
          <button className="btn ghost sm" disabled={page >= totalPages - 1} onClick={() => setPage(totalPages - 1)}>»</button>
        </div>
      )}
    </>
  );
}
