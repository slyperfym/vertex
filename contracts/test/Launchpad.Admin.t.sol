// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {LaunchpadTestBase} from "./Launchpad.Base.t.sol";
import {Launchpad} from "../Launchpad.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

contract LaunchpadAdminTest is LaunchpadTestBase {
    // ---------- pause ----------
    function test_Pause_BlocksBuyCreateComment_AllowsSellAndClaims() public {
        uint256 id = _create(creator, 0, 0);
        skip(45);
        _buy(alice, id, 50e6);
        uint256 bal = _tok(id).balanceOf(alice);

        vm.prank(owner);
        lp.pause();
        assertTrue(lp.paused());

        vm.startPrank(alice);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        lp.buy(id, 1e6, 0, block.timestamp, address(0));
        vm.expectRevert(Pausable.EnforcedPause.selector);
        lp.createToken("N", "S", "", 0, 0, 0, 0, address(0));
        vm.expectRevert(Pausable.EnforcedPause.selector);
        lp.postComment(id, "hi");

        // sells still work
        uint256 uBal = usdc.balanceOf(alice);
        _tok(id).approve(address(lp), bal);
        lp.sell(id, bal, 0, block.timestamp);
        assertGt(usdc.balanceOf(alice), uBal);
        vm.stopPrank();

        // claims still work
        uint256 owed = lp.creatorFees(creator);
        assertGt(owed, 0);
        uint256 cBal = usdc.balanceOf(creator);
        vm.prank(creator);
        lp.claimCreatorFees();
        assertEq(usdc.balanceOf(creator) - cBal, owed);

        lp.withdrawProtocolFees(); // permissionless, also fine while paused
        assertEq(lp.protocolFees(), 0);

        vm.prank(owner);
        lp.unpause();
        _buy(alice, id, 1e6); // buys resume
        _checkSystem();
    }

    function test_Pause_Graduated_SellStillWorks() public {
        uint256 id = _create(creator, 0, 0);
        skip(45);
        _buy(alice, id, 1000e6);
        vm.prank(owner);
        lp.pause();
        _sell(alice, id, 1_000_000e18);
        vm.prank(bob);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        lp.buy(id, 1e6, 0, block.timestamp, address(0));
    }

    function test_Pause_OnlyOwner() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        lp.pause();
        vm.prank(owner);
        lp.pause();
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        lp.unpause();
        vm.prank(owner);
        lp.unpause();
        assertFalse(lp.paused());
    }

    // ---------- ownership ----------
    function test_RenounceOwnership_AlwaysReverts() public {
        vm.prank(owner);
        vm.expectRevert(Launchpad.RenounceDisabled.selector);
        lp.renounceOwnership();
        vm.prank(alice);
        vm.expectRevert(Launchpad.RenounceDisabled.selector);
        lp.renounceOwnership();
        assertEq(lp.owner(), owner);
    }

    function test_Ownable2Step_Transfer() public {
        vm.prank(owner);
        lp.transferOwnership(alice);
        assertEq(lp.owner(), owner);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, bob));
        lp.acceptOwnership();
        vm.prank(alice);
        lp.acceptOwnership();
        assertEq(lp.owner(), alice);
    }

    // ---------- admin setters ----------
    function test_SetTreasury() public {
        address nt = makeAddr("newTreasury");
        vm.expectEmit(true, true, false, false, address(lp));
        emit Launchpad.TreasuryUpdated(treasury, nt);
        vm.prank(owner);
        lp.setTreasury(nt);
        assertEq(lp.treasury(), nt);

        vm.prank(owner);
        vm.expectRevert(Launchpad.InvalidAddress.selector);
        lp.setTreasury(address(0));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        lp.setTreasury(nt);
    }

    function test_SetCreationFee() public {
        vm.expectEmit(false, false, false, true, address(lp));
        emit Launchpad.CreationFeeUpdated(CF, 5e6);
        vm.prank(owner);
        lp.setCreationFee(5e6);
        assertEq(lp.creationFee(), 5e6);

        uint256 before = usdc.balanceOf(creator);
        _create(creator, 0, 0);
        assertEq(before - usdc.balanceOf(creator), 5e6);

        vm.prank(owner);
        lp.setCreationFee(100e6); // cap inclusive
        vm.prank(owner);
        vm.expectRevert(Launchpad.InvalidConfiguration.selector);
        lp.setCreationFee(100e6 + 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        lp.setCreationFee(1);
    }

    // ---------- claims ----------
    function test_ClaimCreatorFees() public {
        uint256 id = _create(creator, 300, 0);
        skip(45);
        _buy(alice, id, 100e6);
        uint256 owed = lp.creatorFees(creator);
        assertGt(owed, 0);
        assertEq(lp.totalCreatorFees(), owed);

        vm.expectEmit(true, false, false, true, address(lp));
        emit Launchpad.FeesClaimed(creator, owed);
        uint256 before = usdc.balanceOf(creator);
        vm.prank(creator);
        lp.claimCreatorFees();
        assertEq(usdc.balanceOf(creator) - before, owed);
        assertEq(lp.creatorFees(creator), 0);
        assertEq(lp.totalCreatorFees(), 0);

        vm.prank(creator);
        vm.expectRevert(Launchpad.NoFees.selector);
        lp.claimCreatorFees();
        vm.prank(alice);
        vm.expectRevert(Launchpad.NoFees.selector);
        lp.claimCreatorFees();
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
        _checkSystem();
    }

    function test_WithdrawProtocolFees() public {
        uint256 id = _create(creator, 0, 0);
        skip(45);
        _buy(alice, id, 100e6);
        uint256 owed = lp.protocolFees();
        assertEq(owed, CF + 300_000);

        vm.expectEmit(true, false, false, true, address(lp));
        emit Launchpad.ProtocolFeesWithdrawn(treasury, owed);
        vm.prank(bob); // permissionless, always pays treasury
        lp.withdrawProtocolFees();
        assertEq(usdc.balanceOf(treasury), owed);
        assertEq(lp.protocolFees(), 0);

        vm.expectRevert(Launchpad.NoFees.selector);
        lp.withdrawProtocolFees();
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
    }

    function test_WithdrawProtocolFees_UsesUpdatedTreasury() public {
        _create(creator, 0, 0);
        address nt = makeAddr("nt");
        vm.prank(owner);
        lp.setTreasury(nt);
        lp.withdrawProtocolFees();
        assertEq(usdc.balanceOf(nt), CF);
        assertEq(usdc.balanceOf(treasury), 0);
    }

    function test_ClaimAndWithdraw_DoNotTouchReserves() public {
        uint256 id = _create(creator, 100, 0);
        skip(45);
        _buy(alice, id, 100e6);
        uint256 reserved = lp.totalReservedUsdc();
        vm.prank(creator);
        lp.claimCreatorFees();
        lp.withdrawProtocolFees();
        assertEq(lp.totalReservedUsdc(), reserved);
        assertEq(usdc.balanceOf(address(lp)), reserved);
        // alice can still exit fully
        _sell(alice, id, _tok(id).balanceOf(alice));
        _checkSystem();
    }
}
