// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {LaunchpadTestBase, MockUSDC} from "./Launchpad.Base.t.sol";
import {Launchpad} from "../Launchpad.sol";
import {LaunchToken} from "../LaunchToken.sol";

contract LaunchpadHandler is Test {
    Launchpad public lp;
    address[] public actors;
    address[] public referrers; // actors + extra referral-only addresses
    mapping(address => address) public firstReferrer; // ghost: referrer first observed per user
    bool public referrerChanged;
    uint256 public constant TOKENS = 4;
    uint256 public buys;
    uint256 public sells;
    uint256 public graduations;

    constructor(Launchpad lp_, address[] memory actors_) {
        lp = lp_;
        actors = actors_;
        for (uint256 i; i < actors_.length; ++i) referrers.push(actors_[i]);
        referrers.push(address(0xBEEF1));
        referrers.push(address(0xBEEF2));
    }

    function referrersLength() external view returns (uint256) {
        return referrers.length;
    }

    function _ref(uint256 seed) internal view returns (address) {
        uint256 i = seed % (referrers.length + 1);
        return i == referrers.length ? address(0) : referrers[i];
    }

    /// Ghost: a user's referrer, once set, must never change.
    function _track() internal {
        for (uint256 i; i < actors.length; ++i) {
            address r = lp.referrerOf(actors[i]);
            if (firstReferrer[actors[i]] == address(0)) firstReferrer[actors[i]] = r;
            else if (firstReferrer[actors[i]] != r) referrerChanged = true;
        }
    }

    function buy(uint256 actorSeed, uint256 idSeed, uint256 amt, uint256 refSeed) external {
        address who = actors[actorSeed % actors.length];
        uint256 id = 1 + (idSeed % TOKENS);
        amt = bound(amt, 1e3, 400e6);
        vm.prank(who);
        try lp.buy(id, amt, 0, block.timestamp, _ref(refSeed)) {
            ++buys;
            if (lp.getToken(id).graduated) ++graduations;
        } catch {}
        _track();
    }

    function sell(uint256 actorSeed, uint256 idSeed, uint256 frac) external {
        address who = actors[actorSeed % actors.length];
        uint256 id = 1 + (idSeed % TOKENS);
        LaunchToken tok = LaunchToken(lp.getToken(id).token);
        uint256 bal = tok.balanceOf(who);
        if (bal == 0) return;
        uint256 amt = bound(frac, 1, bal);
        vm.startPrank(who);
        tok.approve(address(lp), amt);
        try lp.sell(id, amt, 0, block.timestamp) {
            ++sells;
        } catch {}
        vm.stopPrank();
    }

    /// Large buys so the fuzzer actually reaches graduation and post-graduation trading.
    function bigBuy(uint256 actorSeed, uint256 idSeed, uint256 refSeed) external {
        address who = actors[actorSeed % actors.length];
        uint256 id = 1 + (idSeed % TOKENS);
        vm.prank(who);
        try lp.buy(id, 320e6, 0, block.timestamp, _ref(refSeed)) {
            ++buys;
            if (lp.getToken(id).graduated) ++graduations;
        } catch {}
        _track();
    }

    function warp(uint256 dt) external {
        skip(bound(dt, 0, 30));
    }

    function warpLong(uint256 dt) external {
        skip(bound(dt, 0, 3 days));
    }

    function claimReferral(uint256 seed) external {
        vm.prank(referrers[seed % referrers.length]);
        try lp.claimReferralFees() {} catch {}
    }

    function unlock(uint256 idSeed) external {
        try lp.unlockCreatorTokens(1 + (idSeed % TOKENS)) {} catch {}
    }

    function claim(uint256 actorSeed) external {
        vm.prank(actors[actorSeed % actors.length]);
        try lp.claimCreatorFees() {} catch {}
    }

    function withdrawProtocol() external {
        try lp.withdrawProtocolFees() {} catch {}
    }
}

contract LaunchpadInvariantTest is LaunchpadTestBase {
    LaunchpadHandler internal handler;

    function setUp() public override {
        super.setUp();
        _create(creator, 100, 0);
        _create(bob, 300, 0);
        // locked launches: one with a referred, curve-completing-adjacent buy, one plain locked
        _createLocked(creator, 100, 60e6, 1 days, alice);
        _createLocked(bob, 300, 700e6, 2 days, creator); // completes the curve (graduated + locked)
        address[] memory actors = new address[](3);
        actors[0] = creator;
        actors[1] = alice;
        actors[2] = bob;
        handler = new LaunchpadHandler(lp, actors);
        targetContract(address(handler));
    }

    /// usdc.balanceOf(launchpad) >= accountedUsdc()
    function invariant_Solvency() public {
        assertGe(usdc.balanceOf(address(lp)), lp.accountedUsdc());
    }

    /// Accounting is exact: no unaccounted dust either.
    function invariant_ExactAccounting() public {
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
    }

    /// Sold tokens never exceed CURVE_SUPPLY; graduated pools never hit zero;
    /// token balance covers curve remainder + pool reserve.
    function invariant_CurveAndPoolBacking() public {
        _checkSystem();
    }

    /// Referral liabilities recorded per referrer add up to the global counter.
    function invariant_ReferralLiabilitiesMatchTotal() public view {
        uint256 sum;
        for (uint256 i; i < handler.referrersLength(); ++i) sum += lp.referralFees(handler.referrers(i));
        assertEq(sum, lp.totalReferralFees());
    }

    /// A bound referrer can never change.
    function invariant_ReferrerNeverChanges() public view {
        assertFalse(handler.referrerChanged());
    }

    /// Locked tokens remain in the launchpad until released; released locks are paid to the creator.
    function invariant_LockedTokensHeld() public view {
        for (uint256 id = 1; id <= lp.tokenCount(); ++id) {
            (uint256 amt,, bool released) = lp.lockOf(id);
            if (amt != 0 && !released) {
                assertGe(LaunchToken(lp.getToken(id).token).balanceOf(address(lp)), amt);
            }
        }
    }

    function invariant_GraduatedHasEmptyCurveReserves() public view {
        for (uint256 id = 1; id <= lp.tokenCount(); ++id) {
            Launchpad.TokenInfo memory t = lp.getToken(id);
            if (t.graduated) {
                assertEq(t.uReserve, 0);
                assertEq(t.tReserve, 0);
                assertEq(t.raised, 0);
            } else {
                assertEq(t.poolU, 0);
                assertEq(t.poolT, 0);
            }
        }
    }
}
