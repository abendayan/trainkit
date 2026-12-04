let currentAccountId: string | null = null;
let scopeEpoch = 0;

/** Configure before mounting account-owned UI; null locks local account storage. */
export function configureAccountScope(accountId: string | null): void {
  if (accountId !== null && !accountId.trim())
    throw new Error("An account ID is required for local storage.");
  if (currentAccountId === accountId) return;
  currentAccountId = accountId;
  scopeEpoch++;
}

/** Fence delayed UI callbacks when the configured account changes. */
export const getAccountScopeEpoch = () => scopeEpoch;

/** Capture this key before starting asynchronous account-owned work. */
export function accountStorageKey(base: string): string {
  if (currentAccountId === null)
    throw new Error("Sign in before accessing local training data.");
  return `trainkit-account-v1:${encodeURIComponent(currentAccountId)}:${base}`;
}
