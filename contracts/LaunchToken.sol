// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";

/// @title LaunchToken
/// @notice Fixed-supply, 18-decimal launch token. No owner, fees, hooks, or further minting.
contract LaunchToken is ERC20, ERC20Burnable {
    /// @notice Mint the entire supply to mintTo, normally the deploying Launchpad.
    constructor(string memory name_, string memory symbol_, uint256 totalSupply_, address mintTo)
        ERC20(name_, symbol_)
    {
        _mint(mintTo, totalSupply_);
    }
}
