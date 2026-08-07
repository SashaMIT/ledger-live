import type { CloudSyncDataManager } from "@shared/cloud-sync-module";
import { z } from "zod";
import { ContactAddressSchema, ContactIdSchema, ContactNameSchema, ContactSchema } from "./schema";
import type { Contact, ContactAddress } from "./types";

const CONTACTS_WIRE_VERSION = 1 as const;
const LOCAL_ME_CONTACT_ID = ContactIdSchema.parse("contact-me");
const DEFAULT_ME_CONTACT_NAME = ContactNameSchema.parse("Me");

const ContactsWireV1Schema = z.object({
  version: z.literal(CONTACTS_WIRE_VERSION),
  me: z.object({
    name: ContactNameSchema,
    addresses: z.array(ContactAddressSchema),
  }),
  entries: z.array(
    z.object({
      id: ContactIdSchema,
      name: ContactNameSchema,
      addresses: z.array(ContactAddressSchema),
    }),
  ),
});

type ContactsWireV1 = z.infer<typeof ContactsWireV1Schema>;
type ContactsDistantState = unknown;
type DistantRecord = Readonly<Record<string, unknown>>;

/**
 * This schema intentionally accepts any value. The Wallet Sync aggregate must keep working when
 * one client writes a Contacts format this version does not understand. The module validates V1
 * internally before using a distant state.
 */
export const ContactsDistantSchema = z.unknown();

function asRecord(value: unknown): DistantRecord | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as DistantRecord)
    : null;
}

