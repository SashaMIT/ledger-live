import type { ContactsLedgerSyncStatus } from "./types";

const ACTIVATION_REQUIRED_STATUSES = new Set<ContactsLedgerSyncStatus>(["inactive", "unavailable"]);

export function isContactsLedgerSyncActivationRequired(status: ContactsLedgerSyncStatus): boolean {
  return ACTIVATION_REQUIRED_STATUSES.has(status);
}
