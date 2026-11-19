/**
 * Hash va digest dung chung cho lop phan bien (Verifier, Critic, test).
 * Cong thuc phai khop tung byte voi contracts/src/ChallengeMarket.sol (muc 2.4 va 8.3 cua docs/PLAN-lat2.md).
 * Vector co dinh: shared/test-vectors/verifier-digest.json.
 */
import { AbiCoder, getBytes, keccak256, solidityPackedKeccak256, type Signer } from "ethers";

/** keccak256 cua BYTE noi dung file (artifactHash, harnessHash). */
export function fileHash(content: Uint8Array): string {
  return keccak256(content);
}

/** Chuoi witness chuan: dung de tinh hash va de gui di. */
export function witnessToString(witness: unknown): string {
  return JSON.stringify(witness);
}

/**
 * witnessHash gan voi dia chi Critic de chep bai vo ich.
 * Hash tinh tren DUNG chuoi duoc truyen vao, khong parse lai roi stringify.
 */
export function witnessHashOf(critic: string, witnessString: string): string {
  return solidityPackedKeccak256(["address", "string"], [critic, witnessString]);
}

export interface VerdictFields {
  chainId: bigint | number;
  market: string;
  challengeId: bigint | number;
  critic: string;
  witnessHash: string;
  valid: boolean;
}

/** Digest ma Verifier ky; khop `keccak256(abi.encode(block.chainid, address(this), id, critic, witnessHash, valid))`. */
export function verifierDigest(f: VerdictFields): string {
  return keccak256(
    AbiCoder.defaultAbiCoder().encode(
      ["uint256", "address", "uint256", "address", "bytes32", "bool"],
      [f.chainId, f.market, f.challengeId, f.critic, f.witnessHash, f.valid]
    )
  );
}

/** Ky digest theo chuan EIP-191 (`toEthSignedMessageHash` ben Solidity). */
export async function signVerdict(signer: Pick<Signer, "signMessage">, f: VerdictFields): Promise<string> {
  return signer.signMessage(getBytes(verifierDigest(f)));
}
