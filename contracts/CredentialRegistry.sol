// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/**
 * @title CredentialRegistry
 * @dev On-chain status list for W3C Verifiable Credentials (Phase 4).
 *
 *      A Verifiable Credential lives off-chain, with its holder. Only its hash is anchored
 *      here: keccak256 of the credential's canonical JSON (RFC 8785) without its proof. The
 *      chain then answers the two questions a verifier cannot answer from the document alone:
 *      "was this exact credential really issued on this platform, and by whom?" and "has it
 *      been revoked since?". No claim, name or personal data is ever stored.
 *
 *      Each record keeps the issuer and subject as DID identities (the address a DID is named
 *      after), so a later key rotation or guardian recovery does not orphan the credential,
 *      and the issuer's signing key at the time of issue, which the credential's EIP-712
 *      proof must recover to.
 *
 *      Like the other base contracts, every state-changing function is onlyCore: credentials
 *      are anchored and revoked only through PlatformCore, which checks the role and writes
 *      the AuditEntry. Records are never deleted; revocation is a flag with a timestamp.
 */
contract CredentialRegistry {
    struct Record {
        address issuer; // issuer's DID identity
        address issuerKey; // key that signed the credential (issuer's controller at issue)
        address subject; // holder's DID identity
        uint64 anchoredAt;
        uint64 revokedAt; // 0 while valid
        address revokedBy;
    }

    /// @dev The deployer; its only power is the one-time setCore call.
    address public immutable deployer;
    /// @dev PlatformCore, the only address allowed to change state.
    address public core;

    mapping(bytes32 => Record) private _records;
    uint256 public anchoredCount;

    event CoreSet(address indexed core);
    event CredentialAnchored(
        bytes32 indexed credentialHash,
        address indexed issuer,
        address indexed subject,
        address issuerKey,
        uint256 timestamp
    );
    event CredentialRevoked(bytes32 indexed credentialHash, address indexed revokedBy, uint256 timestamp);

    modifier onlyCore() {
        require(core != address(0) && msg.sender == core, "CredentialRegistry: caller is not PlatformCore");
        _;
    }

    constructor() {
        deployer = msg.sender;
    }

    /// @dev One-time wiring of PlatformCore, done by the deploy script right after deploy.
    function setCore(address core_) external {
        require(msg.sender == deployer, "CredentialRegistry: caller is not deployer");
        require(core == address(0), "CredentialRegistry: core already set");
        require(core_ != address(0), "CredentialRegistry: zero core");
        core = core_;
        emit CoreSet(core_);
    }

    // ---------------------------------------------------------------------
    // Core-only writes
    // ---------------------------------------------------------------------

    /// @dev Anchors a credential hash once. A hash can never be anchored again, even after
    ///      revocation, so a revoked credential cannot be brought back by re-anchoring it.
    function anchor(bytes32 credentialHash, address issuer, address issuerKey, address subject)
        external
        onlyCore
    {
        require(credentialHash != bytes32(0), "CredentialRegistry: empty hash");
        require(issuer != address(0) && issuerKey != address(0), "CredentialRegistry: zero issuer");
        require(subject != address(0), "CredentialRegistry: zero subject");
        require(_records[credentialHash].anchoredAt == 0, "CredentialRegistry: already anchored");

        _records[credentialHash] = Record({
            issuer: issuer,
            issuerKey: issuerKey,
            subject: subject,
            anchoredAt: uint64(block.timestamp),
            revokedAt: 0,
            revokedBy: address(0)
        });
        anchoredCount++;
        emit CredentialAnchored(credentialHash, issuer, subject, issuerKey, block.timestamp);
    }

    function revoke(bytes32 credentialHash, address revokedBy) external onlyCore {
        Record storage r = _records[credentialHash];
        require(r.anchoredAt != 0, "CredentialRegistry: unknown credential");
        require(r.revokedAt == 0, "CredentialRegistry: already revoked");
        r.revokedAt = uint64(block.timestamp);
        r.revokedBy = revokedBy;
        emit CredentialRevoked(credentialHash, revokedBy, block.timestamp);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    /// @dev True if the hash was anchored here and has not been revoked.
    function isValid(bytes32 credentialHash) external view returns (bool) {
        Record storage r = _records[credentialHash];
        return r.anchoredAt != 0 && r.revokedAt == 0;
    }

    function isAnchored(bytes32 credentialHash) external view returns (bool) {
        return _records[credentialHash].anchoredAt != 0;
    }

    /// @dev The full record; anchoredAt is 0 for an unknown hash.
    function getRecord(bytes32 credentialHash) external view returns (Record memory) {
        return _records[credentialHash];
    }
}
