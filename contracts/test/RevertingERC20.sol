// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @dev Test-only token whose transfers always revert, to prove SafeERC20
///      failure paths propagate and state is not corrupted.
contract RevertingERC20 is IERC20 {
    function totalSupply() external pure returns (uint256) { return 0; }
    function balanceOf(address) external pure returns (uint256) { return 0; }
    function allowance(address, address) external pure returns (uint256) { return 0; }
    function approve(address, uint256) external pure returns (bool) { return true; }
    function transfer(address, uint256) external pure returns (bool) { revert("transfer failed"); }
    function transferFrom(address, address, uint256) external pure returns (bool) { revert("transferFrom failed"); }
}
