// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@openzeppelin/contracts/utils/structs/EnumerableSet.sol";
import "./DIDRegistry.sol";

/**
 * @title RBACManager
 * @dev Role-Based Access Control tied to DID-registered addresses.
 *      Roles: ADMIN(0), MANAGER(1), AUDITOR(2), USER(3); one role per address.
 *
 *      Who may grant or revoke what (the permission matrix):
 *        - the ADMIN grants and revokes MANAGER, AUDITOR and USER;
 *        - a MANAGER grants and revokes USER only, and cannot touch an address that holds
 *          any other role (so a manager can never demote another manager or an auditor);
 *        - nobody grants ADMIN: it only moves through the two-step delayed handover.
 *
 *      There is exactly one ADMIN at any time (`admin`). It starts as the deployer and can
 *      only change through a two-step, delayed handover:
 *        1. the current admin calls beginAdminTransfer(newAdmin);
 *        2. after `adminTransferDelay` seconds, newAdmin calls acceptAdminTransfer().
 *      The intended new admin is a Safe 2-of-3 multisig, so after the handover every admin
 *      action needs two owner signatures. The admin can never be revoked or demoted, so the
 *      platform can never be left without an admin.
 *
 *      A role counts (hasActiveRole / getRole) only while:
 *        - it is active,
 *        - its holder's key is not retired (rotated or recovered away), and
 *        - for MANAGER, AUDITOR and USER, its holder still controls an active DID, so
 *          revoking a DID switches its role off at once.
 *
 *      Every state-changing function is onlyCore: PlatformCore passes in the real caller and
 *      writes one AuditEntry per action. A direct call from any other address reverts.
 */
