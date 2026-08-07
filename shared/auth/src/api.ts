import type { AnyListenerPredicate, TypedStartListening } from "@reduxjs/toolkit";
import { selectFeature, type FeatureId, type WithFeatureFlags } from "@shared/feature-flags";
import {
  authEnvironmentSelector,
  setAuthEnvironment,
  type AuthEnvironment,
  type AuthEnvironmentState,
} from "./data";
import type { AuthProvider } from "./types";
import { AuthProviderUnavailableError } from "./errors";

export interface AuthApiExtra {
  readonly authProvider: AuthProvider;
}

export type AuthFeatureId = Extract<FeatureId, "lwdAuth" | "lwmAuth">;

export function authApiExtra<
  State extends StateWithAuthEnvironment & WithFeatureFlags,
  ProviderParams,
>(options: FeatureFlaggedAuthApiExtraOptions<State, ProviderParams>): AuthApiExtra {
  return createAuthApiExtra(options, {
    selectEnabled: state => !!state && selectFeature(state, options.authFeatureId).enabled,
    predicate: action =>
      action.type.startsWith("featureFlags/") || setAuthEnvironment.match(action),
  });
}

export function authApiExtraWithoutFeatureFlags<
  State extends StateWithAuthEnvironment,
  ProviderParams,
>(options: AuthApiExtraOptions<State, ProviderParams>): AuthApiExtra {
  return createAuthApiExtra(options, {
    selectEnabled: () => true,
    predicate: action => setAuthEnvironment.match(action),
  });
}

function createAuthApiExtra<State extends StateWithAuthEnvironment, ProviderParams>(
  {
    startListening,
    providerParams,
    createAuthProvider,
  }: AuthApiExtraOptions<State, ProviderParams>,
  mode: AuthMode<State>,
): AuthApiExtra {
  let authEnabled = mode.selectEnabled();
  let provider: AuthProvider | undefined;

  startListening({
    predicate: mode.predicate,
    effect(_action, listenerApi) {
      const state = listenerApi.getState();
      authEnabled = mode.selectEnabled(state);
      if (!authEnabled || provider) return;
      const environment = authEnvironmentSelector(state);
      if (environment) {
        provider = createAuthProvider(environment, providerParams);
      }
    },
  });

  return {
    authProvider: {
      withToken(options) {
        if (!authEnabled) return options.queryFn();
        if (!provider) throw new AuthProviderUnavailableError();
        return provider.withToken(options);
      },
    },
  };
}

export interface AuthApiExtraOptions<State extends StateWithAuthEnvironment, ProviderParams> {
  startListening: TypedStartListening<State>;
  providerParams: ProviderParams;
  createAuthProvider(environment: AuthEnvironment, providerParams: ProviderParams): AuthProvider;
}

export type FeatureFlaggedAuthApiExtraOptions<
  State extends StateWithAuthEnvironment & WithFeatureFlags,
  ProviderParams,
> = AuthApiExtraOptions<State, ProviderParams> & {
  authFeatureId: AuthFeatureId;
};

type AuthMode<State> = {
  predicate: AnyListenerPredicate<State>;
  selectEnabled(state?: State): boolean;
};

interface StateWithAuthEnvironment {
  authEnvironment: AuthEnvironmentState;
}
