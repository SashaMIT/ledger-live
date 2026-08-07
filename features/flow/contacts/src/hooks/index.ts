export { useContacts, useContactsMeContact } from "@features/platform-contacts";
export { useContactsEditDeletePorts } from "./useContactsEditDeletePorts";
export { useContactsAddressDetailActionsPorts } from "./useContactsAddressDetailActionsPorts";
export type {
  ContactAddressSignerLookup,
  ContactSignerValidationPort,
  CreateMockContactSignerValidationPortOptions,
} from "../platform/contactSignerValidationPort";
export { createMockContactSignerValidationPort } from "../platform/contactSignerValidationPort";
