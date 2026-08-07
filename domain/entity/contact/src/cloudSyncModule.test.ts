import { describeCloudSyncModuleContract } from "@shared/cloud-sync-module/moduleRequirements";
import { ContactsDistantSchema, contactsSyncModule } from "./cloudSyncModule";
import {
  mockContact,
  mockContactAddress,
  mockContactWithMultipleAddresses,
  mockEmptyContacts,
  mockMeContact,
  mockMeContactWithAddresses,
  mockPopulatedContacts,
} from "./schema.mock";
import type { Contact, ContactAddress } from "./types";

type ContactsWireV1Fixture = {
  version: 1;
  me: { name: Contact["name"]; addresses: ContactAddress[] };
  entries: Array<{
    id: Contact["id"];
    name: Contact["name"];
    addresses: ContactAddress[];
  }>;
};

function toWire(contacts: Contact[]): ContactsWireV1Fixture {
  return contactsSyncModule.diffLocalToDistant(contacts, null).nextState as ContactsWireV1Fixture;
}

const populatedContacts = mockPopulatedContacts();

describeCloudSyncModuleContract("contactsSyncModule contract", contactsSyncModule, {
  emptyLocalState: mockEmptyContacts(),
  nonEmptyLocalState: populatedContacts,
  matchingDistantState: toWire(populatedContacts),
});

describe("ContactsDistantSchema", () => {
  it("should accept an unknown Contacts payload without invalidating the aggregate", () => {
    const input = { version: 2, unsupported: true };

    expect(ContactsDistantSchema.parse(input)).toBe(input);
  });
});

describe("contactsSyncModule.diffLocalToDistant", () => {
  it("should not create a distant state for the untouched default Me contact", () => {
    const result = contactsSyncModule.diffLocalToDistant(mockEmptyContacts(), null);

    expect(result).toEqual({
      hasChanges: false,
      nextState: { version: 1, me: { name: "Me", addresses: [] }, entries: [] },
    });
  });

  it("should publish a versioned document without Me local identifiers", () => {
    const local = [
      mockMeContactWithAddresses({ name: "Raphael" }),
      mockContactWithMultipleAddresses(),
    ];

    expect(contactsSyncModule.diffLocalToDistant(local, null)).toEqual({
      hasChanges: true,
      nextState: {
        version: 1,
        me: {
          name: "Raphael",
          addresses: [...local[0].addresses].sort((left, right) => left.id.localeCompare(right.id)),
        },
        entries: [
          {
            id: local[1].id,
            name: local[1].name,
            addresses: [...local[1].addresses].sort((left, right) =>
              left.id.localeCompare(right.id),
            ),
          },
        ],
      },
    });
  });

  it("should publish a non-empty local state when the distant slot is absent", () => {
    const result = contactsSyncModule.diffLocalToDistant(populatedContacts, null);

    expect(result.hasChanges).toBe(true);
    expect(result.nextState).toEqual(toWire(populatedContacts));
  });

  it("should preserve future fields when a local change is published", () => {
    const latest = {
      ...toWire(populatedContacts),
      rootFutureField: "preserved",
      me: {
        ...toWire(populatedContacts).me,
        meFutureField: "preserved",
        addresses: [
          {
            ...toWire(populatedContacts).me.addresses[0],
            addressFutureField: "preserved",
          },
        ],
      },
      entries: [
        {
          ...toWire(populatedContacts).entries[0],
          entryFutureField: "preserved",
        },
      ],
    };
    const local = [
      mockMeContactWithAddresses({ name: "Raphael" }),
      mockContact({ id: "contact-ada", name: "Ada" }),
    ];

    const result = contactsSyncModule.diffLocalToDistant(local, latest);

    expect(result).toMatchObject({
      hasChanges: true,
      nextState: {
        rootFutureField: "preserved",
        me: { meFutureField: "preserved", name: "Raphael" },
        entries: [{ id: "contact-ada", entryFutureField: "preserved" }],
      },
    });
    expect((result.nextState as { me: { addresses: object[] } }).me.addresses[0]).toMatchObject({
      addressFutureField: "preserved",
    });
  });

  it("should preserve the raw distant state when known Contacts data is equal", () => {
    const distantWithFutureField = {
      ...toWire(populatedContacts),
      futureField: "preserved",
    };

    const result = contactsSyncModule.diffLocalToDistant(populatedContacts, distantWithFutureField);

    expect(result).toEqual({ hasChanges: false, nextState: distantWithFutureField });
  });

  it("should preserve future fields on a retained saved contact and address", () => {
    const current = [mockMeContact(), mockContactWithMultipleAddresses({ id: "contact-ada" })];
    const latest = toWire(current);
    const latestEntry = latest.entries[0];
    const local = [
      mockMeContact(),
      mockContactWithMultipleAddresses({ id: "contact-ada", name: "Ada" }),
    ];
    const distantWithFutureFields = {
      ...latest,
      entries: [
        {
          ...latestEntry,
          contactFutureField: "preserved",
          addresses:
            latestEntry?.addresses.map((address, index) =>
              index === 0 ? { ...address, addressFutureField: "preserved" } : address,
            ) ?? [],
        },
      ],
    };

    const result = contactsSyncModule.diffLocalToDistant(local, distantWithFutureFields);

    expect(result.hasChanges).toBe(true);
    expect((result.nextState as { entries: object[] }).entries[0]).toMatchObject({
      id: "contact-ada",
      name: "Ada",
      contactFutureField: "preserved",
    });
    expect(
      (result.nextState as { entries: Array<{ addresses: object[] }> }).entries[0]?.addresses[0],
    ).toMatchObject({ addressFutureField: "preserved" });
  });

  it("should ignore contact and address ordering", () => {
    const local = [
      mockMeContactWithAddresses(),
      mockContact({ id: "contact-zed", name: "Zed" }),
      mockContact({ id: "contact-ada", name: "Ada" }),
    ];
    const distant = toWire(local);
    const reordered = [local[0], local[2], local[1]].map(contact => ({
      ...contact,
      addresses: [...contact.addresses].reverse(),
    }));

    expect(contactsSyncModule.diffLocalToDistant(reordered, distant).hasChanges).toBe(false);
  });

  it("should keep an invalid distant payload untouched", () => {
    const invalid = {
      version: 1,
      me: { name: "Me", addresses: [] },
      entries: [{ id: "contact-me" }],
    };

    expect(contactsSyncModule.diffLocalToDistant(populatedContacts, invalid)).toEqual({
      hasChanges: false,
      nextState: invalid,
    });
  });

  it("should not publish malformed local Contacts", () => {
    const malformed = [mockMeContact({ id: "unexpected-me-id" })];

    expect(contactsSyncModule.diffLocalToDistant(malformed, null).hasChanges).toBe(false);
  });
});

