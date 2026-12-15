import { useId, useRef, useState, type FormEvent } from 'react';
import { categorizeByDictionary } from '../ai/categorize';
import { CURRENCIES, formatMoney } from '../domain/enums';
import { fxService } from '../services';
import { useVaultStore } from '../store/store';
import { ThemedSelect } from './ThemedSelect';
import { useToast } from './Toast';

const PAYMENT_METHODS = ['card', 'qr', 'ewallet', 'cash', 'bank', 'other'] as const;

export type TransactionDraft = {
  amount?: number | null;
  currency?: string | null;
  merchant?: string | null;
  note?: string;
};

export function TransactionForm({
  draft,
  onSaved,
}: {
  draft?: TransactionDraft;
  onSaved?: () => void;
}) {
  const { vault, addExpense } = useVaultStore();
  const { toast } = useToast();
  const base = vault?.prefs.baseCurrency ?? 'MYR';
  const [isIncome, setIsIncome] = useState(false);
  const [amount, setAmount] = useState(draft?.amount?.toString() ?? '');
  const [currency, setCurrency] = useState(draft?.currency || base);
  const [merchant, setMerchant] = useState(draft?.merchant ?? '');
  const [category, setCategory] = useState<string | null>(null);
  const [payment, setPayment] = useState<(typeof PAYMENT_METHODS)[number]>('card');
  const [note, setNote] = useState(draft?.note ?? '');
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const amountRef = useRef<HTMLInputElement>(null);
  const merchantRef = useRef<HTMLInputElement>(null);
  const id = useId();

  if (!vault) return null;
  const value = Number(amount);
  const validAmount = Number.isFinite(value) && value > 0;
  const name = merchant.trim();
  const amountError = submitted && !validAmount;
  const nameError = submitted && !name;
  const suggested = name && vault.prefs.autoCategorize ? categorizeByDictionary({ merchant: name, currency }, vault.categories).category : 'Other';
  const expenseCategory = category ?? (suggested === 'Income' ? 'Other' : suggested);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (savingRef.current) return;
    setSubmitted(true);
    if (!validAmount || !name) {
      (validAmount ? merchantRef : amountRef).current?.focus();
      return;
    }

    savingRef.current = true;
    setSaving(true);
    try {
      let rate = 1;
      if (currency !== base) {
        try {
          const rates = await fxService.latest(base);
          rate = fxService.toBase(1, currency, rates);
        } catch {
          // Keep the existing offline fallback for foreign-currency entries.
        }
      }
      addExpense({
        originalAmount: value,
        originalCurrency: currency,
        fxRate: rate,
        merchant: name,
        category: isIncome ? 'Income' : expenseCategory,
        aiTier: 'dictionary',
        paymentMethod: isIncome ? 'bank' : payment,
        source: 'manual',
        note: note.trim() || undefined,
      });
      toast(`${isIncome ? 'Income' : 'Expense'} saved · ${name} · ${formatMoney(value, currency)}`);
      setAmount('');
      setMerchant('');
      setCategory(null);
      setNote('');
      setSubmitted(false);
      setIsIncome(false);
      onSaved?.();
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <form className="transaction-form" onSubmit={(event) => void save(event)} noValidate>
      <fieldset aria-label="Transaction details" className="transaction-fields" disabled={saving}>
        <div className="seg" role="group" aria-label="Transaction type">
          <button type="button" aria-pressed={!isIncome} onClick={() => setIsIncome(false)}>Expense</button>
          <button type="button" aria-pressed={isIncome} onClick={() => setIsIncome(true)}>Income</button>
        </div>
        <label className="field">
          <span>Amount ({currency})</span>
          <input ref={amountRef} type="number" min="0" step="any" inputMode="decimal" required
            value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0.00"
            aria-invalid={amountError || undefined} aria-describedby={amountError ? `${id}-amount` : undefined} />
        </label>
        {amountError && <p className="transaction-error" role="alert" id={`${id}-amount`}>Enter an amount greater than zero.</p>}
        <label className="field">
          <span>{isIncome ? 'Income source' : 'Merchant'}</span>
          <input ref={merchantRef} value={merchant} onChange={(event) => setMerchant(event.target.value)} required
            placeholder={isIncome ? 'e.g. Salary' : 'e.g. Grab'}
            aria-invalid={nameError || undefined} aria-describedby={nameError ? `${id}-name` : undefined} />
        </label>
        {nameError && <p className="transaction-error" role="alert" id={`${id}-name`}>{isIncome ? 'Enter an income source.' : 'Enter a merchant.'}</p>}
        <details className="transaction-details">
          <summary>More details</summary>
          <div className="field"><span>Currency</span>
            <ThemedSelect value={currency} onChange={setCurrency}
              options={CURRENCIES.map((c) => ({ value: c.code, label: `${c.code} (${c.name})` }))}
              aria-label="Currency" />
          </div>
          {!isIncome && (
            <>
              <div className="field"><span>Category</span>
                <ThemedSelect value={expenseCategory} onChange={setCategory}
                  options={vault.categories.filter((c) => c.name !== 'Income').map((c) => ({ value: c.name, label: `${c.icon} ${c.name}` }))}
                  aria-label="Category" />
              </div>
              <div className="field"><span>Payment method</span>
                <ThemedSelect value={payment} onChange={(value) => setPayment(value as typeof payment)}
                  options={PAYMENT_METHODS.map((method) => ({ value: method, label: method }))}
                  aria-label="Payment method" />
              </div>
            </>
          )}
          <label className="field"><span>Note (optional)</span>
            <textarea rows={2} value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
        </details>
        <button className="btn transaction-save" type="submit" disabled={saving}>
          {saving ? 'Saving…' : isIncome ? 'Save income' : 'Save expense'}
        </button>
      </fieldset>
    </form>
  );
}
