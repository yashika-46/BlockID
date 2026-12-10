// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "./DIDRegistry.sol";
import "./RBACManager.sol";
import "./AssetNFT.sol";

/**
 * @title PlatformCore
 * @dev Orchestrator contract. Ties DID + RBAC + NFT into single entry points.
 *      Emits unified AuditEntry events for the full audit trail.
 */
contract PlatformCore {
    DIDRegistry public immutable didRegistry;
    RBACManager public immutable rbacManager;
    AssetNFT public immutable assetNFT;

    enum AuditAction {
        DID_REGISTERED,
        DID_UPDATED,
        DID_REVOKED,
        ROLE_ASSIGNED,
        ROLE_REVOKED,
        ASSET_MINTED,
        ASSET_ALLOCATED,
        ASSET_TRANSFERRED,
        ASSET_REVOKED,
        ROLE_MOVED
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
        require(
            rbacManager.isAdmin(msg.sender),
            "PlatformCore: caller is not ADMIN"
        );
        _;
    }

    modifier onlyMinter() {
        RBACManager.Role role = rbacManager.getRole(msg.sender);
        require(
            role == RBACManager.Role.ADMIN || role == RBACManager.Role.MANAGER,
            "PlatformCore: caller is not ADMIN or MANAGER"
        );
        _;
    }

    constructor(
        address _didRegistry,
        address _rbacManager,
        address _assetNFT
    ) {
        didRegistry = DIDRegistry(_didRegistry);
        rbacManager = RBACManager(_rbacManager);
        assetNFT = AssetNFT(_assetNFT);
    }

    function registerIdentity(
        string calldata publicKey,
        string calldata serviceEndpoint
    ) external {
        // Register for the caller, not for PlatformCore: registerDID would see
        // msg.sender == PlatformCore, so use the registrar path with the real caller.
        didRegistry.registerDIDFor(msg.sender, publicKey, serviceEndpoint);
        string memory did = didRegistry.getDIDDocument(msg.sender).did;
        _audit(
            AuditAction.DID_REGISTERED,
            msg.sender,
            msg.sender,
            type(uint256).max,
            did,
            "Identity registered"
        );
    }

    /// @dev Admin onboarding: registers a DID (if needed) and assigns a role in one transaction.
    function onboardUser(
        address subject,
        RBACManager.Role role,
        string calldata publicKey,
        string calldata serviceEndpoint
    ) external onlyAdmin {
        require(subject != address(0), "PlatformCore: zero subject");
        require(role != RBACManager.Role.NONE, "PlatformCore: cannot onboard with NONE role");

        if (!didRegistry.hasDID(subject)) {
            didRegistry.registerDIDFor(subject, publicKey, serviceEndpoint);
            string memory newDid = didRegistry.getDIDDocument(subject).did;
            _audit(
                AuditAction.DID_REGISTERED,
                msg.sender,
                subject,
                type(uint256).max,
                newDid,
                "Identity registered by admin"
            );
        }

        rbacManager.assignRole(subject, role);
        string memory did = didRegistry.getDIDDocument(subject).did;
        _audit(
            AuditAction.ROLE_ASSIGNED,
            msg.sender,
            subject,
            type(uint256).max,
            did,
            rbacManager.roleName(role)
        );
    }

    function assignRole(address subject, RBACManager.Role role) external onlyAdmin {
        rbacManager.assignRole(subject, role);
        string memory did = didRegistry.getDIDDocument(subject).did;
        string memory rName = rbacManager.roleName(role);
        _audit(
            AuditAction.ROLE_ASSIGNED,
            msg.sender,
            subject,
            type(uint256).max,
            did,
            rName
        );
    }

    function revokeRole(address subject) external onlyAdmin {
        string memory did = "";
        if (didRegistry.hasDID(subject)) {
            did = didRegistry.getDIDDocument(subject).did;
        }
        rbacManager.revokeRole(subject);
        _audit(
            AuditAction.ROLE_REVOKED,
            msg.sender,
            subject,
            type(uint256).max,
            did,
            "Role revoked"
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
            msg.sender,
            newController,
            type(uint256).max,
            didRegistry.getDIDDocument(newController).did,
            string(abi.encodePacked(rbacManager.roleName(role), " moved from retired key"))
        );
    }

    function mintAndAllocateAsset(
        address to,
        string calldata name,
        string calldata description,
        string calldata assetType,
        string calldata tokenURI_
    ) external onlyMinter returns (uint256 tokenId) {
        require(didRegistry.hasDID(to), "PlatformCore: recipient must have a DID");
        string memory ownerDID = didRegistry.getDIDDocument(to).did;

        tokenId = assetNFT.mintAsset(
            to,
            name,
            description,
            assetType,
            ownerDID,
            tokenURI_
        );

        _audit(
            AuditAction.ASSET_MINTED,
            msg.sender,
            to,
            tokenId,
            ownerDID,
            name
        );
        _audit(
            AuditAction.ASSET_ALLOCATED,
            msg.sender,
            to,
            tokenId,
            ownerDID,
            string(abi.encodePacked("Allocated to ", ownerDID))
        );
    }

    function transferAsset(
        uint256 tokenId,
        address to
    ) external {
        require(didRegistry.hasDID(to), "PlatformCore: recipient must have a DID");
        string memory newOwnerDID = didRegistry.getDIDDocument(to).did;

        // Ownership (or ADMIN) is checked inside AssetNFT against the original caller.
        assetNFT.transferAssetFor(msg.sender, tokenId, to, newOwnerDID);

        _audit(
            AuditAction.ASSET_TRANSFERRED,
            msg.sender,
            to,
            tokenId,
            newOwnerDID,
            "Ownership transferred"
        );
    }

    function revokeAsset(uint256 tokenId) external onlyAdmin {
        AssetNFT.AssetMetadata memory meta = assetNFT.getAssetMetadata(tokenId);
        assetNFT.revokeAsset(tokenId);
        _audit(
            AuditAction.ASSET_REVOKED,
            msg.sender,
            address(0),
            tokenId,
            meta.ownerDID,
            "Asset revoked"
        );
    }

    function getAssetsByOwner(address owner)
        external
        view
        returns (uint256[] memory)
    {
        return assetNFT.tokensOfOwner(owner);
    }

    function _audit(
        AuditAction action,
        address actor,
        address subject,
        uint256 tokenId,
        string memory did,
        string memory details
    ) internal {
        emit AuditEntry(
            _auditCounter++,
            action,
            actor,
            subject,
            tokenId,
            did,
            details,
            block.timestamp
        );
    }
}