describe("contactsSyncModule.resolveIncrementalUpdate", () => {
  it("should replace every local contact from a valid distant V1 document", async () => {
    const incomingContacts = [
      mockMeContactWithAddresses({ name: "Raphael" }),
      mockContactWithMultipleAddresses({ id: "contact-ada", name: "Ada" }),
    ];

    const result = await contactsSyncModule.resolveIncrementalUpdate(
      mockEmptyContacts(),
      null,
      toWire(incomingContacts),
    );

    expect(result).toEqual({
      hasChanges: true,
      update: [
        incomingContacts[0],
        {
          ...incomingContacts[1],
          addresses: [...(incomingContacts[1]?.addresses ?? [])].sort((left, right) =>
            left.id.localeCompare(right.id),
          ),
        },
      ],
    });
  });

  it("should not apply a different reference with equivalent known data", async () => {
    const distantCopy = JSON.parse(JSON.stringify(toWire(populatedContacts))) as unknown;

    await expect(
      contactsSyncModule.resolveIncrementalUpdate(populatedContacts, null, distantCopy),
    ).resolves.toEqual({ hasChanges: false });
  });

  it("should ignore an unsupported future version, legacy arrays, and invalid complete data", async () => {
    const invalidDistantStates: unknown[] = [
      { version: 2, me: { name: "Me", addresses: [] }, entries: [] },
      [mockMeContact()],
      { version: 1, me: { name: "Me" }, entries: [] },
      {
        version: 1,
        me: { name: "Me", addresses: [] },
        entries: [
          { id: "contact-ada", name: "Ada", addresses: [] },
          { id: "contact-ada", name: "Ada", addresses: [] },
        ],
      },
    ];

    for (const incoming of invalidDistantStates) {
      await expect(
        contactsSyncModule.resolveIncrementalUpdate(populatedContacts, null, incoming),
      ).resolves.toEqual({ hasChanges: false });
    }
  });

  it("should ignore a distant state with duplicate address identifiers", async () => {
    const address = mockContactAddress();
    const incoming = {
      version: 1,
      me: { name: "Me", addresses: [address, address] },
      entries: [],
    };

    await expect(
      contactsSyncModule.resolveIncrementalUpdate(populatedContacts, null, incoming),
    ).resolves.toEqual({ hasChanges: false });
  });

  it("should reject reserved local role fields in the distant document", async () => {
    const rawMeId = {
      version: 1,
      me: { id: "contact-me", name: "Me", addresses: [] },
      entries: [],
    };
    const rawEntryRole = {
      version: 1,
      me: { name: "Me", addresses: [] },
      entries: [{ id: "contact-ada", isMe: false, name: "Ada", addresses: [] }],
    };

    await expect(
      contactsSyncModule.resolveIncrementalUpdate(populatedContacts, null, rawMeId),
    ).resolves.toEqual({ hasChanges: false });
    await expect(
      contactsSyncModule.resolveIncrementalUpdate(populatedContacts, null, rawEntryRole),
    ).resolves.toEqual({ hasChanges: false });
  });

  it("should not apply the same distant state reference", async () => {
    const distant = toWire(populatedContacts);

    await expect(
      contactsSyncModule.resolveIncrementalUpdate(mockEmptyContacts(), distant, distant),
    ).resolves.toEqual({ hasChanges: false });
  });
});

describe("contactsSyncModule.applyUpdate", () => {
  it("should replace Contacts without mutating frozen local data", async () => {
    const local = Object.freeze(mockEmptyContacts()) as Contact[];
    const incoming = [
      mockMeContactWithAddresses(),
      mockContact({ id: "contact-ada", name: "Ada" }),
    ];
    const resolution = await contactsSyncModule.resolveIncrementalUpdate(
      local,
      null,
      toWire(incoming),
    );

    expect(resolution.hasChanges).toBe(true);
    if (resolution.hasChanges) {
      expect(contactsSyncModule.applyUpdate(local, resolution.update)).toEqual(incoming);
    }
    expect(local).toEqual(mockEmptyContacts());
  });
});
