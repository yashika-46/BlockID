// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {DIDRegistry} from "../../contracts/DIDRegistry.sol";
import {RBACManager} from "../../contracts/RBACManager.sol";
import {AssetNFT} from "../../contracts/AssetNFT.sol";
import {CredentialRegistry} from "../../contracts/CredentialRegistry.sol";
import {PlatformCore} from "../../contracts/PlatformCore.sol";

/**
 * @dev Drives random sequences of real user actions against a full BlockID deployment.
 *      Every action is sent from one of a fixed pool of addresses (the admin is one of
 *      them), so the fuzzer can mix honest and hostile callers freely.
 *
 *      Before each action the handler records what the rules say *should* be allowed;
 *      after it, a "ghost" counter goes up if the contracts let something through that the
 *      rules forbid. The invariant test then asserts every ghost counter is still zero.
 */
contract PlatformHandler is Test {
    DIDRegistry public did;
    RBACManager public rbac;
    AssetNFT public nft;
    CredentialRegistry public vc;
    PlatformCore public core;

    address[] public actors;

    bytes32 internal constant AUDIT_TOPIC =
        keccak256("AuditEntry(uint256,uint8,address,address,uint256,string,string,uint256)");
    bytes32 internal constant TRANSFER_TOPIC = keccak256("Transfer(address,address,uint256)");

    // Ghost counters: each must stay zero.
    uint256 public ghostUnauthorizedMints; // a mint by someone who is neither Admin nor active Manager
    uint256 public ghostMintToNoDID; // a token minted to an address with no active DID
    uint256 public ghostTransferToNoDID; // a token moved to an address with no active DID
    uint256 public ghostDirectWrites; // a direct (non-PlatformCore) write to a base contract succeeded
    uint256 public ghostUnauditedTokenMoves; // a call moved a token and wrote no AuditEntry
    uint256 public ghostRevokedTokenMoved; // a revoked token changed owner
    uint256 public ghostWritesWhilePaused; // a pausable action succeeded while paused
    uint256 public ghostSelfApprovals; // an owner approved the transfer of their own token

    // Bookkeeping for the invariants.
    uint256 public mintedCount;
    mapping(uint256 => address) public credentialHolder; // credential tokenId => first owner
    uint256[] public credentialIds;
    mapping(bytes4 => uint256) public calls; // selector => successful calls (for the report)

    constructor(
        DIDRegistry did_,
        RBACManager rbac_,
        AssetNFT nft_,
        CredentialRegistry vc_,
        PlatformCore core_,
        address[] memory actors_
    ) {
        did = did_;
        rbac = rbac_;
        nft = nft_;
        vc = vc_;
        core = core_;
        actors = actors_;
    }

    // ---------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------

    function _actor(uint256 seed) internal view returns (address) {
        return actors[seed % actors.length];
    }

    /// @dev Three times in four, one of the two privileged seats (actors[0] is the first
    ///      admin, actors[1] the first Manager); otherwise anyone. This keeps hostile callers
    ///      in every run while still reaching deep states (mints, transfers, revocations).
    function _privileged(uint256 seed) internal view returns (address) {
        if (seed % 4 == 0) return _actor(seed / 4);
        address a = rbac.admin();
        return (seed / 4) % 2 == 0 ? a : actors[1];
    }

    function _isMinter(address a) internal view returns (bool) {
        return rbac.isAdmin(a) || rbac.hasActiveRole(a, RBACManager.Role.MANAGER);
    }

    function _token(uint256 seed) internal view returns (uint256) {
        uint256 supply = nft.totalSupply();
        return supply == 0 ? 0 : seed % supply;
    }

    /// @dev Runs `data` against PlatformCore as `from`; checks that every token moved in
    ///      the call was audited. Returns whether the call succeeded.
    function _coreCall(address from, bytes memory data) internal returns (bool ok) {
        vm.recordLogs();
        vm.prank(from);
        (ok,) = address(core).call(data);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        if (!ok) return false;
        calls[bytes4(data)]++;
        bool moved;
        bool audited;
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].emitter == address(nft) && logs[i].topics[0] == TRANSFER_TOPIC) moved = true;
            if (logs[i].emitter == address(core) && logs[i].topics[0] == AUDIT_TOPIC) audited = true;
        }
        if (moved && !audited) ghostUnauditedTokenMoves++;
    }

    // ---------------------------------------------------------------------
    // Identity
    // ---------------------------------------------------------------------

    function registerIdentity(uint256 a) external {
        _coreCall(_actor(a), abi.encodeCall(PlatformCore.registerIdentity, ("0xpub", "")));
    }

    function revokeIdentity(uint256 a) external {
        _coreCall(_actor(a), abi.encodeCall(PlatformCore.revokeIdentity, ()));
    }

    function rotateKey(uint256 a, uint256 b) external {
        _coreCall(_actor(a), abi.encodeCall(PlatformCore.rotateKey, (_actor(b), "0xnew")));
    }

    function reclaimRole(uint256 a, uint256 b) external {
        _coreCall(_actor(a), abi.encodeCall(PlatformCore.reclaimRole, (_actor(b))));
    }

    // ---------------------------------------------------------------------
    // Roles and admin
    // ---------------------------------------------------------------------

    function assignRole(uint256 a, uint256 b, uint8 r) external {
        RBACManager.Role role = RBACManager.Role(bound(r, 0, 4));
        bool paused = core.paused();
        bool ok = _coreCall(_privileged(a), abi.encodeCall(PlatformCore.assignRole, (_actor(b), role)));
        if (ok && paused) ghostWritesWhilePaused++;
    }

    function onboardUser(uint256 a, uint256 b, uint8 r) external {
        RBACManager.Role role = RBACManager.Role(bound(r, 0, 4));
        _coreCall(_privileged(a), abi.encodeCall(PlatformCore.onboardUser, (_actor(b), role, "0xpub", "")));
    }

    function revokeRole(uint256 a, uint256 b) external {
        _coreCall(_privileged(a), abi.encodeCall(PlatformCore.revokeRole, (_actor(b))));
    }

    function beginAdminTransfer(uint256 a, uint256 b) external {
        _coreCall(_actor(a), abi.encodeCall(PlatformCore.beginAdminTransfer, (_actor(b))));
    }

    function acceptAdminTransfer(uint256 a, uint256 wait) external {
        vm.warp(block.timestamp + bound(wait, 0, 2 hours));
        _coreCall(_actor(a), abi.encodeCall(PlatformCore.acceptAdminTransfer, ()));
    }

    function pause(uint256 a) external {
        _coreCall(_actor(a), abi.encodeCall(PlatformCore.pause, ()));
    }

    function unpause(uint256 a) external {
        _coreCall(_privileged(a), abi.encodeCall(PlatformCore.unpause, ()));
    }

    // ---------------------------------------------------------------------
    // Tokens
    // ---------------------------------------------------------------------

    function mint(uint256 a, uint256 b, bool credential) external {
        address from = _privileged(a);
        address to = _actor(b);
        bool authorized = _isMinter(from);
        bool recipientHasDID = did.hasDID(to);
        bool paused = core.paused();
        uint256 id = nft.totalSupply();
        bytes memory data = credential
            ? abi.encodeCall(PlatformCore.mintCredential, (to, "bafy-test", keccak256("m")))
            : abi.encodeCall(PlatformCore.mintAsset, (to, "bafy-test", keccak256("m")));
        if (!_coreCall(from, data)) return;
        mintedCount++;
        if (!authorized) ghostUnauthorizedMints++;
        if (!recipientHasDID) ghostMintToNoDID++;
        if (paused) ghostWritesWhilePaused++;
        if (credential) {
            credentialHolder[id] = to;
            credentialIds.push(id);
        }
    }

    function requestTransfer(uint256 a, uint256 t, uint256 b) external {
        if (nft.totalSupply() == 0) return;
        uint256 id = _token(t);
        // Usually the real owner asks; sometimes someone else tries.
        address from = a % 4 == 0 ? _actor(a / 4) : nft.ownerOf(id);
        _coreCall(from, abi.encodeCall(PlatformCore.requestTransfer, (id, _actor(b))));
    }

    function cancelTransfer(uint256 a, uint256 t) external {
        if (nft.totalSupply() == 0) return;
        _coreCall(_actor(a), abi.encodeCall(PlatformCore.cancelTransfer, (_token(t))));
    }

    function approveTransfer(uint256 a, uint256 t) external {
        if (nft.totalSupply() == 0) return;
        uint256 id = _token(t);
        address approver = _privileged(a);
        address ownerBefore = nft.ownerOf(id);
        bool wasRevoked = nft.isRevoked(id);
        if (!_coreCall(approver, abi.encodeCall(PlatformCore.approveTransfer, (id)))) return;
        address ownerAfter = nft.ownerOf(id);
        if (ownerAfter != ownerBefore) {
            if (!did.hasDID(ownerAfter)) ghostTransferToNoDID++;
            if (wasRevoked) ghostRevokedTokenMoved++;
            if (approver == ownerBefore) ghostSelfApprovals++;
        }
    }

    /// @dev A whole asset hand-over in one step: mint to b, b asks to move it to c, then a
    ///      privileged (or random) approver signs off. Each step goes through _coreCall, so
    ///      the same ghost checks apply; it just reaches approved transfers more often.
    function assetHandover(uint256 a, uint256 b, uint256 c) external {
        address owner = _actor(b);
        address to = _actor(c);
        uint256 id = nft.totalSupply();
        address minter = _privileged(a);
        bool authorized = _isMinter(minter);
        bool ownerHasDID = did.hasDID(owner);
        if (!_coreCall(minter, abi.encodeCall(PlatformCore.mintAsset, (owner, "bafy-test", keccak256("m"))))) return;
        mintedCount++;
        if (!authorized) ghostUnauthorizedMints++;
        if (!ownerHasDID) ghostMintToNoDID++;
        if (!_coreCall(owner, abi.encodeCall(PlatformCore.requestTransfer, (id, to)))) return;
        address approver = _privileged(a / 7);
        if (!_coreCall(approver, abi.encodeCall(PlatformCore.approveTransfer, (id)))) return;
        if (!did.hasDID(nft.ownerOf(id))) ghostTransferToNoDID++;
        if (approver == owner) ghostSelfApprovals++;
    }

    function revokeToken(uint256 a, uint256 t) external {
        if (nft.totalSupply() == 0) return;
        _coreCall(_privileged(a), abi.encodeCall(PlatformCore.revokeToken, (_token(t))));
    }

    // ---------------------------------------------------------------------
    // Attacks: calls that must never succeed
    // ---------------------------------------------------------------------

    /// @dev Any pool address tries to write to a base contract directly.
    function directWrite(uint256 a, uint256 which, uint256 t) external {
        address from = _actor(a);
        bytes memory data;
        address target;
        uint256 w = which % 8;
        if (w == 0) {
            target = address(nft);
            data = abi.encodeCall(AssetNFT.mint, (from, AssetNFT.TokenType.ASSET, "x", keccak256("x"), from));
        } else if (w == 1) {
            target = address(nft);
            data = abi.encodeCall(AssetNFT.revoke, (_token(t), from));
        } else if (w == 2) {
            target = address(rbac);
            data = abi.encodeCall(RBACManager.assignRole, (from, from, RBACManager.Role.MANAGER));
        } else if (w == 3) {
            target = address(did);
            data = abi.encodeCall(DIDRegistry.registerDID, (from, "k", ""));
        } else if (w == 4) {
            target = address(vc);
            data = abi.encodeCall(CredentialRegistry.anchor, (keccak256(abi.encode(t)), from, from, from));
        } else if (w == 5) {
            target = address(nft);
            data = abi.encodeCall(AssetNFT.setCore, (from));
        } else if (w == 6) {
            target = address(rbac);
            data = abi.encodeCall(RBACManager.beginAdminTransfer, (from, from));
        } else {
            target = address(nft);
            data = abi.encodeCall(AssetNFT.approveTransfer, (_token(t), from));
        }
        vm.prank(from);
        (bool ok,) = target.call(data);
        if (ok) ghostDirectWrites++;
    }

    /// @dev The owner (or anyone) tries the standard ERC-721 transfer paths.
    function erc721Transfer(uint256 a, uint256 t, uint256 b, bool safe) external {
        if (nft.totalSupply() == 0) return;
        uint256 id = _token(t);
        address owner = nft.ownerOf(id);
        address from = a % 2 == 0 ? owner : _actor(a);
        vm.prank(from);
        bool ok;
        if (safe) {
            (ok,) = address(nft).call(
                abi.encodeWithSignature("safeTransferFrom(address,address,uint256)", owner, _actor(b), id)
            );
        } else {
            (ok,) = address(nft).call(abi.encodeCall(nft.transferFrom, (owner, _actor(b), id)));
        }
        if (ok) ghostDirectWrites++;
    }

    function credentialCount() external view returns (uint256) {
        return credentialIds.length;
    }
}
