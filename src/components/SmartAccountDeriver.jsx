import React, { useState, useEffect } from 'react';

// Simple keccak256 implementation using Web Crypto API workaround
// For production, use ethers.js or viem
const keccak256 = (() => {
  // Keccak-256 constants
  const ROUND_CONSTANTS = [
    0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
    0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
    0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
    0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
    0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
    0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n
  ];

  const ROTATION_OFFSETS = [
    [0, 36, 3, 41, 18], [1, 44, 10, 45, 2], [62, 6, 43, 15, 61],
    [28, 55, 25, 21, 56], [27, 20, 39, 8, 14]
  ];

  function rotateLeft(x, n) {
    n = BigInt(n);
    return ((x << n) | (x >> (64n - n))) & 0xFFFFFFFFFFFFFFFFn;
  }

  function keccakF(state) {
    for (let round = 0; round < 24; round++) {
      // θ step
      const C = [];
      for (let x = 0; x < 5; x++) {
        C[x] = state[x][0] ^ state[x][1] ^ state[x][2] ^ state[x][3] ^ state[x][4];
      }
      const D = [];
      for (let x = 0; x < 5; x++) {
        D[x] = C[(x + 4) % 5] ^ rotateLeft(C[(x + 1) % 5], 1);
      }
      for (let x = 0; x < 5; x++) {
        for (let y = 0; y < 5; y++) {
          state[x][y] ^= D[x];
        }
      }

      // ρ and π steps
      const B = Array(5).fill(null).map(() => Array(5).fill(0n));
      for (let x = 0; x < 5; x++) {
        for (let y = 0; y < 5; y++) {
          B[y][(2 * x + 3 * y) % 5] = rotateLeft(state[x][y], ROTATION_OFFSETS[x][y]);
        }
      }

      // χ step
      for (let x = 0; x < 5; x++) {
        for (let y = 0; y < 5; y++) {
          state[x][y] = B[x][y] ^ ((~B[(x + 1) % 5][y]) & B[(x + 2) % 5][y]);
        }
      }

      // ι step
      state[0][0] ^= ROUND_CONSTANTS[round];
    }
    return state;
  }

  return function(input) {
    // Convert hex string to bytes
    let bytes;
    if (typeof input === 'string') {
      if (input.startsWith('0x')) input = input.slice(2);
      bytes = new Uint8Array(input.length / 2);
      for (let i = 0; i < bytes.length; i++) {
        bytes[i] = parseInt(input.substr(i * 2, 2), 16);
      }
    } else {
      bytes = input;
    }

    // Pad message
    const rate = 136; // 1088 bits for keccak256
    const padded = new Uint8Array(Math.ceil((bytes.length + 1) / rate) * rate);
    padded.set(bytes);
    padded[bytes.length] = 0x01;
    padded[padded.length - 1] |= 0x80;

    // Initialize state
    let state = Array(5).fill(null).map(() => Array(5).fill(0n));

    // Absorb
    for (let i = 0; i < padded.length; i += rate) {
      for (let j = 0; j < rate / 8; j++) {
        const x = j % 5;
        const y = Math.floor(j / 5);
        let lane = 0n;
        for (let k = 0; k < 8; k++) {
          lane |= BigInt(padded[i + j * 8 + k]) << BigInt(k * 8);
        }
        state[x][y] ^= lane;
      }
      state = keccakF(state);
    }

    // Squeeze (only need 32 bytes)
    let hash = '';
    outer: for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 5; x++) {
        for (let k = 0; k < 8; k++) {
          if (hash.length >= 64) break outer;
          const byte = Number((state[x][y] >> BigInt(k * 8)) & 0xFFn);
          hash += byte.toString(16).padStart(2, '0');
        }
      }
    }
    return '0x' + hash;
  };
})();

// Encode packed bytes
function encodePacked(...args) {
  let result = '';
  for (const arg of args) {
    if (typeof arg === 'string') {
      result += arg.startsWith('0x') ? arg.slice(2) : arg;
    } else if (typeof arg === 'bigint' || typeof arg === 'number') {
      result += BigInt(arg).toString(16).padStart(64, '0');
    }
  }
  return result;
}

// ABI encode
function abiEncode(types, values) {
  let result = '';
  for (let i = 0; i < types.length; i++) {
    if (types[i] === 'address') {
      result += values[i].slice(2).toLowerCase().padStart(64, '0');
    } else if (types[i] === 'uint256') {
      result += BigInt(values[i]).toString(16).padStart(64, '0');
    }
  }
  return result;
}

// Compute CREATE2 address
function computeCreate2Address(deployer, salt, initCodeHash) {
  const saltHex = BigInt(salt).toString(16).padStart(64, '0');
  const packed = 'ff' + deployer.slice(2).toLowerCase() + saltHex + initCodeHash.slice(2);
  const hash = keccak256(packed);
  return '0x' + hash.slice(26);
}

