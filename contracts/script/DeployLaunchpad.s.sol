// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script, console2} from "forge-std/Script.sol";
import {Launchpad} from "../Launchpad.sol";

/// @notice Deploys the Launchpad. Run it yourself from a wallet you control; nothing here holds keys.
///
/// Env vars (all required):
///   EXPECTED_CHAIN_ID  chain the script must run on (Arc mainnet 5042, Arc Testnet 5042002)
///   USDC               USDC token on that chain (6 decimals; the constructor reverts otherwise)
///   OWNER              admin of the Launchpad. Use a multisig on mainnet.
///   TREASURY           receives withdrawn protocol fees. Use a multisig on mainnet.
///   VIRTUAL_USDC       curve virtual reserve in USDC base units (6 decimals), 10e6 to 1,000,000e6
///   CREATION_FEE       launch fee in USDC base units, at most 100e6
contract DeployLaunchpad is Script {
    function run() external returns (Launchpad launchpad) {
        require(block.chainid == vm.envUint("EXPECTED_CHAIN_ID"), "wrong chain");

        address usdc = vm.envAddress("USDC");
        address owner = vm.envAddress("OWNER");
        address treasury = vm.envAddress("TREASURY");
        uint256 virtualUsdc = vm.envUint("VIRTUAL_USDC");
        uint256 creationFee = vm.envUint("CREATION_FEE");

        require(usdc.code.length > 0, "USDC has no code on this chain");
        require(owner != address(0) && treasury != address(0), "owner/treasury unset");

        console2.log("chain id        ", block.chainid);
        console2.log("USDC            ", usdc);
        console2.log("owner           ", owner);
        console2.log("treasury        ", treasury);
        console2.log("virtualUsdc     ", virtualUsdc);
        console2.log("creationFee     ", creationFee);

        vm.startBroadcast();
        launchpad = new Launchpad(usdc, treasury, owner, virtualUsdc, creationFee);
        vm.stopBroadcast();

        console2.log("Launchpad       ", address(launchpad));
        console2.log("deployed at block", block.number);
    }
}
