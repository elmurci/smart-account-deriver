# Smart Account Deriver

A React application to compute deterministic ERC-4337 Smart Account addresses from EOA (Externally Owned Account) addresses.

## Features

- **Wallet Connection**: Connect via MetaMask or any injected wallet provider
- **Manual Input**: Enter any EOA address manually
- **Multiple Factory Support**: Pre-configured for popular account factories:
  - SimpleAccount (eth-infinitism)
  - Safe (1.4.1)
  - Kernel (ZeroDev)
  - Biconomy
  - Custom (bring your own factory address and init code hash)
- **Configurable Salt**: Change the salt value to derive different smart account addresses
- **Real-time Updates**: Automatically updates when switching accounts in MetaMask

## Getting Started

### Prerequisites

- Node.js 18+ 
- npm or yarn

### Installation

```bash
# Install dependencies
npm install

# Start development server
npm run dev

# Build for production
npm run build
```

### Usage

1. **Connect Wallet**: Click "Connect Wallet" to use your MetaMask or injected wallet address
2. **Or Manual Input**: Enter any EOA address in the input field
3. **Select Factory**: Choose an account factory from the dropdown
4. **Adjust Salt**: Change the salt value (default: 0) to get different derived addresses
5. **Copy Result**: Click the copy button to copy the derived smart account address

## How It Works

Smart Account addresses are deterministically computed using CREATE2:

```
address = keccak256(0xff ++ factory ++ salt ++ initCodeHash)[12:]
```

This allows you to know your smart account address before deployment.

## Tech Stack

- React 18
- Vite
- Tailwind CSS
- Pure JavaScript keccak256 implementation (no external crypto dependencies)

## License

MIT
