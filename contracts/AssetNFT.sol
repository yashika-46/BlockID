// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";

/// @dev ERC-5192 minimal soulbound interface (https://eips.ethereum.org/EIPS/eip-5192).
interface IERC5192 {
    event Locked(uint256 tokenId);
    event Unlocked(uint256 tokenId);

    function locked(uint256 tokenId) external view returns (bool);
}

/**
 * @title AssetNFT
 * @dev ERC-721 tokens of two kinds:
 *        - CREDENTIAL: soulbound (ERC-5192). Locked from mint; it can never change owner.
 *        - ASSET: a company asset. It moves only when its owner asks for a transfer and a
 *          Manager or the Admin approves it, both through PlatformCore.
 *
 *      Only public data is stored on-chain: the token type, the IPFS CID of its metadata and
 *      the keccak256 hash of that metadata, so anyone can check the metadata was not changed.
 *      Names and descriptions live off-chain.
 *
 *      Every state-changing function is onlyCore. The standard ERC-721 paths (transferFrom,
 *      safeTransferFrom, approve, setApprovalForAll) always revert, so a token can never move
 *      without a PlatformCore AuditEntry. Revoked tokens are flagged, never burned, and can
 *      never move again.
 */
contract AssetNFT is ERC721, IERC5192 {
    enum TokenType { CREDENTIAL, ASSET }

    struct TokenInfo {
        TokenType tokenType;
        string cid;
        bytes32 contentHash;
        uint256 mintedAt;
        address mintedBy;
        bool revoked;
    }

    bytes4 private constant _INTERFACE_ID_ERC5192 = 0xb45a3c0e;

    /// @dev The deployer; its only power is the one-time setCore call.
    address public immutable deployer;
    /// @dev PlatformCore, the only address allowed to change state.
    address public core;

    uint256 private _nextTokenId;
    mapping(uint256 => TokenInfo) private _tokens;
    /// @dev tokenId => recipient the owner asked to transfer to, or zero.
    mapping(uint256 => address) private _pendingTransfer;
    /// @dev Set only while approveTransfer moves a token.
    bool private _coreTransfer;

    event CoreSet(address indexed core);
    event TokenMinted(
        uint256 indexed tokenId,
        address indexed to,
        TokenType tokenType,
        string cid,
        bytes32 contentHash,
        address mintedBy,
        uint256 timestamp
    );
    event TokenRevoked(uint256 indexed tokenId, address revokedBy, uint256 timestamp);
    event TransferRequested(uint256 indexed tokenId, address indexed from, address indexed to);
    event TransferRequestCanceled(uint256 indexed tokenId, address indexed from, address indexed to);
    event TransferApproved(
        uint256 indexed tokenId,
        address indexed from,
        address indexed to,
        address approvedBy,
        uint256 timestamp
    );

    modifier onlyCore() {
        require(core != address(0) && msg.sender == core, "AssetNFT: caller is not PlatformCore");
        _;
    }

    constructor() ERC721("DigitalAsset", "DASSET") {
        deployer = msg.sender;
    }

    /// @dev One-time wiring of PlatformCore, done by the deploy script right after deploy.
    ///      Only the deployer may call it, so it cannot be claimed by front-running.
    function setCore(address core_) external {
        require(msg.sender == deployer, "AssetNFT: caller is not deployer");
        require(core == address(0), "AssetNFT: core already set");
        require(core_ != address(0), "AssetNFT: zero core");
        core = core_;
        emit CoreSet(core_);
    }

    // ---------------------------------------------------------------------
    // Core-only writes
    // ---------------------------------------------------------------------

    function mint(
        address to,
        TokenType tokenType,
        string calldata cid,
        bytes32 contentHash,
        address mintedBy
    ) external onlyCore returns (uint256 tokenId) {
        require(to != address(0), "AssetNFT: mint to zero address");
        require(bytes(cid).length > 0, "AssetNFT: empty CID");
        require(contentHash != bytes32(0), "AssetNFT: empty content hash");

        tokenId = _nextTokenId++;
        _tokens[tokenId] = TokenInfo({
            tokenType: tokenType,
            cid: cid,
            contentHash: contentHash,
            mintedAt: block.timestamp,
            mintedBy: mintedBy,
            revoked: false
        });
        // _mint, not _safeMint: no onERC721Received callback into the recipient, so no
        // reentrancy path during minting.
        _mint(to, tokenId);

        emit TokenMinted(tokenId, to, tokenType, cid, contentHash, mintedBy, block.timestamp);
        if (tokenType == TokenType.CREDENTIAL) emit Locked(tokenId);
    }

    function revoke(uint256 tokenId, address revokedBy) external onlyCore {
        _requireOwned(tokenId);
        TokenInfo storage info = _tokens[tokenId];
        require(!info.revoked, "AssetNFT: already revoked");
        info.revoked = true;
        delete _pendingTransfer[tokenId];

        emit TokenRevoked(tokenId, revokedBy, block.timestamp);
        // A credential was locked from mint; an asset becomes locked now.
        if (info.tokenType == TokenType.ASSET) emit Locked(tokenId);
    }

    /// @dev `owner` asks to move ASSET `tokenId` to `to`. Replaces any earlier request.
    function requestTransfer(address owner, uint256 tokenId, address to) external onlyCore {
        require(ownerOf(tokenId) == owner, "AssetNFT: caller is not the token owner");
        _requireTransferable(tokenId);
        require(to != address(0), "AssetNFT: transfer to zero address");
        require(to != owner, "AssetNFT: already the owner");
        _pendingTransfer[tokenId] = to;
        emit TransferRequested(tokenId, owner, to);
    }

    function cancelTransfer(address owner, uint256 tokenId) external onlyCore returns (address to) {
        require(ownerOf(tokenId) == owner, "AssetNFT: caller is not the token owner");
        to = _pendingTransfer[tokenId];
        require(to != address(0), "AssetNFT: no pending transfer");
        delete _pendingTransfer[tokenId];
        emit TransferRequestCanceled(tokenId, owner, to);
    }

    /// @dev Completes the owner's pending request. PlatformCore checks the approver's role.
    function approveTransfer(uint256 tokenId, address approvedBy)
        external
        onlyCore
        returns (address from, address to)
    {
        from = ownerOf(tokenId);
        to = _pendingTransfer[tokenId];
        require(to != address(0), "AssetNFT: no pending transfer");
        _requireTransferable(tokenId);
        delete _pendingTransfer[tokenId];

        _coreTransfer = true;
        _transfer(from, to, tokenId);
        _coreTransfer = false;

        emit TransferApproved(tokenId, from, to, approvedBy, block.timestamp);
    }

    // ---------------------------------------------------------------------
    // Standard ERC-721 transfer and approval paths are closed
    // ---------------------------------------------------------------------

    function approve(address, uint256) public pure override {
        revert("AssetNFT: approvals are disabled");
    }

    function setApprovalForAll(address, bool) public pure override {
        revert("AssetNFT: approvals are disabled");
    }

    /// @dev Every owner change other than a mint must come from approveTransfer, and never
    ///      for a locked (credential or revoked) token. This is what makes the inherited
    ///      transferFrom and safeTransferFrom revert for everyone, owners included.
    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        address from = _ownerOf(tokenId);
        if (from != address(0)) {
            require(_coreTransfer, "AssetNFT: transfers only through PlatformCore");
            require(!locked(tokenId), "AssetNFT: token is locked");
        }
        return super._update(to, tokenId, auth);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    /// @dev ERC-5192: credentials are always locked; assets once revoked.
    function locked(uint256 tokenId) public view returns (bool) {
        _requireOwned(tokenId);
        TokenInfo storage info = _tokens[tokenId];
        return info.tokenType == TokenType.CREDENTIAL || info.revoked;
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        return string.concat("ipfs://", _tokens[tokenId].cid);
    }

    function getTokenInfo(uint256 tokenId) external view returns (TokenInfo memory) {
        _requireOwned(tokenId);
        return _tokens[tokenId];
    }

    function pendingTransfer(uint256 tokenId) external view returns (address) {
        return _pendingTransfer[tokenId];
    }

    function isRevoked(uint256 tokenId) external view returns (bool) {
        _requireOwned(tokenId);
        return _tokens[tokenId].revoked;
    }

    function totalSupply() external view returns (uint256) {
        return _nextTokenId;
    }

    function tokensOfOwner(address owner) external view returns (uint256[] memory) {
        uint256 count = balanceOf(owner);
        uint256[] memory ids = new uint256[](count);
        uint256 idx = 0;
        for (uint256 i = 0; i < _nextTokenId && idx < count; i++) {
            if (_ownerOf(i) == owner) {
                ids[idx++] = i;
            }
        }
        return ids;
    }

    function supportsInterface(bytes4 interfaceId) public view override returns (bool) {
        return interfaceId == _INTERFACE_ID_ERC5192 || super.supportsInterface(interfaceId);
    }

    function _requireTransferable(uint256 tokenId) internal view {
        TokenInfo storage info = _tokens[tokenId];
        require(info.tokenType == TokenType.ASSET, "AssetNFT: credentials are soulbound");
        require(!info.revoked, "AssetNFT: token is revoked");
    }
}