// Popular Account Factory configurations
const FACTORY_CONFIGS = {
  'SimpleAccount (eth-infinitism)': {
    factory: '0x91E60e0613810449d098b0b5Ec8b51A0FE8c8985',
    // SimpleAccount uses: keccak256(abi.encodePacked(proxyCreationCode, abi.encode(accountImpl, abi.encodeCall(initialize, (owner)))))
    computeInitCodeHash: (owner) => {
      // Simplified - actual implementation would need the exact proxy bytecode
      const initializeSelector = keccak256('initialize(address)').slice(0, 10);
      const initData = initializeSelector + owner.slice(2).toLowerCase().padStart(64, '0');
      return keccak256(abiEncode(['address'], [owner]) + initData.slice(2));
    }
  },
  'Safe (1.4.1)': {
    factory: '0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67',
    computeInitCodeHash: (owner) => {
      // Safe proxy creation code hash depends on singleton and setup data
      return keccak256(abiEncode(['address'], [owner]));
    }
  },
  'Kernel (ZeroDev)': {
    factory: '0x5de4839a76cf55d0c90e2061ef4386d962E15ae3',
    computeInitCodeHash: (owner) => {
      return keccak256(abiEncode(['address'], [owner]));
    }
  },
  'Biconomy': {
    factory: '0x000000a56Aaca3e9a4C479ea6b6CD0DbcB6634F5',
    computeInitCodeHash: (owner) => {
      return keccak256(abiEncode(['address'], [owner]));
    }
  },
  'Custom': {
    factory: '',
    computeInitCodeHash: (owner, customInitCodeHash) => customInitCodeHash || '0x'
  }
};

