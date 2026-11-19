import { expect } from "chai";
import { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import * as fs from "fs";
import * as path from "path";

/**
 * Test ChallengeMarket (Phase 1, muc 8 cua docs/PLAN-lat2.md).
 *
 * Cac truong hop cua muc 5 Phase 1 da BO / DOI vi khong ap dung cho repo nay:
 *  - "forge test", "vm.sign": repo dung Hardhat; chu ky tao bang signer.signMessage.
 *  - Custom error: muc 8.2 giu `require` kem chuoi, nen kiem tra bang revertedWith("...").
 *  - getChallenge / submissionOf / challengeCount / criticStake: khong them (muc 8.2),
 *    dung getter public san co: challenges(), submissions(), pendingCount(), nextId, stakeAmount.
 *  - "submit bi tu choi sau deadline" kiem tra bang cach tang thoi gian vuot han (hop dong dung `<=`).
 *  - Digest JS == Solidity: kiem tra bang vector co dinh trong shared/test-vectors/verifier-digest.json
 *    (phan JS) va bang viec contract that su chap nhan chu ky tinh theo cong thuc JS (phan Solidity).
 * Them ngoai muc 5: "valid=false sau khi da Refuted" (tich thu coc ve refundTo), theo muc 8.2.
 */
describe("ChallengeMarket", function () {
  const USDC = (v: string) => ethers.parseUnits(v, 6);
  const BOUNTY = USDC("0.20");
  const STAKE = USDC("0.02");
  const WINDOW = 30;

  const abi = ethers.AbiCoder.defaultAbiCoder();
  const witnessJson = (w: object) => JSON.stringify(w);
  // Muc 8.3: witnessHash gan voi dia chi Critic.
  const witnessHashOf = (critic: string, witness: string) =>
    ethers.solidityPackedKeccak256(["address", "string"], [critic, witness]);

  async function deployFixture() {
    const [opener, refundTo, payee, criticA, criticB, verifier, rogue, stranger] = await ethers.getSigners();

    const usdc = await (await ethers.getContractFactory("MockUSDC")).deploy();
    const market = await (
      await ethers.getContractFactory("ChallengeMarket")
    ).deploy(await usdc.getAddress(), verifier.address, STAKE);

    await usdc.mint(opener.address, USDC("5"));
    await usdc.mint(criticA.address, USDC("1"));
    await usdc.mint(criticB.address, USDC("1"));
    for (const s of [opener, criticA, criticB]) {
      await usdc.connect(s).approve(await market.getAddress(), ethers.MaxUint256);
    }

    const chainId = (await ethers.provider.getNetwork()).chainId;
    const marketAddress = await market.getAddress();

    async function openChallenge() {
      const id = await market.nextId();
      await market
        .connect(opener)
        .open(refundTo.address, payee.address, USDC("2"), ethers.id("artifact"), ethers.id("harness"), BOUNTY, WINDOW);
      return id;
    }

    async function submitFor(critic: typeof criticA, id: bigint, witness = witnessJson({ total: 100, weights: [1, 1, 1] })) {
      const wh = witnessHashOf(critic.address, witness);
      await market.connect(critic).submit(id, wh);
      return wh;
    }

    async function sign(
      signer: typeof verifier,
      id: bigint,
      critic: string,
      wh: string,
      valid: boolean,
      marketAddr = marketAddress
    ) {
      const digest = ethers.keccak256(
        abi.encode(
          ["uint256", "address", "uint256", "address", "bytes32", "bool"],
          [chainId, marketAddr, id, critic, wh, valid]
        )
      );
      return signer.signMessage(ethers.getBytes(digest));
    }

    return {
      usdc, market, marketAddress, chainId,
      opener, refundTo, payee, criticA, criticB, verifier, rogue, stranger,
      openChallenge, submitFor, sign,
    };
  }

  describe("open", function () {
    it("keo dung bounty, dat dung deadline va phat Opened", async () => {
      const { usdc, market, marketAddress, opener, refundTo, payee } = await deployFixture();
      const before = await usdc.balanceOf(opener.address);

      const tx = await market
        .connect(opener)
        .open(refundTo.address, payee.address, USDC("2"), ethers.id("a"), ethers.id("h"), BOUNTY, WINDOW);
      const block = await ethers.provider.getBlock(tx.blockNumber!);
      const deadline = BigInt(block!.timestamp + WINDOW);

      await expect(tx).to.emit(market, "Opened").withArgs(1, opener.address, BOUNTY, deadline);
      expect(before - (await usdc.balanceOf(opener.address))).to.equal(BOUNTY);
      expect(await usdc.balanceOf(marketAddress)).to.equal(BOUNTY);

      const c = await market.challenges(1);
      expect(c.opener).to.equal(opener.address);
      expect(c.refundTo).to.equal(refundTo.address);
      expect(c.payee).to.equal(payee.address);
      expect(c.amount).to.equal(USDC("2"));
      expect(c.bounty).to.equal(BOUNTY);
      expect(c.deadline).to.equal(deadline);
      expect(c.status).to.equal(0);
      expect(await market.statusOf(1)).to.equal(0);
      expect(await market.nextId()).to.equal(2);
    });

    it("tu choi bounty = 0, window = 0, refundTo = 0", async () => {
      const { market, opener, refundTo, payee } = await deployFixture();
      const a = ethers.id("a");
      await expect(
        market.connect(opener).open(refundTo.address, payee.address, 1, a, a, 0, WINDOW)
      ).to.be.revertedWith("Bounty must be positive");
      await expect(
        market.connect(opener).open(refundTo.address, payee.address, 1, a, a, BOUNTY, 0)
      ).to.be.revertedWith("Window must be positive");
      await expect(
        market.connect(opener).open(ethers.ZeroAddress, payee.address, 1, a, a, BOUNTY, WINDOW)
      ).to.be.revertedWith("Invalid refundTo");
    });
  });

  describe("submit", function () {
    it("keo coc, luu witnessHash, tang pendingCount va phat Submitted", async () => {
      const { usdc, market, marketAddress, criticA, openChallenge } = await deployFixture();
      const id = await openChallenge();
      const wh = witnessHashOf(criticA.address, witnessJson({ total: 100, weights: [1, 1, 1] }));
      const before = await usdc.balanceOf(criticA.address);

      await expect(market.connect(criticA).submit(id, wh)).to.emit(market, "Submitted").withArgs(id, criticA.address, wh);

      expect(before - (await usdc.balanceOf(criticA.address))).to.equal(STAKE);
      expect(await usdc.balanceOf(marketAddress)).to.equal(BOUNTY + STAKE);
      expect(await market.submissions(id, criticA.address)).to.equal(wh);
      expect(await market.pendingCount(id)).to.equal(1);
    });

    it("bi tu choi sau deadline", async () => {
      const { market, criticA, openChallenge } = await deployFixture();
      const id = await openChallenge();
      await time.increase(WINDOW + 5);
      await expect(market.connect(criticA).submit(id, ethers.id("w"))).to.be.revertedWith("Challenge window expired");
    });

    it("bi tu choi khi phien khong con Open (da Refuted)", async () => {
      const { market, criticA, criticB, verifier, openChallenge, submitFor, sign } = await deployFixture();
      const id = await openChallenge();
      const wh = await submitFor(criticA, id);
      await market.resolve(id, criticA.address, wh, true, await sign(verifier, id, criticA.address, wh, true));
      expect(await market.statusOf(id)).to.equal(1);

      await expect(market.connect(criticB).submit(id, ethers.id("w"))).to.be.revertedWith("Challenge not open");
    });

    it("bi tu choi voi phien khong ton tai", async () => {
      const { market, criticA } = await deployFixture();
      await expect(market.connect(criticA).submit(99, ethers.id("w"))).to.be.revertedWith("Unknown challenge");
    });

    it("bi tu choi khi cung Critic nop lan hai", async () => {
      const { market, criticA, openChallenge, submitFor } = await deployFixture();
      const id = await openChallenge();
      await submitFor(criticA, id);
      await expect(market.connect(criticA).submit(id, ethers.id("other"))).to.be.revertedWith("Already submitted");
    });
  });

  describe("resolve", function () {
    it("phan vi du hop le: tra bounty + coc cho Critic, phien thanh Refuted", async () => {
      const { usdc, market, marketAddress, criticA, verifier, openChallenge, submitFor, sign } = await deployFixture();
      const id = await openChallenge();
      const wh = await submitFor(criticA, id);
      const before = await usdc.balanceOf(criticA.address);

      await expect(market.resolve(id, criticA.address, wh, true, await sign(verifier, id, criticA.address, wh, true)))
        .to.emit(market, "Refuted")
        .withArgs(id, criticA.address, BOUNTY + STAKE);

      expect((await usdc.balanceOf(criticA.address)) - before).to.equal(BOUNTY + STAKE);
      expect(await usdc.balanceOf(marketAddress)).to.equal(0);
      expect(await market.statusOf(id)).to.equal(1);
      expect(await market.pendingCount(id)).to.equal(0);
    });

    it("phan vi du khong hop le: tich thu coc ve refundTo, phat Rejected, phien van Open", async () => {
      const { usdc, market, marketAddress, criticA, refundTo, verifier, openChallenge, submitFor, sign } =
        await deployFixture();
      const id = await openChallenge();
      const wh = await submitFor(criticA, id);
      const criticBefore = await usdc.balanceOf(criticA.address);
      const refundBefore = await usdc.balanceOf(refundTo.address);

      await expect(market.resolve(id, criticA.address, wh, false, await sign(verifier, id, criticA.address, wh, false)))
        .to.emit(market, "Rejected")
        .withArgs(id, criticA.address);

      expect((await usdc.balanceOf(refundTo.address)) - refundBefore).to.equal(STAKE);
      expect(await usdc.balanceOf(criticA.address)).to.equal(criticBefore);
      expect(await usdc.balanceOf(marketAddress)).to.equal(BOUNTY);
      expect(await market.statusOf(id)).to.equal(0);
      expect(await market.pendingCount(id)).to.equal(0);
    });

    it("hop le lan hai sau khi da Refuted: chi hoan coc, khong phat Refuted lan hai", async () => {
      const { usdc, market, marketAddress, criticA, criticB, verifier, openChallenge, submitFor, sign } =
        await deployFixture();
      const id = await openChallenge();
      const whA = await submitFor(criticA, id);
      const whB = await submitFor(criticB, id);

      await market.resolve(id, criticA.address, whA, true, await sign(verifier, id, criticA.address, whA, true));
      const before = await usdc.balanceOf(criticB.address);

      const tx = await market.resolve(id, criticB.address, whB, true, await sign(verifier, id, criticB.address, whB, true));
      await expect(tx).to.not.emit(market, "Refuted");
      await expect(tx).to.not.emit(market, "Rejected");

      expect((await usdc.balanceOf(criticB.address)) - before).to.equal(STAKE);
      expect(await usdc.balanceOf(marketAddress)).to.equal(0);
      expect(await market.statusOf(id)).to.equal(1);
      expect(await market.pendingCount(id)).to.equal(0);
    });

    it("khong hop le sau khi da Refuted: tich thu coc ve refundTo", async () => {
      const { usdc, market, marketAddress, criticA, criticB, refundTo, verifier, openChallenge, submitFor, sign } =
        await deployFixture();
      const id = await openChallenge();
      const whA = await submitFor(criticA, id);
      const whB = await submitFor(criticB, id);

      await market.resolve(id, criticA.address, whA, true, await sign(verifier, id, criticA.address, whA, true));
      const criticBefore = await usdc.balanceOf(criticB.address);
      const refundBefore = await usdc.balanceOf(refundTo.address);

      await expect(market.resolve(id, criticB.address, whB, false, await sign(verifier, id, criticB.address, whB, false)))
        .to.emit(market, "Rejected")
        .withArgs(id, criticB.address);

      expect((await usdc.balanceOf(refundTo.address)) - refundBefore).to.equal(STAKE);
      expect(await usdc.balanceOf(criticB.address)).to.equal(criticBefore);
      expect(await usdc.balanceOf(marketAddress)).to.equal(0);
      expect(await market.statusOf(id)).to.equal(1);
    });

    it("tu choi chu ky khong phai cua Verifier", async () => {
      const { market, criticA, rogue, openChallenge, submitFor, sign } = await deployFixture();
      const id = await openChallenge();
      const wh = await submitFor(criticA, id);
      const fake = await sign(rogue, id, criticA.address, wh, true);
      await expect(market.resolve(id, criticA.address, wh, true, fake)).to.be.revertedWith("Invalid verifier signature");
    });

    it("tu choi chu ky cua phien khac", async () => {
      const { market, criticA, verifier, openChallenge, submitFor, sign } = await deployFixture();
      const id1 = await openChallenge();
      const id2 = await openChallenge();
      const wh1 = await submitFor(criticA, id1);
      await submitFor(criticA, id2);
      // Chu ky hop le cho phien 2 nhung dung de giai phien 1.
      const sigForOtherChallenge = await sign(verifier, id2, criticA.address, wh1, true);
      await expect(market.resolve(id1, criticA.address, wh1, true, sigForOtherChallenge)).to.be.revertedWith(
        "Invalid verifier signature"
      );
    });

    it("tu choi chu ky danh cho Critic khac", async () => {
      const { market, criticA, criticB, verifier, openChallenge, submitFor, sign } = await deployFixture();
      const id = await openChallenge();
      const whA = await submitFor(criticA, id);
      await submitFor(criticB, id);
      // Chu ky cua Verifier cho criticB nhung dem ap vao bai cua criticA.
      const sigForB = await sign(verifier, id, criticB.address, whA, true);
      await expect(market.resolve(id, criticA.address, whA, true, sigForB)).to.be.revertedWith(
        "Invalid verifier signature"
      );
    });

    it("tu choi chu ky cua hop dong khac va chu ky doi co valid", async () => {
      const { market, criticA, verifier, stranger, openChallenge, submitFor, sign } = await deployFixture();
      const id = await openChallenge();
      const wh = await submitFor(criticA, id);
      const otherContractSig = await sign(verifier, id, criticA.address, wh, true, stranger.address);
      await expect(market.resolve(id, criticA.address, wh, true, otherContractSig)).to.be.revertedWith(
        "Invalid verifier signature"
      );
      const sigInvalid = await sign(verifier, id, criticA.address, wh, false);
      await expect(market.resolve(id, criticA.address, wh, true, sigInvalid)).to.be.revertedWith(
        "Invalid verifier signature"
      );
    });

    it("tu choi witnessHash khong khop ban da luu", async () => {
      const { market, criticA, verifier, openChallenge, submitFor, sign } = await deployFixture();
      const id = await openChallenge();
      await submitFor(criticA, id);
      const wrong = witnessHashOf(criticA.address, witnessJson({ total: 1, weights: [1, 1] }));
      const sig = await sign(verifier, id, criticA.address, wrong, true);
      await expect(market.resolve(id, criticA.address, wrong, true, sig)).to.be.revertedWith(
        "No matching submission"
      );
    });

    it("tu choi phan xu hai lan", async () => {
      const { market, criticA, verifier, openChallenge, submitFor, sign } = await deployFixture();
      const id = await openChallenge();
      const wh = await submitFor(criticA, id);
      const sig = await sign(verifier, id, criticA.address, wh, false);
      await market.resolve(id, criticA.address, wh, false, sig);
      await expect(market.resolve(id, criticA.address, wh, false, sig)).to.be.revertedWith("No matching submission");
    });

    it("van phan xu duoc sau deadline neu bai nop truoc deadline", async () => {
      const { market, criticA, verifier, openChallenge, submitFor, sign } = await deployFixture();
      const id = await openChallenge();
      const wh = await submitFor(criticA, id);
      await time.increase(WINDOW + 5);
      await expect(market.resolve(id, criticA.address, wh, true, await sign(verifier, id, criticA.address, wh, true)))
        .to.emit(market, "Refuted");
    });
  });

  describe("finalize", function () {
    it("that bai truoc deadline", async () => {
      const { market, openChallenge } = await deployFixture();
      const id = await openChallenge();
      await expect(market.finalize(id)).to.be.revertedWith("Deadline not reached");
    });

    it("that bai khi con bai cho phan xu; sau khi phan xu thi tra bounty ve refundTo, phien Cleared", async () => {
      const { usdc, market, marketAddress, criticA, refundTo, verifier, openChallenge, submitFor, sign } =
        await deployFixture();
      const id = await openChallenge();
      const wh = await submitFor(criticA, id);
      await time.increase(WINDOW + 5);

      await expect(market.finalize(id)).to.be.revertedWith("Pending submissions remain");

      await market.resolve(id, criticA.address, wh, false, await sign(verifier, id, criticA.address, wh, false));

      const before = await usdc.balanceOf(refundTo.address);
      await expect(market.finalize(id)).to.emit(market, "Cleared").withArgs(id);
      expect((await usdc.balanceOf(refundTo.address)) - before).to.equal(BOUNTY);
      expect(await usdc.balanceOf(marketAddress)).to.equal(0);
      expect(await market.statusOf(id)).to.equal(2);

      await expect(market.finalize(id)).to.be.revertedWith("Challenge not open");
    });

    it("phien Cleared khong the bi phan xu them", async () => {
      const { market, criticA, verifier, openChallenge, submitFor, sign } = await deployFixture();
      const id = await openChallenge();
      const wh = await submitFor(criticA, id);
      await time.increase(WINDOW + 5);
      await market.resolve(id, criticA.address, wh, false, await sign(verifier, id, criticA.address, wh, false));
      await market.finalize(id);
      await expect(
        market.resolve(id, criticA.address, wh, false, await sign(verifier, id, criticA.address, wh, false))
      ).to.be.revertedWith("No matching submission");
    });
  });

  describe("vector digest co dinh (cho Phase 3)", function () {
    const vectorPath = path.resolve(__dirname, "../../shared/test-vectors/verifier-digest.json");
    const vector = JSON.parse(fs.readFileSync(vectorPath, "utf8"));

    it("witnessHash, digest va chu ky khop vector da chot", async () => {
      expect(JSON.stringify(vector.witness)).to.equal(vector.witnessString);
      expect(witnessHashOf(vector.critic, vector.witnessString)).to.equal(vector.witnessHash);
      // Hash tinh tren DUNG chuoi duoc gui, khong parse lai roi stringify voi khoang trang khac.
      expect(witnessHashOf(vector.critic, JSON.stringify(vector.witness, null, 1))).to.not.equal(vector.witnessHash);

      const verifierWallet = new ethers.Wallet(vector.verifierPrivateKey);
      expect(verifierWallet.address).to.equal(vector.verifierAddress);

      for (const c of vector.cases) {
        const digest = ethers.keccak256(
          abi.encode(
            ["uint256", "address", "uint256", "address", "bytes32", "bool"],
            [vector.chainId, vector.market, vector.challengeId, vector.critic, vector.witnessHash, c.valid]
          )
        );
        expect(digest).to.equal(c.digest);
        const signature = await verifierWallet.signMessage(ethers.getBytes(digest));
        expect(signature).to.equal(c.signature);
        expect(ethers.verifyMessage(ethers.getBytes(digest), signature)).to.equal(vector.verifierAddress);
      }
    });

    it("contract that chap nhan chu ky tinh theo dung cong thuc cua vector (Solidity == JS)", async () => {
      // Dung cung cong thuc voi vector, chi thay chainId/market/id/critic bang gia tri that cua mang test,
      // va ky bang Verifier cua vector. Neu Solidity va JS lech tung byte, resolve se revert.
      const [opener, refundTo, payee, criticA] = await ethers.getSigners();
      const verifierWallet = new ethers.Wallet(vector.verifierPrivateKey);
      const usdc = await (await ethers.getContractFactory("MockUSDC")).deploy();
      const market = await (
        await ethers.getContractFactory("ChallengeMarket")
      ).deploy(await usdc.getAddress(), verifierWallet.address, STAKE);
      await usdc.mint(opener.address, USDC("1"));
      await usdc.mint(criticA.address, USDC("1"));
      await usdc.connect(opener).approve(await market.getAddress(), ethers.MaxUint256);
      await usdc.connect(criticA).approve(await market.getAddress(), ethers.MaxUint256);
      await market
        .connect(opener)
        .open(refundTo.address, payee.address, 1, ethers.id("a"), ethers.id("h"), BOUNTY, WINDOW);

      const wh = witnessHashOf(criticA.address, vector.witnessString);
      await market.connect(criticA).submit(1, wh);

      const chainId = (await ethers.provider.getNetwork()).chainId;
      const digest = ethers.keccak256(
        abi.encode(
          ["uint256", "address", "uint256", "address", "bytes32", "bool"],
          [chainId, await market.getAddress(), 1, criticA.address, wh, true]
        )
      );
      const sig = await verifierWallet.signMessage(ethers.getBytes(digest));
      await expect(market.resolve(1, criticA.address, wh, true, sig)).to.emit(market, "Refuted");
    });
  });
});
