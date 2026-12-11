// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/**
 * @title DIDRegistry
 * @dev Manages Decentralized Identifiers (DIDs) in the did:ethr style.
 *
 *      Each DID is named after the address that first registered it (its "identity"),
 *      qualified by network: did:ethr:sepolia:0x<identity> on Sepolia, did:ethr:0x<identity>
 *      on mainnet and did:ethr:0x<chainId>:0x<identity> elsewhere (Hardhat local is
 *      did:ethr:0x7a69:0x...).
 *
 *      The DID name never changes, but the address that controls it can:
 *        - rotateKey: the current controller hands control to a new address.
 *        - recovery:  2 of the controller's 3 guardians move control to a new address
 *                     when the controller's key is lost.
 *      A controller that has been rotated away is "retired" and can never control a DID
 *      again, so a lost or stolen old key is useless (RBACManager also ignores roles held
 *      by retired controllers).
 *
 *      All address-based lookups (hasDID, getDIDDocument) are by *controller* address.
 *
 *      Every state-changing function is onlyCore: PlatformCore is the single entry point,
 *      it passes in the real caller, and it writes one AuditEntry per action. A direct call
 *      from any other address reverts, so nothing can change a DID without an audit entry.
 */
contract DIDRegistry {
    struct DIDDocument {
        string did;
        string publicKey;
        string serviceEndpoint;
        uint256 createdAt;
        uint256 updatedAt;
        bool active;
        address identity;
        address controller;
    }

    uint256 public constant GUARDIAN_COUNT = 3;
    uint256 public constant RECOVERY_THRESHOLD = 2;

    /// @dev identity address => DID document
    mapping(address => DIDDocument) private _documents;
    /// @dev DID string => identity address
    mapping(string => address) private _didToIdentity;
    /// @dev current controller address => identity address
    mapping(address => address) private _identityOf;
    /// @dev retired controller address => identity it used to control
    mapping(address => address) private _retiredFrom;

    /// @dev identity => guardians (empty until set)
    mapping(address => address[]) private _guardians;
    /// @dev identity => recovery round; bumping it cancels every pending approval
    mapping(address => uint256) private _recoveryRound;
    /// @dev keccak(identity, round, newController) => guardian => approved
    mapping(bytes32 => mapping(address => bool)) private _recoveryApproved;
    /// @dev keccak(identity, round, newController) => number of approvals
    mapping(bytes32 => uint256) private _recoveryApprovals;

    /// @dev The deployer; its only power is the one-time setCore call.
    address public immutable owner;
    /// @dev PlatformCore, the only address allowed to change state.
    address public core;
    string private _didPrefix;

    event DIDRegistered(address indexed owner, string did, uint256 timestamp);
    event DIDUpdated(address indexed owner, string did, uint256 timestamp);
    event DIDRevoked(address indexed owner, string did, uint256 timestamp);
    event CoreSet(address indexed core);
    event KeyRotated(
        address indexed identity,
        address indexed oldController,
        address indexed newController,
        string did,
        uint256 timestamp
    );
    event GuardiansSet(address indexed identity, address[] guardians, uint256 timestamp);
    event RecoveryApproved(
        address indexed identity,
        address indexed guardian,
        address indexed newController,
        uint256 approvals,
        uint256 timestamp
    );
    event DIDRecovered(
        address indexed identity,
        address indexed oldController,
        address indexed newController,
        string did,
        uint256 timestamp
    );

    modifier onlyCore() {
        require(core != address(0) && msg.sender == core, "DIDRegistry: caller is not PlatformCore");
        _;
    }

    modifier onlyDIDOwner(address caller) {
        require(_isActiveController(caller), "DIDRegistry: no active DID");
        _;
    }

    constructor() {
        owner = msg.sender;
        _didPrefix = _prefixForChain(block.chainid);
    }

    /// @dev One-time wiring of PlatformCore, done by the deploy script right after deploy.
    function setCore(address core_) external {
        require(msg.sender == owner, "DIDRegistry: caller is not owner");
        require(core == address(0), "DIDRegistry: core already set");
        require(core_ != address(0), "DIDRegistry: zero core");
        core = core_;
        emit CoreSet(core_);
    }

    // ---------------------------------------------------------------------
    // Registration and document updates
    // ---------------------------------------------------------------------

    /// @dev Registers a DID named after `subject`. PlatformCore decides who may do this
    ///      (the subject itself, or an admin or manager onboarding them).
    function registerDID(
        address subject,
        string calldata publicKey,
        string calldata serviceEndpoint
    ) external onlyCore {
        require(subject != address(0), "DIDRegistry: zero subject");
        require(!_isActiveController(subject), "DIDRegistry: DID already registered");
        require(_retiredFrom[subject] == address(0), "DIDRegistry: address is retired");
        require(_identityOf[subject] == address(0), "DIDRegistry: address controls a revoked DID");
        require(bytes(publicKey).length > 0, "DIDRegistry: empty public key");
        // The DID is named after the subject; if this name was ever used (for example a
        // DID whose control was later rotated away), it cannot be reissued.
        require(_documents[subject].createdAt == 0, "DIDRegistry: DID collision");

        string memory did = _buildDID(subject);

        _documents[subject] = DIDDocument({
            did: did,
            publicKey: publicKey,
            serviceEndpoint: serviceEndpoint,
            createdAt: block.timestamp,
            updatedAt: block.timestamp,
            active: true,
            identity: subject,
            controller: subject
        });
        _didToIdentity[did] = subject;
        _identityOf[subject] = subject;

        emit DIDRegistered(subject, did, block.timestamp);
    }

    /// @dev `caller` updates the document of the DID it controls.
    function updateDID(
        address caller,
        string calldata publicKey,
        string calldata serviceEndpoint
    ) external onlyCore onlyDIDOwner(caller) {
        require(bytes(publicKey).length > 0, "DIDRegistry: empty public key");
        DIDDocument storage doc = _documents[_identityOf[caller]];
        doc.publicKey = publicKey;
        doc.serviceEndpoint = serviceEndpoint;
        doc.updatedAt = block.timestamp;

        emit DIDUpdated(caller, doc.did, block.timestamp);
    }

    /// @dev `caller` revokes the DID it controls. Permanent.
    function revokeDID(address caller) external onlyCore onlyDIDOwner(caller) {
        address identity = _identityOf[caller];
        DIDDocument storage doc = _documents[identity];
        string memory did = doc.did;
        doc.active = false;
        doc.updatedAt = block.timestamp;
        delete _didToIdentity[did];
        // A revoked DID cannot be recovered, so drop any pending recovery.
        _recoveryRound[identity]++;

        emit DIDRevoked(caller, did, block.timestamp);
    }

    // ---------------------------------------------------------------------
    // Key rotation
    // ---------------------------------------------------------------------

    /**
     * @dev The current controller moves control of its DID to `newController` and records
     *      the new key. The old controller address is retired permanently.
     */
    function rotateKey(address caller, address newController, string calldata newPublicKey)
        external
        onlyCore
        onlyDIDOwner(caller)
    {
        require(bytes(newPublicKey).length > 0, "DIDRegistry: empty public key");
        address identity = _identityOf[caller];
        _moveControl(identity, newController);
        _documents[identity].publicKey = newPublicKey;

        emit KeyRotated(identity, caller, newController, _documents[identity].did, block.timestamp);
    }

    // ---------------------------------------------------------------------
    // Guardian recovery (2 of 3)
    // ---------------------------------------------------------------------

    /**
     * @dev Sets exactly three distinct guardians for the caller's DID. Replacing the
     *      guardians cancels any recovery that is in progress.
     */
    function setGuardians(address caller, address[] calldata guardians)
        external
        onlyCore
        onlyDIDOwner(caller)
    {
        require(guardians.length == GUARDIAN_COUNT, "DIDRegistry: need exactly 3 guardians");
        address identity = _identityOf[caller];
        for (uint256 i = 0; i < guardians.length; i++) {
            address g = guardians[i];
            require(g != address(0), "DIDRegistry: zero guardian");
            require(g != caller, "DIDRegistry: controller cannot be a guardian");
            for (uint256 j = 0; j < i; j++) {
                require(guardians[j] != g, "DIDRegistry: duplicate guardian");
            }
        }
        _guardians[identity] = guardians;
        _recoveryRound[identity]++;

        emit GuardiansSet(identity, guardians, block.timestamp);
    }

    /**
     * @dev A guardian of `identity` approves moving control to `newController`. When
     *      RECOVERY_THRESHOLD guardians have approved the same new controller in the
     *      current round, control moves immediately and the old controller is retired.
     *      Returns whether this approval executed the recovery.
     */
    function approveRecovery(address guardian, address identity, address newController)
        external
        onlyCore
        returns (bool recovered)
    {
        DIDDocument storage doc = _documents[identity];
        require(doc.active, "DIDRegistry: DID not active");
        require(_isGuardian(identity, guardian), "DIDRegistry: caller is not a guardian");

        bytes32 key = recoveryKey(identity, newController);
        require(!_recoveryApproved[key][guardian], "DIDRegistry: already approved");
        _recoveryApproved[key][guardian] = true;
        uint256 approvals = ++_recoveryApprovals[key];

        emit RecoveryApproved(identity, guardian, newController, approvals, block.timestamp);

        if (approvals >= RECOVERY_THRESHOLD) {
            address oldController = doc.controller;
            _moveControl(identity, newController);
            _recoveryRound[identity]++;
            emit DIDRecovered(identity, oldController, newController, doc.did, block.timestamp);
            return true;
        }
        return false;
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    /// @dev Document for the DID currently controlled by `controller`.
    function getDIDDocument(address controller)
        external
        view
        returns (DIDDocument memory)
    {
        return _documents[_identityOf[controller]];
    }

    /// @dev Resolves a DID string to its current controller and document.
    function resolveDID(string calldata did)
        external
        view
        returns (address controller, DIDDocument memory doc)
    {
        doc = _documents[_didToIdentity[did]];
        controller = doc.controller;
    }

    /// @dev True if `controller` currently controls an active DID.
    function hasDID(address controller) external view returns (bool) {
        return _isActiveController(controller);
    }

    /// @dev Identity (DID name address) that `controller` currently controls, or zero.
    function identityOf(address controller) external view returns (address) {
        return _identityOf[controller];
    }

    /// @dev Current controller of the DID named after `identity`, or zero.
    function controllerOf(address identity) external view returns (address) {
        return _documents[identity].controller;
    }

    /// @dev True if `account` once controlled a DID and was rotated or recovered away.
    function isRetired(address account) external view returns (bool) {
        return _retiredFrom[account] != address(0);
    }

    /// @dev Identity that a retired controller used to control, or zero.
    function retiredFrom(address account) external view returns (address) {
        return _retiredFrom[account];
    }

    function getGuardians(address identity) external view returns (address[] memory) {
        return _guardians[identity];
    }

    function recoveryRound(address identity) external view returns (uint256) {
        return _recoveryRound[identity];
    }

    function recoveryApprovals(address identity, address newController)
        external
        view
        returns (uint256)
    {
        return _recoveryApprovals[recoveryKey(identity, newController)];
    }

    function recoveryKey(address identity, address newController) public view returns (bytes32) {
        return keccak256(abi.encode(identity, _recoveryRound[identity], newController));
    }

    /// @dev The "did:ethr:<network>:" prefix used by this deployment.
    function didPrefix() external view returns (string memory) {
        return _didPrefix;
    }

    // ---------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------

    function _moveControl(address identity, address newController) internal {
        require(newController != address(0), "DIDRegistry: zero controller");
        require(_identityOf[newController] == address(0), "DIDRegistry: new controller already has a DID");
        require(_retiredFrom[newController] == address(0), "DIDRegistry: new controller is retired");
        require(!_isGuardian(identity, newController), "DIDRegistry: guardian cannot be controller");
        // A fresh address that was never registered also never named a DID.
        require(_documents[newController].createdAt == 0, "DIDRegistry: new controller named a DID");

        DIDDocument storage doc = _documents[identity];
        address oldController = doc.controller;

        delete _identityOf[oldController];
        _retiredFrom[oldController] = identity;
        _identityOf[newController] = identity;
        doc.controller = newController;
        doc.updatedAt = block.timestamp;
    }

    function _isActiveController(address account) internal view returns (bool) {
        address identity = _identityOf[account];
        return identity != address(0) && _documents[identity].active;
    }

    function _isGuardian(address identity, address account) internal view returns (bool) {
        address[] storage gs = _guardians[identity];
        for (uint256 i = 0; i < gs.length; i++) {
            if (gs[i] == account) return true;
        }
        return false;
    }

    function _buildDID(address subject) internal view returns (string memory) {
        return string(abi.encodePacked(_didPrefix, _toHexString(abi.encodePacked(subject))));
    }

    /// @dev did:ethr network naming: mainnet has no network part, Sepolia uses its name,
    ///      any other chain uses its chain ID in hex.
    function _prefixForChain(uint256 chainId) internal pure returns (string memory) {
        if (chainId == 1) return "did:ethr:";
        if (chainId == 11155111) return "did:ethr:sepolia:";
        return string(abi.encodePacked("did:ethr:", _chainIdHex(chainId), ":"));
    }

    function _chainIdHex(uint256 value) internal pure returns (string memory) {
        bytes memory hexChars = "0123456789abcdef";
        uint256 len = 0;
        for (uint256 v = value; v != 0; v >>= 4) len++;
        if (len == 0) len = 1;
        bytes memory buffer = new bytes(len + 2);
        buffer[0] = "0";
        buffer[1] = "x";
        for (uint256 i = len; i > 0; i--) {
            buffer[1 + i] = hexChars[value & 0xf];
            value >>= 4;
        }
        return string(buffer);
    }

    function _toHexString(bytes memory data) internal pure returns (string memory) {
        bytes memory hexChars = "0123456789abcdef";
        bytes memory buffer = new bytes(2 + data.length * 2);
        buffer[0] = "0";
        buffer[1] = "x";
        for (uint256 i = 0; i < data.length; i++) {
            buffer[2 + i * 2] = hexChars[uint8(data[i]) >> 4];
            buffer[3 + i * 2] = hexChars[uint8(data[i]) & 0x0f];
        }
        return string(buffer);
    }
}