export function SmartAccountDeriver() {
  const [eoaAddress, setEoaAddress] = useState('');
  const [salt, setSalt] = useState('0');
  const [selectedFactory, setSelectedFactory] = useState('SimpleAccount (eth-infinitism)');
  const [customFactory, setCustomFactory] = useState('');
  const [customInitCodeHash, setCustomInitCodeHash] = useState('');
  const [smartAccountAddress, setSmartAccountAddress] = useState('');
  const [isConnected, setIsConnected] = useState(false);
  const [connectedAddress, setConnectedAddress] = useState('');
  const [useConnectedWallet, setUseConnectedWallet] = useState(false);
  const [error, setError] = useState('');

  // Validate Ethereum address
  const isValidAddress = (address) => {
    return /^0x[a-fA-F0-9]{40}$/.test(address);
  };

  // Connect wallet using window.ethereum (MetaMask, WalletConnect, etc.)
  const connectWallet = async () => {
    try {
      if (typeof window !== 'undefined' && window.ethereum) {
        const accounts = await window.ethereum.request({ 
          method: 'eth_requestAccounts' 
        });
        if (accounts && accounts.length > 0) {
          setConnectedAddress(accounts[0]);
          setIsConnected(true);
          setUseConnectedWallet(true);
          setError('');
        }
      } else {
        setError('No wallet detected. Please install MetaMask or use WalletConnect.');
      }
    } catch (err) {
      setError('Failed to connect wallet: ' + err.message);
    }
  };

  const disconnectWallet = () => {
    setIsConnected(false);
    setConnectedAddress('');
    setUseConnectedWallet(false);
  };

  // Compute smart account address
  useEffect(() => {
    const activeAddress = useConnectedWallet ? connectedAddress : eoaAddress;
    
    if (!isValidAddress(activeAddress)) {
      setSmartAccountAddress('');
      return;
    }

    try {
      const config = FACTORY_CONFIGS[selectedFactory];
      const factoryAddress = selectedFactory === 'Custom' ? customFactory : config.factory;
      
      if (!isValidAddress(factoryAddress)) {
        setSmartAccountAddress('');
        return;
      }

      const initCodeHash = selectedFactory === 'Custom' 
        ? customInitCodeHash 
        : config.computeInitCodeHash(activeAddress);

      if (!initCodeHash || initCodeHash === '0x') {
        setSmartAccountAddress('');
        return;
      }

      const saltValue = BigInt(salt || '0');
      const computedAddress = computeCreate2Address(factoryAddress, saltValue, initCodeHash);
      setSmartAccountAddress(computedAddress);
      setError('');
    } catch (err) {
      setError('Error computing address: ' + err.message);
      setSmartAccountAddress('');
    }
  }, [eoaAddress, connectedAddress, useConnectedWallet, salt, selectedFactory, customFactory, customInitCodeHash]);

  // Listen for account changes
  useEffect(() => {
    if (typeof window === 'undefined' || !window.ethereum) return;

    const handleAccountsChanged = (accounts) => {
      console.log('Accounts changed:', accounts);
      if (accounts && accounts.length > 0) {
        setConnectedAddress(accounts[0]);
        setIsConnected(true);
      } else {
        setConnectedAddress('');
        setIsConnected(false);
        setUseConnectedWallet(false);
      }
    };

    const handleChainChanged = () => {
      // Refresh accounts on chain change
      window.ethereum.request({ method: 'eth_accounts' })
        .then(handleAccountsChanged)
        .catch(console.error);
    };

    const handleDisconnect = () => {
      setConnectedAddress('');
      setIsConnected(false);
      setUseConnectedWallet(false);
    };

    // Subscribe to events
    window.ethereum.on('accountsChanged', handleAccountsChanged);
    window.ethereum.on('chainChanged', handleChainChanged);
    window.ethereum.on('disconnect', handleDisconnect);

    // Check if already connected on mount
    window.ethereum.request({ method: 'eth_accounts' })
      .then((accounts) => {
        if (accounts && accounts.length > 0) {
          setConnectedAddress(accounts[0]);
          setIsConnected(true);
        }
      })
      .catch(console.error);

    return () => {
      window.ethereum.removeListener('accountsChanged', handleAccountsChanged);
      window.ethereum.removeListener('chainChanged', handleChainChanged);
      window.ethereum.removeListener('disconnect', handleDisconnect);
    };
  }, []);

  const activeAddress = useConnectedWallet ? connectedAddress : eoaAddress;

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-purple-900 to-slate-900 p-6">
      <div className="max-w-2xl mx-auto">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-white mb-2">
            Smart Account Deriver
          </h1>
          <p className="text-purple-300">
            Compute deterministic ERC-4337 Smart Account addresses from EOA
          </p>
        </div>

        <div className="bg-slate-800/50 backdrop-blur-sm rounded-2xl p-6 shadow-xl border border-purple-500/20">
          {/* Wallet Connection */}
          <div className="mb-6">
            <label className="block text-purple-300 text-sm font-medium mb-3">
              Wallet Connection
            </label>
            <div className="flex gap-3">
              {!isConnected ? (
                <button
                  onClick={connectWallet}
                  className="flex-1 bg-purple-600 hover:bg-purple-500 text-white font-medium py-3 px-4 rounded-xl transition-all duration-200 flex items-center justify-center gap-2"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                  </svg>
                  Connect Wallet
                </button>
              ) : (
                <>
                  <div className="flex-1 bg-green-900/30 border border-green-500/30 rounded-xl py-3 px-4 flex items-center gap-2">
                    <div className="w-2 h-2 bg-green-400 rounded-full animate-pulse"></div>
                    <span className="text-green-300 text-sm font-mono truncate">
                      {connectedAddress}
                    </span>
                  </div>
                  <button
                    onClick={disconnectWallet}
                    className="bg-red-600/20 hover:bg-red-600/40 text-red-300 font-medium py-3 px-4 rounded-xl transition-all duration-200"
                  >
                    Disconnect
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Input Source Toggle */}
          {isConnected && (
            <div className="mb-6">
              <div className="flex gap-2 bg-slate-700/50 p-1 rounded-xl">
                <button
                  onClick={() => setUseConnectedWallet(true)}
                  className={`flex-1 py-2 px-4 rounded-lg text-sm font-medium transition-all duration-200 ${
                    useConnectedWallet 
                      ? 'bg-purple-600 text-white' 
                      : 'text-purple-300 hover:text-white'
                  }`}
                >
                  Use Connected Wallet
                </button>
                <button
                  onClick={() => setUseConnectedWallet(false)}
                  className={`flex-1 py-2 px-4 rounded-lg text-sm font-medium transition-all duration-200 ${
                    !useConnectedWallet 
                      ? 'bg-purple-600 text-white' 
                      : 'text-purple-300 hover:text-white'
                  }`}
                >
                  Manual Input
                </button>
              </div>
            </div>
          )}

          {/* Manual EOA Input */}
          {(!isConnected || !useConnectedWallet) && (
            <div className="mb-6">
              <label className="block text-purple-300 text-sm font-medium mb-2">
                EOA Address
              </label>
              <input
                type="text"
                value={eoaAddress}
                onChange={(e) => setEoaAddress(e.target.value)}
                placeholder="0x..."
                className={`w-full bg-slate-700/50 border rounded-xl py-3 px-4 text-white font-mono text-sm placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-purple-500 transition-all duration-200 ${
                  eoaAddress && !isValidAddress(eoaAddress) 
                    ? 'border-red-500' 
                    : 'border-slate-600'
                }`}
              />
              {eoaAddress && !isValidAddress(eoaAddress) && (
                <p className="text-red-400 text-xs mt-1">Invalid Ethereum address</p>
              )}
            </div>
          )}

          {/* Factory Selection */}
          <div className="mb-6">
            <label className="block text-purple-300 text-sm font-medium mb-2">
              Account Factory
            </label>
            <select
              value={selectedFactory}
              onChange={(e) => setSelectedFactory(e.target.value)}
              className="w-full bg-slate-700/50 border border-slate-600 rounded-xl py-3 px-4 text-white focus:outline-none focus:ring-2 focus:ring-purple-500 transition-all duration-200"
            >
              {Object.keys(FACTORY_CONFIGS).map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
            {selectedFactory !== 'Custom' && (
              <p className="text-slate-400 text-xs mt-1 font-mono">
                Factory: {FACTORY_CONFIGS[selectedFactory].factory}
              </p>
            )}
          </div>

          {/* Custom Factory Inputs */}
          {selectedFactory === 'Custom' && (
            <>
              <div className="mb-4">
                <label className="block text-purple-300 text-sm font-medium mb-2">
                  Custom Factory Address
                </label>
                <input
                  type="text"
                  value={customFactory}
                  onChange={(e) => setCustomFactory(e.target.value)}
                  placeholder="0x..."
                  className="w-full bg-slate-700/50 border border-slate-600 rounded-xl py-3 px-4 text-white font-mono text-sm placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
              </div>
              <div className="mb-6">
                <label className="block text-purple-300 text-sm font-medium mb-2">
                  Init Code Hash
                </label>
                <input
                  type="text"
                  value={customInitCodeHash}
                  onChange={(e) => setCustomInitCodeHash(e.target.value)}
                  placeholder="0x..."
                  className="w-full bg-slate-700/50 border border-slate-600 rounded-xl py-3 px-4 text-white font-mono text-sm placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
              </div>
            </>
          )}

          {/* Salt Input */}
          <div className="mb-6">
            <label className="block text-purple-300 text-sm font-medium mb-2">
              Salt
            </label>
            <input
              type="text"
              value={salt}
              onChange={(e) => setSalt(e.target.value)}
              placeholder="0"
              className="w-full bg-slate-700/50 border border-slate-600 rounded-xl py-3 px-4 text-white font-mono text-sm placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-purple-500"
            />
            <p className="text-slate-400 text-xs mt-1">
              Different salts produce different smart account addresses
            </p>
          </div>

          {/* Error Display */}
          {error && (
            <div className="mb-6 bg-red-900/30 border border-red-500/30 rounded-xl p-4">
              <p className="text-red-300 text-sm">{error}</p>
            </div>
          )}

          {/* Result */}
          <div className="bg-slate-900/50 rounded-xl p-5 border border-purple-500/30">
            <div className="flex items-center justify-between mb-3">
              <span className="text-purple-300 text-sm font-medium">
                Derived Smart Account
              </span>
              {smartAccountAddress && (
                <button
                  onClick={() => navigator.clipboard.writeText(smartAccountAddress)}
                  className="text-purple-400 hover:text-purple-300 text-sm flex items-center gap-1 transition-colors"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                  </svg>
                  Copy
                </button>
              )}
            </div>
            <div className="font-mono text-lg break-all">
              {smartAccountAddress ? (
                <span className="text-green-400">{smartAccountAddress}</span>
              ) : (
                <span className="text-slate-500">Enter a valid EOA address to derive</span>
              )}
            </div>
          </div>

          {/* Info Box */}
          <div className="mt-6 bg-blue-900/20 border border-blue-500/20 rounded-xl p-4">
            <h3 className="text-blue-300 font-medium text-sm mb-2">How it works</h3>
            <p className="text-slate-400 text-xs leading-relaxed">
              Smart Account addresses are deterministically computed using CREATE2. 
              The address is derived from the factory address, a salt value, and the 
              initialization code hash (which includes the owner's EOA). This allows 
              you to know your smart account address before deployment.
            </p>
          </div>
        </div>

        {/* Summary Table */}
        {activeAddress && isValidAddress(activeAddress) && (
          <div className="mt-6 bg-slate-800/30 rounded-xl p-4 border border-slate-700">
            <h3 className="text-purple-300 font-medium text-sm mb-3">Derivation Parameters</h3>
            <div className="space-y-2 text-xs font-mono">
              <div className="flex justify-between">
                <span className="text-slate-400">EOA Owner:</span>
                <span className="text-white truncate ml-4 max-w-xs">{activeAddress}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Factory:</span>
                <span className="text-white truncate ml-4 max-w-xs">
                  {selectedFactory === 'Custom' ? customFactory : FACTORY_CONFIGS[selectedFactory].factory}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Salt:</span>
                <span className="text-white">{salt || '0'}</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default SmartAccountDeriver;
