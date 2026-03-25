import { Cl } from "@stacks/transactions";
import { describe, expect, test } from "vitest";

const accounts = simnet.getAccounts();
const deployer = accounts.get("deployer")!;
const w1 = accounts.get("wallet_1")!;
const w2 = accounts.get("wallet_2")!;
const w3 = accounts.get("wallet_3")!;
const w4 = accounts.get("wallet_4")!;
const w5 = accounts.get("wallet_5")!;
const w6 = accounts.get("wallet_6")!;

const CONTRACT = "multi-signature-vault";
const allMembers = [w1, w2, w3, w4, w5];
const contractPrincipal = `${deployer}.${CONTRACT}`;

// Start the contract with custom members and required votes.
function startVault(
  members = allMembers,
  requiredVotes = 3,
  sender = deployer,
) {
  const memberList = Cl.list(members.map(Cl.principal));
  return simnet.callPublicFn(
    CONTRACT,
    "start",
    [memberList, Cl.uint(requiredVotes)],
    sender,
  );
}

// Cast one vote from one member to one recipient.
function castVote(voter: string, recipient: string) {
  return simnet.callPublicFn(
    CONTRACT,
    "vote",
    [Cl.principal(recipient)],
    voter,
  );
}

// Read vote count for one recipient.
function tallyFor(recipient: string) {
  return simnet.callReadOnlyFn(CONTRACT, "tally-votes", [], recipient);
}

// Read current STX balance for any principal.
function stxBalance(principal: string): bigint {
  const stxMap = simnet.getAssetsMap().get("STX");
  return stxMap?.get(principal) ?? 0n;
}

// Deposit STX to the contract from any account.
function depositFrom(sender: string, amount: bigint) {
  return simnet.callPublicFn(CONTRACT, "deposit", [Cl.uint(amount)], sender);
}

// Withdraw all contract STX for one caller.
function withdrawAs(sender: string) {
  return simnet.callPublicFn(CONTRACT, "withdraw", [], sender);
}

// Check all counts in order: [w1, w2, w3, w4, w5].
function expectTallies(expected: [number, number, number, number, number]) {
  allMembers.forEach((member, index) => {
    const tally = tallyFor(member);
    expect(tally.result).toBeUint(expected[index]);
  });
}

// Vote distribution: w1 gets 3, w2 gets 1, w3 gets 1.
function voteScenario1() {
  castVote(w1, w1);
  castVote(w2, w1);
  castVote(w3, w1);
  castVote(w4, w2);
  castVote(w5, w3);
}

// Vote distribution: w1 gets 2, w2 gets 2, and w5 does not vote.
function voteScenario2() {
  castVote(w1, w1);
  castVote(w2, w1);
  castVote(w3, w2);
  castVote(w4, w2);
  // w5 does not vote
}

// Vote distribution: w1 gets 2, w2 gets 2, w3 gets 1.
function voteScenario3() {
  castVote(w1, w1);
  castVote(w2, w1);
  castVote(w3, w2);
  castVote(w4, w2);
  castVote(w5, w3);
}

// First there are 5 different votes, then w4 and w5 change to w1.
// Final result: w1=3, w2=1, w3=1, w4=0, w5=0.
function voteScenario4() {
  castVote(w1, w1);
  castVote(w2, w2);
  castVote(w3, w3);
  castVote(w4, w4);
  castVote(w5, w5);

  castVote(w4, w1);
  castVote(w5, w1);
}

describe("start validations", () => {
  test("fails when required votes are higher than member list", () => {
    const response = startVault([w1, w2], 3, deployer);

    expect(response.result).toBeErr(Cl.uint(102));
  });

  test("fails when a non-owner tries to start", () => {
    const response = startVault([w1, w2, w3], 2, w1);

    expect(response.result).toBeErr(Cl.uint(100));
  });

  test("fails when start is called a second time", () => {
    const firstStart = startVault();
    const secondStart = startVault();

    expect(firstStart.result).toBeOk(Cl.bool(true));
    expect(secondStart.result).toBeErr(Cl.uint(101));
  });
});

