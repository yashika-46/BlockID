// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";
import "./RBACManager.sol";

/**
 * @title AssetNFT
 * @dev ERC-721 NFT representing digital assets. Only ADMIN/MANAGER can mint.
 *      Each token tracks the DID of its assigned owner.
 */
contract AssetNFT is ERC721URIStorage {
    struct AssetMetadata {
        string name;
        string description;
        string assetType;
        string ownerDID;
        uint256 mintedAt;
        address mintedBy;
        bool revoked;
    }

    RBACManager public immutable rbacManager;
    /// @dev The account that deployed this contract; the only one allowed to set the orchestrator.
    address public immutable deployer;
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

    event OrchestratorSet(address indexed orchestrator);

    modifier onlyOrchestrator() {
        require(msg.sender == authorizedOrchestrator, "AssetNFT: caller is not orchestrator");
        _;
    }

    modifier onlyMinter() {
        if (msg.sender != authorizedOrchestrator) {
            RBACManager.Role role = rbacManager.getRole(msg.sender);
            require(
                role == RBACManager.Role.ADMIN || role == RBACManager.Role.MANAGER,
                "AssetNFT: caller is not ADMIN or MANAGER"
            );
        }
        _;
    }

    modifier onlyAdmin() {
        if (msg.sender != authorizedOrchestrator) {
            require(
                rbacManager.isAdmin(msg.sender),
                "AssetNFT: caller is not ADMIN"
            );
        }
        _;
    }

    constructor(address rbacManagerAddress) ERC721("DigitalAsset", "DASSET") {
        rbacManager = RBACManager(rbacManagerAddress);
        deployer = msg.sender;
    }

    /// @dev One-time authorization of PlatformCore. Only the deployer may call this, so the
    ///      orchestrator (an unrestricted minter and revoker) cannot be claimed by front-running.
    function setOrchestrator(address orchestrator) external {
        require(msg.sender == deployer, "AssetNFT: caller is not deployer");
        require(authorizedOrchestrator == address(0), "AssetNFT: orchestrator already set");
        require(orchestrator != address(0), "AssetNFT: zero address");
        authorizedOrchestrator = orchestrator;
        emit OrchestratorSet(orchestrator);
    }

    function mintAsset(
        address to,
        string calldata name,
        string calldata description,
        string calldata assetType,
        string calldata ownerDID,
        string calldata tokenURI_
    ) external onlyMinter returns (uint256) {
        require(to != address(0), "AssetNFT: mint to zero address");
        require(bytes(name).length > 0, "AssetNFT: empty name");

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
        require(_ownerOf(tokenId) != address(0), "AssetNFT: token does not exist");
        require(!_assetData[tokenId].revoked, "AssetNFT: already revoked");

        _assetData[tokenId].revoked = true;
        emit AssetRevoked(
            tokenId,
            _assetData[tokenId].ownerDID,
            msg.sender,
            block.timestamp
        );
    }

    /// @dev Direct transfer by the token owner or an ADMIN.
    function transferAsset(
        uint256 tokenId,
        address to,
        string calldata newOwnerDID
    ) external {
        _transferAsset(msg.sender, tokenId, to, newOwnerDID);
    }

    /// @dev Transfer requested through PlatformCore. The orchestrator passes the original caller
    ///      as `operator`, and the owner-or-ADMIN check runs against that address, never against
    ///      the orchestrator itself, so PlatformCore needs no ADMIN role.
    function transferAssetFor(
        address operator,
        uint256 tokenId,
        address to,
        string calldata newOwnerDID
    ) external onlyOrchestrator {
        _transferAsset(operator, tokenId, to, newOwnerDID);
    }

    function _transferAsset(
        address operator,
        uint256 tokenId,
        address to,
        string calldata newOwnerDID
    ) internal {
        address from = ownerOf(tokenId);
        require(
            from == operator || rbacManager.isAdmin(operator),
            "AssetNFT: not token owner or admin"
        );
        require(!_assetData[tokenId].revoked, "AssetNFT: token is revoked");
        require(to != address(0), "AssetNFT: transfer to zero address");

        _assetData[tokenId].ownerDID = newOwnerDID;
        _transfer(from, to, tokenId);

        emit OwnershipTransferred(tokenId, from, to, newOwnerDID, block.timestamp);
    }

    function getAssetMetadata(uint256 tokenId)
        external
        view
        returns (AssetMetadata memory)
    {
        require(_ownerOf(tokenId) != address(0), "AssetNFT: token does not exist");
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
