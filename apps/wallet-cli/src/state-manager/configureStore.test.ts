import { describe, expect, it } from "bun:test";
import { getSwapQuotesDispatch } from "@domain/api-swap-quotes/store";
import { initMemberCredentials } from "@ledgerhq/ledger-key-ring-protocol/utils";
import "../live-common-setup";
import { KEYCLOAK_TOKEN, makeAuthRoutes } from "../test/helpers/auth-routes";
import {
  installHttpInterceptorsForTests,
  setHttpInterceptorPortForTests,
} from "../test/helpers/cli-runner";
import { MockServer } from "../test/helpers/mock-server";
import { configureWalletCliStore, ensureWalletCliStoreConfigured } from "./configureStore";

describe("configureWalletCliStore", () => {
  it("should authenticate with the injected credential loader", async () => {
    const server = new MockServer(makeAuthRoutes());
    const memberCredentials = initMemberCredentials();
    let loaderCalls = 0;
    server.start();
    await installHttpInterceptorsForTests();
    setHttpInterceptorPortForTests(server.port);

    try {
      const store = configureWalletCliStore(
        {
          swapApiBaseUrl: "https://swap.test",
          ledgerClientVersion: "wallet-cli/test",
        },
        {
          loadTrustchainStore: async () => {
            loaderCalls += 1;
            return { trustchain: null, memberCredentials };
          },
        },
      );

      const token = await store.dispatch((_dispatch, _getState, extra) =>
        extra.authProvider.withToken({
          queryFn: async authToken => authToken,
        }),
      );

      expect(token?.accessToken).toBe(KEYCLOAK_TOKEN);
      expect(loaderCalls).toBe(1);
      expect(store.getState().authEnvironment).toBe("PROD");
      expect(getSwapQuotesDispatch()).toBe(store.dispatch);
    } finally {
      setHttpInterceptorPortForTests(null);
      server.stop();
    }
  });
});

describe("ensureWalletCliStoreConfigured", () => {
  it("should reuse one store and register its swap dispatch", async () => {
    await installHttpInterceptorsForTests();

    const first = ensureWalletCliStoreConfigured();
    const second = ensureWalletCliStoreConfigured();

    expect(second).toBe(first);
    expect(getSwapQuotesDispatch()).toBe(first.dispatch);
  });
});