contract RBACManager {
    using EnumerableSet for EnumerableSet.AddressSet;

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
    /// @dev Addresses holding each role (active flag set), indexed by Role.
    EnumerableSet.AddressSet[4] private _members;

    /// @dev The deployer; its only power is the one-time setCore call.
    address public immutable deployer;
    /// @dev PlatformCore, the only address allowed to change state.
    address public core;

    /// @dev The single ADMIN.
    address public admin;
    /// @dev Address that may accept the admin role, or zero.
    address public pendingAdmin;
    /// @dev Earliest timestamp at which pendingAdmin may accept.
    uint256 public pendingAdminAcceptAfter;

    event CoreSet(address indexed core);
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

    modifier onlyCore() {
        require(core != address(0) && msg.sender == core, "RBACManager: caller is not PlatformCore");
        _;
    }

    modifier onlyCurrentAdmin(address caller) {
        require(_isAdmin(caller), "RBACManager: caller is not the admin");
        _;
    }

    constructor(address didRegistryAddress, uint256 adminTransferDelaySeconds) {
        didRegistry = DIDRegistry(didRegistryAddress);
        adminTransferDelay = adminTransferDelaySeconds;
        deployer = msg.sender;
        admin = msg.sender;
        _setRole(msg.sender, Role.ADMIN, msg.sender);
        emit RoleAssigned(msg.sender, "bootstrap", Role.ADMIN, msg.sender, block.timestamp);
    }

    /// @dev One-time wiring of PlatformCore, done by the deploy script right after deploy.
    function setCore(address core_) external {
        require(msg.sender == deployer, "RBACManager: caller is not deployer");
        require(core == address(0), "RBACManager: core already set");
        require(core_ != address(0), "RBACManager: zero core");
        core = core_;
        emit CoreSet(core_);
    }

    // ---------------------------------------------------------------------
    // Roles
    // ---------------------------------------------------------------------

    /// @dev `actor` gives `subject` the role `role`, if the permission matrix allows it.
    function assignRole(address actor, address subject, Role role) external onlyCore {
        require(subject != address(0), "RBACManager: zero address");
        require(role != Role.NONE, "RBACManager: cannot assign NONE");
        require(role != Role.ADMIN, "RBACManager: ADMIN only via admin transfer");
        require(subject != admin, "RBACManager: cannot change the admin's role");
        require(canManageRole(actor, role), "RBACManager: caller cannot grant this role");
        require(_canTouch(actor, subject), "RBACManager: caller cannot change this account's role");
        require(
            didRegistry.hasDID(subject),
            "RBACManager: subject must have a registered DID"
        );

        _setRole(subject, role, actor);
        emit RoleAssigned(subject, didRegistry.getDIDDocument(subject).did, role, actor, block.timestamp);
    }

    /// @dev `actor` removes `subject`'s role, if the permission matrix allows it.
    function revokeRole(address actor, address subject) external onlyCore {
        require(subject != admin, "RBACManager: cannot revoke the admin");
        require(_roles[subject].active, "RBACManager: subject has no active role");
        Role oldRole = _roles[subject].role;
        require(canManageRole(actor, oldRole), "RBACManager: caller cannot revoke this role");
        require(_canTouch(actor, subject), "RBACManager: caller cannot change this account's role");

        string memory did = "";
        if (didRegistry.hasDID(subject)) {
            did = didRegistry.getDIDDocument(subject).did;
        }
        _clearRole(subject);

        emit RoleRevoked(subject, did, oldRole, actor, block.timestamp);
    }

    /**
     * @dev Moves the role of a retired DID controller to the DID's current controller,
     *      after rotateKey or guardian recovery. Checked entirely against DIDRegistry, so
     *      the role can only ever go to whoever controls the same DID now.
     */
    function moveRole(address from, address to) external onlyCore {
        address identity = didRegistry.retiredFrom(from);
        require(identity != address(0), "RBACManager: source is not a retired controller");
        require(didRegistry.hasDID(to), "RBACManager: target has no active DID");
        require(didRegistry.identityOf(to) == identity, "RBACManager: target does not control that DID");
        require(_roles[from].active, "RBACManager: source has no active role");
        require(!_roles[to].active, "RBACManager: target already has a role");

        RoleInfo memory info = _roles[from];
        _clearRole(from);
        _setRole(to, info.role, info.assignedBy);
        if (from == admin) {
            admin = to;
            emit AdminTransferred(from, to, block.timestamp);
        }

        emit RoleMoved(from, to, didRegistry.getDIDDocument(to).did, info.role, block.timestamp);
    }

    // ---------------------------------------------------------------------
    // Two-step delayed admin handover
    // ---------------------------------------------------------------------

    function beginAdminTransfer(address caller, address newAdmin)
        external
        onlyCore
        onlyCurrentAdmin(caller)
    {
        require(newAdmin != address(0), "RBACManager: zero admin");
        require(newAdmin != admin, "RBACManager: already the admin");
        pendingAdmin = newAdmin;
        pendingAdminAcceptAfter = block.timestamp + adminTransferDelay;
        emit AdminTransferStarted(admin, newAdmin, pendingAdminAcceptAfter);
    }

    function cancelAdminTransfer(address caller) external onlyCore onlyCurrentAdmin(caller) {
        require(pendingAdmin != address(0), "RBACManager: no pending transfer");
        address canceled = pendingAdmin;
        pendingAdmin = address(0);
        pendingAdminAcceptAfter = 0;
        emit AdminTransferCanceled(admin, canceled);
    }

    /// @dev `caller` (the pending admin) takes the admin seat; returns the previous admin.
    function acceptAdminTransfer(address caller) external onlyCore returns (address previous) {
        require(
            pendingAdmin != address(0) && caller == pendingAdmin,
            "RBACManager: caller is not the pending admin"
        );
        require(block.timestamp >= pendingAdminAcceptAfter, "RBACManager: admin transfer delay not over");
        require(didRegistry.hasDID(caller), "RBACManager: new admin must have a registered DID");

        previous = admin;
        string memory previousDid = didRegistry.hasDID(previous)
            ? didRegistry.getDIDDocument(previous).did
            : "";
        _clearRole(previous);
        emit RoleRevoked(previous, previousDid, Role.ADMIN, caller, block.timestamp);

        // Any role the new admin held before is replaced by ADMIN.
        if (_roles[caller].active) _clearRole(caller);
        _setRole(caller, Role.ADMIN, previous);
        admin = caller;
        pendingAdmin = address(0);
        pendingAdminAcceptAfter = 0;

        emit RoleAssigned(
            caller,
            didRegistry.getDIDDocument(caller).did,
            Role.ADMIN,
            previous,
            block.timestamp
        );
        emit AdminTransferred(previous, caller, block.timestamp);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    /// @dev The role that currently counts for `subject`, or NONE.
    function getRole(address subject) external view returns (Role) {
        if (!_effective(subject)) return Role.NONE;
        return _roles[subject].role;
    }

    function getRoleInfo(address subject) external view returns (RoleInfo memory) {
        return _roles[subject];
    }

    /// @dev True if `subject` holds `role` and it currently counts (see the contract notes).
    function hasActiveRole(address subject, Role role) public view returns (bool) {
        return role != Role.NONE && _effective(subject) && _roles[subject].role == role;
    }

    /// @dev Kept for older callers; same as hasActiveRole.
    function hasRole(address subject, Role role) external view returns (bool) {
        return hasActiveRole(subject, role);
    }

    function isAdmin(address subject) external view returns (bool) {
        return _isAdmin(subject);
    }

    /// @dev True if `actor` may grant and revoke `role` (the permission matrix).
    function canManageRole(address actor, Role role) public view returns (bool) {
        if (role == Role.ADMIN || role == Role.NONE) return false;
        if (_isAdmin(actor)) return true;
        return role == Role.USER && hasActiveRole(actor, Role.MANAGER);
    }

    /// @dev Every address holding `role` (active, whether or not it currently counts).
    function getRoleMembers(Role role) external view returns (address[] memory) {
        require(role != Role.NONE, "RBACManager: NONE has no members");
        return _members[uint8(role)].values();
    }

    function getRoleMemberCount(Role role) external view returns (uint256) {
        require(role != Role.NONE, "RBACManager: NONE has no members");
        return _members[uint8(role)].length();
    }

    function roleName(Role role) external pure returns (string memory) {
        if (role == Role.ADMIN) return "ADMIN";
        if (role == Role.MANAGER) return "MANAGER";
        if (role == Role.AUDITOR) return "AUDITOR";
        if (role == Role.USER) return "USER";
        return "NONE";
    }

    // ---------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------

    /// @dev The admin may change any non-admin account; a manager only accounts that hold
    ///      no role or the USER role.
    function _canTouch(address actor, address subject) internal view returns (bool) {
        if (_isAdmin(actor)) return true;
        RoleInfo storage info = _roles[subject];
        return !info.active || info.role == Role.USER;
    }

    function _setRole(address subject, Role role, address by) internal {
        _roles[subject] = RoleInfo({
            role: role,
            assignedAt: block.timestamp,
            assignedBy: by,
            active: true
        });
        // Replaces any earlier role, so drop it from its member list first.
        for (uint8 r = 0; r < 4; r++) _members[r].remove(subject);
        _members[uint8(role)].add(subject);
    }

    function _clearRole(address subject) internal {
        _roles[subject].active = false;
        _members[uint8(_roles[subject].role)].remove(subject);
    }

    function _isAdmin(address subject) internal view returns (bool) {
        return subject == admin && _roles[subject].active && !didRegistry.isRetired(subject);
    }

    /// @dev A role counts only while it is active, its holder's key is not retired, and
    ///      (except for the admin seat) its holder controls an active DID. The admin is
    ///      exempt from the DID check so the bootstrap deployer can act before registering,
    ///      and PlatformCore refuses to let the admin revoke its own DID.
    function _effective(address subject) internal view returns (bool) {
        RoleInfo storage info = _roles[subject];
        if (!info.active || didRegistry.isRetired(subject)) return false;
        if (subject == admin) return true;
        return didRegistry.hasDID(subject);
    }
}
