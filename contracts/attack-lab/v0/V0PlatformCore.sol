// ATTACK LAB ONLY. NEVER DEPLOY.
// Verbatim copy of contracts/PlatformCore.sol from the original commit e40dd55 (before Phase 0),
// with contract names (and so revert strings) prefixed V0 so it compiles beside the fixed contracts. Used only by
// scripts/phase5/attack-demos.js to show each attack working on the original code.
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "./V0DIDRegistry.sol";
import "./V0RBACManager.sol";
import "./V0AssetNFT.sol";

/**
 * @title V0PlatformCore
 * @dev Orchestrator contract. Ties DID + RBAC + NFT into single entry points.
 *      Emits unified AuditEntry events for the full audit trail.
 */
contract V0PlatformCore {
    V0DIDRegistry public immutable didRegistry;
    V0RBACManager public immutable rbacManager;
    V0AssetNFT public immutable assetNFT;

    enum AuditAction {
        DID_REGISTERED,
        DID_UPDATED,
        DID_REVOKED,
        ROLE_ASSIGNED,
        ROLE_REVOKED,
        ASSET_MINTED,
        ASSET_ALLOCATED,
        ASSET_TRANSFERRED,
        ASSET_REVOKED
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
            "V0PlatformCore: caller is not ADMIN"
        );
        _;
    }

    modifier onlyMinter() {
        V0RBACManager.Role role = rbacManager.getRole(msg.sender);
        require(
            role == V0RBACManager.Role.ADMIN || role == V0RBACManager.Role.MANAGER,
            "V0PlatformCore: caller is not ADMIN or MANAGER"
        );
        _;
    }

    constructor(
        address _didRegistry,
        address _rbacManager,
        address _assetNFT
    ) {
        didRegistry = V0DIDRegistry(_didRegistry);
        rbacManager = V0RBACManager(_rbacManager);
        assetNFT = V0AssetNFT(_assetNFT);
    }

    function registerIdentity(
        string calldata publicKey,
        string calldata serviceEndpoint
    ) external {
        didRegistry.registerDID(publicKey, serviceEndpoint);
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
        V0RBACManager.Role role,
        string calldata publicKey,
        string calldata serviceEndpoint
    ) external onlyAdmin {
        require(subject != address(0), "V0PlatformCore: zero subject");
        require(role != V0RBACManager.Role.NONE, "V0PlatformCore: cannot onboard with NONE role");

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

    function assignRole(address subject, V0RBACManager.Role role) external onlyAdmin {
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

    function mintAndAllocateAsset(
        address to,
        string calldata name,
        string calldata description,
        string calldata assetType,
        string calldata tokenURI_
    ) external onlyMinter returns (uint256 tokenId) {
        require(didRegistry.hasDID(to), "V0PlatformCore: recipient must have a DID");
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
        require(didRegistry.hasDID(to), "V0PlatformCore: recipient must have a DID");
        string memory newOwnerDID = didRegistry.getDIDDocument(to).did;

        assetNFT.transferAsset(tokenId, to, newOwnerDID);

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
        V0AssetNFT.AssetMetadata memory meta = assetNFT.getAssetMetadata(tokenId);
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
