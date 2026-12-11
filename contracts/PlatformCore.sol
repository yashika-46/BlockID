// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@openzeppelin/contracts/utils/Pausable.sol";
import "./DIDRegistry.sol";
import "./RBACManager.sol";
import "./AssetNFT.sol";
import "./CredentialRegistry.sol";

/**
 * @title PlatformCore
 * @dev The single entry point. DIDRegistry, RBACManager, AssetNFT and CredentialRegistry
 *      accept state changes only from this contract (onlyCore), so every change to
 *      identities, roles, tokens and Verifiable Credentials goes through here and writes
 *      exactly one AuditEntry.
 *
 *      Permission matrix (enforced here and in RBACManager):
 *        - anyone: register, update and revoke their own DID; manage their own key and
 *          guardians; approve a recovery they are a guardian for;
 *        - Admin: grant and revoke Manager, Auditor and User; pause and unpause;
 *        - Manager or Admin: grant and revoke User; mint credentials and assets; approve
 *          asset transfers; revoke tokens; anchor and revoke Verifiable Credentials;
 *        - token owner: request or cancel the transfer of an ASSET token;
 *        - nobody: transfer a CREDENTIAL token.
 *
 *      Pause stops onboarding, role grants, minting, transfers and credential anchoring,
 *      and stops Managers from revoking anything. It does not stop the admin handover, key
 *      rotation or guardian recovery, which are how the platform recovers from a compromised
 *      key, or unpause itself. The Admin can still revoke roles, tokens and Verifiable
 *      Credentials while paused (Phase 5, finding P5-1): those calls only remove privilege,
 *      so the platform can be frozen first and cleaned up before it is unpaused, without
 *      reopening a window for a compromised Manager key.
 */
