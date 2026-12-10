// ATTACK LAB ONLY. NEVER DEPLOY.
// Verbatim copy of contracts/RBACManager.sol from the original commit e40dd55 (before Phase 0),
// with contract names (and so revert strings) prefixed V0 so it compiles beside the fixed contracts. Used only by
// scripts/phase5/attack-demos.js to show each attack working on the original code.
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "./V0DIDRegistry.sol";

/**
 * @title V0RBACManager
 * @dev Role-Based Access Control tied to DID-registered addresses.
 *      Roles: ADMIN(0), MANAGER(1), AUDITOR(2), USER(3)
 *      Only ADMINs can grant/revoke roles.
 */
contract V0RBACManager {
    enum Role { ADMIN, MANAGER, AUDITOR, USER, NONE }

    struct RoleInfo {
        Role role;
        uint256 assignedAt;
        address assignedBy;
        bool active;
    }

    V0DIDRegistry public immutable didRegistry;

    mapping(address => RoleInfo) private _roles;

    address public deployer;
    address public authorizedOrchestrator;

    event OrchestratorSet(address indexed orchestrator);
    event RoleAssigned(
        address indexed subject,
        string did,
        Role role,
        address indexed assignedBy,
        uint256 timestamp
    );
    event RoleRevoked(
        address indexed subject,
        string did,
        Role role,
        address indexed revokedBy,
        uint256 timestamp
    );

    modifier onlyAdmin() {
        require(
            msg.sender == authorizedOrchestrator ||
                (_roles[msg.sender].active && _roles[msg.sender].role == Role.ADMIN),
            "V0RBACManager: caller is not an admin"
        );
        _;
    }

    /// @dev One-time authorization of V0PlatformCore so the UI can assign roles through it.
    function setOrchestrator(address orchestrator) external onlyAdmin {
        require(authorizedOrchestrator == address(0), "V0RBACManager: orchestrator already set");
        require(orchestrator != address(0), "V0RBACManager: zero orchestrator");
        authorizedOrchestrator = orchestrator;
        emit OrchestratorSet(orchestrator);
    }

    constructor(address didRegistryAddress) {
        didRegistry = V0DIDRegistry(didRegistryAddress);
        deployer = msg.sender;
        _roles[msg.sender] = RoleInfo({
            role: Role.ADMIN,
            assignedAt: block.timestamp,
            assignedBy: msg.sender,
            active: true
        });
        emit RoleAssigned(msg.sender, "bootstrap", Role.ADMIN, msg.sender, block.timestamp);
    }

    function assignRole(address subject, Role role) external onlyAdmin {
        require(subject != address(0), "V0RBACManager: zero address");
        require(role != Role.NONE, "V0RBACManager: cannot assign NONE");
        require(
            didRegistry.hasDID(subject),
            "V0RBACManager: subject must have a registered DID"
        );

        string memory did = didRegistry.getDIDDocument(subject).did;
        _roles[subject] = RoleInfo({
            role: role,
            assignedAt: block.timestamp,
            assignedBy: msg.sender,
            active: true
        });

        emit RoleAssigned(subject, did, role, msg.sender, block.timestamp);
    }

    function revokeRole(address subject) external onlyAdmin {
        require(subject != msg.sender, "V0RBACManager: cannot revoke own admin role");
        require(_roles[subject].active, "V0RBACManager: subject has no active role");

        Role oldRole = _roles[subject].role;
        string memory did = "";
        if (didRegistry.hasDID(subject)) {
            did = didRegistry.getDIDDocument(subject).did;
        }
        _roles[subject].active = false;

        emit RoleRevoked(subject, did, oldRole, msg.sender, block.timestamp);
    }

    function getRole(address subject) external view returns (Role) {
        if (!_roles[subject].active) return Role.NONE;
        return _roles[subject].role;
    }

    function getRoleInfo(address subject) external view returns (RoleInfo memory) {
        return _roles[subject];
    }

    function hasRole(address subject, Role role) external view returns (bool) {
        return _roles[subject].active && _roles[subject].role == role;
    }

    function isAdmin(address subject) external view returns (bool) {
        return _roles[subject].active && _roles[subject].role == Role.ADMIN;
    }

    function roleName(Role role) external pure returns (string memory) {
        if (role == Role.ADMIN) return "ADMIN";
        if (role == Role.MANAGER) return "MANAGER";
        if (role == Role.AUDITOR) return "AUDITOR";
        if (role == Role.USER) return "USER";
        return "NONE";
    }
}
