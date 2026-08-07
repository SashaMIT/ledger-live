import type { LkrpIdentityProviderStore } from "@ledgerhq/ledger-key-ring-protocol";
import { Session } from "../session/session-store";
import { getOrCreateMemberCredentials } from "./keychain";
import { resolveWrappingKey } from "./load-key-ring";

type WalletCliTrustchainStoreLoaderDependencies = {
  readSession: () => Promise<Session>;
  resolveWrappingKey: typeof resolveWrappingKey;
  getOrCreateMemberCredentials: typeof getOrCreateMemberCredentials;
};

export type WalletCliTrustchainStoreLoader = () => Promise<LkrpIdentityProviderStore>;

export function createWalletCliTrustchainStoreLoader({
  readSession,
  resolveWrappingKey,
  getOrCreateMemberCredentials,
}: WalletCliTrustchainStoreLoaderDependencies): WalletCliTrustchainStoreLoader {
  return async () => {
    const session = await readSession();
    const wrappingKey = await resolveWrappingKey(session);
    const memberCredentials = await getOrCreateMemberCredentials({
      wrappingKey,
      createMemberCredentials: session.trustchain
        ? () => {
            throw new Error(
              "Member credentials not found in the OS keychain. Run `wallet-cli ring destroy` then `wallet-cli ring init` to reset.",
            );
          }
        : undefined,
    });

    return {
      trustchain: session.trustchain ? { rootId: session.trustchain.rootId } : null,
      memberCredentials,
    };
  };
}

export const loadWalletCliTrustchainStore = createWalletCliTrustchainStoreLoader({
  readSession: () => Session.read(),
  resolveWrappingKey,
  getOrCreateMemberCredentials,
});
