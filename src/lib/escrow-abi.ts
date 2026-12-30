import { keccak256, toBytes } from "viem";

// JamEscrow contract surface used by checkout and settlement.
export const JAM_ESCROW_ABI = [
  {
    type: "function",
    name: "deposit",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "auth",
        type: "tuple",
        components: [
          { name: "orderId", type: "bytes32" },
          { name: "buyer", type: "address" },
          { name: "seller", type: "address" },
          { name: "amount", type: "uint256" },
          { name: "sellerPayout", type: "uint256" },
          { name: "deadline", type: "uint256" },
          { name: "recoveryTimestamp", type: "uint256" },
        ],
      },
      { name: "signature", type: "bytes" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "recover",
    stateMutability: "nonpayable",
    inputs: [{ name: "orderId", type: "bytes32" }],
    outputs: [],
  },
  {
    type: "function",
    name: "orders",
    stateMutability: "view",
    inputs: [{ name: "orderId", type: "bytes32" }],
    outputs: [
      { name: "buyer", type: "address" },
      { name: "seller", type: "address" },
      { name: "amount", type: "uint256" },
      { name: "sellerPayout", type: "uint256" },
      // Order matches the Solidity struct (public getter returns fields in declaration order).
      { name: "recoveryTimestamp", type: "uint40" },
      { name: "state", type: "uint8" },
    ],
  },
  {
    type: "event",
    name: "Deposited",
    inputs: [
      { name: "orderId", type: "bytes32", indexed: true },
      { name: "buyer", type: "address", indexed: true },
      { name: "seller", type: "address", indexed: true },
      { name: "amount", type: "uint256", indexed: false },
      { name: "sellerPayout", type: "uint256", indexed: false },
      { name: "recoveryTimestamp", type: "uint256", indexed: false },
    ],
  },
  {
    type: "function",
    name: "release",
    stateMutability: "nonpayable",
    inputs: [{ name: "orderId", type: "bytes32" }],
    outputs: [],
  },
  {
    type: "function",
    name: "refund",
    stateMutability: "nonpayable",
    inputs: [
      { name: "orderId", type: "bytes32" },
      { name: "buyerRefund", type: "uint256" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "arbiter",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "address" }],
  },
  {
    type: "event",
    name: "Released",
    inputs: [
      { name: "orderId", type: "bytes32", indexed: true },
      { name: "sellerPayout", type: "uint256", indexed: false },
      { name: "fee", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "Refunded",
    inputs: [
      { name: "orderId", type: "bytes32", indexed: true },
      { name: "buyerRefund", type: "uint256", indexed: false },
      { name: "sellerPayout", type: "uint256", indexed: false },
      { name: "fee", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "Recovered",
    inputs: [
      { name: "orderId", type: "bytes32", indexed: true },
      { name: "amount", type: "uint256", indexed: false },
    ],
  },
] as const;

export const ERC20_ABI = [
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

export const DEPOSIT_AUTH_TYPES = {
  DepositAuth: [
    { name: "orderId", type: "bytes32" },
    { name: "buyer", type: "address" },
    { name: "seller", type: "address" },
    { name: "amount", type: "uint256" },
    { name: "sellerPayout", type: "uint256" },
    { name: "deadline", type: "uint256" },
    { name: "recoveryTimestamp", type: "uint256" },
  ],
} as const;

export type DepositAuth = {
  orderId: `0x${string}`;
  buyer: `0x${string}`;
  seller: `0x${string}`;
  amount: bigint;
  sellerPayout: bigint;
  deadline: bigint;
  recoveryTimestamp: bigint;
};

// Must match the contract: orderId = keccak256 of the off-chain transaction uuid string.
export function orderIdForTransaction(transactionId: string): `0x${string}` {
  return keccak256(toBytes(transactionId));
}

// USDC has 6 decimals on Base.
export function usdToUsdcUnits(usd: number): bigint {
  return BigInt(Math.round(usd * 1_000_000));
}

// On-chain Order.state enum: None, Funded, Released, Refunded, Recovered.
export const ORDER_STATE = { None: 0, Funded: 1, Released: 2, Refunded: 3, Recovered: 4 } as const;
