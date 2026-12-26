// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/// @title Registre d'empreintes de diplômes
/// @notice Ne contient que des empreintes SHA-256, des racines de Merkle et des
///         données techniques. Aucune donnée personnelle ne doit y être inscrite.
/// @dev ADMIN = DEFAULT_ADMIN_ROLE (gère les rôles) ; ISSUER_ROLE émet et révoque.
///
/// Convention de Merkle (identique dans lib/merkle.mjs) :
///  - feuille = keccak256(keccak256(abi.encode(sha256(pdf)))) : le double hachage
///    empêche de faire passer un noeud interne pour une feuille ;
///  - noeud = keccak256(min(a,b) || max(a,b)) : paires triées, sans indicateur gauche/droite ;
///  - un noeud sans voisin est remonté tel quel au niveau supérieur.
contract CertificateRegistry is AccessControl {
    bytes32 public constant ISSUER_ROLE = keccak256("ISSUER_ROLE");
    uint256 public constant MAX_REASON_LENGTH = 128;

    enum Status {
        Unknown,
        Valid,
        Revoked
    }

    struct Certificate {
        address issuer;
        uint64 issuedAt;
    }

    struct Batch {
        bytes32 merkleRoot;
        address issuer;
        uint64 issuedAt;
        uint32 size;
    }

    struct Revocation {
        address revoker;
        uint64 revokedAt;
        string reason;
    }

    mapping(bytes32 certHash => Certificate) private _certificates;
    mapping(bytes32 batchId => Batch) private _batches;
    mapping(bytes32 merkleRoot => bytes32 batchId) public batchOfRoot;
    /// @dev Commun aux deux modes d'émission : on révoque une empreinte, jamais un lot.
    mapping(bytes32 certHash => Revocation) private _revocations;

    event CertificateIssued(bytes32 indexed certHash, address indexed issuer);
    event BatchIssued(bytes32 indexed batchId, bytes32 indexed merkleRoot, address indexed issuer, uint32 size);
    event CertificateRevoked(bytes32 indexed certHash, bytes32 indexed batchId, address indexed revoker, string reason);

    error EmptyValue();
    error AlreadyIssued(bytes32 certHash);
    error AlreadyRevoked(bytes32 certHash);
    error UnknownCertificate(bytes32 certHash);
    error BatchAlreadyExists(bytes32 batchId);
    error RootAlreadyRegistered(bytes32 merkleRoot);
    error InvalidReason();

    /// @param issuer Compte du noeud Université ; le déployeur devient ADMIN.
    constructor(address issuer) {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(ISSUER_ROLE, issuer);
    }

    // ----------------------------------------------------------------- Émission

    /// @notice Enregistre l'empreinte SHA-256 d'un diplôme.
    function issueCertificate(bytes32 certHash) external onlyRole(ISSUER_ROLE) {
        if (certHash == bytes32(0)) revert EmptyValue();
        if (_certificates[certHash].issuedAt != 0) revert AlreadyIssued(certHash);
        if (_revocations[certHash].revokedAt != 0) revert AlreadyRevoked(certHash);
        _certificates[certHash] = Certificate(msg.sender, uint64(block.timestamp));
        emit CertificateIssued(certHash, msg.sender);
    }

    /// @notice Enregistre la racine de Merkle d'une promotion.
    /// @param batchId Identifiant choisi par l'émetteur, ex. bytes32("INSAT-GL-2026").
    ///        Il n'est pas issu d'un compteur : il survit donc à une réorganisation.
    /// @param size Nombre de diplômes déclaré (information, non vérifiable on-chain).
    function issueBatch(bytes32 batchId, bytes32 merkleRoot, uint32 size) external onlyRole(ISSUER_ROLE) {
        if (batchId == bytes32(0) || merkleRoot == bytes32(0) || size == 0) revert EmptyValue();
        if (_batches[batchId].issuedAt != 0) revert BatchAlreadyExists(batchId);
        if (batchOfRoot[merkleRoot] != bytes32(0)) revert RootAlreadyRegistered(merkleRoot);
        _batches[batchId] = Batch(merkleRoot, msg.sender, uint64(block.timestamp), size);
        batchOfRoot[merkleRoot] = batchId;
        emit BatchIssued(batchId, merkleRoot, msg.sender, size);
    }

    // --------------------------------------------------------------- Révocation

    /// @notice Révoque un diplôme émis individuellement.
    function revokeCertificate(bytes32 certHash, string calldata reason) external onlyRole(ISSUER_ROLE) {
        if (_certificates[certHash].issuedAt == 0) revert UnknownCertificate(certHash);
        _revoke(certHash, bytes32(0), reason);
    }

    /// @notice Révoque un seul diplôme d'un lot ; la preuve atteste son appartenance.
    function revokeFromBatch(bytes32 batchId, bytes32 certHash, bytes32[] calldata proof, string calldata reason)
        external
        onlyRole(ISSUER_ROLE)
    {
        if (!_isInBatch(batchId, certHash, proof)) revert UnknownCertificate(certHash);
        _revoke(certHash, batchId, reason);
    }

    function _revoke(bytes32 certHash, bytes32 batchId, string calldata reason) private {
        if (_revocations[certHash].revokedAt != 0) revert AlreadyRevoked(certHash);
        if (bytes(reason).length == 0 || bytes(reason).length > MAX_REASON_LENGTH) revert InvalidReason();
        _revocations[certHash] = Revocation(msg.sender, uint64(block.timestamp), reason);
        emit CertificateRevoked(certHash, batchId, msg.sender, reason);
    }

    // ------------------------------------------------- Vérification (eth_call)

    /// @notice Statut d'un diplôme émis individuellement (ou déjà révoqué).
    function verifyCertificate(bytes32 certHash)
        external
        view
        returns (Status status, address issuer, uint64 issuedAt)
    {
        Certificate storage c = _certificates[certHash];
        return (_status(certHash, c.issuedAt != 0), c.issuer, c.issuedAt);
    }

    /// @notice Statut d'un diplôme émis par lot. Une preuve incorrecte donne Unknown.
    function verifyInBatch(bytes32 batchId, bytes32 certHash, bytes32[] calldata proof)
        external
        view
        returns (Status status, address issuer, uint64 issuedAt)
    {
        if (!_isInBatch(batchId, certHash, proof)) return (Status.Unknown, address(0), 0);
        Batch storage b = _batches[batchId];
        return (_status(certHash, true), b.issuer, b.issuedAt);
    }

    function getBatch(bytes32 batchId) external view returns (Batch memory) {
        return _batches[batchId];
    }

    function getRevocation(bytes32 certHash) external view returns (Revocation memory) {
        return _revocations[certHash];
    }

    /// @notice Feuille de Merkle associée à une empreinte.
    function leafOf(bytes32 certHash) public pure returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(certHash))));
    }

    function _status(bytes32 certHash, bool known) private view returns (Status) {
        if (_revocations[certHash].revokedAt != 0) return Status.Revoked;
        return known ? Status.Valid : Status.Unknown;
    }

    function _isInBatch(bytes32 batchId, bytes32 certHash, bytes32[] calldata proof) private view returns (bool) {
        bytes32 root = _batches[batchId].merkleRoot;
        return root != bytes32(0) && MerkleProof.verifyCalldata(proof, root, leafOf(certHash));
    }
}
