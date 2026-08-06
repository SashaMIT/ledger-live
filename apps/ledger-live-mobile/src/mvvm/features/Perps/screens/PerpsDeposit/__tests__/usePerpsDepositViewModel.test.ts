import BigNumber from "bignumber.js";
import { getCryptoCurrencyById } from "@domain/entity-currency-crypto";
import type { AccountLike } from "@ledgerhq/types-live";
import { act, renderHook } from "@tests/test-renderer";
import { usePerpsDepositViewModel } from "../usePerpsDepositViewModel";

const mockOpenDrawer = jest.fn();
jest.mock("LLM/features/ModularDrawer", () => ({
  useModularDrawerController: () => ({ openDrawer: mockOpenDrawer }),
}));

jest.mock("@ledgerhq/live-countervalues-react", () => ({
  ...jest.requireActual("@ledgerhq/live-countervalues-react"),
  useCalculateCountervalueCallback: () => (_currency: unknown, value: BigNumber) => value,
  useCountervaluesState: () => ({}),
}));

/** Atomic units of the funding currency bought by one minor unit of the counter value. */
let mockRate = 1;
jest.mock("@ledgerhq/live-countervalues/logic", () => ({
  ...jest.requireActual("@ledgerhq/live-countervalues/logic"),
  calculate: (_state: unknown, { value }: { value: number }) => value * mockRate,
}));

function createAccount(id: string, currencyId: string, spendableBalance: number): AccountLike {
  const currency = getCryptoCurrencyById(currencyId);
  return {
    type: "Account",
    id,
    currency,
    spendableBalance: new BigNumber(spendableBalance),
    balance: new BigNumber(spendableBalance),
  } as AccountLike;
}

const receiverAccount = createAccount("receiver-1", "ethereum", 0);
const fundingAccount = createAccount("funding-1", "ethereum", 10000);

function createProps(navigate = jest.fn()) {
  return {
    props: { navigation: { navigate }, route: { params: { receiverAccount } } } as never,
    navigate,
  };
}

function selectFundingAccount() {
  const { onAccountSelected } = mockOpenDrawer.mock.calls[0][0];
  act(() => onAccountSelected(fundingAccount));
}

/** The keypad is the only way into the amount, so tests enter digits the same way. */
function typeAmount(pressAmountKey: (key: string) => void, amount: string) {
  act(() => [...amount].forEach(key => pressAmountKey(key)));
}

