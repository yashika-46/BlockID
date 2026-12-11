// ATTACK LAB ONLY. NEVER DEPLOY.
// Verbatim copy of contracts/AssetNFT.sol from the original commit e40dd55 (before Phase 0),
// with contract names (and so revert strings) prefixed V0 so it compiles beside the fixed contracts. Used only by
// scripts/phase5/attack-demos.js to show each attack working on the original code.
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";
import "./V0RBACManager.sol";

/**
 * @title V0AssetNFT
 * @dev ERC-721 NFT representing digital assets. Only ADMIN/MANAGER can mint.
 *      Each token tracks the DID of its assigned owner.
 */
contract V0AssetNFT is ERC721URIStorage {
    struct AssetMetadata {
        string name;
        string description;
        string assetType;
        string ownerDID;
        uint256 mintedAt;
        address mintedBy;
        bool revoked;
    }

    V0RBACManager public immutable rbacManager;
    address public authorizedOrchestrator;

    uint256 private _nextTokenId;
    mapping(uint256 => AssetMetadata) private _assetData;

    event AssetMinted(
        uint256 indexed tokenId,
        address indexed to,
        string ownerDID,
        string name,
        address mintedBy,
        uint256 timestamp
    );
    event AssetRevoked(
        uint256 indexed tokenId,
        string ownerDID,
        address revokedBy,
        uint256 timestamp
    );
    event OwnershipTransferred(
        uint256 indexed tokenId,
        address indexed from,
        address indexed to,
        string newOwnerDID,
        uint256 timestamp
    );

    modifier onlyMinter() {
        if (msg.sender != authorizedOrchestrator) {
            V0RBACManager.Role role = rbacManager.getRole(msg.sender);
            require(
                role == V0RBACManager.Role.ADMIN || role == V0RBACManager.Role.MANAGER,
                "V0AssetNFT: caller is not ADMIN or MANAGER"
            );
        }
        _;
    }

    modifier onlyAdmin() {
        if (msg.sender != authorizedOrchestrator) {
            require(
                rbacManager.isAdmin(msg.sender),
                "V0AssetNFT: caller is not ADMIN"
            );
        }
        _;
    }

    constructor(address rbacManagerAddress) ERC721("DigitalAsset", "DASSET") {
        rbacManager = V0RBACManager(rbacManagerAddress);
    }

    function setOrchestrator(address orchestrator) external {
        require(authorizedOrchestrator == address(0), "V0AssetNFT: orchestrator already set");
        require(orchestrator != address(0), "V0AssetNFT: zero address");
        authorizedOrchestrator = orchestrator;
    }

    function mintAsset(
        address to,
        string calldata name,
        string calldata description,
        string calldata assetType,
        string calldata ownerDID,
        string calldata tokenURI_
    ) external onlyMinter returns (uint256) {
        require(to != address(0), "V0AssetNFT: mint to zero address");
        require(bytes(name).length > 0, "V0AssetNFT: empty name");

        uint256 tokenId = _nextTokenId++;
        _safeMint(to, tokenId);
        _setTokenURI(tokenId, tokenURI_);

        _assetData[tokenId] = AssetMetadata({
            name: name,
            description: description,
            assetType: assetType,
            ownerDID: ownerDID,
            mintedAt: block.timestamp,
            mintedBy: msg.sender,
            revoked: false
        });

        emit AssetMinted(tokenId, to, ownerDID, name, msg.sender, block.timestamp);
        return tokenId;
    }

    function revokeAsset(uint256 tokenId) external onlyAdmin {
        require(_ownerOf(tokenId) != address(0), "V0AssetNFT: token does not exist");
        require(!_assetData[tokenId].revoked, "V0AssetNFT: already revoked");

        _assetData[tokenId].revoked = true;
        emit AssetRevoked(
            tokenId,
            _assetData[tokenId].ownerDID,
            msg.sender,
            block.timestamp
        );
    }

    function transferAsset(
        uint256 tokenId,
        address to,
        string calldata newOwnerDID
    ) external {
        require(
            ownerOf(tokenId) == msg.sender || rbacManager.isAdmin(msg.sender),
            "V0AssetNFT: not token owner or admin"
        );
        require(!_assetData[tokenId].revoked, "V0AssetNFT: token is revoked");
        require(to != address(0), "V0AssetNFT: transfer to zero address");

        address from = ownerOf(tokenId);
        _assetData[tokenId].ownerDID = newOwnerDID;
        _transfer(from, to, tokenId);

        emit OwnershipTransferred(tokenId, from, to, newOwnerDID, block.timestamp);
    }

    function getAssetMetadata(uint256 tokenId)
        external
        view
        returns (AssetMetadata memory)
    {
        require(_ownerOf(tokenId) != address(0), "V0AssetNFT: token does not exist");
        return _assetData[tokenId];
    }

    function totalSupply() external view returns (uint256) {
        return _nextTokenId;
    }

    function tokensOfOwner(address owner)
        external
        view
        returns (uint256[] memory)
    {
        uint256 count = balanceOf(owner);
        uint256[] memory ids = new uint256[](count);
        uint256 idx = 0;
        for (uint256 i = 0; i < _nextTokenId; i++) {
            if (_ownerOf(i) == owner) {
                ids[idx++] = i;
            }
        }
        return ids;
    }
}
