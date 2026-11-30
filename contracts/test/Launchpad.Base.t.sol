// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {Launchpad} from "../Launchpad.sol";
import {LaunchToken} from "../LaunchToken.sol";

contract MockUSDC is ERC20 {
    constructor() ERC20("Mock USDC", "mUSDC") {}

    function decimals() public view virtual override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

abstract contract LaunchpadTestBase is Test {
    MockUSDC internal usdc;
    Launchpad internal lp;

    address internal owner = makeAddr("owner");
    address internal treasury = makeAddr("treasury");
    address internal creator = makeAddr("creator");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    uint256 internal constant VU = 100e6;
    uint256 internal constant CF = 1e6;
    uint256 internal constant T0 = 1_000_000;
    uint256 internal constant BPS = 10_000;

    uint256 internal constant TOTAL = 1_000_000_000e18;
    uint256 internal constant CURVE = 800_000_000e18;
    uint256 internal constant POOLRES = 200_000_000e18;
    uint256 internal constant VTOK = 1_073_000_000e18;

    function setUp() public virtual {
        vm.warp(T0);
        usdc = new MockUSDC();
        lp = new Launchpad(address(usdc), treasury, owner, VU, CF);
        address[3] memory who = [creator, alice, bob];
        for (uint256 i; i < 3; ++i) {
            usdc.mint(who[i], 1_000_000_000e6);
            vm.prank(who[i]);
            usdc.approve(address(lp), type(uint256).max);
        }
    }

    // ---------- helpers ----------
    function _create(address who, uint16 tax, uint256 initialBuy) internal returns (uint256 id) {
        vm.prank(who);
        id = lp.createToken("Token", "TKN", "{}", tax, initialBuy, 0, 0, address(0));
    }

    function _buy(address who, uint256 id, uint256 amt) internal {
        vm.prank(who);
        lp.buy(id, amt, 0, block.timestamp, address(0));
    }

    function _buyRef(address who, uint256 id, uint256 amt, address ref) internal {
        vm.prank(who);
        lp.buy(id, amt, 0, block.timestamp, ref);
    }

    function _createLocked(address who, uint16 tax, uint256 initialBuy, uint256 lockSecs, address ref)
        internal returns (uint256 id)
    {
        vm.prank(who);
        id = lp.createToken("Token", "TKN", "{}", tax, initialBuy, 0, lockSecs, ref);
    }

    /// Expected referral cut of a trade with the given gross USDC amount (50% of the 30% protocol share of the 1% base fee).
    function _refCut(uint256 gross) internal pure returns (uint256) {
        return ((gross * 100 / BPS) * 3000 / BPS) * 5000 / BPS;
    }

    function _sell(address who, uint256 id, uint256 tokensIn) internal {
        LaunchToken tok = _tok(id);
        vm.startPrank(who);
        tok.approve(address(lp), tokensIn);
        lp.sell(id, tokensIn, 0, block.timestamp);
        vm.stopPrank();
    }

    function _tok(uint256 id) internal view returns (LaunchToken) {
        return LaunchToken(lp.getToken(id).token);
    }

    function _info(uint256 id) internal view returns (Launchpad.TokenInfo memory) {
        return lp.getToken(id);
    }

    /// Independent oracle for a non-completing curve/pool buy: (tokensOut, fee).
    function _expBuy(uint256 u, uint256 v, uint256 amt, uint256 feeBps) internal pure returns (uint256, uint256) {
        uint256 fee = amt * feeBps / BPS;
        uint256 nextU = u + amt - fee;
        uint256 nextT = Math.mulDiv(u, v, nextU, Math.Rounding.Ceil);
        return (v - nextT, fee);
    }

    /// Independent oracle for an exact-input sell: (usdcOut, fee).
    function _expSell(uint256 u, uint256 v, uint256 tokensIn, uint256 feeBps) internal pure returns (uint256, uint256) {
        uint256 nextU = Math.mulDiv(u, v, v + tokensIn, Math.Rounding.Ceil);
        uint256 gross = u - nextU;
        uint256 fee = gross * feeBps / BPS;
        return (gross - fee, fee);
    }

    /// Expected (protocolPart, creatorPart) of a fee taken on `gross`.
    function _split(uint256 gross, uint256 fee, uint256 sniperBps) internal pure returns (uint256 p, uint256 c) {
        uint256 sniperPart = gross * sniperBps / BPS;
        uint256 cut = (gross * 100 / BPS) * 3000 / BPS;
        p = sniperPart + cut;
        c = fee - p;
    }

    /// Solvency + curve/pool structural properties for every token.
    function _checkSystem() internal {
        assertGe(usdc.balanceOf(address(lp)), lp.accountedUsdc(), "insolvent");
        uint256 n = lp.tokenCount();
        uint256 sumReserved;
        for (uint256 id = 1; id <= n; ++id) {
            Launchpad.TokenInfo memory t = lp.getToken(id);
            uint256 bal = LaunchToken(t.token).balanceOf(address(lp));
            (uint256 lockAmt,, bool released) = lp.lockOf(id);
            uint256 locked = released ? 0 : lockAmt;
            if (t.graduated) {
                assertGt(t.poolU, 0, "poolU zero");
                assertGt(t.poolT, 0, "poolT zero");
                assertGe(bal, t.poolT + locked, "pool tokens uncovered");
                sumReserved += t.poolU;
            } else {
                uint256 sold = VTOK - t.tReserve;
                assertLe(sold, CURVE, "oversold");
                assertGe(bal, CURVE - sold + POOLRES + locked, "curve tokens uncovered");
                sumReserved += t.raised;
            }
        }
        assertEq(sumReserved, lp.totalReservedUsdc(), "reserve accounting");
    }
}
