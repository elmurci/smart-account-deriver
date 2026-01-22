import React, { useState, useEffect, useCallback } from 'react';

// Hardcoded selector for getAddress(address,uint256) = 0x8cb84e18
const GET_ADDRESS_SELECTOR = '0x8cb84e18';

// Network configurations
const NETWORKS = {
  1: { name: 'Ethereum Mainnet', explorer: 'https://etherscan.io' },
  11155111: { name: 'Sepolia', explorer: 'https://sepolia.etherscan.io' },
  8453: { name: 'Base', explorer: 'https://basescan.org' },
  84532: { name: 'Base Sepolia', explorer: 'https://sepolia.basescan.org' },
  42161: { name: 'Arbitrum One', explorer: 'https://arbiscan.io' },
  10: { name: 'Optimism', explorer: 'https://optimistic.etherscan.io' },
  137: { name: 'Polygon', explorer: 'https://polygonscan.com' },
};

// Encode getAddress(address,uint256) call
function encodeGetAddressCall(owner, salt) {
  const ownerPadded = owner.slice(2).toLowerCase().padStart(64, '0');
  const saltPadded = BigInt(salt).toString(16).padStart(64, '0');
  return GET_ADDRESS_SELECTOR + ownerPadded + saltPadded;
}

// Popular Account Factory configurations
const FACTORY_CONFIGS = {
  'SimpleAccount (eth-infinitism)': {
    factory: '0x91E60e0613810449d098b0b5Ec8b51A0FE8c8985',
    networks: [1, 11155111, 8453, 84532, 42161, 10, 137],
  },
  'Safe (1.4.1)': {
    factory: '0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67',
    networks: [1, 8453, 42161, 10, 137],
  },
  'Kernel (ZeroDev)': {
    factory: '0x5de4839a76cf55d0c90e2061ef4386d962E15ae3',
    networks: [1, 137, 42161, 10, 8453],
  },
  'Custom': {
    factory: '',
    networks: [],
  }
};

