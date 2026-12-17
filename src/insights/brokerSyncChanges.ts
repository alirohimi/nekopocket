export type BrokerSyncDraft = { brokerValue: string; invested: string; annualYield: string; currency: string };

function numberOrNull(value: string): number | null {
  const input = value.trim();
  if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(input)) return null;
  const number = Number(input);
  return Number.isFinite(number) ? number : null;
}

/** Only fields that can write to the vault are compared to the opening snapshot.
 * The P&L input is not saved directly; it can change the invested draft. */
export function brokerSyncChanges(initial: BrokerSyncDraft, current: BrokerSyncDraft, hasManualBrokerValue: boolean) {
  const broker = numberOrNull(current.brokerValue);
  const invested = numberOrNull(current.invested);
  const oldYield = numberOrNull(initial.annualYield) ?? 0;
  const nextYield = current.annualYield.trim() === '' ? 0 : numberOrNull(current.annualYield);
  const currency = current.currency.trim().toUpperCase();
  const positiveBroker = broker != null && broker > 0;
  return {
    brokerValue: positiveBroker
      ? broker !== numberOrNull(initial.brokerValue)
      : current.brokerValue.trim() === '' && initial.brokerValue.trim() !== '' && hasManualBrokerValue,
    brokerSettings: positiveBroker && (
      (nextYield != null && nextYield >= 0 && nextYield !== oldYield) ||
      (/^[A-Z]{3}$/.test(currency) && currency !== initial.currency.trim().toUpperCase())
    ),
    invested: invested != null && invested > 0 && invested !== numberOrNull(initial.invested),
  };
}
