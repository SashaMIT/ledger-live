import { configureStore, createListenerMiddleware } from "@reduxjs/toolkit";
import { AuthSDK } from "@ledgerhq/ledger-auth";
import { LkrpIdentityProvider } from "@ledgerhq/ledger-key-ring-protocol";
import { setSwapQuotesStore } from "@domain/api-swap-quotes/store";
import { swapApi, swapApiExtra, type SwapApiExtra } from "@shared/api-services";
import {
  authApiExtraWithoutFeatureFlags,
  authEnvironmentReducer,
  setAuthEnvironment,
  type AuthEnvironmentState,
} from "@shared/auth";
import { getEnv } from "@shared/env";
import {
  loadWalletCliTrustchainStore,
  type WalletCliTrustchainStoreLoader,
} from "../key-ring/load-auth-trustchain-store";

type WalletCliState = {
  authEnvironment: AuthEnvironmentState;
  [swapApi.reducerPath]: ReturnType<typeof swapApi.reducer>;
};

type WalletCliStore = ReturnType<typeof configureWalletCliStore>;
type WalletCliStoreDependencies = {
  loadTrustchainStore: WalletCliTrustchainStoreLoader;
};

let walletCliStore: WalletCliStore | undefined;

export function ensureWalletCliStoreConfigured(): WalletCliStore {
  walletCliStore ??= createWalletCliStore();
  return walletCliStore;
}

export function createWalletCliStore(): WalletCliStore {
  return configureWalletCliStore(
    {
      swapApiBaseUrl: getEnv("SWAP_API_BASE"),
      ledgerClientVersion: getEnv("LEDGER_CLIENT_VERSION"),
    },
    {
      loadTrustchainStore: loadWalletCliTrustchainStore,
    },
  );
}

export function configureWalletCliStore(
  swapExtra: SwapApiExtra,
  { loadTrustchainStore }: WalletCliStoreDependencies,
) {
  const listenerMiddleware = createListenerMiddleware<WalletCliState>();
  const store = configureStore({
    reducer: {
      authEnvironment: authEnvironmentReducer,
      [swapApi.reducerPath]: swapApi.reducer,
    },
    middleware: getDefaultMiddleware =>
      getDefaultMiddleware({
        serializableCheck: false,
        thunk: {
          extraArgument: {
            ...swapApiExtra(swapExtra),
            ...authApiExtraWithoutFeatureFlags({
              startListening: listenerMiddleware.startListening,
              providerParams: undefined,
              createAuthProvider: environment =>
                new AuthSDK(
                  {
                    clientId: getEnv("LEDGER_AUTH_CLIENT_ID"),
                    keycloakBaseUrl: getEnv(`LEDGER_AUTH_KEYCLOAK_BASE_URL_${environment}`),
                    keycloakRealm: getEnv("LEDGER_AUTH_KEYCLOAK_REALM"),
                    disablePkce: true,
                  },
                  {
                    provider: new LkrpIdentityProvider({
                      loadTrustchainStore,
                    }),
                  },
                ),
            }),
          },
        },
      })
        .prepend(listenerMiddleware.middleware)
        .concat(swapApi.middleware),
  });

  store.dispatch(setAuthEnvironment("PROD"));
  setSwapQuotesStore(store.dispatch);
  return store;
}
