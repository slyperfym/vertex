// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {LaunchpadTestBase} from "./Launchpad.Base.t.sol";
import {Launchpad} from "../Launchpad.sol";
import {LaunchToken} from "../LaunchToken.sol";

contract LaunchpadFuzzTest is LaunchpadTestBase {
    function testFuzz_QuoteBuyMatchesExecution(uint256 amt, uint256 dt, uint16 tax, bool asCreator) public {
        amt = bound(amt, 1e3, 1000e6);
        dt = bound(dt, 0, 60);
        tax = uint16(bound(tax, 0, 300));
        uint256 id = _create(creator, tax, 0);
        skip(dt);
        address who = asCreator ? creator : alice;
        (uint256 q, uint256 spent, uint256 fee, bool done) = lp.quoteBuy(id, amt, who);
        assertLe(spent, amt);
        uint256 tBefore = _tok(id).balanceOf(who);
        uint256 uBefore = usdc.balanceOf(who);
        uint256 feesBefore = lp.protocolFees() + lp.totalCreatorFees();
        _buy(who, id, amt);
        assertEq(_tok(id).balanceOf(who) - tBefore, q);
        assertEq(uBefore - usdc.balanceOf(who), spent);
        // graduation moves 2% (protocol) + 1% (creator bonus) of raised out of reserves into fees
        uint256 gradFees = done ? (spent - fee) * 200 / BPS + (spent - fee) * 100 / BPS : 0;
        assertEq(lp.protocolFees() + lp.totalCreatorFees() - feesBefore, fee + gradFees);
        assertEq(done, _info(id).graduated);
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
        _checkSystem();
    }

    function testFuzz_QuoteSellMatchesExecution(uint256 amt, uint256 frac, uint16 tax) public {
        amt = bound(amt, 1e4, 250e6);
        frac = bound(frac, 1, 1000);
        tax = uint16(bound(tax, 0, 300));
        uint256 id = _create(creator, tax, 0);
        skip(45);
        _buy(alice, id, amt);
        uint256 sellAmt = _tok(id).balanceOf(alice) * frac / 1000;
        if (sellAmt == 0) return;
        try lp.quoteSell(id, sellAmt) returns (uint256 out, uint256 fee) {
            uint256 uBefore = usdc.balanceOf(alice);
            uint256 feesBefore = lp.protocolFees() + lp.totalCreatorFees();
            _sell(alice, id, sellAmt);
            assertEq(usdc.balanceOf(alice) - uBefore, out);
            assertEq(lp.protocolFees() + lp.totalCreatorFees() - feesBefore, fee);
            _checkSystem();
        } catch {}
    }

    function testFuzz_RoundTripNeverProfits(uint256 amt, uint16 tax) public {
        amt = bound(amt, 1e4, 250e6);
        tax = uint16(bound(tax, 0, 300));
        uint256 id = _create(creator, tax, 0);
        skip(45);
        uint256 before = usdc.balanceOf(alice);
        _buy(alice, id, amt);
        _sell(alice, id, _tok(id).balanceOf(alice));
        assertLe(usdc.balanceOf(alice), before);
        _checkSystem();
    }

    /// protocol + referral + creator fee deltas always equal the exact fee charged; referral share is 50% of protocol base cut.
    function testFuzz_ReferralFeeConservation(uint256 amt, uint256 dt, uint16 tax, uint256 frac, bool pool) public {
        amt = bound(amt, 1e4, 250e6);
        dt = bound(dt, 0, 60);
        tax = uint16(bound(tax, 0, 300));
        frac = bound(frac, 1, 1000);
        uint256 id = _create(creator, tax, 0);
        if (pool) {
            skip(45);
            _buy(creator, id, 1000e6);
            assertTrue(_info(id).graduated);
        }
        skip(dt);
        address ref = makeAddr("ref");
        (,, uint256 fee,) = lp.quoteBuy(id, amt, alice);
        uint256 pf0 = lp.protocolFees();
        uint256 cf0 = lp.totalCreatorFees();
        uint256 rf0 = lp.totalReferralFees();
        _buyRef(alice, id, amt, ref);
        assertEq(
            (lp.protocolFees() - pf0) + (lp.totalCreatorFees() - cf0) + (lp.totalReferralFees() - rf0), fee
        );
        assertEq(lp.totalReferralFees() - rf0, _refCut(amt));
        assertEq(lp.referralFees(ref), lp.totalReferralFees());
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());

        uint256 sellAmt = _tok(id).balanceOf(alice) * frac / 1000;
        if (sellAmt != 0) {
            try lp.quoteSell(id, sellAmt) returns (uint256 out, uint256 sfee) {
                pf0 = lp.protocolFees();
                cf0 = lp.totalCreatorFees();
                rf0 = lp.totalReferralFees();
                _sell(alice, id, sellAmt);
                assertEq(
                    (lp.protocolFees() - pf0) + (lp.totalCreatorFees() - cf0) + (lp.totalReferralFees() - rf0),
                    sfee
                );
                assertEq(lp.totalReferralFees() - rf0, _refCut(out + sfee));
            } catch {}
        }
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
        _checkSystem();
        vm.prank(ref);
        lp.claimReferralFees();
        assertEq(lp.totalReferralFees(), 0);
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
    }

    function testFuzz_TwoTokenSequences(uint256 seed, uint16 taxA, uint16 taxB) public {
        // token 1 plain; token 2 has a locked, referred initial buy
        _create(creator, uint16(bound(taxA, 0, 300)), 0);
        _createLocked(bob, uint16(bound(taxB, 0, 300)), 20e6, 2 days, alice);
        address[3] memory actors = [creator, alice, bob];
        address[4] memory refs = [creator, alice, bob, address(0)];
        for (uint256 i; i < 25; ++i) {
            uint256 r = uint256(keccak256(abi.encode(seed, i)));
            uint256 id = 1 + (r % 2);
            address who = actors[(r >> 8) % 3];
            uint256 action = (r >> 16) % 4;
            uint256 x = r >> 32;
            skip((r >> 64) % 20);
            if (action < 2) {
                uint256 amt = bound(x, 1e3, 400e6);
                vm.prank(who);
                try lp.buy(id, amt, 0, block.timestamp, refs[(r >> 80) % 4]) {} catch {}
            } else if (action == 3) {
                skip((r >> 96) % 2 days);
                try lp.unlockCreatorTokens(id) {} catch {}
            } else {
                uint256 bal = _tok(id).balanceOf(who);
                if (bal == 0) continue;
                uint256 tokensIn = bound(x, 1, bal);
                vm.startPrank(who);
                _tok(id).approve(address(lp), tokensIn);
                try lp.sell(id, tokensIn, 0, block.timestamp) {} catch {}
                vm.stopPrank();
            }
            _checkSystem();
            assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc(), "dust leak");
        }
        // claims never break solvency
        vm.prank(creator);
        try lp.claimCreatorFees() {} catch {}
        for (uint256 j; j < 3; ++j) {
            vm.prank(actors[j]);
            try lp.claimReferralFees() {} catch {}
        }
        try lp.withdrawProtocolFees() {} catch {}
        _checkSystem();
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
    }
}
