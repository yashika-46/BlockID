// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {DIDRegistry} from "../../contracts/DIDRegistry.sol";
import {RBACManager} from "../../contracts/RBACManager.sol";
import {AssetNFT} from "../../contracts/AssetNFT.sol";
import {CredentialRegistry} from "../../contracts/CredentialRegistry.sol";
import {PlatformCore} from "../../contracts/PlatformCore.sol";

/**
 * @title Phase 5 property fuzz tests
 * @dev Single-call properties checked against random callers and inputs (fuzz runs are set
 *      in foundry.toml). Each one is an access-control rule from the threat model.
 */
contract AccessFuzz is Test {
    DIDRegistry did;
    RBACManager rbac;
    AssetNFT nft;
    CredentialRegistry vc;
    PlatformCore core;

    address admin = makeAddr("admin");
    address manager = makeAddr("manager");
    address user = makeAddr("user");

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

        vm.prank(admin);
        core.registerIdentity("0xpub", "");
        vm.prank(manager);
        core.registerIdentity("0xpub", "");
        vm.prank(user);
        core.registerIdentity("0xpub", "");
        vm.startPrank(admin);
        core.assignRole(manager, RBACManager.Role.MANAGER);
        core.assignRole(user, RBACManager.Role.USER);
        vm.stopPrank();
    }

    function _notPrivileged(address a) internal view {
        vm.assume(a != admin && a != manager && a != address(0));
    }

    /// Any caller other than the Admin or a Manager cannot mint, whoever the recipient is.
    function testFuzz_onlyMintersMint(address caller, bool credential, string calldata cid, bytes32 h) public {
        _notPrivileged(caller);
        vm.prank(caller);
        vm.expectRevert("PlatformCore: caller is not ADMIN or MANAGER");
        if (credential) core.mintCredential(user, cid, h);
        else core.mintAsset(user, cid, h);
    }

    /// Nobody, not even the deployer or the admin, can write to a base contract directly.
    function testFuzz_baseContractsRejectDirectWrites(address caller, address subject) public {
        vm.assume(caller != address(core));
        vm.startPrank(caller);
        vm.expectRevert("AssetNFT: caller is not PlatformCore");
        nft.mint(subject, AssetNFT.TokenType.ASSET, "cid", keccak256("m"), caller);
        vm.expectRevert("RBACManager: caller is not PlatformCore");
        rbac.assignRole(caller, subject, RBACManager.Role.MANAGER);
        vm.expectRevert("DIDRegistry: caller is not PlatformCore");
        did.registerDID(subject, "k", "");
        vm.expectRevert("CredentialRegistry: caller is not PlatformCore");
        vc.anchor(keccak256(abi.encode(subject)), caller, caller, subject);
        vm.stopPrank();
    }

    /// The one-time wiring cannot be taken over by anyone, including the original deployer.
    function testFuzz_setCoreCannotBeReclaimed(address caller, address newCore) public {
        vm.assume(newCore != address(0));
        vm.prank(caller);
        vm.expectRevert();
        nft.setCore(newCore);
        assertEq(nft.core(), address(core));
    }

    /// A Manager can never grant anything but USER, and never touch another Manager.
    function testFuzz_managerCannotEscalate(uint8 r) public {
        RBACManager.Role role = RBACManager.Role(bound(r, 0, 2)); // ADMIN, MANAGER, AUDITOR
        vm.prank(manager);
        vm.expectRevert();
        core.assignRole(user, role);
        vm.prank(manager);
        vm.expectRevert();
        core.revokeRole(manager);
        assertTrue(rbac.hasActiveRole(manager, RBACManager.Role.MANAGER));
    }

    /// Credentials never move, through any path, for any recipient.
    function testFuzz_credentialIsSoulbound(address to) public {
        vm.assume(to != user && to != address(0));
        vm.prank(manager);
        uint256 id = core.mintCredential(user, "cid", keccak256("m"));

        vm.startPrank(user);
        vm.expectRevert();
        nft.transferFrom(user, to, id);
        vm.expectRevert();
        nft.safeTransferFrom(user, to, id);
        vm.expectRevert();
        core.requestTransfer(id, to);
        vm.stopPrank();
        assertEq(nft.ownerOf(id), user);
        assertTrue(nft.locked(id));
    }

    /// A revoked Manager loses minting power in the same block.
    function testFuzz_revokedManagerCannotMint(bytes32 h) public {
        vm.prank(admin);
        core.revokeRole(manager);
        vm.prank(manager);
        vm.expectRevert("PlatformCore: caller is not ADMIN or MANAGER");
        core.mintCredential(user, "cid", h);
    }

    /// Pause stops minting for everyone, the Admin included.
    function testFuzz_pauseStopsMinting(bool byAdmin, bytes32 h) public {
        vm.prank(admin);
        core.pause();
        vm.prank(byAdmin ? admin : manager);
        vm.expectRevert();
        core.mintAsset(user, "cid", h);
    }
}
