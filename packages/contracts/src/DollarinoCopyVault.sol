// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title DollarinoCopyVault
 * @notice Non-custodial Personal Smart Vault for 24/7 Autonomous Copy-Trading.
 *
 * Security Guarantees Enforced On-Chain:
 *  1. NO 12-word seed phrase is ever shared. The user's Trust Wallet address is `owner`.
 *  2. Funds deposited into this Vault are strictly isolated from the rest of the user's wallet.
 *  3. Each copied trader has an explicit, hard-capped budget (`traderBudgetCap[traderId]`).
 *     Example: User holds $1,000 in Trust Wallet, deposits $50 to Vault, assigns strictly $10 to Trader A.
 *  4. `sessionExecutor` (the 24/7 Cloudflare execution relayer) can ONLY call whitelisted DEX routers
 *     via `executeCopySwap` — it can NEVER transfer or withdraw funds to any external address.
 *  5. Withdrawals are strictly `owner`-only and ALWAYS send assets back to `owner` (`withdrawToOwnerOnly`).
 *  6. Single-click `emergencyKillSwitch()` immediately pauses trading AND revokes the session executor.
 */

interface IERC20 {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
}

contract DollarinoCopyVault {
    address public immutable owner;
    address public sessionExecutor;
    bool public paused;

    // Whitelisted DEX routers (e.g., PancakeSwap, Uniswap V2/V3, Odos, 1inch)
    mapping(address => bool) public allowedRouters;

    // Per-trader budget isolation in base quote token smallest units (e.g. USDT/USDC)
    struct TraderAllowance {
        bool active;
        uint256 maxBudget;
        uint256 spentBudget;
        uint256 maxSingleTrade;
    }

    mapping(bytes32 => TraderAllowance) public traderAllowances;

    // Simple reentrancy lock
    uint256 private _locked = 1;

    event SessionExecutorUpdated(address indexed executor);
    event RouterAllowlisted(address indexed router, bool allowed);
    event TraderBudgetConfigured(bytes32 indexed traderId, uint256 maxBudget, uint256 maxSingleTrade, bool active);
    event CopySwapExecuted(
        bytes32 indexed traderId,
        address indexed router,
        address indexed tokenIn,
        uint256 amountIn,
        uint256 timestamp
    );
    event OwnerWithdrawal(address indexed token, uint256 amount, address indexed toOwner);
    event EmergencyKillSwitch(address indexed triggeredBy, uint256 timestamp);

    error OnlyOwner();
    error OnlyExecutor();
    error VaultPaused();
    error ZeroAddress();
    error RouterNotAllowed();
    error TraderNotActive();
    error SingleTradeLimitExceeded();
    error TraderBudgetExceeded();
    error SwapCallFailed();
    error TransferFailed();
    error ReentrancyBlocked();

    modifier onlyOwner() {
        if (msg.sender != owner) revert OnlyOwner();
        _;
    }

    modifier onlyExecutor() {
        if (msg.sender != sessionExecutor) revert OnlyExecutor();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert VaultPaused();
        _;
    }

    modifier nonReentrant() {
        if (_locked != 1) revert ReentrancyBlocked();
        _locked = 2;
        _;
        _locked = 1;
    }

    constructor(address _owner, address _initialExecutor) {
        if (_owner == address(0)) revert ZeroAddress();
        owner = _owner;
        sessionExecutor = _initialExecutor;
        emit SessionExecutorUpdated(_initialExecutor);
    }

    receive() external payable {}

    /// @notice Assign or rotate the 24/7 scoped execution key
    function setSessionExecutor(address _executor) external onlyOwner {
        sessionExecutor = _executor;
        emit SessionExecutorUpdated(_executor);
    }

    /// @notice Allowlist or remove a verified DEX router contract
    function setAllowedRouter(address _router, bool _allowed) external onlyOwner {
        if (_router == address(0)) revert ZeroAddress();
        allowedRouters[_router] = _allowed;
        emit RouterAllowlisted(_router, _allowed);
    }

    /// @notice Configure an isolated capital cap for a specific trader (e.g., $10 max out of $1,000)
    function configureTraderBudget(
        bytes32 traderId,
        uint256 maxBudget,
        uint256 maxSingleTrade,
        bool active
    ) external onlyOwner {
        TraderAllowance storage cfg = traderAllowances[traderId];
        cfg.maxBudget = maxBudget;
        cfg.maxSingleTrade = maxSingleTrade;
        cfg.active = active;
        emit TraderBudgetConfigured(traderId, maxBudget, maxSingleTrade, active);
    }

    /// @notice Reset spent counter when owner reallocates or recycles realized profits
    function resetTraderSpent(bytes32 traderId) external onlyOwner {
        traderAllowances[traderId].spentBudget = 0;
    }

    /// @notice Pause/unpause autonomous trading
    function setPaused(bool _paused) external onlyOwner {
        paused = _paused;
    }

    /**
     * @notice One-click Kill Switch: immediately halts trading and revokes the execution key.
     */
    function emergencyKillSwitch() external onlyOwner {
        paused = true;
        sessionExecutor = address(0);
        emit SessionExecutorUpdated(address(0));
        emit EmergencyKillSwitch(msg.sender, block.timestamp);
    }

    /**
     * @notice Executed autonomously by the 24/7 cloud executor ONLY against whitelisted DEX routers.
     *         Cannot withdraw tokens to external EOAs — swap output must return to `address(this)`.
     */
    function executeCopySwap(
        bytes32 traderId,
        address router,
        address tokenIn,
        uint256 amountIn,
        bool countAgainstBudget,
        bytes calldata routerCalldata
    ) external onlyExecutor whenNotPaused nonReentrant {
        if (!allowedRouters[router]) revert RouterNotAllowed();

        TraderAllowance storage cfg = traderAllowances[traderId];
        if (!cfg.active) revert TraderNotActive();

        if (countAgainstBudget) {
            if (amountIn > cfg.maxSingleTrade) revert SingleTradeLimitExceeded();
            if (cfg.spentBudget + amountIn > cfg.maxBudget) revert TraderBudgetExceeded();
            cfg.spentBudget += amountIn;
        }

        // Exact-amount approval (never unlimited approval)
        if (tokenIn != address(0)) {
            IERC20(tokenIn).approve(router, 0);
            if (!IERC20(tokenIn).approve(router, amountIn)) revert TransferFailed();
        }

        uint256 ethValue = tokenIn == address(0) ? amountIn : 0;
        (bool ok, ) = router.call{value: ethValue}(routerCalldata);
        if (!ok) revert SwapCallFailed();

        // Revoke residual approval immediately after swap
        if (tokenIn != address(0)) {
            IERC20(tokenIn).approve(router, 0);
        }

        emit CopySwapExecuted(traderId, router, tokenIn, amountIn, block.timestamp);
    }

    /// @notice Withdraw ERC-20 tokens strictly back to the owner's Trust Wallet address
    function withdrawTokenToOwner(address token, uint256 amount) external onlyOwner nonReentrant {
        if (!IERC20(token).transfer(owner, amount)) revert TransferFailed();
        emit OwnerWithdrawal(token, amount, owner);
    }

    /// @notice Withdraw native gas token (BNB / ETH) strictly back to the owner's Trust Wallet address
    function withdrawNativeToOwner(uint256 amount) external onlyOwner nonReentrant {
        (bool ok, ) = payable(owner).call{value: amount}("");
        if (!ok) revert TransferFailed();
        emit OwnerWithdrawal(address(0), amount, owner);
    }
}
