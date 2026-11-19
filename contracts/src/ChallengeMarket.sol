// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title ChallengeMarket
 * @notice Lop 2 (Phan bien): Giu tien thuong tu luc mo phien, nhan phan vi du tu Critic
 *         kem tien coc chong spam, va tra thuong theo chu ky tat dinh cua Verifier.
 */
contract ChallengeMarket is ReentrancyGuard {
    using SafeERC20 for IERC20;
    using ECDSA for bytes32;
    using MessageHashUtils for bytes32;

    enum Status {
        Open,
        Refuted,
        Cleared
    }

    struct Challenge {
        address opener;
        address refundTo;
        address payee;
        uint256 amount;
        bytes32 artifactHash;
        bytes32 harnessHash;
        uint256 bounty;
        uint64 deadline;
        Status status;
    }

    IERC20 public immutable usdc;
    address public immutable verifier;
    uint256 public immutable stakeAmount;
    uint256 public nextId;

    mapping(uint256 => Challenge) public challenges;
    mapping(uint256 => mapping(address => bytes32)) public submissions;
    mapping(uint256 => uint256) public pendingCount;

    event Opened(uint256 indexed id, address indexed opener, uint256 bounty, uint64 deadline);
    event Submitted(uint256 indexed id, address indexed critic, bytes32 witnessHash);
    event Refuted(uint256 indexed id, address indexed critic, uint256 payout);
    event Rejected(uint256 indexed id, address indexed critic);
    event Cleared(uint256 indexed id);

    constructor(address _usdc, address _verifier, uint256 _stakeAmount) {
        require(_usdc != address(0), "Invalid USDC");
        require(_verifier != address(0), "Invalid verifier");
        usdc = IERC20(_usdc);
        verifier = _verifier;
        stakeAmount = _stakeAmount;
        nextId = 1;
    }

    function open(
        address refundTo,
        address payee,
        uint256 amount,
        bytes32 artifactHash,
        bytes32 harnessHash,
        uint256 bounty,
        uint64 window
    ) external nonReentrant returns (uint256 id) {
        require(refundTo != address(0), "Invalid refundTo");
        require(payee != address(0), "Invalid payee");
        require(bounty > 0, "Bounty must be positive");
        require(window > 0, "Window must be positive");

        usdc.safeTransferFrom(msg.sender, address(this), bounty);

        id = nextId++;
        uint64 deadline = uint64(block.timestamp) + window;

        challenges[id] = Challenge({
            opener: msg.sender,
            refundTo: refundTo,
            payee: payee,
            amount: amount,
            artifactHash: artifactHash,
            harnessHash: harnessHash,
            bounty: bounty,
            deadline: deadline,
            status: Status.Open
        });

        emit Opened(id, msg.sender, bounty, deadline);
    }

    function submit(uint256 id, bytes32 witnessHash) external nonReentrant {
        Challenge storage c = challenges[id];
        require(c.opener != address(0), "Unknown challenge");
        require(c.status == Status.Open, "Challenge not open");
        require(block.timestamp <= c.deadline, "Challenge window expired");
        require(witnessHash != bytes32(0), "Empty witnessHash");
        require(submissions[id][msg.sender] == bytes32(0), "Already submitted");

        if (stakeAmount > 0) {
            usdc.safeTransferFrom(msg.sender, address(this), stakeAmount);
        }

        submissions[id][msg.sender] = witnessHash;
        pendingCount[id] += 1;

        emit Submitted(id, msg.sender, witnessHash);
    }

    function resolve(
        uint256 id,
        address critic,
        bytes32 witnessHash,
        bool valid,
        bytes calldata verifierSig
    ) external nonReentrant {
        Challenge storage c = challenges[id];
        // Phien co the Open hoac Refuted. Phien Cleared khong con bai cho (finalize can pendingCount == 0)
        // nen bi chan boi dieu kien "No matching submission" duoi day.
        require(submissions[id][critic] == witnessHash && witnessHash != bytes32(0), "No matching submission");

        bytes32 payloadHash = keccak256(
            abi.encode(block.chainid, address(this), id, critic, witnessHash, valid)
        );
        bytes32 ethSignedHash = payloadHash.toEthSignedMessageHash();
        require(ethSignedHash.recover(verifierSig) == verifier, "Invalid verifier signature");

        // Cap nhat trang thai truoc, chuyen tien sau.
        submissions[id][critic] = bytes32(0);
        pendingCount[id] -= 1;

        if (valid) {
            if (c.status == Status.Open) {
                c.status = Status.Refuted;
                uint256 payout = c.bounty + stakeAmount;
                usdc.safeTransfer(critic, payout);
                emit Refuted(id, critic, payout);
            } else if (stakeAmount > 0) {
                // Da co nguoi thang truoc: chi hoan coc, khong phat Refuted lan hai.
                usdc.safeTransfer(critic, stakeAmount);
            }
        } else {
            // Critic mat coc neu phan vi du khong hop le; chuyen coc ve refundTo
            if (stakeAmount > 0) {
                usdc.safeTransfer(c.refundTo, stakeAmount);
            }
            emit Rejected(id, critic);
        }
    }

    function finalize(uint256 id) external nonReentrant {
        Challenge storage c = challenges[id];
        require(c.opener != address(0), "Unknown challenge");
        require(c.status == Status.Open, "Challenge not open");
        require(block.timestamp >= c.deadline, "Deadline not reached");
        require(pendingCount[id] == 0, "Pending submissions remain");

        c.status = Status.Cleared;
        usdc.safeTransfer(c.refundTo, c.bounty);

        emit Cleared(id);
    }

    function statusOf(uint256 id) external view returns (Status) {
        return challenges[id].status;
    }
}