describe("usePerpsDepositViewModel", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRate = 1;
  });

  it("starts with an empty amount and no funding account", () => {
    const { props } = createProps();
    const { result } = renderHook(() => usePerpsDepositViewModel(props));

    expect(result.current.amountText).toBe("");
    expect(result.current.depositAmount).toBe(0);
    expect(result.current.depositAccountName).toBeNull();
    expect(result.current.depositCurrencyTicker).toBe("USDC");
    expect(result.current.canReview).toBe(false);
  });

  it("keeps partially typed decimals and reports the minimum deposit error", () => {
    const { props } = createProps();
    const { result } = renderHook(() => usePerpsDepositViewModel(props));

    typeAmount(result.current.pressAmountKey, "3.");

    expect(result.current.amountText).toBe("3.");
    expect(result.current.depositAmount).toBe(3);
    expect(result.current.submitError).toEqual({
      isVisible: true,
      labelKey: "perpsDeposit.formErrors.minDeposit",
    });
    expect(result.current.missingAccount).toBe(true);
    expect(result.current.canReview).toBe(false);
  });

  it("types, corrects and clears the amount from the keypad", () => {
    const { props } = createProps();
    const { result } = renderHook(() => usePerpsDepositViewModel(props));

    act(() => ["5", "0", "0"].forEach(key => result.current.pressAmountKey(key)));
    expect(result.current.amountText).toBe("500");

    act(() => result.current.pressAmountKey("delete"));
    expect(result.current.amountText).toBe("50");

    // A leading separator is completed to "0." and repeats are ignored.
    act(() =>
      ["delete", "delete", ".", ".", "2", "5"].forEach(key => result.current.pressAmountKey(key)),
    );
    expect(result.current.amountText).toBe("0.25");

    // Extra decimals are refused, so the amount always matches what is displayed.
    act(() => result.current.pressAmountKey("9"));
    expect(result.current.amountText).toBe("0.25");
    expect(result.current.depositAmount).toBe(0.25);
  });

  it("adopts the funding account picked in the modular drawer", () => {
    const { props } = createProps();
    const { result } = renderHook(() => usePerpsDepositViewModel(props));

    typeAmount(result.current.pressAmountKey, "42");
    act(() => result.current.pickDepositAccount());

    expect(mockOpenDrawer).toHaveBeenCalledWith(
      expect.objectContaining({
        enableAccountSelection: true,
        uiUseCase: "perpetuals:fund",
      }),
    );

    selectFundingAccount();

    expect(result.current.depositCurrencyTicker).toBe("ETH");
    expect(result.current.depositAccountName).not.toBeNull();

    // Picking a new funding account clears the amount, which was priced against the old one.
    expect(result.current.amountText).toBe("");
    expect(result.current.maxAmount).toBe(100);
  });

  it("prices the typed amount into the funding currency", () => {
    // $1 buys 0.001 ETH.
    mockRate = 1e13;
    const { props } = createProps();
    const { result } = renderHook(() => usePerpsDepositViewModel(props));

    typeAmount(result.current.pressAmountKey, "20");
    // Without a funding account there is no currency to price the amount into.
    expect(result.current.formattedDepositAmount).toBe("0");

    act(() => result.current.pickDepositAccount());
    selectFundingAccount();
    typeAmount(result.current.pressAmountKey, "20");

    expect(result.current.formattedDepositAmount).toBe("0.02");
  });

  it("flags amounts above the funding balance", () => {
    const { props } = createProps();
    const { result } = renderHook(() => usePerpsDepositViewModel(props));

    act(() => result.current.pickDepositAccount());
    selectFundingAccount();
    typeAmount(result.current.pressAmountKey, "150");

    expect(result.current.exceedsBalance).toBe(true);
    expect(result.current.submitError).toEqual({
      isVisible: true,
      labelKey: "perpsDeposit.formErrors.amountExceedsBalance",
    });
    expect(result.current.canReview).toBe(false);
  });

  it("enables the review CTA once a funding account and amount are set", () => {
    const { props } = createProps();
    const { result } = renderHook(() => usePerpsDepositViewModel(props));

    act(() => result.current.pickDepositAccount());
    selectFundingAccount();
    typeAmount(result.current.pressAmountKey, "20");

    expect(result.current.canReview).toBe(true);
  });

  it("opens the review with the amount converted into the funding currency", () => {
    const { props } = createProps();
    const { result } = renderHook(() => usePerpsDepositViewModel(props));

    act(() => result.current.pickDepositAccount());
    selectFundingAccount();
    typeAmount(result.current.pressAmountKey, "20");
    act(() => result.current.handleReview());

    expect(result.current.isReviewOpen).toBe(true);
    // $20 priced back into ETH's 18 decimals, for both the funding and receiving side.
    expect(result.current.reviewParams).toEqual({
      depositAccount: fundingAccount,
      receiverAccount,
      amountSent: { value: "0.000000000000002", currencyId: "ethereum" },
      amountReceived: { value: "0.000000000000002", currencyId: "ethereum" },
    });
  });

  it("keeps the review closed while the form is incomplete", () => {
    const { props } = createProps();
    const { result } = renderHook(() => usePerpsDepositViewModel(props));

    typeAmount(result.current.pressAmountKey, "20");
    act(() => result.current.handleReview());

    expect(result.current.isReviewOpen).toBe(false);
    expect(result.current.reviewParams).toBeNull();
  });
});
