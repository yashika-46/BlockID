// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "./DIDRegistry.sol";

/**
 * @title RBACManager
 * @dev Role-Based Access Control tied to DID-registered addresses.
 *      Roles: ADMIN(0), MANAGER(1), AUDITOR(2), USER(3)
 *
 *      There is exactly one ADMIN at any time (`admin`). It starts as the deployer and can
 *      only change through a two-step, delayed handover:
 *        1. the current admin calls beginAdminTransfer(newAdmin);
 *        2. after `adminTransferDelay` seconds, newAdmin calls acceptAdminTransfer().
 *      The intended new admin is a Safe 2-of-3 multisig, so after the handover every admin
 *      action needs two owner signatures. The ADMIN role can never be granted through
 *      assignRole, and the admin can never be revoked or demoted, so the platform can
 *      never be left without an admin.
 *
 *      Roles held by an address whose DID key was rotated or recovered away ("retired")
 *      are ignored, and can be moved to the DID's new controller with moveRole.
 */
contract RBACManager {
    enum Role { ADMIN, MANAGER, AUDITOR, USER, NONE }

    struct RoleInfo {
        Role role;
        uint256 assignedAt;
        address assignedBy;
        bool active;
    }

    DIDRegistry public immutable didRegistry;
    uint256 public immutable adminTransferDelay;

    mapping(address => RoleInfo) private _roles;

    address public deployer;
    address public authorizedOrchestrator;

    /// @dev The single ADMIN.
    address public admin;
    /// @dev Address that may accept the admin role, or zero.
    address public pendingAdmin;
    /// @dev Earliest timestamp at which pendingAdmin may accept.
    uint256 public pendingAdminAcceptAfter;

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
    event AdminTransferStarted(
        address indexed currentAdmin,
        address indexed newAdmin,
        uint256 acceptAfter
    );
    event AdminTransferCanceled(address indexed currentAdmin, address indexed canceledAdmin);
    event AdminTransferred(address indexed previousAdmin, address indexed newAdmin, uint256 timestamp);
    event RoleMoved(
        address indexed from,
        address indexed to,
        string did,
        Role role,
        uint256 timestamp
    );

    modifier onlyAdmin() {
        require(
            msg.sender == authorizedOrchestrator || _isAdmin(msg.sender),
            "RBACManager: caller is not an admin"
        );
        _;
    }

    modifier onlyCurrentAdmin() {
        require(_isAdmin(msg.sender), "RBACManager: caller is not the admin");
        _;
    }

    modifier onlyOrchestrator() {
        require(
            authorizedOrchestrator != address(0) && msg.sender == authorizedOrchestrator,
            "RBACManager: caller is not the orchestrator"
        );
        _;
    }

    /// @dev One-time authorization of PlatformCore so the UI can assign roles through it.
    function setOrchestrator(address orchestrator) external onlyAdmin {
        require(authorizedOrchestrator == address(0), "RBACManager: orchestrator already set");
        require(orchestrator != address(0), "RBACManager: zero orchestrator");
        authorizedOrchestrator = orchestrator;
        emit OrchestratorSet(orchestrator);
    }

    constructor(address didRegistryAddress, uint256 adminTransferDelaySeconds) {
        didRegistry = DIDRegistry(didRegistryAddress);
        adminTransferDelay = adminTransferDelaySeconds;
        deployer = msg.sender;
        admin = msg.sender;
        _roles[msg.sender] = RoleInfo({
            role: Role.ADMIN,
            assignedAt: block.timestamp,
            assignedBy: msg.sender,
            active: true
        });
        emit RoleAssigned(msg.sender, "bootstrap", Role.ADMIN, msg.sender, block.timestamp);
    }

    // ---------------------------------------------------------------------
    // Roles
    // ---------------------------------------------------------------------

    function assignRole(address subject, Role role) external onlyAdmin {
        require(subject != address(0), "RBACManager: zero address");
        require(role != Role.NONE, "RBACManager: cannot assign NONE");
        require(role != Role.ADMIN, "RBACManager: ADMIN only via admin transfer");
        require(subject != admin, "RBACManager: cannot change the admin's role");
        require(
            didRegistry.hasDID(subject),
            "RBACManager: subject must have a registered DID"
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
        require(subject != admin, "RBACManager: cannot revoke the admin");
        require(_roles[subject].active, "RBACManager: subject has no active role");

        Role oldRole = _roles[subject].role;
        string memory did = "";
        if (didRegistry.hasDID(subject)) {
            did = didRegistry.getDIDDocument(subject).did;
        }
        _roles[subject].active = false;

        emit RoleRevoked(subject, did, oldRole, msg.sender, block.timestamp);
    }

    /**
     * @dev Moves the role of a retired DID controller to the DID's current controller,
     *      after rotateKey or guardian recovery. Checked entirely against DIDRegistry, so
     *      the role can only ever go to whoever controls the same DID now.
     */
    function moveRole(address from, address to) external onlyOrchestrator {
        address identity = didRegistry.retiredFrom(from);
        require(identity != address(0), "RBACManager: source is not a retired controller");
        require(didRegistry.hasDID(to), "RBACManager: target has no active DID");
        require(didRegistry.identityOf(to) == identity, "RBACManager: target does not control that DID");
        require(_roles[from].active, "RBACManager: source has no active role");
        require(!_roles[to].active, "RBACManager: target already has a role");

        RoleInfo memory info = _roles[from];
        _roles[from].active = false;
        _roles[to] = RoleInfo({
            role: info.role,
            assignedAt: block.timestamp,
            assignedBy: info.assignedBy,
            active: true
        });
        if (from == admin) {
            admin = to;
            emit AdminTransferred(from, to, block.timestamp);
        }

        emit RoleMoved(from, to, didRegistry.getDIDDocument(to).did, info.role, block.timestamp);
    }

    // ---------------------------------------------------------------------
    // Two-step delayed admin handover
    // ---------------------------------------------------------------------

    function beginAdminTransfer(address newAdmin) external onlyCurrentAdmin {
        require(newAdmin != address(0), "RBACManager: zero admin");
        require(newAdmin != admin, "RBACManager: already the admin");
        pendingAdmin = newAdmin;
        pendingAdminAcceptAfter = block.timestamp + adminTransferDelay;
        emit AdminTransferStarted(admin, newAdmin, pendingAdminAcceptAfter);
    }

    function cancelAdminTransfer() external onlyCurrentAdmin {
        require(pendingAdmin != address(0), "RBACManager: no pending transfer");
        address canceled = pendingAdmin;
        pendingAdmin = address(0);
        pendingAdminAcceptAfter = 0;
        emit AdminTransferCanceled(admin, canceled);
    }

    function acceptAdminTransfer() external {
        require(
            pendingAdmin != address(0) && msg.sender == pendingAdmin,
            "RBACManager: caller is not the pending admin"
        );
        require(block.timestamp >= pendingAdminAcceptAfter, "RBACManager: admin transfer delay not over");
        require(didRegistry.hasDID(msg.sender), "RBACManager: new admin must have a registered DID");

        address previous = admin;
        string memory previousDid = didRegistry.hasDID(previous)
            ? didRegistry.getDIDDocument(previous).did
            : "";
        _roles[previous].active = false;
        emit RoleRevoked(previous, previousDid, Role.ADMIN, msg.sender, block.timestamp);

        // Any role the new admin held before is replaced by ADMIN.
        _roles[msg.sender] = RoleInfo({
            role: Role.ADMIN,
            assignedAt: block.timestamp,
            assignedBy: previous,
            active: true
        });
        admin = msg.sender;
        pendingAdmin = address(0);
        pendingAdminAcceptAfter = 0;

        emit RoleAssigned(
            msg.sender,
            didRegistry.getDIDDocument(msg.sender).did,
            Role.ADMIN,
            previous,
            block.timestamp
        );
        emit AdminTransferred(previous, msg.sender, block.timestamp);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    function getRole(address subject) external view returns (Role) {
        if (!_effective(subject)) return Role.NONE;
        return _roles[subject].role;
    }

    function getRoleInfo(address subject) external view returns (RoleInfo memory) {
        return _roles[subject];
    }

    function hasRole(address subject, Role role) external view returns (bool) {
        return _effective(subject) && _roles[subject].role == role;
    }

    function isAdmin(address subject) external view returns (bool) {
        return _isAdmin(subject);
    }

    function roleName(Role role) external pure returns (string memory) {
        if (role == Role.ADMIN) return "ADMIN";
        if (role == Role.MANAGER) return "MANAGER";
        if (role == Role.AUDITOR) return "AUDITOR";
        if (role == Role.USER) return "USER";
        return "NONE";
    }

    function _isAdmin(address subject) internal view returns (bool) {
        return subject == admin && _effective(subject);
    }

    /// @dev A role counts only while it is active and its holder's key is not retired.
    function _effective(address subject) internal view returns (bool) {
        return _roles[subject].active && !didRegistry.isRetired(subject);
    }
}
