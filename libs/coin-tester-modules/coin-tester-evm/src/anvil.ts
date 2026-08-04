import chalk from "chalk";
import * as compose from "docker-compose";
import { COIN_TESTER_EVM_MNEMONIC } from "./signer";

export const spawnAnvil = async (chain: string): Promise<void> => {
  console.log("Starting anvil...");
  await compose.upOne("anvil", {
    cwd: __dirname,
    log: Boolean(process.env.DEBUG),
    env: {
      ...process.env,
      CHAIN: chain,
      SEED: COIN_TESTER_EVM_MNEMONIC,
    },
    commandOptions: ["--wait"],
  });

  console.log(chalk.bgBlueBright(" -  ANVIL READY ✅  - "));
};

export const killAnvil = async (): Promise<void> => {
  console.log("Stopping anvil...");
  await compose.down({
    cwd: __dirname,
    log: Boolean(process.env.DEBUG),
    env: process.env,
    commandOptions: ["--remove-orphans"],
  });
};

["exit", "SIGINT", "SIGQUIT", "SIGTERM", "SIGUSR1", "SIGUSR2", "uncaughtException"].forEach(e =>
  process.on(e, () => {
    killAnvil().catch(() => {});
  }),
);
