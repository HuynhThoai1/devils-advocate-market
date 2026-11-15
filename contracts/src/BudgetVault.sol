// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

interface IChallengeMarketView {
    function statusOf(uint256 id) external view returns (uint8);
    function challenges(uint256 id)
        external
        view
        returns (
            address opener,
            address refundTo,
            address payee,
            uint256 amount,
            bytes32 artifactHash,
            bytes32 harnessHash,
            uint256 bounty,
            uint64 deadline,
            uint8 status
        );
}

/**
 * @title BudgetVault
 * @notice Lop 1 (Han muc): Giu USDC cua nguoi dung va chi nha cho Buyer Agent
 *         hoac thanh toan khoan lon khi dat chinh sach & da qua phien phan bien.
 * @dev Khong revert khi vi pham chinh sach trong release(); phat event Blocked
 *      de moi lan bi chan deu nam trong nhat ky kiem toan on-chain.
 */
contract BudgetVault is Ownable {
    using SafeERC20 for IERC20;

    uint8 private constant REASON_PAUSED = 1;
    uint8 private constant REASON_PAYEE_NOT_ALLOWED = 2;
    uint8 private constant REASON_EXCEEDS_PER_TX_CAP = 3;
    uint8 private constant REASON_EXCEEDS_DAILY_CAP = 4;
    uint8 private constant REASON_UNAUTHORIZED_AGENT = 5;

    uint8 private constant STATUS_CLEARED = 2;

    IERC20 public immutable usdc;
    address public agent;
    address public market;

    uint256 public perTxCap;
    uint256 public dailyCap;
    uint256 public dailySpent;
    uint256 public currentDay;
    bool public paused;

    mapping(address => bool) public allowedPayee;
    mapping(uint256 => bool) public executedChallenge;

    event Released(address indexed payee, uint256 amount, bytes32 memo);
    event Blocked(address indexed payee, uint256 amount, uint8 reason);
    event LargeExecuted(uint256 indexed challengeId, address indexed payee, uint256 amount);

    constructor(
        address _usdc,
        address _agent,
        uint256 _perTxCap,
        uint256 _dailyCap
    ) Ownable(msg.sender) {
        require(_usdc != address(0), "Invalid USDC");
        require(_agent != address(0), "Invalid agent");
        usdc = IERC20(_usdc);
        agent = _agent;
        perTxCap = _perTxCap;
        dailyCap = _dailyCap;
        currentDay = block.timestamp / 1 days;
    }

    /**
     * @notice Nha dung so USDC cho vi agent ky x402 EIP-3009.
     *         Tra ve false va phat Blocked neu vi pham chinh sach.
     */
    function release(
        address payee,
        uint256 amount,
        bytes32 memo
    ) external returns (bool ok) {
        if (msg.sender != agent) {
            emit Blocked(payee, amount, REASON_UNAUTHORIZED_AGENT);
            return false;
        }
        if (paused) {
            emit Blocked(payee, amount, REASON_PAUSED);
            return false;
        }
        if (!allowedPayee[payee]) {
            emit Blocked(payee, amount, REASON_PAYEE_NOT_ALLOWED);
            return false;
        }
        if (amount > perTxCap) {
            emit Blocked(payee, amount, REASON_EXCEEDS_PER_TX_CAP);
            return false;
        }

        uint256 today = block.timestamp / 1 days;
        if (today > currentDay) {
            currentDay = today;
            dailySpent = 0;
        }

        if (dailySpent + amount > dailyCap) {
            emit Blocked(payee, amount, REASON_EXCEEDS_DAILY_CAP);
            return false;
        }

        dailySpent += amount;
        usdc.safeTransfer(agent, amount);
        emit Released(payee, amount, memo);
        return true;
    }

    /**
     * @notice Thanh toan khoan lon truc tiep tu Vault cho payee sau khi phien Cleared.
     */
    function executeLarge(uint256 challengeId) external {
        require(!paused, "Vault paused");
        require(market != address(0), "Market not set");
        require(!executedChallenge[challengeId], "Already executed");

        IChallengeMarketView challengeMarket = IChallengeMarketView(market);
        require(challengeMarket.statusOf(challengeId) == STATUS_CLEARED, "Challenge not cleared");

        (address opener, , address payee, uint256 amount, , , , , ) = challengeMarket.challenges(challengeId);
        require(opener == agent, "Opener is not agent");
        require(allowedPayee[payee], "Payee not allowed");

        executedChallenge[challengeId] = true;
        usdc.safeTransfer(payee, amount);
        emit LargeExecuted(challengeId, payee, amount);
    }

    // --- Admin / Owner Controls ---

    function setPolicy(uint256 _perTxCap, uint256 _dailyCap) external onlyOwner {
        perTxCap = _perTxCap;
        dailyCap = _dailyCap;
    }

    function setPayee(address payee, bool allowed) external onlyOwner {
        allowedPayee[payee] = allowed;
    }

    function setPaused(bool value) external onlyOwner {
        paused = value;
    }

    function setMarket(address _market) external onlyOwner {
        require(_market != address(0), "Invalid market");
        market = _market;
        allowedPayee[_market] = true;
    }

    function setAgent(address _agent) external onlyOwner {
        require(_agent != address(0), "Invalid agent");
        agent = _agent;
    }

    function withdraw(uint256 amount) external onlyOwner {
        usdc.safeTransfer(owner(), amount);
    }
}
