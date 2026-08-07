import { describeCloudSyncModuleContract } from "@shared/cloud-sync-module/moduleRequirements";
import {
  mockContact,
  mockContactWithMultipleAddresses,
  mockMeContact,
  mockMeContactWithAddresses,
} from "./schema.mock";
import { ContactsDistantSchema, contactsSyncModule } from "./cloudSyncModule";
import type { Contact } from "./types";

const populatedContacts: Contact[] = [
  mockMeContactWithAddresses(),
  mockContactWithMultipleAddresses(),
];

describeCloudSyncModuleContract("contactsSyncModule contract", contactsSyncModule, {
  emptyLocalState: [],
  nonEmptyLocalState: populatedContacts,
  matchingDistantState: populatedContacts,
});

describe("ContactsDistantSchema", () => {
  it("should accept unknown distant entries", () => {
    const input = [mockMeContact(), null, { unsupported: true }];

    expect(ContactsDistantSchema.parse(input)).toEqual(input);
  });
});

describe("contactsSyncModule.diffLocalToDistant", () => {
  it("should not create a distant state for an empty local state", () => {
    const result = contactsSyncModule.diffLocalToDistant([], null);

    expect(result).toEqual({ hasChanges: false, nextState: [] });
  });

  it("should publish a populated local state when the distant slot is absent", () => {
    const result = contactsSyncModule.diffLocalToDistant(populatedContacts, null);

    expect(result).toEqual({ hasChanges: true, nextState: populatedContacts });
  });

  it("should preserve the raw distant state when canonical contacts are equal", () => {
    const distantWithFutureField = [
      { ...populatedContacts[0], futureField: "preserved" },
      populatedContacts[1],
    ];

    const result = contactsSyncModule.diffLocalToDistant(populatedContacts, distantWithFutureField);

    expect(result.hasChanges).toBe(false);
    expect(result.nextState).toBe(distantWithFutureField);
  });

  it("should publish a complete replacement when contacts differ", () => {
    const local = [mockMeContact(), mockContact({ name: "Ada" })];
    const distant = [mockMeContact(), mockContact({ name: "Ben" })];

    const result = contactsSyncModule.diffLocalToDistant(local, distant);

    expect(result).toEqual({ hasChanges: true, nextState: local });
  });

  it("should publish a complete replacement when a contact is added locally", () => {
    const local = [mockMeContact(), mockContact()];
    const distant = [mockMeContact()];

    const result = contactsSyncModule.diffLocalToDistant(local, distant);

    expect(result).toEqual({ hasChanges: true, nextState: local });
  });

  it("should publish a complete replacement when a contact is removed locally", () => {
    const local = [mockMeContact()];
    const distant = [mockMeContact(), mockContact()];

    const result = contactsSyncModule.diffLocalToDistant(local, distant);

    expect(result).toEqual({ hasChanges: true, nextState: local });
  });

  it("should publish a complete replacement when contact order changes", () => {
    const local = [mockMeContact(), mockContact()];
    const distant = [mockContact(), mockMeContact()];

    const result = contactsSyncModule.diffLocalToDistant(local, distant);

    expect(result).toEqual({ hasChanges: true, nextState: local });
  });

  it("should keep the distant state when the local state has no Me contact", () => {
    const distant = [mockMeContact(), mockContact()];

    const result = contactsSyncModule.diffLocalToDistant([mockContact()], distant);

    expect(result).toEqual({ hasChanges: false, nextState: distant });
  });
});

describe("contactsSyncModule.resolveIncrementalUpdate", () => {
  it("should keep local contacts when the distant slot is absent", async () => {
    const result = await contactsSyncModule.resolveIncrementalUpdate(populatedContacts, null, null);

    expect(result).toEqual({ hasChanges: false });
  });

  it("should not apply the same distant state reference", async () => {
    const distant = [...populatedContacts];

    const result = await contactsSyncModule.resolveIncrementalUpdate([], distant, distant);

    expect(result).toEqual({ hasChanges: false });
  });

  it("should not apply a different reference with equal contacts", async () => {
    const distantCopy = populatedContacts.map(contact => ({
      ...contact,
      addresses: [...contact.addresses],
    }));

    const result = await contactsSyncModule.resolveIncrementalUpdate(
      populatedContacts,
      null,
      distantCopy,
    );

    expect(result).toEqual({ hasChanges: false });
  });

  it("should replace every local contact with a valid distant state", async () => {
    const local = [mockMeContact(), mockContact({ id: "contact-local", name: "Local" })];
    const incoming = [
      mockMeContactWithAddresses({ name: "Raphael" }),
      mockContactWithMultipleAddresses({ id: "contact-ada", name: "Ada" }),
    ];

    const result = await contactsSyncModule.resolveIncrementalUpdate(local, null, incoming);

    expect(result).toEqual({ hasChanges: true, update: incoming });
    if (result.hasChanges) {
      expect(contactsSyncModule.applyUpdate(local, result.update)).toEqual(incoming);
    }
  });

  it("should ignore an invalid distant contact list", async () => {
    const incoming = [mockMeContact(), { invalid: true }];

    const result = await contactsSyncModule.resolveIncrementalUpdate(
      populatedContacts,
      null,
      incoming,
    );

    expect(result).toEqual({ hasChanges: false });
  });

  it("should ignore a distant list without Me", async () => {
    const result = await contactsSyncModule.resolveIncrementalUpdate(populatedContacts, null, [
      mockContact(),
    ]);

    expect(result).toEqual({ hasChanges: false });
  });

  it("should ignore a distant list with multiple Me contacts", async () => {
    const result = await contactsSyncModule.resolveIncrementalUpdate(populatedContacts, null, [
      mockMeContact(),
      mockMeContact({ id: "contact-other-me", name: "Other" }),
    ]);

    expect(result).toEqual({ hasChanges: false });
  });
});

describe("contactsSyncModule.applyUpdate", () => {
  it("should replace contacts without mutating the frozen local state", () => {
    const local = Object.freeze([mockMeContact(), mockContact()]) as Contact[];
    const update = [mockMeContactWithAddresses(), mockContact({ id: "contact-ada", name: "Ada" })];

    const result = contactsSyncModule.applyUpdate(local, update);

    expect(result).toBe(update);
    expect(local).toEqual([mockMeContact(), mockContact()]);
  });
});
