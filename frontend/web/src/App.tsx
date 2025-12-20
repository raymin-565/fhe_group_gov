import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface GroupData {
  id: string;
  name: string;
  encryptedValue: string;
  publicValue1: number;
  publicValue2: number;
  description: string;
  creator: string;
  timestamp: number;
  isVerified?: boolean;
  decryptedValue?: number;
  type: 'chat' | 'poll';
  memberCount: number;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [groups, setGroups] = useState<GroupData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending", 
    message: "" 
  });
  const [newGroupData, setNewGroupData] = useState({ 
    name: "", 
    description: "", 
    value: "", 
    type: "chat" as "chat" | "poll",
    memberCount: 1
  });
  const [selectedGroup, setSelectedGroup] = useState<GroupData | null>(null);
  const [decryptedData, setDecryptedData] = useState<number | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [contractAddress, setContractAddress] = useState("");
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [userHistory, setUserHistory] = useState<string[]>([]);
  const [stats, setStats] = useState({ totalGroups: 0, totalMessages: 0, totalPolls: 0, verifiedCount: 0 });

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting } = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected) return;
      if (isInitialized) return;
      if (fhevmInitializing) return;
      try {
        setFhevmInitializing(true);
        await initialize();
      } catch (error) {
        setTransactionStatus({ 
          visible: true, 
          status: "error", 
          message: "FHEVM initialization failed" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };
    initFhevmAfterConnection();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      try {
        await loadData();
        if (isConnected) {
          const contract = await getContractReadOnly();
          if (contract) setContractAddress(await contract.getAddress());
        }
      } catch (error) {
        console.error('Failed to load data:', error);
      } finally {
        setLoading(false);
      }
    };
    loadDataAndContract();
  }, [isConnected]);

  const loadData = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) {
        setGroups([]);
        return;
      }
      const businessIds = await contract.getAllBusinessIds();
      const groupsList: GroupData[] = [];
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          groupsList.push({
            id: businessId,
            name: businessData.name,
            encryptedValue: businessId,
            publicValue1: Number(businessData.publicValue1) || 0,
            publicValue2: Number(businessData.publicValue2) || 0,
            description: businessData.description,
            creator: businessData.creator,
            timestamp: Number(businessData.timestamp),
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0,
            type: Number(businessData.publicValue2) === 1 ? 'poll' : 'chat',
            memberCount: Number(businessData.publicValue1) || 1
          });
        } catch (e) {
          console.error('Error loading business data:', e);
        }
      }
      setGroups(groupsList);
      const totalGroups = groupsList.length;
      const totalMessages = groupsList.filter(g => g.type === 'chat').length;
      const totalPolls = groupsList.filter(g => g.type === 'poll').length;
      const verifiedCount = groupsList.filter(g => g.isVerified).length;
      setStats({ totalGroups, totalMessages, totalPolls, verifiedCount });
    } catch (e) {
      console.error('Failed to load data:', e);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Failed to load data" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      setGroups([]);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const handleCreateClick = () => {
    if (!isConnected) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to create" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    if (!isInitialized || fhevmInitializing) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Wait for FHEVM initialization" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    setShowCreateModal(true);
  };

  const createGroup = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    setCreatingGroup(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating with FHE..." });
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("No contract");
      const numericValue = parseInt(newGroupData.value) || 0;
      const businessId = `group-${Date.now()}`;
      const encryptedResult = await encrypt(contractAddress, address, numericValue);
      const tx = await contract.createBusinessData(
        businessId,
        newGroupData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        newGroupData.memberCount,
        newGroupData.type === 'poll' ? 1 : 0,
        newGroupData.description
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting for confirmation..." });
      await tx.wait();
      setTransactionStatus({ visible: true, status: "success", message: "Created successfully!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      await loadData();
      setShowCreateModal(false);
      setNewGroupData({ name: "", description: "", value: "", type: "chat", memberCount: 1 });
      setUserHistory(prev => [...prev, `Created ${newGroupData.type}: ${newGroupData.name}`]);
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected transaction") 
        ? "Transaction rejected" 
        : "Submission failed";
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingGroup(false); 
    }
  };

  const handleDecryptClick = async (groupId: string) => {
    if (!isConnected) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to decrypt" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    return await decryptData(groupId);
  };

  const decryptData = async (businessId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    setIsDecrypting(true);
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      const businessData = await contractRead.getBusinessData(businessId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        return storedValue;
      }
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      const encryptedValueHandle = await contractRead.getEncryptedValue(businessId);
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(businessId, abiEncodedClearValues, decryptionProof)
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying decryption..." });
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      await loadData();
      setTransactionStatus({ visible: true, status: "success", message: "Decrypted successfully!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      setUserHistory(prev => [...prev, `Decrypted data from ${businessId}: ${clearValue}`]);
      return Number(clearValue);
    } catch (e: any) { 
      if (e.message?.includes("Data already verified")) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        await loadData();
        return null;
      }
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Decryption failed" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    } finally { 
      setIsDecrypting(false); 
    }
  };

  const handleIsAvailable = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) throw new Error("No contract");
      const result = await contract.isAvailable();
      if (result) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Contract is available" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      }
    } catch (e) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Contract not available" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
    }
  };

  const filteredGroups = groups.filter(group => 
    group.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    group.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
    group.creator.toLowerCase().includes(searchQuery.toLowerCase())
  );

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Loading encrypted groups...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <h1>FHE Social Governance</h1>
        </div>
        <div className="header-actions">
          <button onClick={handleIsAvailable} className="check-btn">Check Contract</button>
          <button 
            onClick={handleCreateClick} 
            className={`create-btn ${!isConnected || !isInitialized ? 'disabled' : ''}`}
          >
            + New Group
          </button>
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>
      
      <div className="main-content-container">
        <div className="left-panel">
          <div className="panel-header">
            <h2>Private Groups</h2>
            <div className="search-box">
              <input 
                type="text" 
                placeholder="Search groups..." 
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>
          
          <div className="stats-panel">
            <div className="stat-item">
              <div className="stat-value">{stats.totalGroups}</div>
              <div className="stat-label">Total Groups</div>
            </div>
            <div className="stat-item">
              <div className="stat-value">{stats.totalMessages}</div>
              <div className="stat-label">Messages</div>
            </div>
            <div className="stat-item">
              <div className="stat-value">{stats.totalPolls}</div>
              <div className="stat-label">Polls</div>
            </div>
            <div className="stat-item">
              <div className="stat-value">{stats.verifiedCount}</div>
              <div className="stat-label">Verified</div>
            </div>
          </div>
          
          <div className="groups-list">
            {filteredGroups.length === 0 ? (
              <div className="no-groups">
                <p>No encrypted groups found</p>
                <button 
                  className={`create-btn ${!isConnected || !isInitialized ? 'disabled' : ''}`}
                  onClick={handleCreateClick}
                >
                  {!isConnected ? "Connect Wallet" : "Create First Group"}
                </button>
              </div>
            ) : filteredGroups.map((group, index) => (
              <div 
                className={`group-item ${selectedGroup?.id === group.id ? "selected" : ""} ${group.isVerified ? "verified" : ""}`} 
                key={index}
                onClick={() => { setSelectedGroup(group); setDecryptedData(null); }}
              >
                <div className="group-icon">{group.type === 'chat' ? '💬' : '📊'}</div>
                <div className="group-info">
                  <div className="group-title">{group.name}</div>
                  <div className="group-meta">
                    <span>{group.type === 'chat' ? 'Encrypted Chat' : 'FHE Poll'}</span>
                    <span>{group.memberCount} members</span>
                  </div>
                  <div className="group-description">{group.description}</div>
                </div>
                <div className="group-status">
                  {group.isVerified ? '✅' : '🔒'}
                </div>
              </div>
            ))}
          </div>
          
          <div className="history-panel">
            <h3>Your History</h3>
            <div className="history-list">
              {userHistory.slice(-5).reverse().map((item, index) => (
                <div className="history-item" key={index}>{item}</div>
              ))}
              {userHistory.length === 0 && <div className="no-history">No history yet</div>}
            </div>
          </div>
        </div>
        
        <div className="right-panel">
          {selectedGroup ? (
            <>
              <div className="chat-header">
                <div className="chat-title">
                  <h2>{selectedGroup.name}</h2>
                  <span className="chat-type">{selectedGroup.type === 'chat' ? 'Encrypted Chat' : 'FHE Poll'}</span>
                </div>
                <div className="chat-actions">
                  <button 
                    onClick={async () => {
                      const result = await handleDecryptClick(selectedGroup.id);
                      if (result !== null) setDecryptedData(result);
                    }}
                    disabled={isDecrypting || fheIsDecrypting}
                    className={`decrypt-btn ${selectedGroup.isVerified || decryptedData !== null ? 'decrypted' : ''}`}
                  >
                    {isDecrypting || fheIsDecrypting ? "Decrypting..." : 
                     selectedGroup.isVerified ? "✅ Verified" : 
                     decryptedData !== null ? "🔓 Decrypted" : "🔓 Decrypt"}
                  </button>
                </div>
              </div>
              
              <div className="chat-content">
                <div className="message-bubble received">
                  <div className="message-sender">System</div>
                  <div className="message-text">Welcome to {selectedGroup.name}. All messages are FHE encrypted.</div>
                  <div className="message-time">Just now</div>
                </div>
                
                {selectedGroup.type === 'chat' ? (
                  <div className="message-bubble sent">
                    <div className="message-sender">You</div>
                    <div className="message-text">Encrypted message content: {selectedGroup.description}</div>
                    <div className="message-time">Today</div>
                  </div>
                ) : (
                  <div className="poll-container">
                    <div className="poll-question">{selectedGroup.description}</div>
                    <div className="poll-options">
                      <div className="poll-option">
                        <div className="option-text">Option A</div>
                        <div className="option-bar" style={{ width: '40%' }}>
                          <span className="option-percent">40%</span>
                        </div>
                      </div>
                      <div className="poll-option">
                        <div className="option-text">Option B</div>
                        <div className="option-bar" style={{ width: '60%' }}>
                          <span className="option-percent">60%</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
                
                <div className="encryption-info">
                  <div className="info-icon">🔐</div>
                  <div className="info-content">
                    <strong>FHE Encrypted Data</strong>
                    <p>This {selectedGroup.type === 'chat' ? 'message' : 'poll'} is encrypted using Zama FHE. Only members with proper keys can decrypt the actual content.</p>
                    {decryptedData !== null && (
                      <div className="decrypted-value">
                        Decrypted value: <strong>{decryptedData}</strong>
                      </div>
                    )}
                  </div>
                </div>
              </div>
              
              <div className="data-details">
                <h3>Group Details</h3>
                <div className="detail-row">
                  <span>Creator:</span>
                  <span>{selectedGroup.creator.substring(0, 6)}...{selectedGroup.creator.substring(38)}</span>
                </div>
                <div className="detail-row">
                  <span>Created:</span>
                  <span>{new Date(selectedGroup.timestamp * 1000).toLocaleDateString()}</span>
                </div>
                <div className="detail-row">
                  <span>Members:</span>
                  <span>{selectedGroup.memberCount}</span>
                </div>
                <div className="detail-row">
                  <span>Encrypted Value:</span>
                  <span>{selectedGroup.isVerified || decryptedData ? selectedGroup.decryptedValue || decryptedData : '🔒 Hidden'}</span>
                </div>
                <div className="detail-row">
                  <span>FHE Status:</span>
                  <span className={`status-badge ${selectedGroup.isVerified ? 'verified' : 'encrypted'}`}>
                    {selectedGroup.isVerified ? 'On-chain Verified' : 'Encrypted'}
                  </span>
                </div>
              </div>
            </>
          ) : (
            <div className="no-selection">
              <div className="selection-icon">💬</div>
              <h3>Select a Group</h3>
              <p>Choose a group from the left panel to view encrypted chats and FHE polls</p>
              <div className="fhe-flow">
                <div className="flow-step">
                  <div className="step-icon">1</div>
                  <div className="step-content">
                    <h4>FHE Encryption</h4>
                    <p>Messages encrypted with Zama FHE 🔐</p>
                  </div>
                </div>
                <div className="flow-arrow">→</div>
                <div className="flow-step">
                  <div className="step-icon">2</div>
                  <div className="step-content">
                    <h4>On-chain Storage</h4>
                    <p>Encrypted data stored on blockchain</p>
                  </div>
                </div>
                <div className="flow-arrow">→</div>
                <div className="flow-step">
                  <div className="step-icon">3</div>
                  <div className="step-content">
                    <h4>Private Decryption</h4>
                    <p>Members decrypt with FHE SDK</p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      
      {showCreateModal && (
        <div className="modal-overlay">
          <div className="create-modal">
            <div className="modal-header">
              <h2>Create Encrypted Group</h2>
              <button onClick={() => setShowCreateModal(false)} className="close-modal">&times;</button>
            </div>
            
            <div className="modal-body">
              <div className="fhe-notice">
                <strong>FHE 🔐 Encryption</strong>
                <p>Group data encrypted with Zama FHE (Integer only)</p>
              </div>
              
              <div className="form-group">
                <label>Group Name *</label>
                <input 
                  type="text" 
                  value={newGroupData.name} 
                  onChange={(e) => setNewGroupData({...newGroupData, name: e.target.value})} 
                  placeholder="Enter group name..." 
                />
              </div>
              
              <div className="form-group">
                <label>Description *</label>
                <input 
                  type="text" 
                  value={newGroupData.description} 
                  onChange={(e) => setNewGroupData({...newGroupData, description: e.target.value})} 
                  placeholder="Enter description..." 
                />
              </div>
              
              <div className="form-group">
                <label>Encrypted Value (Integer) *</label>
                <input 
                  type="number" 
                  value={newGroupData.value} 
                  onChange={(e) => setNewGroupData({...newGroupData, value: e.target.value})} 
                  placeholder="Enter numeric value..." 
                  step="1"
                />
                <div className="data-type-label">FHE Encrypted Integer</div>
              </div>
              
              <div className="form-group">
                <label>Group Type *</label>
                <div className="type-selector">
                  <button 
                    className={`type-btn ${newGroupData.type === 'chat' ? 'active' : ''}`}
                    onClick={() => setNewGroupData({...newGroupData, type: 'chat'})}
                  >
                    💬 Chat Group
                  </button>
                  <button 
                    className={`type-btn ${newGroupData.type === 'poll' ? 'active' : ''}`}
                    onClick={() => setNewGroupData({...newGroupData, type: 'poll'})}
                  >
                    📊 Poll Group
                  </button>
                </div>
              </div>
              
              <div className="form-group">
                <label>Member Count *</label>
                <input 
                  type="number" 
                  min="1" 
                  value={newGroupData.memberCount} 
                  onChange={(e) => setNewGroupData({...newGroupData, memberCount: parseInt(e.target.value) || 1})} 
                />
              </div>
            </div>
            
            <div className="modal-footer">
              <button onClick={() => setShowCreateModal(false)} className="cancel-btn">Cancel</button>
              <button 
                onClick={createGroup} 
                disabled={creatingGroup || isEncrypting || !newGroupData.name || !newGroupData.description || !newGroupData.value} 
                className="submit-btn"
              >
                {creatingGroup || isEncrypting ? "Encrypting..." : "Create Group"}
              </button>
            </div>
          </div>
        </div>
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;