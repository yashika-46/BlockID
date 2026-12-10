// ATTACK LAB ONLY. NEVER DEPLOY.
// Verbatim copy of contracts/DIDRegistry.sol from the original commit e40dd55 (before Phase 0),
// with contract names (and so revert strings) prefixed V0 so it compiles beside the fixed contracts. Used only by
// scripts/phase5/attack-demos.js to show each attack working on the original code.
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/**
 * @title V0DIDRegistry
 * @dev Manages Decentralized Identifiers (DIDs) linked to Ethereum addresses.
 *      Each address can register exactly one DID document.
 *      Format: did:ethr:<address>
 */
contract V0DIDRegistry {
    struct DIDDocument {
        string did;
        string publicKey;
        string serviceEndpoint;
        uint256 createdAt;
        uint256 updatedAt;
        bool active;
    }

    mapping(address => DIDDocument) private _documents;
    mapping(string => address) private _didToOwner;

    address public owner;
    address public registrar;

    event DIDRegistered(address indexed owner, string did, uint256 timestamp);
    event DIDUpdated(address indexed owner, string did, uint256 timestamp);
    event DIDRevoked(address indexed owner, string did, uint256 timestamp);
    event RegistrarSet(address indexed registrar);

    modifier onlyDIDOwner() {
        require(_documents[msg.sender].active, "V0DIDRegistry: no active DID");
        _;
    }

    modifier onlyOwner() {
        require(msg.sender == owner, "V0DIDRegistry: caller is not owner");
        _;
    }

    modifier onlyRegistrar() {
        require(msg.sender == registrar, "V0DIDRegistry: caller is not registrar");
        _;
    }

    constructor() {
        owner = msg.sender;
    }

    /// @dev One-time authorization of V0PlatformCore so an Admin can onboard users.
    function setRegistrar(address _registrar) external onlyOwner {
        require(registrar == address(0), "V0DIDRegistry: registrar already set");
        require(_registrar != address(0), "V0DIDRegistry: zero registrar");
        registrar = _registrar;
        emit RegistrarSet(_registrar);
    }

    function registerDID(
        string calldata publicKey,
        string calldata serviceEndpoint
    ) external {
        _register(msg.sender, publicKey, serviceEndpoint);
    }

    /// @dev Registers a DID on behalf of another address. Only the registrar may call this.
    function registerDIDFor(
        address subject,
        string calldata publicKey,
        string calldata serviceEndpoint
    ) external onlyRegistrar {
        require(subject != address(0), "V0DIDRegistry: zero subject");
        _register(subject, publicKey, serviceEndpoint);
    }

    function _register(
        address subject,
        string calldata publicKey,
        string calldata serviceEndpoint
    ) internal {
        require(!_documents[subject].active, "V0DIDRegistry: DID already registered");
        require(bytes(publicKey).length > 0, "V0DIDRegistry: empty public key");

        string memory did = _buildDID(subject);
        require(_didToOwner[did] == address(0), "V0DIDRegistry: DID collision");

        _documents[subject] = DIDDocument({
            did: did,
            publicKey: publicKey,
            serviceEndpoint: serviceEndpoint,
            createdAt: block.timestamp,
            updatedAt: block.timestamp,
            active: true
        });
        _didToOwner[did] = subject;

        emit DIDRegistered(subject, did, block.timestamp);
    }

    function updateDID(
        string calldata publicKey,
        string calldata serviceEndpoint
    ) external onlyDIDOwner {
        require(bytes(publicKey).length > 0, "V0DIDRegistry: empty public key");
        DIDDocument storage doc = _documents[msg.sender];
        doc.publicKey = publicKey;
        doc.serviceEndpoint = serviceEndpoint;
        doc.updatedAt = block.timestamp;

        emit DIDUpdated(msg.sender, doc.did, block.timestamp);
    }

    function revokeDID() external onlyDIDOwner {
        DIDDocument storage doc = _documents[msg.sender];
        string memory did = doc.did;
        doc.active = false;
        doc.updatedAt = block.timestamp;
        delete _didToOwner[did];

        emit DIDRevoked(msg.sender, did, block.timestamp);
    }

    function getDIDDocument(address owner)
        external
        view
        returns (DIDDocument memory)
    {
        return _documents[owner];
    }

    function resolveDID(string calldata did)
        external
        view
        returns (address owner, DIDDocument memory doc)
    {
        owner = _didToOwner[did];
        doc = _documents[owner];
    }

    function hasDID(address owner) external view returns (bool) {
        return _documents[owner].active;
    }

    function _buildDID(address owner) internal pure returns (string memory) {
        return string(abi.encodePacked("did:ethr:", _toHexString(owner)));
    }

    function _toHexString(address addr) internal pure returns (string memory) {
        bytes memory buffer = new bytes(42);
        buffer[0] = "0";
        buffer[1] = "x";
        bytes memory hex_chars = "0123456789abcdef";
        for (uint256 i = 0; i < 20; i++) {
            uint8 b = uint8(uint160(addr) >> (8 * (19 - i)));
            buffer[2 + i * 2] = hex_chars[b >> 4];
            buffer[3 + i * 2] = hex_chars[b & 0x0f];
        }
        return string(buffer);
    }
}
