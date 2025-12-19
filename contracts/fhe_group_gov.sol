pragma solidity ^0.8.24;

import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract FHEGroupGovernance is ZamaEthereumConfig {
    
    struct Group {
        string name;                    
        euint32 encryptedChat;           
        uint256 memberCount;             
        string description;              
        address creator;                 
        uint256 timestamp;               
        uint32 decryptedMessage; 
        bool isVerified; 
    }
    
    struct Poll {
        string question;                 
        euint32 encryptedVotes;          
        uint256 totalVotes;              
        uint256 endTime;                 
        bool isActive; 
    }
    
    mapping(string => Group) public groups;
    mapping(string => Poll) public polls;
    mapping(string => string[]) public groupMembers;
    
    string[] public groupIds;
    string[] public pollIds;
    
    event GroupCreated(string indexed groupId, address indexed creator);
    event PollCreated(string indexed pollId, string indexed groupId);
    event MessageDecrypted(string indexed groupId, uint32 decryptedMessage);
    event VoteCast(string indexed pollId, address indexed voter);
    
    constructor() ZamaEthereumConfig() {
    }
    
    function createGroup(
        string calldata groupId,
        string calldata name,
        externalEuint32 encryptedChat,
        bytes calldata inputProof,
        string calldata description
    ) external {
        require(bytes(groups[groupId].name).length == 0, "Group already exists");
        
        require(FHE.isInitialized(FHE.fromExternal(encryptedChat, inputProof)), "Invalid encrypted input");
        
        groups[groupId] = Group({
            name: name,
            encryptedChat: FHE.fromExternal(encryptedChat, inputProof),
            memberCount: 1,
            description: description,
            creator: msg.sender,
            timestamp: block.timestamp,
            decryptedMessage: 0,
            isVerified: false
        });
        
        FHE.allowThis(groups[groupId].encryptedChat);
        FHE.makePubliclyDecryptable(groups[groupId].encryptedChat);
        
        groupMembers[groupId].push(msg.sender);
        groupIds.push(groupId);
        
        emit GroupCreated(groupId, msg.sender);
    }
    
    function createPoll(
        string calldata pollId,
        string calldata groupId,
        string calldata question,
        externalEuint32 encryptedVotes,
        bytes calldata inputProof,
        uint256 duration
    ) external {
        require(bytes(polls[pollId].question).length == 0, "Poll already exists");
        require(bytes(groups[groupId].name).length > 0, "Group does not exist");
        
        require(FHE.isInitialized(FHE.fromExternal(encryptedVotes, inputProof)), "Invalid encrypted input");
        
        polls[pollId] = Poll({
            question: question,
            encryptedVotes: FHE.fromExternal(encryptedVotes, inputProof),
            totalVotes: 0,
            endTime: block.timestamp + duration,
            isActive: true
        });
        
        FHE.allowThis(polls[pollId].encryptedVotes);
        FHE.makePubliclyDecryptable(polls[pollId].encryptedVotes);
        
        pollIds.push(pollId);
        
        emit PollCreated(pollId, groupId);
    }
    
    function joinGroup(string calldata groupId) external {
        require(bytes(groups[groupId].name).length > 0, "Group does not exist");
        require(!isMember(groupId, msg.sender), "Already a member");
        
        groupMembers[groupId].push(msg.sender);
        groups[groupId].memberCount++;
    }
    
    function castVote(string calldata pollId) external {
        require(bytes(polls[pollId].question).length > 0, "Poll does not exist");
        require(polls[pollId].isActive, "Poll is closed");
        require(block.timestamp <= polls[pollId].endTime, "Poll has ended");
        
        polls[pollId].totalVotes++;
        
        emit VoteCast(pollId, msg.sender);
    }
    
    function decryptMessage(
        string calldata groupId, 
        bytes memory abiEncodedClearMessage,
        bytes memory decryptionProof
    ) external {
        require(bytes(groups[groupId].name).length > 0, "Group does not exist");
        require(!groups[groupId].isVerified, "Message already verified");
        
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(groups[groupId].encryptedChat);
        
        FHE.checkSignatures(cts, abiEncodedClearMessage, decryptionProof);
        
        uint32 decodedMessage = abi.decode(abiEncodedClearMessage, (uint32));
        
        groups[groupId].decryptedMessage = decodedMessage;
        groups[groupId].isVerified = true;
        
        emit MessageDecrypted(groupId, decodedMessage);
    }
    
    function getGroup(string calldata groupId) external view returns (
        string memory name,
        uint256 memberCount,
        string memory description,
        address creator,
        uint256 timestamp,
        bool isVerified,
        uint32 decryptedMessage
    ) {
        require(bytes(groups[groupId].name).length > 0, "Group does not exist");
        Group storage group = groups[groupId];
        
        return (
            group.name,
            group.memberCount,
            group.description,
            group.creator,
            group.timestamp,
            group.isVerified,
            group.decryptedMessage
        );
    }
    
    function getPoll(string calldata pollId) external view returns (
        string memory question,
        uint256 totalVotes,
        uint256 endTime,
        bool isActive
    ) {
        require(bytes(polls[pollId].question).length > 0, "Poll does not exist");
        Poll storage poll = polls[pollId];
        
        return (
            poll.question,
            poll.totalVotes,
            poll.endTime,
            poll.isActive
        );
    }
    
    function getGroupMembers(string calldata groupId) external view returns (string[] memory) {
        require(bytes(groups[groupId].name).length > 0, "Group does not exist");
        return groupMembers[groupId];
    }
    
    function isMember(string calldata groupId, address member) public view returns (bool) {
        string[] memory members = groupMembers[groupId];
        for (uint i = 0; i < members.length; i++) {
            if (keccak256(bytes(members[i])) == keccak256(bytes(Strings.toString(member)))) {
                return true;
            }
        }
        return false;
    }
    
    function getAllGroups() external view returns (string[] memory) {
        return groupIds;
    }
    
    function getAllPolls() external view returns (string[] memory) {
        return pollIds;
    }
}