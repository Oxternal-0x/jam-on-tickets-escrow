// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @title Jam On Tickets escrow (USDC on Base)
/// @notice Buyer deposits the order total under a platform-signed authorization.
///         The arbiter (platform server) releases to the seller minus fees, or
///         refunds the buyer. One deposit per orderId.
///
/// TRUST MODEL (read before funding): the arbiter is a single centralized key
/// controlled by the platform. It can release or refund ANY funded order at any
/// split between buyer, seller and fee recipient. Buyers and sellers trust the
/// platform operator completely while funds are escrowed. The owner can rotate
/// the arbiter and the authorization signer. If the arbiter key is lost, funds
/// are recoverable only through the buyer recovery path after recoveryTimestamp.
contract JamEscrow is ReentrancyGuard, Pausable, EIP712 {
    using SafeERC20 for IERC20;

    enum State { None, Funded, Released, Refunded, Recovered }

    struct Order {
        address buyer;
        address seller;
        uint256 amount;          // total paid by buyer (price + buyer fee)
        uint256 sellerPayout;    // price - seller fee - network fee
        uint40 recoveryTimestamp; // buyer may self-recover after this time
        State state;
    }

    /// @notice Platform-signed deposit authorization. The signer commits to every
    ///         term, so the buyer cannot alter seller/amounts and nobody else can
    ///         use the authorization (buyer is bound to msg.sender).
    struct DepositAuth {
        bytes32 orderId;        // keccak256 of the off-chain transaction uuid
        address buyer;          // must equal msg.sender
        address seller;
        uint256 amount;
        uint256 sellerPayout;
        uint256 deadline;       // signature expiry
        uint256 recoveryTimestamp; // per-order buyer recovery time, platform-set
    }

    bytes32 public constant DEPOSIT_AUTH_TYPEHASH = keccak256(
        "DepositAuth(bytes32 orderId,address buyer,address seller,uint256 amount,uint256 sellerPayout,uint256 deadline,uint256 recoveryTimestamp)"
    );

    IERC20 public immutable usdc;
    address public immutable feeRecipient;

    address public arbiter;           // settles orders (release / refund)
    address public authorizationSigner; // signs deposit authorizations

    address public owner;
    address public pendingOwner;

    mapping(bytes32 => Order) public orders;

    event Deposited(bytes32 indexed orderId, address indexed buyer, address indexed seller, uint256 amount, uint256 sellerPayout, uint256 recoveryTimestamp);
    event Released(bytes32 indexed orderId, uint256 sellerPayout, uint256 fee);
    event Refunded(bytes32 indexed orderId, uint256 buyerRefund, uint256 sellerPayout, uint256 fee);
    event Recovered(bytes32 indexed orderId, uint256 amount);
    event ArbiterChanged(address arbiter);
    event AuthorizationSignerChanged(address signer);
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    modifier onlyArbiter() { require(msg.sender == arbiter, "not arbiter"); _; }
    modifier onlyOwner() { require(msg.sender == owner, "not owner"); _; }

    constructor(address _usdc, address _feeRecipient, address _arbiter, address _authorizationSigner)
        EIP712("JamEscrow", "1")
    {
        require(
            _usdc != address(0) && _feeRecipient != address(0)
                && _arbiter != address(0) && _authorizationSigner != address(0),
            "zero addr"
        );
        usdc = IERC20(_usdc);
        feeRecipient = _feeRecipient;
        arbiter = _arbiter;
        authorizationSigner = _authorizationSigner;
        owner = msg.sender;
    }

    // ---- ownership (two-step) ----

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "zero addr");
        emit OwnershipTransferStarted(owner, newOwner);
        pendingOwner = newOwner;
    }

    function acceptOwnership() external {
        require(msg.sender == pendingOwner, "not pending owner");
        emit OwnershipTransferred(owner, msg.sender);
        owner = msg.sender;
        pendingOwner = address(0);
    }

    // ---- admin rotation / pause ----

    function setArbiter(address _arbiter) external onlyOwner {
        require(_arbiter != address(0), "zero addr");
        arbiter = _arbiter;
        emit ArbiterChanged(_arbiter);
    }

    function setAuthorizationSigner(address _signer) external onlyOwner {
        require(_signer != address(0), "zero addr");
        authorizationSigner = _signer;
        emit AuthorizationSignerChanged(_signer);
    }

    /// @notice Pause ONLY new deposits. Release, refund and buyer recovery stay
    ///         available so funds are never trapped by a pause.
    function pause() external onlyOwner { _pause(); }
    function unpause() external onlyOwner { _unpause(); }

    // ---- deposits ----

    /// @param auth Platform-signed authorization binding every deposit term.
    /// @param signature EIP-712 signature by authorizationSigner over `auth`.
    function deposit(DepositAuth calldata auth, bytes calldata signature)
        external
        nonReentrant
        whenNotPaused
    {
        require(auth.orderId != bytes32(0), "zero orderId");
        require(auth.buyer == msg.sender, "buyer mismatch");
        require(auth.seller != address(0) && auth.seller != msg.sender, "bad seller");
        require(auth.amount > 0, "zero amount");
        require(auth.sellerPayout > 0 && auth.sellerPayout <= auth.amount, "bad payout");
        require(auth.deadline > block.timestamp, "auth expired");
        require(auth.recoveryTimestamp > block.timestamp, "recovery in past");
        require(orders[auth.orderId].state == State.None, "exists");

        bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(
            DEPOSIT_AUTH_TYPEHASH,
            auth.orderId,
            auth.buyer,
            auth.seller,
            auth.amount,
            auth.sellerPayout,
            auth.deadline,
            auth.recoveryTimestamp
        )));
        require(ECDSA.recover(digest, signature) == authorizationSigner, "bad signature");

        orders[auth.orderId] = Order(
            msg.sender,
            auth.seller,
            auth.amount,
            auth.sellerPayout,
            uint40(auth.recoveryTimestamp),
            State.Funded
        );
        usdc.safeTransferFrom(msg.sender, address(this), auth.amount);
        emit Deposited(auth.orderId, msg.sender, auth.seller, auth.amount, auth.sellerPayout, auth.recoveryTimestamp);
    }

    // ---- settlement (arbiter) ----

    function release(bytes32 orderId) external onlyArbiter nonReentrant {
        Order storage o = orders[orderId];
        require(o.state == State.Funded, "not funded");
        o.state = State.Released;
        uint256 fee = o.amount - o.sellerPayout;
        usdc.safeTransfer(o.seller, o.sellerPayout);
        if (fee > 0) usdc.safeTransfer(feeRecipient, fee);
        emit Released(orderId, o.sellerPayout, fee);
    }

    /// @notice Full or partial refund. Remainder (if any) goes to the seller up
    ///         to sellerPayout, the rest to fees.
    function refund(bytes32 orderId, uint256 buyerRefund) external onlyArbiter nonReentrant {
        Order storage o = orders[orderId];
        require(o.state == State.Funded, "not funded");
        require(buyerRefund <= o.amount, "too much");
        o.state = State.Refunded;
        uint256 rest = o.amount - buyerRefund;
        uint256 toSeller = rest > o.sellerPayout ? o.sellerPayout : rest;
        uint256 fee = rest - toSeller;
        if (buyerRefund > 0) usdc.safeTransfer(o.buyer, buyerRefund);
        if (toSeller > 0) usdc.safeTransfer(o.seller, toSeller);
        if (fee > 0) usdc.safeTransfer(feeRecipient, fee);
        emit Refunded(orderId, buyerRefund, toSeller, fee);
    }

    // ---- buyer recovery (arbiter-unavailable fallback) ----

    /// @notice After the platform-signed recoveryTimestamp, the buyer can reclaim
    ///         the full deposit if the arbiter never settled. The timestamp is
    ///         fixed per order by the platform signature; the buyer cannot adjust
    ///         it. Available while paused so recovery can never be blocked.
    function recover(bytes32 orderId) external nonReentrant {
        Order storage o = orders[orderId];
        require(o.state == State.Funded, "not funded");
        require(msg.sender == o.buyer, "not buyer");
        require(block.timestamp >= o.recoveryTimestamp, "too early");
        o.state = State.Recovered;
        usdc.safeTransfer(o.buyer, o.amount);
        emit Recovered(orderId, o.amount);
    }
}