describe("vote permissions and changes", () => {
  test("fails when a non-member tries to vote", () => {
    // This list does not include deployer.
    startVault([w1, w2, w3, w4, w5], 3, deployer);

    const voteResponse = castVote(deployer, w1);

    expect(voteResponse.result).toBeErr(Cl.uint(103));
  });

  test("unvote removes one vote from the selected recipient", () => {
    startVault();
    voteScenario3();

    const before = tallyFor(w3);
    expect(before.result).toBeUint(1);

    const unvoteResponse = simnet.callPublicFn(CONTRACT, "unvote", [], w5);
    expect(unvoteResponse.result).toBeOk(Cl.bool(true));

    const after = tallyFor(w3);
    expect(after.result).toBeUint(0);
  });
});

describe("tally-votes", () => {
  test("scenario 1: w1 has 3 votes, w2 has 1, w3 has 1", () => {
    startVault();
    voteScenario1();
    expectTallies([3, 1, 1, 0, 0]);
  });

  test("scenario 2: w1 has 2 votes, w2 has 2, w5 has 0", () => {
    startVault();
    voteScenario2();
    expectTallies([2, 2, 0, 0, 0]);

    // No one reaches 3 votes, so the threshold is not met.
    expect(tallyFor(w1).result).toBeUint(2);
    expect(tallyFor(w2).result).toBeUint(2);
  });

  test("scenario 3: w1 has 2 votes, w2 has 2, w3 has 1", () => {
    startVault();
    voteScenario3();
    expectTallies([2, 2, 1, 0, 0]);
  });

  test("scenario 4: 5 different votes, 2 change to w1, and w1 reaches 3", () => {
    startVault();
    voteScenario4();
    expectTallies([3, 1, 1, 0, 0]);
  });
});

describe("deposit and withdraw", () => {
  test("any account can deposit, even if it is not in setup members", () => {
    // Start with members w1..w5 only.
    startVault();

    const beforeContract = stxBalance(contractPrincipal);
    const depositTx = depositFrom(w6, 500n);
    const afterContract = stxBalance(contractPrincipal);

    expect(depositTx.result).toBeOk(Cl.bool(true));
    expect(afterContract - beforeContract).toBe(500n);
  });

  test("deposit also works before start is called", () => {
    const beforeContract = stxBalance(contractPrincipal);
    const depositTx = depositFrom(w6, 120n);
    const afterContract = stxBalance(contractPrincipal);

    expect(depositTx.result).toBeOk(Cl.bool(true));
    expect(afterContract - beforeContract).toBe(120n);
  });

  test("withdraw fails when votes are below threshold", () => {
    startVault();
    voteScenario2();
    depositFrom(w6, 300n);

    const withdrawTx = withdrawAs(w1);
    expect(withdrawTx.result).toBeErr(Cl.uint(104));
  });

  test("withdraw transfers full contract balance when threshold is met", () => {
    startVault();
    voteScenario1();

    depositFrom(w6, 400n);
    depositFrom(deployer, 100n);

    const beforeRecipient = stxBalance(w1);
    const beforeContract = stxBalance(contractPrincipal);

    const withdrawTx = withdrawAs(w1);

    const afterRecipient = stxBalance(w1);
    const afterContract = stxBalance(contractPrincipal);

    expect(withdrawTx.result).toBeOk(Cl.bool(true));
    expect(beforeContract).toBe(500n);
    expect(afterContract).toBe(0n);
    expect(afterRecipient - beforeRecipient).toBe(500n);
  });

  test("a different member can withdraw if that member reaches threshold", () => {
    startVault();

    // Give w2 exactly 3 votes.
    castVote(w1, w2);
    castVote(w2, w2);
    castVote(w3, w2);

    depositFrom(w6, 250n);

    const beforeW2 = stxBalance(w2);
    const withdrawTx = withdrawAs(w2);
    const afterW2 = stxBalance(w2);

    expect(withdrawTx.result).toBeOk(Cl.bool(true));
    expect(afterW2 - beforeW2).toBe(250n);
  });
});
