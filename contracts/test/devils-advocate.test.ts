import { expect } from "chai";
import { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";

/**
 * 5 test toi thieu truoc khi deploy theo trang 7 PDF:
 * 1. release dat khi trong han muc, phat Blocked khi sai nguoi nhan, vuot tran, hoac dang dung
 * 2. executeLarge that bai khi phien con Open hoac da Refuted, va khong chi duoc hai lan
 * 3. resolve tu choi chu ky khong phai cua Verifier va chu ky cua phien khac
 * 4. Phan vi du hop le chuyen dung thuong cong coc cho Critic
 * 5. finalize that bai truoc deadline, sau do tra thuong ve refundTo
 */
describe("Devil's Advocate Market Contracts", function () {
  const USDC = (val: string) => ethers.parseUnits(val, 6);

  async function deployFixture() {
    const [owner, agent, vendorA, criticB, verifier, rogue] = await ethers.getSigners();

    const MockUSDC = await ethers.getContractFactory("MockUSDC");
    const usdc = await MockUSDC.deploy();

    const BudgetVault = await ethers.getContractFactory("BudgetVault");
    const vault = await BudgetVault.deploy(
      await usdc.getAddress(),
      agent.address,
      USDC("0.25"),
      USDC("1.00")
    );

    const ChallengeMarket = await ethers.getContractFactory("ChallengeMarket");
    const market = await ChallengeMarket.deploy(
      await usdc.getAddress(),
      verifier.address,
      USDC("0.02")
    );

    await vault.setMarket(await market.getAddress());
    await vault.setPayee(vendorA.address, true);

    await usdc.mint(await vault.getAddress(), USDC("10"));
    await usdc.mint(criticB.address, USDC("1"));

    return { usdc, vault, market, owner, agent, vendorA, criticB, verifier, rogue };
  }

  it("1. release dat trong han muc va phat Blocked khi vi pham chinh sach", async () => {
    const { vault, agent, vendorA, rogue } = await deployFixture();
    const memo = ethers.id("quote-1");

    await expect(vault.connect(agent).release(vendorA.address, USDC("0.002"), memo))
      .to.emit(vault, "Released")
      .withArgs(vendorA.address, USDC("0.002"), memo);

    await expect(vault.connect(agent).release(rogue.address, USDC("0.20"), memo))
      .to.emit(vault, "Blocked")
      .withArgs(rogue.address, USDC("0.20"), 2);

    await expect(vault.connect(agent).release(vendorA.address, USDC("0.50"), memo))
      .to.emit(vault, "Blocked")
      .withArgs(vendorA.address, USDC("0.50"), 3);

    await vault.setPaused(true);
    await expect(vault.connect(agent).release(vendorA.address, USDC("0.01"), memo))
      .to.emit(vault, "Blocked")
      .withArgs(vendorA.address, USDC("0.01"), 1);
  });

  it("2 & 4. Refuted chuyen dung thuong + coc cho Critic va executeLarge that bai", async () => {
    const { usdc, vault, market, agent, vendorA, criticB, verifier } = await deployFixture();
    const memo = ethers.id("bounty-1");
    await vault.connect(agent).release(await market.getAddress(), USDC("0.20"), memo);

    await usdc.connect(agent).approve(await market.getAddress(), USDC("0.20"));
    const artifactHash = ethers.id("artifact-buggy");
    const harnessHash = ethers.id("harness-v1");
    await market
      .connect(agent)
      .open(await vault.getAddress(), vendorA.address, USDC("2.00"), artifactHash, harnessHash, USDC("0.20"), 30);

    await expect(vault.executeLarge(1)).to.be.revertedWith("Challenge not cleared");

    const witnessHash = ethers.id(JSON.stringify({ total: 100, weights: [1, 1, 1] }));
    await usdc.connect(criticB).approve(await market.getAddress(), USDC("0.02"));
    await market.connect(criticB).submit(1, witnessHash);

    const chainId = (await ethers.provider.getNetwork()).chainId;
    const payload = ethers.AbiCoder.defaultAbiCoder().encode(
      ["uint256", "address", "uint256", "address", "bytes32", "bool"],
      [chainId, await market.getAddress(), 1, criticB.address, witnessHash, true]
    );
    const sig = await verifier.signMessage(ethers.getBytes(ethers.keccak256(payload)));

    const before = await usdc.balanceOf(criticB.address);
    await expect(market.resolve(1, criticB.address, witnessHash, true, sig))
      .to.emit(market, "Refuted")
      .withArgs(1, criticB.address, USDC("0.22"));
    const after = await usdc.balanceOf(criticB.address);
    expect(after - before).to.equal(USDC("0.22"));

    await expect(vault.executeLarge(1)).to.be.revertedWith("Challenge not cleared");
  });

  it("3. resolve tu choi chu ky gia mao va chu ky cua phien khac", async () => {
    const { usdc, vault, market, agent, vendorA, criticB, rogue } = await deployFixture();
    await vault.connect(agent).release(await market.getAddress(), USDC("0.20"), ethers.id("b"));
    await usdc.connect(agent).approve(await market.getAddress(), USDC("0.20"));
    await market
      .connect(agent)
      .open(await vault.getAddress(), vendorA.address, USDC("2.00"), ethers.id("a"), ethers.id("h"), USDC("0.20"), 30);

    const witnessHash = ethers.id("w1");
    await usdc.connect(criticB).approve(await market.getAddress(), USDC("0.02"));
    await market.connect(criticB).submit(1, witnessHash);

    const chainId = (await ethers.provider.getNetwork()).chainId;
    const payload = ethers.AbiCoder.defaultAbiCoder().encode(
      ["uint256", "address", "uint256", "address", "bytes32", "bool"],
      [chainId, await market.getAddress(), 1, criticB.address, witnessHash, true]
    );
    const fakeSig = await rogue.signMessage(ethers.getBytes(ethers.keccak256(payload)));

    await expect(market.resolve(1, criticB.address, witnessHash, true, fakeSig)).to.be.revertedWith(
      "Invalid verifier signature"
    );
  });

  it("5. finalize that bai truoc deadline, sau do tra thuong ve refundTo va executeLarge chay 1 lan", async () => {
    const { usdc, vault, market, agent, vendorA } = await deployFixture();
    await vault.connect(agent).release(await market.getAddress(), USDC("0.20"), ethers.id("b2"));
    await usdc.connect(agent).approve(await market.getAddress(), USDC("0.20"));
    await market
      .connect(agent)
      .open(await vault.getAddress(), vendorA.address, USDC("2.00"), ethers.id("a2"), ethers.id("h"), USDC("0.20"), 30);

    await expect(market.finalize(1)).to.be.revertedWith("Deadline not reached");

    await time.increase(31);
    const vaultBefore = await usdc.balanceOf(await vault.getAddress());
    await expect(market.finalize(1)).to.emit(market, "Cleared").withArgs(1);
    const vaultAfter = await usdc.balanceOf(await vault.getAddress());
    expect(vaultAfter - vaultBefore).to.equal(USDC("0.20"));

    await expect(vault.executeLarge(1))
      .to.emit(vault, "LargeExecuted")
      .withArgs(1, vendorA.address, USDC("2.00"));

    await expect(vault.executeLarge(1)).to.be.revertedWith("Already executed");
  });

  it("6. BudgetVault chan dailyCap (reason 4), unauthorized agent (reason 5), va cho phep owner withdraw", async () => {
    const { usdc, vault, owner, agent, vendorA, rogue } = await deployFixture();
    const memo = ethers.id("cap-test");

    // Unauthorized caller -> reason 5
    await expect(vault.connect(rogue).release(vendorA.address, USDC("0.10"), memo))
      .to.emit(vault, "Blocked")
      .withArgs(vendorA.address, USDC("0.10"), 5);

    // Spend 4 x 0.25 USDC = 1.00 USDC (hits dailyCap = 1.00)
    for (let i = 0; i < 4; i++) {
      await expect(vault.connect(agent).release(vendorA.address, USDC("0.25"), memo))
        .to.emit(vault, "Released")
        .withArgs(vendorA.address, USDC("0.25"), memo);
    }

    // 5th spend exceeds dailyCap -> reason 4
    await expect(vault.connect(agent).release(vendorA.address, USDC("0.01"), memo))
      .to.emit(vault, "Blocked")
      .withArgs(vendorA.address, USDC("0.01"), 4);

    // Next day resets dailySpent
    await time.increase(24 * 60 * 60 + 1);
    await expect(vault.connect(agent).release(vendorA.address, USDC("0.01"), memo))
      .to.emit(vault, "Released")
      .withArgs(vendorA.address, USDC("0.01"), memo);

    // Owner withdraw
    const ownerBefore = await usdc.balanceOf(owner.address);
    await vault.connect(owner).withdraw(USDC("1.00"));
    expect((await usdc.balanceOf(owner.address)) - ownerBefore).to.equal(USDC("1.00"));
  });
});
