// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {DIDRegistry} from "../../contracts/DIDRegistry.sol";
import {RBACManager} from "../../contracts/RBACManager.sol";
import {AssetNFT} from "../../contracts/AssetNFT.sol";
import {CredentialRegistry} from "../../contracts/CredentialRegistry.sol";
import {PlatformCore} from "../../contracts/PlatformCore.sol";
import {PlatformHandler} from "./PlatformHandler.sol";

/**
 * @title Phase 5 invariant tests
 * @dev The three invariants named in the architecture's Phase 5 plan, plus the facade,
 *      soulbound and pause rules. Foundry calls random sequences of PlatformHandler
 *      actions (runs x depth, see foundry.toml) and checks every invariant after each call.
 *
 *      Run: npm run test:forge
 */
contract PlatformInvariants is Test {
    DIDRegistry did;
    RBACManager rbac;
    AssetNFT nft;
    CredentialRegistry vc;
    PlatformCore core;
    PlatformHandler handler;

    address admin = makeAddr("admin");

    function setUp() public {
        vm.startPrank(admin);
        did = new DIDRegistry();
        rbac = new RBACManager(address(did), 1 hours);
        nft = new AssetNFT();
        vc = new CredentialRegistry();
        core = new PlatformCore(address(did), address(rbac), address(nft), address(vc));
        did.setCore(address(core));
        rbac.setCore(address(core));
        nft.setCore(address(core));
        vc.setCore(address(core));
        vm.stopPrank();

        address[] memory actors = new address[](7);
        actors[0] = admin;
        actors[1] = makeAddr("manager");
        actors[2] = makeAddr("auditor");
        actors[3] = makeAddr("user1");
        actors[4] = makeAddr("user2");
        actors[5] = makeAddr("outsider");
        actors[6] = makeAddr("spareKey");

        // A realistic starting state so the fuzzer reaches deep paths quickly: four DIDs,
        // one Manager, one Auditor, one User. The outsider and the spare key have nothing.
        for (uint256 i = 0; i < 5; i++) {
            vm.prank(actors[i]);
            core.registerIdentity("0xpub", "");
        }
        vm.startPrank(admin);
        core.assignRole(actors[1], RBACManager.Role.MANAGER);
        core.assignRole(actors[2], RBACManager.Role.AUDITOR);
        core.assignRole(actors[3], RBACManager.Role.USER);
        vm.stopPrank();

        handler = new PlatformHandler(did, rbac, nft, vc, core, actors);
        targetContract(address(handler));
        excludeSender(address(0));
    }

    /// Architecture invariant 1: no one who is not the Admin or an active Manager ever mints.
    function invariant_noNonMinterMints() public view {
        assertEq(handler.ghostUnauthorizedMints(), 0, "a non-minter minted a token");
    }

    /// Architecture invariant 2: an address without an active DID (never registered,
    /// revoked, or retired by rotation) never receives a token, by mint or by transfer.
    function invariant_revokedDidNeverReceivesToken() public view {
        assertEq(handler.ghostMintToNoDID(), 0, "token minted to an address with no active DID");
        assertEq(handler.ghostTransferToNoDID(), 0, "token moved to an address with no active DID");
    }

    /// Architecture invariant 3: the admin count never reaches zero. There is always exactly
    /// one admin seat, it is held, and it is usable now or can be reclaimed by the DID's new
    /// key after a rotation.
    function invariant_adminCountNeverZero() public view {
        address a = rbac.admin();
        assertTrue(a != address(0), "admin seat is empty");
        assertEq(rbac.getRoleMemberCount(RBACManager.Role.ADMIN), 1, "admin count is not exactly one");
        assertTrue(rbac.getRoleInfo(a).active, "admin role is inactive");
        assertTrue(rbac.isAdmin(a) || did.retiredFrom(a) != address(0), "admin seat is unusable and unreclaimable");
    }

    /// Facade rule: no direct write to a base contract and no standard ERC-721 transfer ever
    /// succeeds, and no call moves a token without an AuditEntry.
    function invariant_everyWriteGoesThroughTheAuditedFacade() public view {
        assertEq(handler.ghostDirectWrites(), 0, "a direct write bypassed PlatformCore");
        assertEq(handler.ghostUnauditedTokenMoves(), 0, "a token moved with no AuditEntry");
    }

    /// Soulbound rule: a credential never leaves its first holder.
    function invariant_credentialsNeverMove() public view {
        uint256 n = handler.credentialCount();
        for (uint256 i = 0; i < n; i++) {
            uint256 id = handler.credentialIds(i);
            assertEq(nft.ownerOf(id), handler.credentialHolder(id), "a credential changed owner");
        }
    }

    /// Revoked tokens are frozen; owners cannot approve their own transfers; pause holds.
    function invariant_revocationAndPauseHold() public view {
        assertEq(handler.ghostRevokedTokenMoved(), 0, "a revoked token moved");
        assertEq(handler.ghostSelfApprovals(), 0, "an owner approved their own transfer");
        assertEq(handler.ghostWritesWhilePaused(), 0, "a pausable write succeeded while paused");
    }

    /// Supply accounting: every token that exists was minted through the handler's path.
    function invariant_supplyMatchesMints() public view {
        assertEq(nft.totalSupply(), handler.mintedCount(), "token supply does not match audited mints");
    }

    /// Appends how deep the fuzzer got in this run (successful state-changing calls) to
    /// cache-forge/invariant-depth.csv, so the evidence shows the invariants were checked
    /// against real activity, not empty states. scripts/phase5/invariant-depth.js sums it.
    function afterInvariant() public {
        string memory line = string.concat(
            vm.toString(handler.mintedCount()), ",",
            vm.toString(handler.calls(PlatformCore.approveTransfer.selector)), ",",
            vm.toString(handler.calls(PlatformCore.revokeToken.selector)), ",",
            vm.toString(handler.calls(PlatformCore.assignRole.selector) + handler.calls(PlatformCore.onboardUser.selector)), ",",
            vm.toString(handler.calls(PlatformCore.revokeRole.selector)), ",",
            vm.toString(handler.calls(PlatformCore.rotateKey.selector) + handler.calls(PlatformCore.reclaimRole.selector)), ",",
            vm.toString(handler.calls(PlatformCore.revokeIdentity.selector)), ",",
            vm.toString(handler.calls(PlatformCore.acceptAdminTransfer.selector)), ",",
            vm.toString(handler.calls(PlatformCore.pause.selector))
        );
        vm.writeLine("cache-forge/invariant-depth.csv", line);
    }
}
