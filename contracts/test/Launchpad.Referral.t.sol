// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {LaunchpadTestBase} from "./Launchpad.Base.t.sol";
import {Launchpad} from "../Launchpad.sol";
import {Vm} from "forge-std/Vm.sol";

contract LaunchpadReferralTest is LaunchpadTestBase {
    address internal carol = makeAddr("carol");
    uint256 internal id;
    uint256 internal constant BIG = 1000e6;

    function setUp() public override {
        super.setUp();
        id = _create(creator, 100, 0);
        skip(45); // no sniper tax
    }

    // ---------- binding ----------
    function test_Bind_OnBuyEmitsReferrerSet() public {
        vm.expectEmit(true, true, false, false, address(lp));
        emit Launchpad.ReferrerSet(alice, bob);
        _buyRef(alice, id, 10e6, bob);
        assertEq(lp.referrerOf(alice), bob);
    }

    function test_Bind_CannotBeChanged() public {
        _buyRef(alice, id, 10e6, bob);
        vm.recordLogs();
        _buyRef(alice, id, 10e6, carol);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            assertTrue(logs[i].topics[0] != Launchpad.ReferrerSet.selector, "rebound");
        }
        assertEq(lp.referrerOf(alice), bob);
        // also not cleared by a zero referrer
        _buyRef(alice, id, 10e6, address(0));
        assertEq(lp.referrerOf(alice), bob);
    }

    function test_Bind_SelfReferralDoesNotBind() public {
        _buyRef(alice, id, 10e6, alice);
        assertEq(lp.referrerOf(alice), address(0));
        assertEq(lp.totalReferralFees(), 0);
        // a later valid referrer still binds
        _buyRef(alice, id, 10e6, bob);
        assertEq(lp.referrerOf(alice), bob);
    }

    function test_Bind_ZeroReferrerDoesNotBind() public {
        _buyRef(alice, id, 10e6, address(0));
        assertEq(lp.referrerOf(alice), address(0));
        assertEq(lp.totalReferralFees(), 0);
        _buyRef(alice, id, 10e6, carol);
        assertEq(lp.referrerOf(alice), carol);
    }

    function test_Bind_RevertedBuyDoesNotBind() public {
        vm.prank(alice);
        vm.expectRevert(Launchpad.Slippage.selector);
        lp.buy(id, 10e6, type(uint256).max, block.timestamp, bob);
        assertEq(lp.referrerOf(alice), address(0));
    }

    function test_Bind_OnCreatorInitialBuy() public {
        vm.expectEmit(true, true, false, false, address(lp));
        emit Launchpad.ReferrerSet(alice, bob);
        _createLocked(alice, 0, 10e6, 0, bob);
        assertEq(lp.referrerOf(alice), bob);
        assertEq(lp.referralFees(bob), _refCut(10e6));
    }

    function test_Bind_CreateWithoutInitialBuyDoesNotBind() public {
        _createLocked(alice, 0, 0, 0, bob);
        assertEq(lp.referrerOf(alice), address(0));
    }

    function test_Bind_CreatorInitialBuyDoesNotReplaceExisting() public {
        _buyRef(alice, id, 10e6, bob);
        _createLocked(alice, 0, 10e6, 0, carol);
        assertEq(lp.referrerOf(alice), bob);
        assertEq(lp.referralFees(carol), 0);
    }

    function test_Bind_AppliesAcrossTokens() public {
        uint256 id2 = _create(bob, 0, 0);
        skip(45);
        _buyRef(alice, id, 10e6, carol);
        _buy(alice, id2, 10e6);
        assertEq(lp.referralFees(carol), _refCut(10e6) * 2);
    }

    // ---------- fee splits ----------
    function _assertConserved(uint256 pf0, uint256 cf0, uint256 rf0, uint256 fee) internal view {
        uint256 d = (lp.protocolFees() - pf0) + (lp.totalCreatorFees() - cf0) + (lp.totalReferralFees() - rf0);
        assertEq(d, fee, "fee conservation");
    }

    function test_Buy_ReferralSplit() public {
        uint256 amt = 10e6;
        (,, uint256 fee,) = lp.quoteBuy(id, amt, alice);
        uint256 pf0 = lp.protocolFees();
        uint256 cf0 = lp.totalCreatorFees();
        _buyRef(alice, id, amt, bob);
        uint256 ref = _refCut(amt);
        assertGt(ref, 0);
        assertEq(lp.referralFees(bob), ref);
        assertEq(lp.totalReferralFees(), ref);
        (uint256 p, uint256 c) = _split(amt, fee, 0);
        assertEq(lp.protocolFees() - pf0, p - ref);
        assertEq(lp.creatorFees(creator), c);
        assertEq(lp.totalCreatorFees() - cf0, c);
        // referrer share is exactly half of the protocol's base cut
        assertEq(ref, (amt * 100 / BPS) * 3000 / BPS / 2);
        _assertConserved(pf0, cf0, 0, fee);
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
        _checkSystem();
    }

    function test_Buy_UnboundUserPaysNoReferralFees() public {
        _buy(alice, id, 10e6);
        assertEq(lp.totalReferralFees(), 0);
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
    }

    function test_Sell_ReferralSplit() public {
        _buyRef(alice, id, 50e6, bob);
        uint256 sellAmt = _tok(id).balanceOf(alice) / 2;
        (uint256 out, uint256 fee) = lp.quoteSell(id, sellAmt);
        uint256 gross = out + fee;
        uint256 pf0 = lp.protocolFees();
        uint256 cf0 = lp.totalCreatorFees();
        uint256 rf0 = lp.totalReferralFees();
        _sell(alice, id, sellAmt);
        uint256 ref = _refCut(gross);
        assertGt(ref, 0);
        assertEq(lp.totalReferralFees() - rf0, ref);
        (uint256 p, uint256 c) = _split(gross, fee, 0);
        assertEq(lp.protocolFees() - pf0, p - ref);
        assertEq(lp.totalCreatorFees() - cf0, c);
        _assertConserved(pf0, cf0, rf0, fee);
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
        _checkSystem();
    }

    function test_SniperTaxIsNeverShared() public {
        uint256 id2 = _create(creator, 100, 0); // elapsed == 0 -> 40% sniper bps
        assertEq(lp.currentSniperBps(id2), 4000);
        uint256 amt = 20e6;
        (,, uint256 fee,) = lp.quoteBuy(id2, amt, alice);
        uint256 pf0 = lp.protocolFees();
        uint256 cf0 = lp.totalCreatorFees();
        _buyRef(alice, id2, amt, bob);
        uint256 ref = _refCut(amt); // based on the 1% base fee only
        assertEq(lp.referralFees(bob), ref);
        (uint256 p, uint256 c) = _split(amt, fee, 4000);
        assertEq(lp.protocolFees() - pf0, p - ref);
        assertEq(lp.totalCreatorFees() - cf0, c);
        _assertConserved(pf0, cf0, 0, fee);
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
    }

    function test_GraduationFeesAreNeverShared() public {
        (, uint256 spent, uint256 fee, bool done) = lp.quoteBuy(id, BIG, alice);
        assertTrue(done);
        uint256 raised = spent - fee;
        uint256 gradProtocol = raised * 200 / BPS;
        uint256 bonus = raised * 100 / BPS;
        uint256 pf0 = lp.protocolFees();
        uint256 cf0 = lp.totalCreatorFees();
        _buyRef(alice, id, BIG, bob);
        assertTrue(_info(id).graduated);
        uint256 ref = _refCut(spent);
        assertEq(lp.referralFees(bob), ref);
        (uint256 p, uint256 c) = _split(spent, fee, 0);
        assertEq(lp.protocolFees() - pf0, p - ref + gradProtocol);
        assertEq(lp.totalCreatorFees() - cf0, c + bonus);
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
        _checkSystem();
    }

    function test_PoolBuy_ReferralSplit() public {
        _buy(creator, id, BIG); // graduate
        assertTrue(_info(id).graduated);
        uint256 amt = 20e6;
        (,, uint256 fee,) = lp.quoteBuy(id, amt, alice);
        uint256 pf0 = lp.protocolFees();
        uint256 cf0 = lp.totalCreatorFees();
        _buyRef(alice, id, amt, bob);
        uint256 ref = _refCut(amt);
        assertGt(ref, 0);
        assertEq(lp.referralFees(bob), ref);
        (uint256 p, uint256 c) = _split(amt, fee, 0);
        assertEq(lp.protocolFees() - pf0, p - ref);
        assertEq(lp.totalCreatorFees() - cf0, c);
        _assertConserved(pf0, cf0, 0, fee);
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
        _checkSystem();
    }

    function test_PoolSell_ReferralSplit() public {
        _buy(creator, id, BIG); // graduate, creator holds the curve
        _buyRef(alice, id, 20e6, bob);
        uint256 rf0 = lp.totalReferralFees();
        uint256 sellAmt = _tok(id).balanceOf(alice) / 2;
        (uint256 out, uint256 fee) = lp.quoteSell(id, sellAmt);
        uint256 gross = out + fee;
        uint256 pf0 = lp.protocolFees();
        uint256 cf0 = lp.totalCreatorFees();
        _sell(alice, id, sellAmt);
        uint256 ref = _refCut(gross);
        assertGt(ref, 0);
        assertEq(lp.totalReferralFees() - rf0, ref);
        (uint256 p, uint256 c) = _split(gross, fee, 0);
        assertEq(lp.protocolFees() - pf0, p - ref);
        assertEq(lp.totalCreatorFees() - cf0, c);
        _assertConserved(pf0, cf0, rf0, fee);
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
        _checkSystem();
    }

    function test_MultipleRefereesAccumulate() public {
        _buyRef(alice, id, 10e6, bob);
        _buyRef(creator, id, 30e6, bob);
        assertEq(lp.referralFees(bob), _refCut(10e6) + _refCut(30e6));
        assertEq(lp.totalReferralFees(), lp.referralFees(bob));
    }

    function test_AccountedUsdcIncludesReferralFees() public {
        _buyRef(alice, id, 50e6, bob);
        assertEq(
            lp.accountedUsdc(),
            lp.totalReservedUsdc() + lp.protocolFees() + lp.totalCreatorFees() + lp.totalReferralFees()
        );
        assertGt(lp.totalReferralFees(), 0);
        assertGe(usdc.balanceOf(address(lp)), lp.accountedUsdc());
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
    }

    // ---------- claim ----------
    function test_ClaimReferralFees_PaysAndEmits() public {
        _buyRef(alice, id, 50e6, bob);
        uint256 owed = lp.referralFees(bob);
        assertGt(owed, 0);
        uint256 bal0 = usdc.balanceOf(bob);
        vm.expectEmit(true, false, false, true, address(lp));
        emit Launchpad.ReferralFeesClaimed(bob, owed);
        vm.prank(bob);
        lp.claimReferralFees();
        assertEq(usdc.balanceOf(bob) - bal0, owed);
        assertEq(lp.referralFees(bob), 0);
        assertEq(lp.totalReferralFees(), 0);
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
    }

    function test_ClaimReferralFees_SecondCallRevertsNoFees() public {
        _buyRef(alice, id, 50e6, bob);
        vm.startPrank(bob);
        lp.claimReferralFees();
        vm.expectRevert(Launchpad.NoFees.selector);
        lp.claimReferralFees();
        vm.stopPrank();
    }

    function test_ClaimReferralFees_NonReferrerReverts() public {
        _buyRef(alice, id, 50e6, bob);
        vm.prank(carol);
        vm.expectRevert(Launchpad.NoFees.selector);
        lp.claimReferralFees();
    }

    function test_ClaimReferralFees_WorksWhilePaused() public {
        _buyRef(alice, id, 50e6, bob);
        uint256 owed = lp.referralFees(bob);
        vm.prank(owner);
        lp.pause();
        vm.prank(bob);
        lp.claimReferralFees();
        assertEq(usdc.balanceOf(bob), 1_000_000_000e6 + owed);
    }

    function test_ClaimDoesNotAffectOtherLiabilities() public {
        _buyRef(alice, id, 50e6, bob);
        uint256 cf = lp.creatorFees(creator);
        uint256 pf = lp.protocolFees();
        vm.prank(bob);
        lp.claimReferralFees();
        assertEq(lp.creatorFees(creator), cf);
        assertEq(lp.protocolFees(), pf);
        vm.prank(creator);
        lp.claimCreatorFees();
        lp.withdrawProtocolFees();
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
        _checkSystem();
    }
}
