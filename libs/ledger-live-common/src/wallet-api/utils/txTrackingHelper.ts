import { Transaction as EvmTransaction } from "@ledgerhq/coin-evm/types/transaction";
import { DAPP_SELECTORS } from "@ledgerhq/hw-app-eth";

/** No call data: the transaction really is a plain value transfer. */
const PLAIN_TRANSFER = "transfer";
/**
 * Call data whose 4-byte selector is not in `DAPP_SELECTORS`. Reported as its own
 * value rather than "transfer", so an unrecognised contract call is countable
 * instead of being indistinguishable from a real ERC-20 transfer.
 */
const UNRECOGNISED = "unknown";

export const getTxType = (tx: EvmTransaction): string => {
  if (!tx?.data?.length) return PLAIN_TRANSFER;

  const txSelector = `0x${tx.data.toString("hex").substring(0, 8)}`;
  return DAPP_SELECTORS[txSelector] ?? UNRECOGNISED;
};