contract PlatformCore is Pausable {
    DIDRegistry public immutable didRegistry;
    RBACManager public immutable rbacManager;
    AssetNFT public immutable assetNFT;
    CredentialRegistry public immutable credentialRegistry;

    /// @dev tokenId used in AuditEntry when the action is not about a token.
    uint256 public constant NO_TOKEN = type(uint256).max;

    enum AuditAction {
        DID_REGISTERED,
        DID_UPDATED,
        DID_REVOKED,
        KEY_ROTATED,
        GUARDIANS_SET,
        RECOVERY_APPROVED,
        DID_RECOVERED,
        ROLE_ASSIGNED,
        ROLE_REVOKED,
        ROLE_MOVED,
        ADMIN_TRANSFER_STARTED,
        ADMIN_TRANSFER_CANCELED,
        ADMIN_TRANSFERRED,
        CREDENTIAL_MINTED,
        ASSET_MINTED,
        TRANSFER_REQUESTED,
        TRANSFER_CANCELED,
        TRANSFER_APPROVED,
        TOKEN_REVOKED,
        PLATFORM_PAUSED,
        PLATFORM_UNPAUSED,
        VC_ANCHORED,
        VC_REVOKED
    }

    event AuditEntry(
        uint256 indexed entryId,
        AuditAction action,
        address indexed actor,
        address indexed subject,
        uint256 tokenId,
        string did,
        string details,
        uint256 timestamp
    );

    uint256 private _auditCounter;

    modifier onlyAdmin() {
        require(rbacManager.isAdmin(msg.sender), "PlatformCore: caller is not ADMIN");
        _;
    }

    /// @dev Containment actions (revocations). Anyone allowed by the function may call it
    ///      while the platform runs; while it is paused, only the Admin may, so a paused
    ///      platform can still be cleaned up but a compromised Manager can do nothing.
    modifier whenNotPausedOrAdmin() {
        if (paused()) {
            require(rbacManager.isAdmin(msg.sender), "PlatformCore: only the admin may revoke while paused");
        }
        _;
    }

    /// @dev Admin or an active Manager.
    modifier onlyManager() {
        require(_isManagerOrAdmin(msg.sender), "PlatformCore: caller is not ADMIN or MANAGER");
        _;
    }

    constructor(address _didRegistry, address _rbacManager, address _assetNFT, address _credentialRegistry) {
        didRegistry = DIDRegistry(_didRegistry);
        rbacManager = RBACManager(_rbacManager);
        assetNFT = AssetNFT(_assetNFT);
        credentialRegistry = CredentialRegistry(_credentialRegistry);
    }

    // ---------------------------------------------------------------------
    // Identity
    // ---------------------------------------------------------------------

    function registerIdentity(string calldata publicKey, string calldata serviceEndpoint)
        external
        whenNotPaused
    {
        didRegistry.registerDID(msg.sender, publicKey, serviceEndpoint);
        _audit(AuditAction.DID_REGISTERED, msg.sender, NO_TOKEN, "Identity registered");
    }

    function updateIdentity(string calldata publicKey, string calldata serviceEndpoint)
        external
        whenNotPaused
    {
        didRegistry.updateDID(msg.sender, publicKey, serviceEndpoint);
        _audit(AuditAction.DID_UPDATED, msg.sender, NO_TOKEN, "DID document updated");
    }

    /// @dev Revokes the caller's DID for good. Its role stops counting at once.
    function revokeIdentity() external whenNotPaused {
        require(!rbacManager.isAdmin(msg.sender), "PlatformCore: admin must hand over before revoking its DID");
        string memory did = _didOf(msg.sender);
        didRegistry.revokeDID(msg.sender);
        _auditWithDid(AuditAction.DID_REVOKED, msg.sender, msg.sender, NO_TOKEN, did, "Identity revoked");
    }

    function rotateKey(address newController, string calldata newPublicKey) external {
        string memory did = _didOf(msg.sender);
        didRegistry.rotateKey(msg.sender, newController, newPublicKey);
        _auditWithDid(
            AuditAction.KEY_ROTATED,
            msg.sender,
            newController,
            NO_TOKEN,
            did,
            "Key rotated; old key retired"
        );
    }

    function setGuardians(address[] calldata guardians) external {
        didRegistry.setGuardians(msg.sender, guardians);
        _audit(AuditAction.GUARDIANS_SET, msg.sender, NO_TOKEN, "Recovery guardians set");
    }

    /// @dev A guardian approves moving `identity`'s DID to `newController`. The approval that
    ///      reaches the threshold executes the recovery and is logged as DID_RECOVERED.
    function approveRecovery(address identity, address newController) external {
        bool recovered = didRegistry.approveRecovery(msg.sender, identity, newController);
        string memory did = didRegistry.getDIDDocument(didRegistry.controllerOf(identity)).did;
        _auditWithDid(
            recovered ? AuditAction.DID_RECOVERED : AuditAction.RECOVERY_APPROVED,
            msg.sender,
            newController,
            NO_TOKEN,
            did,
            recovered ? "Recovered by guardians; old key retired" : "Guardian approved recovery"
        );
    }

    // ---------------------------------------------------------------------
    // Roles
    // ---------------------------------------------------------------------

    /// @dev Registers a DID for `subject` (if needed) and assigns a role, in one transaction.
    ///      Writes one AuditEntry per change: DID_REGISTERED (if new) and ROLE_ASSIGNED.
    function onboardUser(
        address subject,
        RBACManager.Role role,
        string calldata publicKey,
        string calldata serviceEndpoint
    ) external whenNotPaused {
        require(subject != address(0), "PlatformCore: zero subject");
        require(rbacManager.canManageRole(msg.sender, role), "PlatformCore: caller cannot grant this role");

        if (!didRegistry.hasDID(subject)) {
            didRegistry.registerDID(subject, publicKey, serviceEndpoint);
            _audit(AuditAction.DID_REGISTERED, subject, NO_TOKEN, "Identity registered by onboarding");
        }
        rbacManager.assignRole(msg.sender, subject, role);
        _audit(AuditAction.ROLE_ASSIGNED, subject, NO_TOKEN, rbacManager.roleName(role));
    }

    function assignRole(address subject, RBACManager.Role role) external whenNotPaused {
        rbacManager.assignRole(msg.sender, subject, role);
        _audit(AuditAction.ROLE_ASSIGNED, subject, NO_TOKEN, rbacManager.roleName(role));
    }

    function revokeRole(address subject) external whenNotPausedOrAdmin {
        RBACManager.Role role = rbacManager.getRoleInfo(subject).role;
        rbacManager.revokeRole(msg.sender, subject);
        _audit(
            AuditAction.ROLE_REVOKED,
            subject,
            NO_TOKEN,
            string.concat(rbacManager.roleName(role), " revoked")
        );
    }

    /**
     * @dev After a DID's key is rotated or recovered, moves the role held by the old
     *      (retired) controller to the DID's current controller. Anyone may call it, since
     *      the destination is fixed by DIDRegistry; normally the new controller does.
     */
    function reclaimRole(address oldController) external {
        address identity = didRegistry.retiredFrom(oldController);
        require(identity != address(0), "PlatformCore: not a retired controller");
        address newController = didRegistry.controllerOf(identity);
        RBACManager.Role role = rbacManager.getRoleInfo(oldController).role;
        rbacManager.moveRole(oldController, newController);
        _audit(
            AuditAction.ROLE_MOVED,
            newController,
            NO_TOKEN,
            string.concat(rbacManager.roleName(role), " moved from retired key")
        );
    }

    // ---------------------------------------------------------------------
    // Admin handover (Phase 2), now through the facade so it is audited
    // ---------------------------------------------------------------------

    function beginAdminTransfer(address newAdmin) external {
        rbacManager.beginAdminTransfer(msg.sender, newAdmin);
        _audit(AuditAction.ADMIN_TRANSFER_STARTED, newAdmin, NO_TOKEN, "Admin handover started");
    }

    function cancelAdminTransfer() external {
        address canceled = rbacManager.pendingAdmin();
        rbacManager.cancelAdminTransfer(msg.sender);
        _audit(AuditAction.ADMIN_TRANSFER_CANCELED, canceled, NO_TOKEN, "Admin handover canceled");
    }

    function acceptAdminTransfer() external {
        address previous = rbacManager.acceptAdminTransfer(msg.sender);
        _audit(
            AuditAction.ADMIN_TRANSFERRED,
            msg.sender,
            NO_TOKEN,
            string.concat("Admin seat taken over from ", _toHex(previous))
        );
    }

    // ---------------------------------------------------------------------
    // Credentials and assets
    // ---------------------------------------------------------------------

    /// @dev Mints a soulbound credential. `cid` is the IPFS CID of its metadata and
    ///      `contentHash` the keccak256 of that metadata; no names go on-chain.
    function mintCredential(address to, string calldata cid, bytes32 contentHash)
        external
        whenNotPaused
        onlyManager
        returns (uint256 tokenId)
    {
        tokenId = _mint(to, AssetNFT.TokenType.CREDENTIAL, cid, contentHash);
        _audit(AuditAction.CREDENTIAL_MINTED, to, tokenId, cid);
    }

    /// @dev Mints a company asset, transferable only with Manager approval.
    function mintAsset(address to, string calldata cid, bytes32 contentHash)
        external
        whenNotPaused
        onlyManager
        returns (uint256 tokenId)
    {
        tokenId = _mint(to, AssetNFT.TokenType.ASSET, cid, contentHash);
        _audit(AuditAction.ASSET_MINTED, to, tokenId, cid);
    }

    /// @dev The owner of an ASSET token asks to move it to another active DID.
    function requestTransfer(uint256 tokenId, address to) external whenNotPaused {
        require(didRegistry.hasDID(msg.sender), "PlatformCore: caller has no active DID");
        require(didRegistry.hasDID(to), "PlatformCore: recipient must have a DID");
        assetNFT.requestTransfer(msg.sender, tokenId, to);
        _audit(AuditAction.TRANSFER_REQUESTED, to, tokenId, "Transfer requested by owner");
    }

    function cancelTransfer(uint256 tokenId) external whenNotPaused {
        address to = assetNFT.cancelTransfer(msg.sender, tokenId);
        _audit(AuditAction.TRANSFER_CANCELED, to, tokenId, "Transfer request canceled");
    }

    /// @dev A Manager or the Admin approves the owner's pending request; the token moves.
    ///      Nobody approves a request for a token they own themselves.
    function approveTransfer(uint256 tokenId) external whenNotPaused onlyManager {
        require(assetNFT.ownerOf(tokenId) != msg.sender, "PlatformCore: cannot approve own transfer");
        address to = assetNFT.pendingTransfer(tokenId);
        require(to != address(0), "PlatformCore: no pending transfer");
        require(didRegistry.hasDID(to), "PlatformCore: recipient must have a DID");
        assetNFT.approveTransfer(tokenId, msg.sender);
        _audit(AuditAction.TRANSFER_APPROVED, to, tokenId, "Transfer approved and completed");
    }

    /// @dev Flags a token as revoked. It is never burned, so its history stays.
    function revokeToken(uint256 tokenId) external whenNotPausedOrAdmin onlyManager {
        address owner = assetNFT.ownerOf(tokenId);
        assetNFT.revoke(tokenId, msg.sender);
        _audit(AuditAction.TOKEN_REVOKED, owner, tokenId, "Token revoked");
    }

    // ---------------------------------------------------------------------
    // Verifiable Credentials (Phase 4)
    // ---------------------------------------------------------------------

    /**
     * @dev Anchors an issued W3C Verifiable Credential. `credentialHash` is keccak256 of the
     *      credential's canonical JSON without its proof; `subject` is the holder's current
     *      key. The caller is the issuer: it must be a Manager or the Admin with an active
     *      DID, and its key must be the one that signed the credential's EIP-712 proof. The
     *      AuditEntry carries the hash in `details`, so the trail links to the credential
     *      without revealing any claim.
     */
    function anchorCredential(bytes32 credentialHash, address subject) external whenNotPaused onlyManager {
        require(didRegistry.hasDID(msg.sender), "PlatformCore: issuer has no active DID");
        require(didRegistry.hasDID(subject), "PlatformCore: subject must have a DID");
        credentialRegistry.anchor(
            credentialHash,
            didRegistry.identityOf(msg.sender),
            msg.sender,
            didRegistry.identityOf(subject)
        );
        _audit(AuditAction.VC_ANCHORED, subject, NO_TOKEN, _bytes32ToHex(credentialHash));
    }

    /// @dev Revokes an anchored credential for good. Like revokeToken, any Manager or the
    ///      Admin may do it, so a credential can be withdrawn even if its issuer has left.
    function revokeCredential(bytes32 credentialHash) external whenNotPausedOrAdmin onlyManager {
        CredentialRegistry.Record memory r = credentialRegistry.getRecord(credentialHash);
        credentialRegistry.revoke(credentialHash, msg.sender);
        address holder = didRegistry.controllerOf(r.subject);
        _auditWithDid(
            AuditAction.VC_REVOKED,
            msg.sender,
            holder,
            NO_TOKEN,
            didRegistry.getDIDDocument(holder).did,
            _bytes32ToHex(credentialHash)
        );
    }

    // ---------------------------------------------------------------------
    // Pause
    // ---------------------------------------------------------------------

    function pause() external onlyAdmin {
        _pause();
        _audit(AuditAction.PLATFORM_PAUSED, msg.sender, NO_TOKEN, "Platform paused");
    }

    function unpause() external onlyAdmin {
        _unpause();
        _audit(AuditAction.PLATFORM_UNPAUSED, msg.sender, NO_TOKEN, "Platform unpaused");
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    function getAssetsByOwner(address owner) external view returns (uint256[] memory) {
        return assetNFT.tokensOfOwner(owner);
    }

    /// @dev DID of a token's current owner, read live from DIDRegistry ("" if none).
    function ownerDIDOf(uint256 tokenId) external view returns (string memory) {
        return _didOf(assetNFT.ownerOf(tokenId));
    }

    // ---------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------

    function _mint(
        address to,
        AssetNFT.TokenType tokenType,
        string calldata cid,
        bytes32 contentHash
    ) internal returns (uint256) {
        require(didRegistry.hasDID(to), "PlatformCore: recipient must have a DID");
        return assetNFT.mint(to, tokenType, cid, contentHash, msg.sender);
    }

    function _isManagerOrAdmin(address account) internal view returns (bool) {
        return rbacManager.isAdmin(account)
            || rbacManager.hasActiveRole(account, RBACManager.Role.MANAGER);
    }

    function _didOf(address account) internal view returns (string memory) {
        return didRegistry.getDIDDocument(account).did;
    }

    function _audit(AuditAction action, address subject, uint256 tokenId, string memory details)
        internal
    {
        _auditWithDid(action, msg.sender, subject, tokenId, _didOf(subject), details);
    }

    function _auditWithDid(
        AuditAction action,
        address actor,
        address subject,
        uint256 tokenId,
        string memory did,
        string memory details
    ) internal {
        emit AuditEntry(_auditCounter++, action, actor, subject, tokenId, did, details, block.timestamp);
    }

    function _toHex(address account) internal pure returns (string memory) {
        return _hex(abi.encodePacked(account));
    }

    function _bytes32ToHex(bytes32 value) internal pure returns (string memory) {
        return _hex(abi.encodePacked(value));
    }

    function _hex(bytes memory data) internal pure returns (string memory) {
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