export function SmartAccountDeriver() {
  const [eoaAddress, setEoaAddress] = useState('');
  const [salt, setSalt] = useState('0');
  const [selectedFactory, setSelectedFactory] = useState('SimpleAccount (eth-infinitism)');
  const [customFactory, setCustomFactory] = useState('');
  const [smartAccountAddress, setSmartAccountAddress] = useState('');
  const [isConnected, setIsConnected] = useState(false);
  const [connectedAddress, setConnectedAddress] = useState('');
  const [useConnectedWallet, setUseConnectedWallet] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [currentChainId, setCurrentChainId] = useState(null);
  const [callData, setCallData] = useState('');

  const isValidAddress = (address) => {
    return /^0x[a-fA-F0-9]{40}$/.test(address);
  };

  const getNetworkName = (chainId) => {
    return NETWORKS[chainId]?.name || `Chain ${chainId}`;
  };

  // Fetch current chain ID
  const fetchChainId = useCallback(async () => {
    if (!window.ethereum) return;
    try {
      const chainIdHex = await window.ethereum.request({ method: 'eth_chainId' });
      setCurrentChainId(parseInt(chainIdHex, 16));
    } catch (err) {
      console.error('Failed to get chain ID:', err);
    }
  }, []);

  // Call factory's getAddress function on-chain
  const fetchSmartAccountAddressOnChain = useCallback(async (owner, saltValue, factoryAddress) => {
    if (!window.ethereum) {
      throw new Error('No wallet connected');
    }

    const data = encodeGetAddressCall(owner, saltValue);
    setCallData(data); // For debugging
    
    console.log('Calling contract:', {
      to: factoryAddress,
      data: data,
      chainId: currentChainId,
    });

    const result = await window.ethereum.request({
      method: 'eth_call',
      params: [{
        to: factoryAddress,
        data: data,
      }, 'latest'],
    });

    console.log('Result:', result);

    // Result is 32 bytes, address is in the last 20 bytes
    const address = '0x' + result.slice(-40);
    return address.toLowerCase();
  }, [currentChainId]);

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
          await fetchChainId();
        }
      } else {
        setError('No wallet detected. Please install MetaMask.');
      }
    } catch (err) {
      setError('Failed to connect wallet: ' + err.message);
    }
  };

  const disconnectWallet = () => {
    setIsConnected(false);
    setConnectedAddress('');
    setUseConnectedWallet(false);
    setCurrentChainId(null);
  };

  // Fetch smart account address when inputs change
  useEffect(() => {
    const activeAddress = useConnectedWallet ? connectedAddress : eoaAddress;
    
    if (!isValidAddress(activeAddress)) {
      setSmartAccountAddress('');
      return;
    }

    const config = FACTORY_CONFIGS[selectedFactory];
    const factoryAddress = selectedFactory === 'Custom' ? customFactory : config.factory;
    
    if (!isValidAddress(factoryAddress)) {
      setSmartAccountAddress('');
      return;
    }

    if (!isConnected) {
      setError('Connect wallet to fetch smart account address');
      setSmartAccountAddress('');
      return;
    }

    // Check if factory is deployed on current network
    if (selectedFactory !== 'Custom' && currentChainId && !config.networks.includes(currentChainId)) {
      setError(`Factory may not be deployed on ${getNetworkName(currentChainId)}. Try switching networks.`);
    } else {
      setError('');
    }

    setIsLoading(true);
    fetchSmartAccountAddressOnChain(activeAddress, salt || '0', factoryAddress)
      .then((address) => {
        setSmartAccountAddress(address);
        setError('');
      })
      .catch((err) => {
        console.error('Contract call failed:', err);
        let errorMsg = 'Contract call failed. ';
        if (err.message?.includes('execution reverted')) {
          errorMsg += `Factory likely not deployed on ${getNetworkName(currentChainId)}.`;
        } else {
          errorMsg += err.message;
        }
        setError(errorMsg);
        setSmartAccountAddress('');
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, [eoaAddress, connectedAddress, useConnectedWallet, salt, selectedFactory, customFactory, isConnected, currentChainId, fetchSmartAccountAddressOnChain]);

  // Listen for account and chain changes
  useEffect(() => {
    if (typeof window === 'undefined' || !window.ethereum) return;

    const handleAccountsChanged = (accounts) => {
      if (accounts && accounts.length > 0) {
        setConnectedAddress(accounts[0]);
        setIsConnected(true);
      } else {
        setConnectedAddress('');
        setIsConnected(false);
        setUseConnectedWallet(false);
      }
    };

    const handleChainChanged = (chainIdHex) => {
      setCurrentChainId(parseInt(chainIdHex, 16));
    };

    const handleDisconnect = () => {
      setConnectedAddress('');
      setIsConnected(false);
      setUseConnectedWallet(false);
      setCurrentChainId(null);
    };

    window.ethereum.on('accountsChanged', handleAccountsChanged);
    window.ethereum.on('chainChanged', handleChainChanged);
    window.ethereum.on('disconnect', handleDisconnect);

    // Check if already connected on mount
    window.ethereum.request({ method: 'eth_accounts' })
      .then((accounts) => {
        if (accounts && accounts.length > 0) {
          setConnectedAddress(accounts[0]);
          setIsConnected(true);
          fetchChainId();
        }
      })
      .catch(console.error);

    return () => {
      window.ethereum.removeListener('accountsChanged', handleAccountsChanged);
      window.ethereum.removeListener('chainChanged', handleChainChanged);
      window.ethereum.removeListener('disconnect', handleDisconnect);
    };
  }, [fetchChainId]);

  const activeAddress = useConnectedWallet ? connectedAddress : eoaAddress;
  const config = FACTORY_CONFIGS[selectedFactory];

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-purple-900 to-slate-900 p-6">
      <div className="max-w-2xl mx-auto">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-white mb-2">
            Smart Account Deriver
          </h1>
          <p className="text-purple-300">
            Fetch ERC-4337 Smart Account addresses from factory contracts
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
                  <div className="flex-1 bg-green-900/30 border border-green-500/30 rounded-xl py-3 px-4">
                    <div className="flex items-center gap-2 mb-1">
                      <div className="w-2 h-2 bg-green-400 rounded-full animate-pulse"></div>
                      <span className="text-green-300 text-sm font-mono truncate">
                        {connectedAddress}
                      </span>
                    </div>
                    {currentChainId && (
                      <span className="text-xs text-slate-400">
                        Network: {getNetworkName(currentChainId)}
                      </span>
                    )}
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
              <div className="mt-2">
                <p className="text-slate-400 text-xs font-mono">
                  Factory: {config.factory}
                </p>
                <p className="text-slate-500 text-xs mt-1">
                  Available on: {config.networks.map(id => getNetworkName(id)).join(', ')}
                </p>
              </div>
            )}
          </div>

          {/* Custom Factory Input */}
          {selectedFactory === 'Custom' && (
            <div className="mb-6">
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
              <p className="text-yellow-400 text-xs mt-1">
                ⚠️ Factory must have getAddress(address,uint256) function
              </p>
            </div>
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
          </div>

          {/* Error Display */}
          {error && (
            <div className={`mb-6 rounded-xl p-4 ${
              error.includes('Connect wallet') 
                ? 'bg-yellow-900/30 border border-yellow-500/30' 
                : 'bg-red-900/30 border border-red-500/30'
            }`}>
              <p className={`text-sm ${
                error.includes('Connect wallet') ? 'text-yellow-300' : 'text-red-300'
              }`}>{error}</p>
            </div>
          )}

          {/* Result */}
          <div className="bg-slate-900/50 rounded-xl p-5 border border-purple-500/30">
            <div className="flex items-center justify-between mb-3">
              <span className="text-purple-300 text-sm font-medium">
                Smart Account Address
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
              {isLoading ? (
                <span className="text-purple-400 flex items-center gap-2">
                  <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                  Fetching from chain...
                </span>
              ) : smartAccountAddress ? (
                <span className="text-green-400">{smartAccountAddress}</span>
              ) : (
                <span className="text-slate-500">
                  {isConnected ? 'Enter a valid EOA address' : 'Connect wallet to fetch address'}
                </span>
              )}
            </div>
          </div>

          {/* Debug Info (collapsible) */}
          {callData && (
            <details className="mt-4">
              <summary className="text-slate-400 text-xs cursor-pointer hover:text-slate-300">
                Debug Info
              </summary>
              <div className="mt-2 bg-slate-900/50 rounded p-3 text-xs font-mono text-slate-400 break-all">
                <p>Call data: {callData}</p>
                <p className="mt-1">Chain ID: {currentChainId}</p>
              </div>
            </details>
          )}
        </div>

        {/* Summary Table */}
        {activeAddress && isValidAddress(activeAddress) && (
          <div className="mt-6 bg-slate-800/30 rounded-xl p-4 border border-slate-700">
            <h3 className="text-purple-300 font-medium text-sm mb-3">Parameters</h3>
            <div className="space-y-2 text-xs font-mono">
              <div className="flex justify-between">
                <span className="text-slate-400">EOA:</span>
                <span className="text-white truncate ml-4 max-w-xs">{activeAddress}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Factory:</span>
                <span className="text-white truncate ml-4 max-w-xs">
                  {selectedFactory === 'Custom' ? customFactory : config.factory}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Salt:</span>
                <span className="text-white">{salt || '0'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Network:</span>
                <span className="text-white">{currentChainId ? getNetworkName(currentChainId) : 'Not connected'}</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default SmartAccountDeriver;