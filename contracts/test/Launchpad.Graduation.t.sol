// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {LaunchpadTestBase} from "./Launchpad.Base.t.sol";
import {Launchpad} from "../Launchpad.sol";
import {LaunchToken} from "../LaunchToken.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

contract LaunchpadGraduationTest is LaunchpadTestBase {
    uint256 internal id;
    uint256 internal constant BIG = 1000e6;

    struct Exp {
        uint256 nextU;
        uint256 needed;
        uint256 spent;
        uint256 fee;
        uint256 raised;
        uint256 protocolFee;
        uint256 bonus;
        uint256 poolU;
        uint256 poolT;
        uint256 burned;
    }

    function setUp() public override {
        super.setUp();
        id = _create(creator, 0, 0);
        skip(45); // no sniper tax
    }

    /// Independent oracle for a curve-completing buy at 100 bps fee, from a fresh curve.
    function _expGrad() internal pure returns (Exp memory e) {
        uint256 nextT = VTOK - CURVE;
        e.nextU = Math.mulDiv(VU, VTOK, nextT, Math.Rounding.Ceil);
        e.needed = e.nextU - VU;
        e.spent = Math.mulDiv(e.needed, BPS, BPS - 100, Math.Rounding.Ceil);
        e.fee = e.spent - e.needed;
        e.raised = e.nextU - VU;
        e.protocolFee = e.raised * 200 / BPS;
        e.bonus = e.raised * 100 / BPS;
        e.poolU = e.raised - e.protocolFee - e.bonus;
        e.poolT = Math.min(Math.mulDiv(e.poolU, nextT, e.nextU), POOLRES);
        e.burned = POOLRES - e.poolT;
    }

    function test_Graduation_PartialFill() public {
        Exp memory e = _expGrad();
        (uint256 qTok, uint256 qSpent, uint256 qFee, bool done) = lp.quoteBuy(id, BIG, alice);
        assertTrue(done);
        assertEq(qTok, CURVE);
        assertEq(qSpent, e.spent);
        assertEq(qFee, e.fee);
        assertLt(qSpent, BIG);

        uint256 pf0 = lp.protocolFees();
        uint256 aliceUsdc = usdc.balanceOf(alice);

        vm.expectEmit(true, false, false, true, address(lp));
        emit Launchpad.Graduated(id, e.poolU, e.poolT, e.burned, e.bonus, e.protocolFee);
        _buy(alice, id, BIG);

        // only the spent amount was pulled
        assertEq(aliceUsdc - usdc.balanceOf(alice), e.spent);
        assertEq(_tok(id).balanceOf(alice), CURVE);

        Launchpad.TokenInfo memory t = _info(id);
        assertTrue(t.graduated);
        assertEq(t.poolU, e.poolU);
        assertEq(t.poolT, e.poolT);
        assertEq(t.uReserve, 0);
        assertEq(t.tReserve, 0);
        assertEq(t.raised, 0);

        // burned surplus
        LaunchToken tok = _tok(id);
        assertEq(tok.totalSupply(), TOTAL - e.burned);
        assertEq(tok.balanceOf(address(lp)), e.poolT);
        assertLe(e.poolT, POOLRES);
        assertGt(e.burned, 0);

        // fees: trade fee split + graduation protocol fee + creator bonus
        (uint256 p, uint256 c) = _split(e.spent, e.fee, 0);
        assertEq(lp.protocolFees() - pf0, p + e.protocolFee);
        assertEq(lp.creatorFees(creator), c + e.bonus);
        assertEq(lp.totalReservedUsdc(), e.poolU);

        // exact solvency (no dust leakage)
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
        _checkSystem();
    }

    function test_Graduation_PriceContinuity() public {
        Exp memory e = _expGrad();
        uint256 curvePriceX18 = Math.mulDiv(e.nextU, 1e36, VTOK - CURVE);
        _buy(alice, id, BIG);
        uint256 poolPriceX18 = lp.priceX18Of(id);
        // floor on poolT can only raise pool price; difference is rounding-level
        assertGe(poolPriceX18, curvePriceX18);
        assertApproxEqRel(poolPriceX18, curvePriceX18, 1e9);
        assertApproxEqRel(lp.marketCapOf(id), Math.mulDiv(e.nextU, TOTAL, VTOK - CURVE), 1e9);
    }

    function test_Graduation_ExactInputCompletes() public {
        Exp memory e = _expGrad();
        _buy(alice, id, e.spent);
        assertTrue(_info(id).graduated);
        assertEq(_tok(id).balanceOf(alice), CURVE);
    }

    function test_Graduation_OneWeiShortDoesNotCompleteOrRevertsCleanly() public {
        Exp memory e = _expGrad();
        vm.prank(alice);
        try lp.buy(id, e.spent - 1, 0, block.timestamp, address(0)) {
            // must not have sold the whole curve for less than required
            assertFalse(_info(id).graduated);
            assertLt(_tok(id).balanceOf(alice), CURVE);
        } catch {}
        _checkSystem();
    }

    function test_Graduation_SniperTaxedCompletion() public {
        uint256 id2 = _create(creator, 0, 0);
        // alice pays 41% at t0; completion needs more gross USDC
        (uint256 q, uint256 spent, uint256 fee, bool done) = lp.quoteBuy(id2, 2000e6, alice);
        assertTrue(done);
        assertEq(q, CURVE);
        assertEq(fee, spent - (Math.mulDiv(VU, VTOK, VTOK - CURVE, Math.Rounding.Ceil) - VU));
        uint256 pf = lp.protocolFees();
        _buy(alice, id2, 2000e6);
        assertTrue(_info(id2).graduated);
        assertGt(lp.protocolFees(), pf);
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
        _checkSystem();
    }

    function test_Graduation_MultiStepThenComplete() public {
        _buy(alice, id, 100e6);
        _buy(bob, id, 100e6);
        (,,, bool done) = lp.quoteBuy(id, BIG, alice);
        assertTrue(done);
        _buy(alice, id, BIG);
        assertTrue(_info(id).graduated);
        assertEq(_tok(id).balanceOf(alice) + _tok(id).balanceOf(bob), CURVE);
        _checkSystem();
    }

    function test_Graduation_InitialBuyCanComplete() public {
        // creator's initial buy on a fresh token can graduate in one shot
        uint256 before = usdc.balanceOf(bob);
        vm.prank(bob);
        uint256 id2 = lp.createToken("Big", "BIG", "{}", 0, BIG, 0, 0, address(0));
        assertTrue(_info(id2).graduated);
        assertEq(_tok(id2).balanceOf(bob), CURVE);
        assertLt(before - usdc.balanceOf(bob), CF + BIG);
        _checkSystem();
    }

    // ---------- post-graduation ----------
    function test_PostGrad_Buy() public {
        _buy(alice, id, BIG);
        Launchpad.TokenInfo memory t = _info(id);
        uint256 amt = 25e6;
        (uint256 expT, uint256 fee) = _expBuy(t.poolU, t.poolT, amt, 100);
        (uint256 q, uint256 spent, uint256 qFee, bool done) = lp.quoteBuy(id, amt, bob);
        assertEq(q, expT);
        assertEq(spent, amt);
        assertEq(qFee, fee);
        assertFalse(done);
        assertEq(lp.currentSniperBps(id), 0);

        uint256 pf = lp.protocolFees();
        uint256 cf = lp.creatorFees(creator);
        _buy(bob, id, amt);
        Launchpad.TokenInfo memory t2 = _info(id);
        assertEq(t2.poolU, t.poolU + amt - fee);
        assertEq(t2.poolT, t.poolT - expT);
        assertEq(_tok(id).balanceOf(bob), expT);
        assertGe(t2.poolU * t2.poolT, t.poolU * t.poolT);
        (uint256 p, uint256 c) = _split(amt, fee, 0);
        assertEq(lp.protocolFees() - pf, p);
        assertEq(lp.creatorFees(creator) - cf, c);
        assertEq(lp.totalReservedUsdc(), t2.poolU);
        _checkSystem();
    }

    function test_PostGrad_Sell() public {
        _buy(alice, id, BIG);
        Launchpad.TokenInfo memory t = _info(id);
        uint256 amt = 100_000_000e18;
        (uint256 expOut, uint256 expFee) = _expSell(t.poolU, t.poolT, amt, 100);
        (uint256 qOut, uint256 qFee) = lp.quoteSell(id, amt);
        assertEq(qOut, expOut);
        assertEq(qFee, expFee);
        uint256 uBal = usdc.balanceOf(alice);
        _sell(alice, id, amt);
        assertEq(usdc.balanceOf(alice) - uBal, expOut);
        Launchpad.TokenInfo memory t2 = _info(id);
        assertEq(t2.poolU, t.poolU - expOut - expFee);
        assertEq(t2.poolT, t.poolT + amt);
        assertGe(t2.poolU * t2.poolT, t.poolU * t.poolT);
        _checkSystem();
    }

    function test_PostGrad_SellEverything_PoolStaysNonZero() public {
        _buy(alice, id, BIG);
        _sell(alice, id, CURVE);
        Launchpad.TokenInfo memory t = _info(id);
        assertGt(t.poolU, 0);
        assertGt(t.poolT, 0);
        _checkSystem();
    }

    function test_PostGrad_Slippage() public {
        _buy(alice, id, BIG);
        (uint256 q,,,) = lp.quoteBuy(id, 10e6, bob);
        vm.prank(bob);
        vm.expectRevert(Launchpad.Slippage.selector);
        lp.buy(id, 10e6, q + 1, block.timestamp, address(0));
    }
}
