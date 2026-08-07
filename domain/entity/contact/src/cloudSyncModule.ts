import type { CloudSyncDataManager } from "@shared/cloud-sync-module";
import { z } from "zod";
import { ContactSchema } from "./schema";
import type { Contact, ContactAddress } from "./types";

export const ContactsDistantSchema = z.array(z.unknown());

type ContactsDistantState = z.infer<typeof ContactsDistantSchema>;

function hasExactlyOneMe(contacts: readonly Contact[]): boolean {
  return contacts.filter(contact => contact.isMe).length === 1;
}

function parseDistantContacts(value: ContactsDistantState): Contact[] | null {
  const result = z.array(ContactSchema).safeParse(value);
  if (!result.success || !hasExactlyOneMe(result.data)) {
    return null;
  }

  return result.data;
}

function sameAddress(left: ContactAddress, right: ContactAddress): boolean {
  return (
    left.id === right.id &&
    left.currencyId === right.currencyId &&
    left.label === right.label &&
    left.address === right.address
  );
}

function sameContact(left: Contact, right: Contact): boolean {
  return (
    left.id === right.id &&
    left.isMe === right.isMe &&
    left.name === right.name &&
    left.addresses.length === right.addresses.length &&
    left.addresses.every((address, index) => {
      const otherAddress = right.addresses[index];
      return otherAddress !== undefined && sameAddress(address, otherAddress);
    })
  );
}

function sameContacts(left: readonly Contact[], right: readonly Contact[]): boolean {
  return (
    left.length === right.length &&
    left.every((contact, index) => {
      const otherContact = right[index];
      return otherContact !== undefined && sameContact(contact, otherContact);
    })
  );
}

export const contactsSyncModule: CloudSyncDataManager<
  Contact[],
  Contact[],
  typeof ContactsDistantSchema,
  ContactsDistantState
> = {
  schema: ContactsDistantSchema,

  diffLocalToDistant(localData, latestState) {
    if (!hasExactlyOneMe(localData)) {
      return { hasChanges: false as const, nextState: latestState ?? [] };
    }

    if (latestState === null) {
      return {
        hasChanges: localData.length > 0,
        nextState: localData,
      };
    }

    const latestContacts = parseDistantContacts(latestState);
    if (latestContacts === null || sameContacts(localData, latestContacts)) {
      return { hasChanges: false as const, nextState: latestState };
    }

    return { hasChanges: true as const, nextState: localData };
  },

  async resolveIncrementalUpdate(localData, latestState, incomingState) {
    if (incomingState === null || incomingState === latestState) {
      return { hasChanges: false as const };
    }

    const incomingContacts = parseDistantContacts(incomingState);
    if (incomingContacts === null || sameContacts(localData, incomingContacts)) {
      return { hasChanges: false as const };
    }

    return { hasChanges: true as const, update: incomingContacts };
  },

  applyUpdate(_localData, update) {
    return update;
  },
};
