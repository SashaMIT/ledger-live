import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { initMemberCredentials } from "@ledgerhq/ledger-key-ring-protocol/utils";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Session } from "../session/session-store";
import {
  inMemoryMemberCredentialRepository,
  withInMemoryMemberCredentialRepository,
} from "../test/helpers/in-memory-member-credential-repository";
import { savePrivateKey } from "./keychain";
import {
  createWalletCliTrustchainStoreLoader,
  loadWalletCliTrustchainStore,
} from "./load-auth-trustchain-store";

const loadProductionTrustchainStore = () =>
  withInMemoryMemberCredentialRepository(() => loadWalletCliTrustchainStore());

describe("createWalletCliTrustchainStoreLoader", () => {
  it("should delegate credential creation when no trustchain exists", async () => {
    const session = Session.from([]);
    const memberCredentials = initMemberCredentials();
    const loader = createWalletCliTrustchainStoreLoader({
      readSession: async () => session,
      resolveWrappingKey: async receivedSession => {
        expect(receivedSession).toBe(session);
        return undefined;
      },
      getOrCreateMemberCredentials: async options => {
        if (!options) throw new Error("Expected credential options");
        expect(options.wrappingKey).toBeUndefined();
        expect(options.createMemberCredentials).toBeUndefined();
        return memberCredentials;
      },
    });

    await expect(loader()).resolves.toEqual({
      trustchain: null,
      memberCredentials,
    });
  });

  it("should map the trustchain root and prevent replacement credentials", async () => {
    const session = Session.from([]);
    session.setTrustchain({
      rootId: "injected-root",
      applicationPath: "m/0'/17'/0'",
    });
    const memberCredentials = initMemberCredentials();
    const loader = createWalletCliTrustchainStoreLoader({
      readSession: async () => session,
      resolveWrappingKey: async () => undefined,
      getOrCreateMemberCredentials: async options => {
        if (!options) throw new Error("Expected credential options");
        expect(options.createMemberCredentials).toBeDefined();
        expect(() => options.createMemberCredentials?.()).toThrow(/member credentials not found/i);
        return memberCredentials;
      },
    });

    await expect(loader()).resolves.toEqual({
      trustchain: { rootId: "injected-root" },
      memberCredentials,
    });
  });
});

describe("loadWalletCliTrustchainStore", () => {
  let stateDir: string;
  let previousStateDir: string | undefined;

  beforeEach(() => {
    stateDir = mkdtempSync(join(tmpdir(), "wallet-cli-auth-test-"));
    previousStateDir = process.env.XDG_STATE_HOME;
    process.env.XDG_STATE_HOME = stateDir;
    inMemoryMemberCredentialRepository.clear();
  });

  afterEach(() => {
    inMemoryMemberCredentialRepository.setReadError(undefined);
    if (previousStateDir === undefined) {
      delete process.env.XDG_STATE_HOME;
    } else {
      process.env.XDG_STATE_HOME = previousStateDir;
    }
    rmSync(stateDir, { recursive: true, force: true });
  });

  it("should persist one generated credential across concurrent authentication", async () => {
    const [first, ...others] = await Promise.all(
      Array.from({ length: 5 }, loadProductionTrustchainStore),
    );

    expect(first.trustchain).toBeNull();
    expect(others.map(store => store.memberCredentials)).toEqual(
      Array.from({ length: 4 }, () => first.memberCredentials),
    );
    expect(inMemoryMemberCredentialRepository.entries.size).toBe(1);
  });

  it("should not replace credentials when the keychain cannot be read", async () => {
    inMemoryMemberCredentialRepository.setReadError(new Error("Keychain is locked"));

    await expect(loadProductionTrustchainStore()).rejects.toThrow("Keychain is locked");
    expect(inMemoryMemberCredentialRepository.entries.size).toBe(0);
  });

  it("should reclaim one stale process lock without creating duplicate credentials", async () => {
    const lockDir = join(stateDir, "ledger-wallet-cli", "member-credentials.lock");
    const exitedProcess = Bun.spawn([process.execPath, "-e", ""]);
    await exitedProcess.exited;
    mkdirSync(lockDir, { recursive: true });
    writeFileSync(
      join(lockDir, "owner.json"),
      JSON.stringify({ pid: exitedProcess.pid, token: "stale", createdAt: Date.now() }),
    );

    const stores = await Promise.all([
      loadProductionTrustchainStore(),
      loadProductionTrustchainStore(),
    ]);

    expect(stores[0]?.memberCredentials).toEqual(stores[1]?.memberCredentials);
    expect(inMemoryMemberCredentialRepository.entries.size).toBe(1);
  });

  it("should reuse ring credentials and include the trustchain root", async () => {
    const memberCredentials = initMemberCredentials();
    const session = Session.from([]);
    session.setTrustchain({
      rootId: "wallet-cli-root",
      applicationPath: "m/0'/17'/0'",
    });
    session.write();
    await withInMemoryMemberCredentialRepository(() =>
      savePrivateKey(memberCredentials.privatekey, memberCredentials.pubkey),
    );

    await expect(loadProductionTrustchainStore()).resolves.toEqual({
      trustchain: { rootId: "wallet-cli-root" },
      memberCredentials,
    });
  });
});
