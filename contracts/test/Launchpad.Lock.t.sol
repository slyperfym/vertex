// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {LaunchpadTestBase} from "./Launchpad.Base.t.sol";
import {Launchpad} from "../Launchpad.sol";

contract LaunchpadLockTest is LaunchpadTestBase {
    uint256 internal constant BIG = 1000e6;
    uint256 internal constant INITIAL = 100e6;

    function _expectedLockedTokens(uint256 amt, uint16 tax) internal pure returns (uint256 tokens) {
        // creator is exempt from sniper tax
        (tokens,) = _expBuy(VU, VTOK, amt, 100 + uint256(tax));
    }

    // ---------- validation ----------
    function test_Lock_InvalidDurationsRevert() public {
        uint256[4] memory bad = [uint256(1), 1 days - 1, 365 days + 1, type(uint64).max];
        for (uint256 i; i < bad.length; ++i) {
            vm.prank(creator);
            vm.expectRevert(Launchpad.InvalidLock.selector);
            lp.createToken("N", "S", "", 0, INITIAL, 0, bad[i], address(0));
        }
        // also reverts when there is no initial buy
        vm.prank(creator);
        vm.expectRevert(Launchpad.InvalidLock.selector);
        lp.createToken("N", "S", "", 0, 0, 0, 1 days - 1, address(0));
    }

    function test_Lock_ValidBoundariesAccepted() public {
        _createLocked(creator, 0, INITIAL, 0, address(0));
        _createLocked(creator, 0, INITIAL, 1 days, address(0));
        _createLocked(creator, 0, INITIAL, 365 days, address(0));
        (uint256 amt, uint256 unlock,) = lp.lockOf(3);
        assertGt(amt, 0);
        assertEq(unlock, T0 + 365 days);
        (amt, unlock,) = lp.lockOf(1);
        assertEq(amt, 0);
        assertEq(unlock, 0);
    }

    // ---------- locking ----------
    function test_Lock_InitialBuyStaysInLaunchpad() public {
        uint256 expTokens = _expectedLockedTokens(INITIAL, 100);
        uint256 usdc0 = usdc.balanceOf(creator);
        vm.expectEmit(true, true, false, true, address(lp));
        emit Launchpad.TokensLocked(1, creator, expTokens, T0 + 7 days);
        uint256 id = _createLocked(creator, 100, INITIAL, 7 days, address(0));

        assertEq(_tok(id).balanceOf(creator), 0);
        (uint256 amt, uint256 unlock, bool released) = lp.lockOf(id);
        assertEq(amt, expTokens);
        assertEq(unlock, T0 + 7 days);
        assertFalse(released);
        // creator still pays the full initial buy + creation fee
        assertEq(usdc0 - usdc.balanceOf(creator), CF + INITIAL);
        // token backing: exact, locked tokens never left the launchpad
        Launchpad.TokenInfo memory t = _info(id);
        assertEq(_tok(id).balanceOf(address(lp)), CURVE - (VTOK - t.tReserve) + POOLRES + amt);
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
        _checkSystem();
    }

    function test_Lock_NotRecordedWithoutInitialBuy() public {
        uint256 id = _createLocked(creator, 0, 0, 7 days, address(0));
        (uint256 amt, uint256 unlock, bool released) = lp.lockOf(id);
        assertEq(amt, 0);
        assertEq(unlock, 0);
        assertFalse(released);
        vm.expectRevert(Launchpad.NothingLocked.selector);
        lp.unlockCreatorTokens(id);
    }

    function test_Lock_LaterCreatorBuysAreNotLocked() public {
        uint256 id = _createLocked(creator, 0, INITIAL, 7 days, address(0));
        (uint256 amt0, uint256 unlock0,) = lp.lockOf(id);
        _buy(creator, id, 10e6);
        assertGt(_tok(id).balanceOf(creator), 0);
        (uint256 amt1, uint256 unlock1,) = lp.lockOf(id);
        assertEq(amt1, amt0);
        assertEq(unlock1, unlock0);
        _checkSystem();
    }

    function test_Lock_NoLockWhenLockSecondsZero() public {
        uint256 id = _createLocked(creator, 0, INITIAL, 0, address(0));
        assertGt(_tok(id).balanceOf(creator), 0);
        (uint256 amt,,) = lp.lockOf(id);
        assertEq(amt, 0);
    }

    function test_Lock_OtherTradersCannotTouchLockedTokens() public {
        uint256 id = _createLocked(creator, 0, INITIAL, 7 days, address(0));
        skip(45);
        _buy(alice, id, 150e6);
        _buy(bob, id, 50e6);
        _sell(alice, id, _tok(id).balanceOf(alice));
        _sell(bob, id, _tok(id).balanceOf(bob));
        (uint256 amt,,) = lp.lockOf(id);
        assertGe(_tok(id).balanceOf(address(lp)), amt);
        _checkSystem();
    }

    function test_Lock_ReferrerBindsOnLockedInitialBuy() public {
        _createLocked(creator, 0, INITIAL, 7 days, bob);
        assertEq(lp.referrerOf(creator), bob);
        assertEq(lp.referralFees(bob), _refCut(INITIAL));
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
    }

    // ---------- unlocking ----------
    function test_Unlock_RevertsBeforeUnlockTime() public {
        uint256 id = _createLocked(creator, 0, INITIAL, 7 days, address(0));
        vm.expectRevert(Launchpad.StillLocked.selector);
        lp.unlockCreatorTokens(id);
        skip(7 days - 1);
        vm.expectRevert(Launchpad.StillLocked.selector);
        lp.unlockCreatorTokens(id);
    }

    function test_Unlock_AnyCallerSendsToCreatorAtUnlockTime() public {
        uint256 id = _createLocked(creator, 0, INITIAL, 7 days, address(0));
        (uint256 amt,,) = lp.lockOf(id);
        skip(7 days); // exactly unlockTime
        vm.expectEmit(true, true, false, true, address(lp));
        emit Launchpad.TokensUnlocked(id, creator, amt);
        vm.prank(alice);
        lp.unlockCreatorTokens(id);
        assertEq(_tok(id).balanceOf(creator), amt);
        assertEq(_tok(id).balanceOf(alice), 0);
        (uint256 amt2,, bool released) = lp.lockOf(id);
        assertEq(amt2, amt);
        assertTrue(released);
        _checkSystem();
    }

    function test_Unlock_SecondCallRevertsNothingLocked() public {
        uint256 id = _createLocked(creator, 0, INITIAL, 1 days, address(0));
        skip(1 days);
        lp.unlockCreatorTokens(id);
        vm.expectRevert(Launchpad.NothingLocked.selector);
        lp.unlockCreatorTokens(id);
    }

    function test_Unlock_NothingLockedForUnlockedLaunchAndUnknownId() public {
        uint256 id = _createLocked(creator, 0, INITIAL, 0, address(0));
        vm.expectRevert(Launchpad.NothingLocked.selector);
        lp.unlockCreatorTokens(id);
        vm.expectRevert(Launchpad.NothingLocked.selector);
        lp.unlockCreatorTokens(999);
    }

    function test_Unlock_WorksWhilePaused() public {
        uint256 id = _createLocked(creator, 0, INITIAL, 1 days, address(0));
        (uint256 amt,,) = lp.lockOf(id);
        vm.prank(owner);
        lp.pause();
        skip(1 days);
        lp.unlockCreatorTokens(id);
        assertEq(_tok(id).balanceOf(creator), amt);
    }

    function test_Unlock_ReleasedTokensAreSellable() public {
        uint256 id = _createLocked(creator, 0, INITIAL, 1 days, address(0));
        skip(1 days);
        lp.unlockCreatorTokens(id);
        uint256 bal = _tok(id).balanceOf(creator);
        uint256 usdc0 = usdc.balanceOf(creator);
        _sell(creator, id, bal);
        assertGt(usdc.balanceOf(creator), usdc0);
        _checkSystem();
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
    }

    // ---------- lock + graduation ----------
    function test_Lock_InitialBuyCompletingCurveStillWorks() public {
        (uint256 q,,, bool done) = _quoteNew(BIG);
        assertTrue(done);
        assertEq(q, CURVE);
        uint256 id = _createLocked(creator, 0, BIG, 30 days, address(0));
        Launchpad.TokenInfo memory t = _info(id);
        assertTrue(t.graduated);
        assertEq(_tok(id).balanceOf(creator), 0);
        (uint256 amt, uint256 unlock, bool released) = lp.lockOf(id);
        assertEq(amt, CURVE);
        assertEq(unlock, T0 + 30 days);
        assertFalse(released);
        // pool tokens + locked tokens are both held by the launchpad
        assertEq(_tok(id).balanceOf(address(lp)), t.poolT + CURVE);
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
        _checkSystem();

        vm.expectRevert(Launchpad.StillLocked.selector);
        lp.unlockCreatorTokens(id);
        skip(30 days);
        lp.unlockCreatorTokens(id);
        assertEq(_tok(id).balanceOf(creator), CURVE);
        assertEq(_tok(id).balanceOf(address(lp)), t.poolT);
        _checkSystem();
    }

    /// Quote a creator initial buy for the next token id by creating a throwaway token, then reverting state.
    function _quoteNew(uint256 amt) internal returns (uint256, uint256, uint256, bool) {
        uint256 snap = vm.snapshotState();
        uint256 tmp = _create(bob, 0, 0);
        (uint256 q, uint256 s, uint256 f, bool d) = lp.quoteBuy(tmp, amt, bob);
        vm.revertToState(snap);
        return (q, s, f, d);
    }

    // ---------- fuzz ----------
    function testFuzz_Lock_BackingAndRelease(uint256 amt, uint256 lockSecs, uint16 tax, uint256 extra) public {
        amt = bound(amt, 1e4, 250e6);
        lockSecs = bound(lockSecs, 1 days, 365 days);
        tax = uint16(bound(tax, 0, 300));
        extra = bound(extra, 0, 365 days);
        uint256 id = _createLocked(creator, tax, amt, lockSecs, address(0));
        (uint256 locked,,) = lp.lockOf(id);
        assertEq(locked, _expectedLockedTokens(amt, tax));
        assertEq(_tok(id).balanceOf(creator), 0);
        Launchpad.TokenInfo memory t = _info(id);
        assertEq(_tok(id).balanceOf(address(lp)), CURVE - (VTOK - t.tReserve) + POOLRES + locked);
        _checkSystem();

        skip(extra);
        if (extra < lockSecs) {
            vm.expectRevert(Launchpad.StillLocked.selector);
            lp.unlockCreatorTokens(id);
        } else {
            lp.unlockCreatorTokens(id);
            assertEq(_tok(id).balanceOf(creator), locked);
        }
        _checkSystem();
    }
}
