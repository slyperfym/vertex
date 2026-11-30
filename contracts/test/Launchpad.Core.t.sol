// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {LaunchpadTestBase, MockUSDC} from "./Launchpad.Base.t.sol";
import {Launchpad} from "../Launchpad.sol";
import {LaunchToken} from "../LaunchToken.sol";

contract LaunchpadCoreTest is LaunchpadTestBase {
    function _expectTrade(uint256 id_, address who, bool isBuy, uint256 usdcAmt, uint256 tokAmt, uint256 fee,
        uint256 u, uint256 t) internal {
        vm.expectEmit(true, true, false, true, address(lp));
        emit Launchpad.Trade(id_, who, isBuy, usdcAmt, tokAmt, fee, u, t, false, block.timestamp);
    }

    // ---------- constructor ----------
    function test_Constructor_State() public view {
        assertEq(address(lp.usdc()), address(usdc));
        assertEq(lp.treasury(), treasury);
        assertEq(lp.owner(), owner);
        assertEq(lp.virtualUsdc(), VU);
        assertEq(lp.creationFee(), CF);
        assertEq(lp.tokenCount(), 0);
    }

    function test_Constructor_RevertsInvalid() public {
        vm.expectRevert(Launchpad.InvalidAddress.selector);
        new Launchpad(address(0), treasury, owner, VU, CF);
        vm.expectRevert(Launchpad.InvalidAddress.selector);
        new Launchpad(address(0xBEEF), treasury, owner, VU, CF); // no code
        vm.expectRevert(Launchpad.InvalidAddress.selector);
        new Launchpad(address(usdc), address(0), owner, VU, CF);
        vm.expectRevert(Launchpad.InvalidConfiguration.selector);
        new Launchpad(address(usdc), treasury, owner, 10e6 - 1, CF);
        vm.expectRevert(Launchpad.InvalidConfiguration.selector);
        new Launchpad(address(usdc), treasury, owner, 1_000_000e6 + 1, CF);
        vm.expectRevert(Launchpad.InvalidConfiguration.selector);
        new Launchpad(address(usdc), treasury, owner, VU, 100e6 + 1);
    }

    function test_Constructor_RevertsWrongDecimals() public {
        WrongDecimals bad = new WrongDecimals();
        vm.expectRevert(Launchpad.InvalidConfiguration.selector);
        new Launchpad(address(bad), treasury, owner, VU, CF);
    }

    // ---------- createToken ----------
    function test_CreateToken_NoInitialBuy() public {
        vm.expectEmit(true, false, true, true, address(lp));
        emit Launchpad.TokenCreated(1, address(0), creator, "Token", "TKN", "{}", 100, block.timestamp);
        uint256 before = usdc.balanceOf(creator);
        uint256 id = _create(creator, 100, 0);

        assertEq(id, 1);
        assertEq(lp.tokenCount(), 1);
        Launchpad.TokenInfo memory t = _info(1);
        assertEq(t.creator, creator);
        assertEq(t.creatorTaxBps, 100);
        assertEq(t.createdAt, block.timestamp);
        assertEq(t.uReserve, VU);
        assertEq(t.tReserve, VTOK);
        assertFalse(t.graduated);
        assertEq(lp.tokenIdByAddress(t.token), 1);
        assertEq(LaunchToken(t.token).totalSupply(), TOTAL);
        assertEq(LaunchToken(t.token).balanceOf(address(lp)), TOTAL);
        assertEq(before - usdc.balanceOf(creator), CF);
        assertEq(lp.protocolFees(), CF);
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
    }

    function test_CreateToken_WithInitialBuy_CreatorExemptFromSniper() public {
        uint256 amt = 10e6;
        uint256 before = usdc.balanceOf(creator);
        uint256 id = _create(creator, 200, amt);
        (uint256 expTokens, uint256 fee) = _expBuy(VU, VTOK, amt, 100 + 200);
        assertEq(fee, 300_000);
        assertEq(_tok(id).balanceOf(creator), expTokens);
        assertEq(before - usdc.balanceOf(creator), CF + amt);
        (uint256 p, uint256 c) = _split(amt, fee, 0);
        assertEq(lp.protocolFees(), CF + p);
        assertEq(lp.creatorFees(creator), c);
        assertEq(p, 30_000);
        assertEq(c, 270_000);
        assertEq(_info(id).uReserve, VU + amt - fee);
        assertEq(_info(id).raised, amt - fee);
        _checkSystem();
    }

    function test_CreateToken_ChargesZeroFeeWhenSetToZero() public {
        vm.prank(owner);
        lp.setCreationFee(0);
        uint256 before = usdc.balanceOf(creator);
        _create(creator, 0, 0);
        assertEq(usdc.balanceOf(creator), before);
        assertEq(lp.protocolFees(), 0);
    }

    function test_CreateToken_Reverts() public {
        vm.startPrank(creator);
        vm.expectRevert(Launchpad.InvalidLength.selector);
        lp.createToken("", "TKN", "", 0, 0, 0, 0, address(0));
        vm.expectRevert(Launchpad.InvalidLength.selector);
        lp.createToken("123456789012345678901234567890123", "TKN", "", 0, 0, 0, 0, address(0));
        vm.expectRevert(Launchpad.InvalidLength.selector);
        lp.createToken("N", "", "", 0, 0, 0, 0, address(0));
        vm.expectRevert(Launchpad.InvalidLength.selector);
        lp.createToken("N", "12345678901", "", 0, 0, 0, 0, address(0));
        vm.expectRevert(Launchpad.InvalidLength.selector);
        lp.createToken("N", "S", string(new bytes(32769)), 0, 0, 0, 0, address(0));
        vm.expectRevert(Launchpad.InvalidConfiguration.selector);
        lp.createToken("N", "S", "", 301, 0, 0, 0, address(0));
        vm.expectRevert(Launchpad.Slippage.selector);
        lp.createToken("N", "S", "", 0, 0, 1, 0, address(0));
        vm.expectRevert(Launchpad.Slippage.selector);
        lp.createToken("N", "S", "", 0, 10e6, type(uint256).max, 0, address(0));
        vm.stopPrank();
    }

    function test_CreateToken_BoundaryLengthsAccepted() public {
        vm.prank(creator);
        lp.createToken("12345678901234567890123456789012", "1234567890", string(new bytes(32768)), 300, 0, 0, 0, address(0));
        assertEq(lp.tokenCount(), 1);
    }

    // ---------- buy / sell ----------
    function test_Buy_HappyPath_FeeSplit() public {
        uint256 id = _create(creator, 0, 0);
        skip(45);
        uint256 amt = 10e6;
        (uint256 expT, uint256 fee) = _expBuy(VU, VTOK, amt, 100);
        {
            (uint256 q, uint256 qSpent, uint256 qFee, bool done) = lp.quoteBuy(id, amt, alice);
            assertEq(q, expT);
            assertEq(qSpent, amt);
            assertEq(qFee, fee);
            assertFalse(done);
        }

        uint256 pf = lp.protocolFees();
        uint256 uBal = usdc.balanceOf(alice);
        _expectTrade(id, alice, true, amt, expT, fee, VU + amt - fee, VTOK - expT);
        _buy(alice, id, amt);

        assertEq(_tok(id).balanceOf(alice), expT);
        assertEq(uBal - usdc.balanceOf(alice), amt);
        assertEq(fee, 100_000);
        assertEq(lp.protocolFees() - pf, 30_000);
        assertEq(lp.creatorFees(creator), 70_000);
        assertEq(lp.totalCreatorFees(), 70_000);
        assertEq(lp.totalReservedUsdc(), amt - fee);
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
        _checkSystem();
    }

    function test_Sell_HappyPath_FeeSplit() public {
        uint256 id = _create(creator, 100, 0);
        skip(45);
        _buy(alice, id, 50e6);
        uint256 bal = _tok(id).balanceOf(alice);
        uint256 sellAmt = bal / 2;
        Launchpad.TokenInfo memory t = _info(id);
        (uint256 expOut, uint256 expFee) = _expSell(t.uReserve, t.tReserve, sellAmt, 100 + 100);
        {
            (uint256 qOut, uint256 qFee) = lp.quoteSell(id, sellAmt);
            assertEq(qOut, expOut);
            assertEq(qFee, expFee);
        }
        uint256 uBal = usdc.balanceOf(alice);
        uint256 reserved = lp.totalReservedUsdc();
        uint256 feesBefore = lp.protocolFees() + lp.totalCreatorFees();
        vm.startPrank(alice);
        _tok(id).approve(address(lp), sellAmt);
        _expectTrade(id, alice, false, expOut, sellAmt, expFee, t.uReserve - expOut - expFee, t.tReserve + sellAmt);
        lp.sell(id, sellAmt, expOut, block.timestamp);
        vm.stopPrank();

        assertEq(usdc.balanceOf(alice) - uBal, expOut);
        assertEq(_tok(id).balanceOf(alice), bal - sellAmt);
        assertEq(lp.protocolFees() + lp.totalCreatorFees() - feesBefore, expFee);
        // conservation: gross left reserves == out + fee
        assertEq(reserved - lp.totalReservedUsdc(), expOut + expFee);
        assertEq(usdc.balanceOf(address(lp)), lp.accountedUsdc());
        _checkSystem();
    }

    function test_Sell_FeeSplitExact() public {
        uint256 id = _create(creator, 100, 0);
        skip(45);
        _buy(alice, id, 50e6);
        uint256 sellAmt = _tok(id).balanceOf(alice) / 2;
        (uint256 out, uint256 fee) = lp.quoteSell(id, sellAmt);
        uint256 pf = lp.protocolFees();
        uint256 cf = lp.creatorFees(creator);
        _sell(alice, id, sellAmt);
        (uint256 p, uint256 c) = _split(out + fee, fee, 0);
        assertEq(lp.protocolFees() - pf, p);
        assertEq(lp.creatorFees(creator) - cf, c);
    }

    function test_BuyThenSellAll_NeverProfits() public {
        uint256 id = _create(creator, 0, 0);
        skip(45);
        uint256 before = usdc.balanceOf(alice);
        _buy(alice, id, 100e6);
        _sell(alice, id, _tok(id).balanceOf(alice));
        assertLt(usdc.balanceOf(alice), before);
        assertEq(_tok(id).balanceOf(alice), 0);
        _checkSystem();
    }

    function test_Buy_Reverts() public {
        uint256 id = _create(creator, 0, 0);
        vm.startPrank(alice);
        vm.expectRevert(Launchpad.InvalidAmount.selector);
        lp.buy(id, 0, 0, block.timestamp, address(0));
        vm.expectRevert(abi.encodeWithSelector(Launchpad.InvalidToken.selector, 99));
        lp.buy(99, 1e6, 0, block.timestamp, address(0));
        vm.expectRevert(abi.encodeWithSelector(Launchpad.InvalidToken.selector, 0));
        lp.buy(0, 1e6, 0, block.timestamp, address(0));
        vm.stopPrank();
    }

    function test_Buy_SlippageReverts() public {
        uint256 id = _create(creator, 0, 0);
        skip(45);
        (uint256 q,,,) = lp.quoteBuy(id, 10e6, alice);
        vm.startPrank(alice);
        vm.expectRevert(Launchpad.Slippage.selector);
        lp.buy(id, 10e6, q + 1, block.timestamp, address(0));
        lp.buy(id, 10e6, q, block.timestamp, address(0)); // exact min passes
        vm.stopPrank();
    }

    function test_Sell_SlippageReverts() public {
        uint256 id = _create(creator, 0, 0);
        skip(45);
        _buy(alice, id, 10e6);
        uint256 bal = _tok(id).balanceOf(alice);
        (uint256 out,) = lp.quoteSell(id, bal);
        vm.startPrank(alice);
        _tok(id).approve(address(lp), bal);
        vm.expectRevert(Launchpad.Slippage.selector);
        lp.sell(id, bal, out + 1, block.timestamp);
        lp.sell(id, bal, out, block.timestamp);
        vm.stopPrank();
    }

    function test_DeadlineReverts() public {
        uint256 id = _create(creator, 0, 0);
        skip(45);
        _buy(alice, id, 10e6);
        uint256 bal = _tok(id).balanceOf(alice);
        uint256 dl = block.timestamp;
        skip(1);
        vm.startPrank(alice);
        vm.expectRevert(Launchpad.DeadlineExpired.selector);
        lp.buy(id, 1e6, 0, dl, address(0));
        _tok(id).approve(address(lp), bal);
        vm.expectRevert(Launchpad.DeadlineExpired.selector);
        lp.sell(id, bal, 0, dl);
        // deadline == now is accepted
        lp.buy(id, 1e6, 0, block.timestamp, address(0));
        vm.stopPrank();
    }

    function test_Sell_Reverts() public {
        uint256 id = _create(creator, 0, 0);
        skip(45);
        _buy(alice, id, 10e6);
        vm.startPrank(alice);
        vm.expectRevert(Launchpad.InvalidAmount.selector);
        lp.sell(id, 0, 0, block.timestamp);
        vm.expectRevert(abi.encodeWithSelector(Launchpad.InvalidToken.selector, 7));
        lp.sell(7, 1, 0, block.timestamp);
        // more than ever sold from the curve
        vm.expectRevert(Launchpad.InsufficientLiquidity.selector);
        lp.sell(id, TOTAL, 0, block.timestamp);
        // no approval -> ERC20 failure
        vm.expectRevert();
        lp.sell(id, 1e18, 0, block.timestamp);
        vm.stopPrank();
    }

    // ---------- sniper tax ----------
    function test_Sniper_DecaysLinearly() public {
        uint256 id = _create(creator, 0, 0);
        assertEq(lp.currentSniperBps(id), 4000);
        skip(9);
        assertEq(lp.currentSniperBps(id), 3200);
        skip(13); // t=22
        assertEq(lp.currentSniperBps(id), uint256(4000) * 23 / 45);
        skip(22); // t=44
        assertEq(lp.currentSniperBps(id), uint256(4000) / 45);
        skip(1); // t=45
        assertEq(lp.currentSniperBps(id), 0);
        skip(1000);
        assertEq(lp.currentSniperBps(id), 0);
    }

    function test_Sniper_TaxChargedToNonCreator_FeeSplit() public {
        uint256 id = _create(creator, 100, 0);
        skip(9); // 3200 bps
        uint256 amt = 10e6;
        uint256 feeBps = 100 + 100 + 3200;
        (uint256 expT, uint256 fee) = _expBuy(VU, VTOK, amt, feeBps);
        assertEq(fee, amt * 3400 / BPS);
        (uint256 q, uint256 spent, uint256 qFee,) = lp.quoteBuy(id, amt, alice);
        assertEq(q, expT);
        assertEq(spent, amt);
        assertEq(qFee, fee);

        uint256 pf = lp.protocolFees();
        _buy(alice, id, amt);
        (uint256 p, uint256 c) = _split(amt, fee, 3200);
        assertEq(lp.protocolFees() - pf, p);
        assertEq(lp.creatorFees(creator), c);
        // sniper part (3200 bps) + 30% of base all to protocol; tax + 70% base to creator
        assertEq(p, amt * 3200 / BPS + 30_000);
        assertEq(c, 100_000 + 70_000);
        assertEq(_tok(id).balanceOf(alice), expT);
        _checkSystem();
    }

    function test_Sniper_CreatorExemptAtT0() public {
        uint256 id = _create(creator, 0, 0);
        (,, uint256 fee,) = lp.quoteBuy(id, 10e6, creator);
        assertEq(fee, 100_000); // 1% only
        (,, uint256 feeAlice,) = lp.quoteBuy(id, 10e6, alice);
        assertEq(feeAlice, 10e6 * 4100 / BPS);
        _buy(creator, id, 10e6);
        (uint256 expT,) = _expBuy(VU, VTOK, 10e6, 100);
        assertEq(_tok(id).balanceOf(creator), expT);
    }

    function test_Sniper_ZeroAfter45s() public {
        uint256 id = _create(creator, 0, 0);
        skip(45);
        (,, uint256 fee,) = lp.quoteBuy(id, 10e6, alice);
        assertEq(fee, 100_000);
    }

    // ---------- creator tax ----------
    function test_CreatorTax_AppliedOnBuyAndSell() public {
        uint256 id = _create(creator, 300, 0);
        skip(45);
        (, uint256 fee) = _expBuy(VU, VTOK, 10e6, 400);
        assertEq(fee, 400_000);
        _buy(alice, id, 10e6);
        // creator: tax 3% + 70% of base 1% = 300_000 + 70_000
        assertEq(lp.creatorFees(creator), 370_000);
        uint256 bal = _tok(id).balanceOf(alice);
        Launchpad.TokenInfo memory t = _info(id);
        (uint256 out, uint256 sfee) = _expSell(t.uReserve, t.tReserve, bal, 400);
        (uint256 qOut, uint256 qFee) = lp.quoteSell(id, bal);
        assertEq(qOut, out);
        assertEq(qFee, sfee);
        assertEq(sfee, (out + sfee) * 400 / BPS);
    }

    // ---------- quotes match execution ----------
    function test_QuoteBuy_MatchesExecution() public {
        uint256 id = _create(creator, 150, 0);
        skip(10);
        uint256 amt = 37_123_456;
        (uint256 q, uint256 spent, uint256 fee, bool done) = lp.quoteBuy(id, amt, alice);
        uint256 tBefore = _tok(id).balanceOf(alice);
        uint256 uBefore = usdc.balanceOf(alice);
        uint256 feesBefore = lp.protocolFees() + lp.totalCreatorFees();
        _buy(alice, id, amt);
        assertEq(_tok(id).balanceOf(alice) - tBefore, q);
        assertEq(uBefore - usdc.balanceOf(alice), spent);
        assertEq(lp.protocolFees() + lp.totalCreatorFees() - feesBefore, fee);
        assertEq(done, _info(id).graduated);
    }

    function test_QuoteSell_MatchesExecution() public {
        uint256 id = _create(creator, 150, 0);
        skip(45);
        _buy(alice, id, 80e6);
        uint256 amt = _tok(id).balanceOf(alice) / 3;
        (uint256 out, uint256 fee) = lp.quoteSell(id, amt);
        uint256 uBefore = usdc.balanceOf(alice);
        uint256 feesBefore = lp.protocolFees() + lp.totalCreatorFees();
        _sell(alice, id, amt);
        assertEq(usdc.balanceOf(alice) - uBefore, out);
        assertEq(lp.protocolFees() + lp.totalCreatorFees() - feesBefore, fee);
    }

    function test_Quotes_RevertOnZeroOrBadId() public {
        uint256 id = _create(creator, 0, 0);
        vm.expectRevert(Launchpad.InvalidAmount.selector);
        lp.quoteBuy(id, 0, alice);
        vm.expectRevert(Launchpad.InvalidAmount.selector);
        lp.quoteSell(id, 0);
        vm.expectRevert(abi.encodeWithSelector(Launchpad.InvalidToken.selector, 5));
        lp.quoteBuy(5, 1, alice);
        vm.expectRevert(abi.encodeWithSelector(Launchpad.InvalidToken.selector, 5));
        lp.quoteSell(5, 1);
    }

    // ---------- views ----------
    function test_Views_PriceAndMarketCap() public {
        uint256 id = _create(creator, 0, 0);
        assertEq(lp.priceOf(id), VU * 1e18 / VTOK);
        assertEq(lp.priceX18Of(id), VU * 1e36 / VTOK);
        assertEq(lp.marketCapOf(id), VU * TOTAL / VTOK);
        vm.expectRevert(abi.encodeWithSelector(Launchpad.InvalidToken.selector, 2));
        lp.getToken(2);
    }

    function test_PostComment() public {
        uint256 id = _create(creator, 0, 0);
        vm.expectEmit(true, true, false, true, address(lp));
        emit Launchpad.CommentPosted(id, alice, "gm", block.timestamp);
        vm.prank(alice);
        lp.postComment(id, "gm");
        vm.startPrank(alice);
        vm.expectRevert(Launchpad.InvalidLength.selector);
        lp.postComment(id, "");
        vm.expectRevert(Launchpad.InvalidLength.selector);
        lp.postComment(id, string(new bytes(281)));
        lp.postComment(id, string(new bytes(280)));
        vm.expectRevert(abi.encodeWithSelector(Launchpad.InvalidToken.selector, 9));
        lp.postComment(9, "x");
        vm.stopPrank();
    }

    // ---------- pagination ----------
    function test_GetTokens_Pagination() public {
        for (uint256 i; i < 5; ++i) _create(creator, 0, 0);
        Launchpad.TokenInfo[] memory a = lp.getTokens(0, 2);
        assertEq(a.length, 2);
        assertEq(a[0].id, 1);
        assertEq(a[1].id, 2);
        Launchpad.TokenInfo[] memory b = lp.getTokens(3, 10);
        assertEq(b.length, 2);
        assertEq(b[0].id, 4);
        assertEq(b[1].id, 5);
        assertEq(lp.getTokens(5, 1).length, 0);
        assertEq(lp.getTokens(100, 1).length, 0);
        assertEq(lp.getTokens(0, 0).length, 0);
        assertEq(lp.getTokens(0, 1000).length, 5);
        assertEq(lp.getTokens(4, 1)[0].id, 5);
    }

    function test_GetTokens_CapsAt100() public {
        for (uint256 i; i < 101; ++i) _create(creator, 0, 0);
        assertEq(lp.getTokens(0, 1000).length, 100);
        assertEq(lp.getTokens(100, 1000).length, 1);
        assertEq(lp.getTokens(100, 1000)[0].id, 101);
    }
}

contract WrongDecimals is MockUSDC {
    function decimals() public view override returns (uint8) {
        return 18;
    }
}