function compareIds(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function hasUniqueIds(values: readonly { id: string }[]): boolean {
  return new Set(values.map(value => value.id)).size === values.length;
}

function hasUniqueAddressIds(
  contacts: readonly { addresses: readonly ContactAddress[] }[],
): boolean {
  return contacts.every(contact => hasUniqueIds(contact.addresses));
}

function isValidContactsWireV1(value: ContactsWireV1): boolean {
  return (
    value.entries.every(entry => entry.id !== LOCAL_ME_CONTACT_ID) &&
    hasUniqueIds(value.entries) &&
    hasUniqueAddressIds([value.me, ...value.entries])
  );
}

function parseContactsWireV1(value: ContactsDistantState): ContactsWireV1 | null {
  const result = ContactsWireV1Schema.safeParse(value);
  const raw = asRecord(value);
  const rawMe = asRecord(raw?.me);
  const rawEntries = Array.isArray(raw?.entries) ? raw.entries : [];
  const hasReservedRoleFields =
    (rawMe !== null && ("id" in rawMe || "isMe" in rawMe)) ||
    rawEntries.some(entry => {
      const record = asRecord(entry);
      return record !== null && "isMe" in record;
    });

  return result.success && isValidContactsWireV1(result.data) && !hasReservedRoleFields
    ? result.data
    : null;
}

function toWireV1(localData: readonly Contact[]): ContactsWireV1 | null {
  const result = z.array(ContactSchema).safeParse(localData);
  if (!result.success) {
    return null;
  }

  const meContacts = result.data.filter(contact => contact.isMe);
  if (meContacts.length !== 1 || meContacts[0]?.id !== LOCAL_ME_CONTACT_ID) {
    return null;
  }

  const me = meContacts[0];
  const entries = result.data
    .filter(contact => !contact.isMe)
    .map(({ id, name, addresses }) => ({ id, name, addresses }))
    .sort((left, right) => compareIds(left.id, right.id));
  const wire = {
    version: CONTACTS_WIRE_VERSION,
    me: {
      name: me.name,
      addresses: [...me.addresses].sort((left, right) => compareIds(left.id, right.id)),
    },
    entries: entries.map(entry => ({
      ...entry,
      addresses: [...entry.addresses].sort((left, right) => compareIds(left.id, right.id)),
    })),
  };

  return isValidContactsWireV1(wire) ? wire : null;
}

function toLocalContacts(wire: ContactsWireV1): Contact[] {
  return [
    {
      id: LOCAL_ME_CONTACT_ID,
      isMe: true,
      name: wire.me.name,
      addresses: wire.me.addresses,
    },
    ...wire.entries.map(entry => ({
      id: entry.id,
      isMe: false,
      name: entry.name,
      addresses: entry.addresses,
    })),
  ];
}

function sameAddress(left: ContactAddress, right: ContactAddress): boolean {
  return (
    left.id === right.id &&
    left.currencyId === right.currencyId &&
    left.label === right.label &&
    left.address === right.address
  );
}

function sameAddressList(
  left: readonly ContactAddress[],
  right: readonly ContactAddress[],
): boolean {
  return (
    left.length === right.length &&
    left.every((address, index) => {
      const otherAddress = right[index];
      return otherAddress !== undefined && sameAddress(address, otherAddress);
    })
  );
}

function sameWireV1(left: ContactsWireV1, right: ContactsWireV1): boolean {
  return (
    left.me.name === right.me.name &&
    sameAddressList(left.me.addresses, right.me.addresses) &&
    left.entries.length === right.entries.length &&
    left.entries.every((entry, index) => {
      const otherEntry = right.entries[index];
      return (
        otherEntry !== undefined &&
        entry.id === otherEntry.id &&
        entry.name === otherEntry.name &&
        sameAddressList(entry.addresses, otherEntry.addresses)
      );
    })
  );
}

function isUntouchedLocalState(wire: ContactsWireV1): boolean {
  return (
    wire.me.name === DEFAULT_ME_CONTACT_NAME &&
    wire.me.addresses.length === 0 &&
    wire.entries.length === 0
  );
}

function rawValuesById(value: unknown): ReadonlyMap<string, DistantRecord> {
  if (!Array.isArray(value)) {
    return new Map();
  }

  return new Map(
    value.flatMap(item => {
      const record = asRecord(item);
      return record !== null && typeof record.id === "string" ? [[record.id, record] as const] : [];
    }),
  );
}

function mergeAddressExtensions(
  address: ContactAddress,
  rawAddress: DistantRecord | undefined,
): DistantRecord {
  return { ...rawAddress, ...address };
}

function mergeAddressListExtensions(
  addresses: readonly ContactAddress[],
  rawAddresses: unknown,
): DistantRecord[] {
  const rawAddressesById = rawValuesById(rawAddresses);
  return addresses.map(address =>
    mergeAddressExtensions(address, rawAddressesById.get(address.id)),
  );
}

function mergeDistantExtensions(
  latestState: ContactsDistantState,
  localWire: ContactsWireV1,
): unknown {
  const latest = asRecord(latestState);
  const latestMe = asRecord(latest?.me);
  const latestEntriesById = rawValuesById(latest?.entries);

  return {
    ...latest,
    version: CONTACTS_WIRE_VERSION,
    me: {
      ...latestMe,
      name: localWire.me.name,
      addresses: mergeAddressListExtensions(localWire.me.addresses, latestMe?.addresses),
    },
    entries: localWire.entries.map(entry => {
      const latestEntry = latestEntriesById.get(entry.id);
      return {
        ...latestEntry,
        id: entry.id,
        name: entry.name,
        addresses: mergeAddressListExtensions(entry.addresses, latestEntry?.addresses),
      };
    }),
  };
}

const emptyDistantState: ContactsWireV1 = {
  version: CONTACTS_WIRE_VERSION,
  me: { name: DEFAULT_ME_CONTACT_NAME, addresses: [] },
  entries: [],
};

export const contactsSyncModule: CloudSyncDataManager<
  Contact[],
  Contact[],
  typeof ContactsDistantSchema,
  ContactsDistantState
> = {
  schema: ContactsDistantSchema,

  diffLocalToDistant(localData, latestState) {
    const localWire = toWireV1(localData);
    if (localWire === null) {
      return { hasChanges: false as const, nextState: latestState ?? emptyDistantState };
    }

    if (latestState === null) {
      return {
        hasChanges: !isUntouchedLocalState(localWire),
        nextState: localWire,
      };
    }

    const latestWire = parseContactsWireV1(latestState);
    if (latestWire === null || sameWireV1(localWire, latestWire)) {
      return { hasChanges: false as const, nextState: latestState };
    }

    return {
      hasChanges: true as const,
      nextState: mergeDistantExtensions(latestState, localWire),
    };
  },

  async resolveIncrementalUpdate(localData, latestState, incomingState) {
    if (incomingState === null || incomingState === latestState) {
      return { hasChanges: false as const };
    }

    const incomingWire = parseContactsWireV1(incomingState);
    if (incomingWire === null) {
      return { hasChanges: false as const };
    }

    const localWire = toWireV1(localData);
    if (localWire !== null && sameWireV1(localWire, incomingWire)) {
      return { hasChanges: false as const };
    }

    return { hasChanges: true as const, update: toLocalContacts(incomingWire) };
  },

  applyUpdate(_localData, update) {
    return update;
  },
};
