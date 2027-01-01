/** Reserved production test fixture: never a real payment. */
export const PROD_NATIVE_TEST_ALIAS = 'NekoPocket Test';
export const PROD_NATIVE_TEST_MERCHANT = 'NEKOPOCKET SYNTHETIC TEST';
export const PROD_NATIVE_TEST_PAYLOAD = Object.freeze({
  version: 1,
  requestId: 'neko-prod-synthetic-test-v1',
  merchant: PROD_NATIVE_TEST_MERCHANT,
  accountAlias: PROD_NATIVE_TEST_ALIAS,
  amount: '15.00',
  currency: 'MYR',
  timestamp: '2027-01-01T11:30:00+08:00',
});
export function isProductionTestPayload(input: unknown): boolean {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const value = input as Record<string, unknown>;
  const expected = Object.entries(PROD_NATIVE_TEST_PAYLOAD);
  return Object.keys(value).length === expected.length && expected.every(([key, v]) => value[key] === v);
}
export function isProductionTestObservation(event: {merchant: string; accountAlias: string}): boolean {
  return event.merchant === PROD_NATIVE_TEST_MERCHANT && event.accountAlias === PROD_NATIVE_TEST_ALIAS;
}
