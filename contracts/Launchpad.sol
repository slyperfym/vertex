// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {LaunchToken} from "./LaunchToken.sol";

/// @title Launchpad
/// @notice USDC bonding-curve launches graduating into permanently locked internal pools.
/// @dev Quote amounts are ERC-20 USDC units (6 decimals), not native gas payments.
/// No LP tokens, reserve withdrawals, arbitrary calls, approvals, rescue, or upgrade paths exist.
/// Only standard, non-rebasing USDC is supported. Unsolicited transfers are not reserves.
contract Launchpad is Ownable2Step, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant TOTAL_SUPPLY = 1_000_000_000e18;
    uint256 public constant CURVE_SUPPLY = 800_000_000e18;
    uint256 public constant POOL_RESERVE = 200_000_000e18;
    uint256 public constant VIRTUAL_TOKENS = 1_073_000_000e18;
    uint256 public constant BASE_FEE_BPS = 100;
    uint256 public constant PROTOCOL_SHARE_OF_BASE_BPS = 3000;
    uint256 public constant REFERRAL_SHARE_OF_PROTOCOL_BPS = 5000;
    uint256 public constant MAX_CREATOR_TAX_BPS = 300;
    uint256 public constant SNIPER_START_BPS = 4000;
    uint256 public constant SNIPER_WINDOW = 45 seconds;
    uint256 public constant GRADUATION_PROTOCOL_BPS = 200;
    uint256 public constant GRADUATION_CREATOR_BPS = 100;
    uint256 public constant MAX_CREATION_FEE = 100e6;
    uint256 private constant BPS = 10_000;

    IERC20 public immutable usdc;
    uint256 public immutable virtualUsdc;
    address public treasury;
    uint256 public creationFee;
    uint256 public protocolFees;
    mapping(address => uint256) public creatorFees;
    uint256 public totalCreatorFees;
    mapping(address => address) public referrerOf;
    mapping(address => uint256) public referralFees;
    uint256 public totalReferralFees;
    /// @notice Sum of all real curve reserves and graduated USDC pool reserves.
    uint256 public totalReservedUsdc;
    mapping(address => uint256) public tokenIdByAddress;
    uint256 private _tokenCount;

    struct TokenInfo {
        uint256 id;
        address token;
        address creator;
        uint16 creatorTaxBps;
        uint64 createdAt;
        bool graduated;
        uint256 uReserve;
        uint256 tReserve;
        uint256 raised;
        uint256 poolU;
        uint256 poolT;
    }

    // Shared by execution and previews to keep rounding and partial fills identical.
    struct TradeQuote {
        uint256 tokens;
        uint256 usdcAmount;
        uint256 fee;
        uint256 nextU;
        uint256 nextT;
        uint256 sniperBps;
        bool completesCurve;
    }

    mapping(uint256 => TokenInfo) private _tokens;

    struct Lock {
        uint128 amount;
        uint64 unlockTime;
        bool released;
    }

    // Token backing includes curve remainder, POOL_RESERVE (or graduated poolT),
    // and locks[id].amount until released; locked initial buys never leave this contract.
    mapping(uint256 => Lock) internal locks;

    error InvalidAddress();
    error InvalidConfiguration();
    error InvalidLength();
    error InvalidToken(uint256 id);
    error InvalidAmount();
    error DeadlineExpired();
    error Slippage();
    error InsufficientLiquidity();
    error NoFees();
    error UnsupportedTransfer();
    error RenounceDisabled();
    error InvalidLock();
    error StillLocked();
    error NothingLocked();

    event TokenCreated(uint256 indexed id, address indexed token, address indexed creator,
        string name, string symbol, string metadata, uint16 creatorTaxBps, uint256 timestamp);
    event Trade(uint256 indexed id, address indexed trader, bool isBuy, uint256 usdcAmount,
        uint256 tokenAmount, uint256 feeUsdc, uint256 uReserve, uint256 tReserve,
        bool graduated, uint256 timestamp);
    event Graduated(uint256 indexed id, uint256 poolUsdc, uint256 poolTokens,
        uint256 burnedTokens, uint256 creatorBonus, uint256 protocolFee);
    event CommentPosted(uint256 indexed id, address indexed author, string text, uint256 timestamp);
    event FeesClaimed(address indexed creator, uint256 amount);
    event ProtocolFeesWithdrawn(address indexed treasury, uint256 amount);
    event TreasuryUpdated(address indexed oldTreasury, address indexed newTreasury);
    event CreationFeeUpdated(uint256 oldFee, uint256 newFee);
    event ReferrerSet(address indexed user, address indexed referrer);
    event ReferralFeesClaimed(address indexed referrer, uint256 amount);
    event TokensLocked(uint256 indexed id, address indexed creator, uint256 amount, uint256 unlockTime);
    event TokensUnlocked(uint256 indexed id, address indexed creator, uint256 amount);

    /// @notice Configure the six-decimal USDC quote asset, fee recipient, owner and curve depth.
    constructor(address usdc_, address treasury_, address owner_, uint256 virtualUsdc_, uint256 creationFee_)
        Ownable(owner_)
    {
        if (usdc_ == address(0) || usdc_.code.length == 0 || treasury_ == address(0)) {
            revert InvalidAddress();
        }
        if (virtualUsdc_ < 10e6 || virtualUsdc_ > 1_000_000e6 || creationFee_ > MAX_CREATION_FEE
            || IERC20Metadata(usdc_).decimals() != 6) revert InvalidConfiguration();
        usdc = IERC20(usdc_);
        treasury = treasury_;
        virtualUsdc = virtualUsdc_;
        creationFee = creationFee_;
    }

    /// @notice Create a fixed-supply token and optionally buy on behalf of its creator.
    /// @dev Metadata is opaque, event-only JSON. initialBuyUsdc is a maximum spend on partial fills.
    /// Only the initial buy may be locked; a valid referrer binds on that buy, never replacing one.
    function createToken(string memory name, string memory symbol, string memory metadata,
        uint16 creatorTaxBps, uint256 initialBuyUsdc, uint256 minTokensOut,
        uint256 lockSeconds, address referrer)
        external whenNotPaused nonReentrant returns (uint256 id)
    {
        if (bytes(name).length == 0 || bytes(name).length > 32 || bytes(symbol).length == 0
            || bytes(symbol).length > 10 || bytes(metadata).length > 32768) revert InvalidLength();
        if (creatorTaxBps > MAX_CREATOR_TAX_BPS) revert InvalidConfiguration();
        if (lockSeconds != 0 && (lockSeconds < 1 days || lockSeconds > 365 days
            || block.timestamp > type(uint64).max - lockSeconds)) revert InvalidLock();
        if (initialBuyUsdc == 0 && minTokensOut != 0) revert Slippage();
        id = ++_tokenCount;
        uint256 charge = creationFee;
        protocolFees += charge;
        TokenInfo storage t = _tokens[id];
        t.id = id;
        t.creator = msg.sender;
        t.creatorTaxBps = creatorTaxBps;
        t.createdAt = uint64(block.timestamp);
        t.uReserve = virtualUsdc;
        t.tReserve = VIRTUAL_TOKENS;
        // Constructor contains only OpenZeppelin ERC20 minting, without receiver callbacks.
        t.token = address(new LaunchToken(name, symbol, TOTAL_SUPPLY, address(this)));
        tokenIdByAddress[t.token] = id;
        _emitCreated(t, name, symbol, metadata);
        if (charge != 0) _pullUsdc(msg.sender, charge);
        if (initialBuyUsdc != 0) {
            _bindReferrer(referrer);
            _buy(t, initialBuyUsdc, minTokensOut, msg.sender, lockSeconds);
        }
    }

    /// @notice Buy using at most usdcIn; a curve-completing partial fill pulls only the spent amount.
    /// @dev A nonzero, non-self referrer binds permanently if the caller has none.
    function buy(uint256 id, uint256 usdcIn, uint256 minTokensOut, uint256 deadline, address referrer)
        external whenNotPaused nonReentrant
    {
        _checkDeadline(deadline);
        _bindReferrer(referrer);
        _buy(_get(id), usdcIn, minTokensOut, msg.sender, 0);
    }

    /// @notice Sell approved tokens for USDC. Exits remain available while paused.
    function sell(uint256 id, uint256 tokensIn, uint256 minUsdcOut, uint256 deadline)
        external nonReentrant
    {
        _checkDeadline(deadline);
        TokenInfo storage t = _get(id);
        TradeQuote memory q = _quoteSell(t, tokensIn);
        if (q.usdcAmount < minUsdcOut) revert Slippage();
        if (t.graduated) {
            t.poolU = q.nextU;
            t.poolT = q.nextT;
        } else {
            t.uReserve = q.nextU;
            t.tReserve = q.nextT;
            t.raised = q.nextU - virtualUsdc;
        }
        totalReservedUsdc -= q.usdcAmount + q.fee;
        _accrue(t.creator, msg.sender, q.usdcAmount + q.fee, q.fee, 0);
        _emitTrade(t, msg.sender, false, q);
        IERC20(t.token).safeTransferFrom(msg.sender, address(this), tokensIn);
        usdc.safeTransfer(msg.sender, q.usdcAmount);
    }

    /// @notice Claim all of the caller's creator fees and graduation bonuses, including while paused.
    function claimCreatorFees() external nonReentrant {
        uint256 amount = creatorFees[msg.sender];
        if (amount == 0) revert NoFees();
        creatorFees[msg.sender] = 0;
        totalCreatorFees -= amount;
        emit FeesClaimed(msg.sender, amount);
        usdc.safeTransfer(msg.sender, amount);
    }

    /// @notice Claim all of the caller's referral fees, including while paused.
    function claimReferralFees() external nonReentrant {
        uint256 amount = referralFees[msg.sender];
        if (amount == 0) revert NoFees();
        referralFees[msg.sender] = 0;
        totalReferralFees -= amount;
        emit ReferralFeesClaimed(msg.sender, amount);
        usdc.safeTransfer(msg.sender, amount);
    }

    /// @notice Anyone may release an expired initial-buy lock to the token's creator, even while paused.
    function unlockCreatorTokens(uint256 id) external nonReentrant {
        Lock storage locked = locks[id];
        uint256 amount = locked.amount;
        if (amount == 0 || locked.released) revert NothingLocked();
        if (block.timestamp < locked.unlockTime) revert StillLocked();
        TokenInfo storage t = _get(id);
        locked.released = true;
        emit TokensUnlocked(id, t.creator, amount);
        IERC20(t.token).safeTransfer(t.creator, amount);
    }

    /// @notice Anyone may send all accrued protocol fees to the configured treasury.
    function withdrawProtocolFees() external nonReentrant {
        uint256 amount = protocolFees;
        if (amount == 0) revert NoFees();
        address recipient = treasury;
        protocolFees = 0;
        emit ProtocolFeesWithdrawn(recipient, amount);
        usdc.safeTransfer(recipient, amount);
    }

    /// @notice Change the protocol fee recipient; does not grant access to reserves.
    function setTreasury(address treasury_) external onlyOwner {
        if (treasury_ == address(0)) revert InvalidAddress();
        emit TreasuryUpdated(treasury, treasury_);
        treasury = treasury_;
    }

    /// @notice Change the launch fee, capped at 100 USDC.
    function setCreationFee(uint256 fee) external onlyOwner {
        if (fee > MAX_CREATION_FEE) revert InvalidConfiguration();
        emit CreationFeeUpdated(creationFee, fee);
        creationFee = fee;
    }

    /// @notice Renouncing ownership is disabled; ownership remains transferable via Ownable2Step.
    function renounceOwnership() public pure override { revert RenounceDisabled(); }

    /// @notice Pause launches, buys and comments, but not sells or fee claims.
    function pause() external onlyOwner { _pause(); }

    /// @notice Resume launches, buys and comments.
    function unpause() external onlyOwner { _unpause(); }

    /// @notice Publish a 1..280 byte comment as an event without storing or parsing it.
    function postComment(uint256 id, string calldata text) external whenNotPaused {
        _get(id);
        if (bytes(text).length == 0 || bytes(text).length > 280) revert InvalidLength();
        emit CommentPosted(id, msg.sender, text, block.timestamp);
    }

    /// @notice Return the number of created tokens. IDs start at one.
    function tokenCount() external view returns (uint256) { return _tokenCount; }

    /// @notice Return token state; nonexistent IDs revert.
    function getToken(uint256 id) external view returns (TokenInfo memory) { return _get(id); }

    /// @notice Return at most 100 tokens starting at the zero-based offset, clamped to the count.
    function getTokens(uint256 offset, uint256 limit) external view returns (TokenInfo[] memory result) {
        uint256 length = offset >= _tokenCount ? 0 : Math.min(Math.min(limit, 100), _tokenCount - offset);
        result = new TokenInfo[](length);
        for (uint256 i; i < length; ++i) result[i] = _tokens[offset + i + 1];
    }

    /// @notice Spot quote in USDC (6 decimals) per 1e18 token units, rounded down.
    /// @dev Prices below one micro-USDC truncate to zero.
    function priceOf(uint256 id) external view returns (uint256) { return _price(_get(id)); }

    /// @notice Spot quote in USDC micro-units per token scaled by 1e18, rounded down.
    function priceX18Of(uint256 id) external view returns (uint256) {
        TokenInfo storage t = _get(id);
        return t.graduated ? Math.mulDiv(t.poolU, 1e36, t.poolT) : Math.mulDiv(t.uReserve, 1e36, t.tReserve);
    }

    /// @notice Spot price times the original TOTAL_SUPPLY, not the reduced post-burn supply.
    /// @dev Computes directly from reserves to avoid premature per-token price truncation.
    function marketCapOf(uint256 id) external view returns (uint256) {
        TokenInfo storage t = _get(id);
        return t.graduated ? Math.mulDiv(t.poolU, TOTAL_SUPPLY, t.poolT) : Math.mulDiv(t.uReserve, TOTAL_SUPPLY, t.tReserve);
    }

    /// @notice Current non-creator buy tax; zero after graduation or 45 seconds.
    function currentSniperBps(uint256 id) external view returns (uint256) { return _sniper(_get(id)); }

    /// @notice Preview exact current-state execution, including partial fill and creator exemption.
    /// @dev Reverts for non-executable zero/dust trades. Does not check pause, approval or balance.
    function quoteBuy(uint256 id, uint256 usdcIn, address trader)
        external view returns (uint256 tokensOut, uint256 usdcSpent, uint256 feeUsdc, bool completesCurve)
    {
        TradeQuote memory q = _quoteBuy(_get(id), usdcIn, trader);
        return (q.tokens, q.usdcAmount, q.fee, q.completesCurve);
    }

    /// @notice Preview net USDC and fee for an exact token input, using execution's rounding.
    /// @dev Does not check seller approval or balance; non-executable zero/dust trades revert.
    function quoteSell(uint256 id, uint256 tokensIn) external view returns (uint256 usdcOut, uint256 feeUsdc) {
        TradeQuote memory q = _quoteSell(_get(id), tokensIn);
        return (q.usdcAmount, q.fee);
    }

    /// @notice Return initial-buy lock details; absent locks return zeros and false.
    function lockOf(uint256 id) external view returns (uint256 amount, uint256 unlockTime, bool released) {
        Lock storage locked = locks[id];
        return (locked.amount, locked.unlockTime, locked.released);
    }

    /// @notice Total USDC liabilities; compare against usdc.balanceOf(address(this)) for solvency.
    function accountedUsdc() external view returns (uint256) {
        return totalReservedUsdc + protocolFees + totalCreatorFees + totalReferralFees;
    }

    function _bindReferrer(address referrer) private {
        if (referrerOf[msg.sender] == address(0) && referrer != address(0) && referrer != msg.sender) {
            referrerOf[msg.sender] = referrer;
            emit ReferrerSet(msg.sender, referrer);
        }
    }

    function _get(uint256 id) private view returns (TokenInfo storage t) {
        t = _tokens[id];
        if (t.token == address(0)) revert InvalidToken(id);
    }

    function _checkDeadline(uint256 deadline) private view {
        if (block.timestamp > deadline) revert DeadlineExpired();
    }

    function _sniper(TokenInfo storage t) private view returns (uint256) {
        uint256 elapsed = block.timestamp - uint256(t.createdAt);
        if (t.graduated || elapsed >= SNIPER_WINDOW) return 0;
        return SNIPER_START_BPS * (SNIPER_WINDOW - elapsed) / SNIPER_WINDOW;
    }

    function _price(TokenInfo storage t) private view returns (uint256) {
        return t.graduated ? Math.mulDiv(t.poolU, 1e18, t.poolT) : Math.mulDiv(t.uReserve, 1e18, t.tReserve);
    }

    function _quoteBuy(TokenInfo storage t, uint256 amount, address trader)
        private view returns (TradeQuote memory q)
    {
        if (amount == 0) revert InvalidAmount();
        q.sniperBps = trader == t.creator ? 0 : _sniper(t);
        uint256 feeBps = BASE_FEE_BPS + uint256(t.creatorTaxBps) + q.sniperBps;
        q.usdcAmount = amount;
        q.fee = Math.mulDiv(amount, feeBps, BPS);
        uint256 u = t.graduated ? t.poolU : t.uReserve;
        uint256 v = t.graduated ? t.poolT : t.tReserve;
        q.nextU = u + amount - q.fee;
        // Ceiling the remaining token reserve rounds output DOWN in favor of liquidity.
        q.nextT = Math.mulDiv(u, v, q.nextU, Math.Rounding.Ceil);
        q.tokens = v - q.nextT;
        if (!t.graduated) {
            uint256 remaining = CURVE_SUPPLY - (VIRTUAL_TOKENS - v);
            if (q.tokens > remaining) {
                q.tokens = remaining;
                q.nextT = v - remaining;
                // Required USDC rounds UP. Extra gross rounding is credited as fees.
                q.nextU = Math.mulDiv(u, v, q.nextT, Math.Rounding.Ceil);
                uint256 needed = q.nextU - u;
                q.usdcAmount = Math.mulDiv(needed, BPS, BPS - feeBps, Math.Rounding.Ceil);
                q.fee = q.usdcAmount - needed;
                if (q.usdcAmount > amount) revert InsufficientLiquidity();
            }
            q.completesCurve = q.tokens == remaining;
        }
        if (q.tokens == 0) revert InvalidAmount();
        if (q.nextT == 0) revert InsufficientLiquidity();
    }

    function _quoteSell(TokenInfo storage t, uint256 amount) private view returns (TradeQuote memory q) {
        if (amount == 0) revert InvalidAmount();
        uint256 u = t.graduated ? t.poolU : t.uReserve;
        uint256 v = t.graduated ? t.poolT : t.tReserve;
        if (!t.graduated && amount > VIRTUAL_TOKENS - v) revert InsufficientLiquidity();
        q.tokens = amount;
        q.nextT = v + amount;
        // Ceiling the remaining USDC reserve rounds gross USDC output DOWN.
        q.nextU = Math.mulDiv(u, v, q.nextT, Math.Rounding.Ceil);
        uint256 gross = u - q.nextU;
        if (q.nextU == 0 || (!t.graduated && gross > t.raised)) revert InsufficientLiquidity();
        q.fee = Math.mulDiv(gross, BASE_FEE_BPS + uint256(t.creatorTaxBps), BPS);
        q.usdcAmount = gross - q.fee;
        if (q.usdcAmount == 0) revert InvalidAmount();
    }

    function _buy(TokenInfo storage t, uint256 amount, uint256 minimum, address trader,
        uint256 lockSeconds) private
    {
        TradeQuote memory q = _quoteBuy(t, amount, trader);
        if (q.tokens < minimum) revert Slippage();
        uint256 burnAmount;
        totalReservedUsdc += q.usdcAmount - q.fee;
        _accrue(t.creator, trader, q.usdcAmount, q.fee, q.sniperBps);
        if (t.graduated) {
            t.poolU = q.nextU;
            t.poolT = q.nextT;
        } else {
            t.uReserve = q.nextU;
            t.tReserve = q.nextT;
            t.raised = q.nextU - virtualUsdc;
            if (q.completesCurve) {
                burnAmount = _graduate(t);
            }
        }
        if (lockSeconds != 0) {
            // Only createToken passes a duration; output <= CURVE_SUPPLY fits uint128.
            uint64 unlockTime = uint64(block.timestamp + lockSeconds);
            locks[t.id] = Lock(uint128(q.tokens), unlockTime, false);
            emit TokensLocked(t.id, t.creator, q.tokens, unlockTime);
        }
        _emitTrade(t, trader, true, q);
        _pullUsdc(trader, q.usdcAmount);
        if (burnAmount != 0) LaunchToken(t.token).burn(burnAmount);
        if (lockSeconds == 0) IERC20(t.token).safeTransfer(trader, q.tokens);
    }

    // Pure accounting transition; burn interaction occurs only after all effects in _buy.
    function _graduate(TokenInfo storage t) private returns (uint256 burned) {
        uint256 raised = t.raised;
        uint256 protocolFee = Math.mulDiv(raised, GRADUATION_PROTOCOL_BPS, BPS);
        uint256 bonus = Math.mulDiv(raised, GRADUATION_CREATOR_BPS, BPS);
        uint256 poolUsdc = raised - protocolFee - bonus;
        // Floor the token allocation for price continuity, capped by the reserved supply.
        uint256 poolTokens = Math.min(Math.mulDiv(poolUsdc, t.tReserve, t.uReserve), POOL_RESERVE);
        if (poolUsdc == 0 || poolTokens == 0) revert InsufficientLiquidity();
        burned = POOL_RESERVE - poolTokens;
        protocolFees += protocolFee;
        _creditCreator(t.creator, bonus);
        totalReservedUsdc -= protocolFee + bonus;
        t.graduated = true;
        t.poolU = poolUsdc;
        t.poolT = poolTokens;
        t.uReserve = 0;
        t.tReserve = 0;
        t.raised = 0;
        emit Graduated(t.id, poolUsdc, poolTokens, burned, bonus, protocolFee);
    }

    function _accrue(address creator, address trader, uint256 gross, uint256 fee, uint256 sniperBps) private {
        uint256 sniperPart = Math.mulDiv(gross, sniperBps, BPS);
        uint256 baseFee = Math.mulDiv(gross, BASE_FEE_BPS, BPS);
        uint256 protocolCut = Math.mulDiv(baseFee, PROTOCOL_SHARE_OF_BASE_BPS, BPS);
        address referrer = referrerOf[trader];
        uint256 referrerCut;
        if (referrer != address(0)) {
            // Floor only the protocol's base share; sniper and graduation fees are never shared.
            referrerCut = Math.mulDiv(protocolCut, REFERRAL_SHARE_OF_PROTOCOL_BPS, BPS);
            referralFees[referrer] += referrerCut;
            totalReferralFees += referrerCut;
        }
        protocolFees += sniperPart + protocolCut - referrerCut;
        // Creator receives tax, 70% base share, and all residual rounding: exact conservation.
        _creditCreator(creator, fee - sniperPart - protocolCut);
    }

    function _creditCreator(address creator, uint256 amount) private {
        creatorFees[creator] += amount;
        totalCreatorFees += amount;
    }

    function _pullUsdc(address from, uint256 amount) private {
        uint256 beforeBalance = usdc.balanceOf(address(this));
        usdc.safeTransferFrom(from, address(this), amount);
        if (usdc.balanceOf(address(this)) - beforeBalance != amount) revert UnsupportedTransfer();
    }

    function _emitCreated(TokenInfo storage t, string memory name, string memory symbol, string memory metadata)
        private
    {
        emit TokenCreated(t.id, t.token, t.creator, name, symbol, metadata, t.creatorTaxBps, block.timestamp);
    }

    function _emitTrade(TokenInfo storage t, address trader, bool isBuy, TradeQuote memory q) private {
        emit Trade(t.id, trader, isBuy, q.usdcAmount, q.tokens, q.fee,
            t.graduated ? t.poolU : t.uReserve, t.graduated ? t.poolT : t.tReserve,
            t.graduated, block.timestamp);
    }
}
