import hre from "hardhat";
import "@nomicfoundation/hardhat-chai-matchers"; // enregistrement explicite (tests ESM sous Windows)
import { expect } from "chai";
import { SimpleMerkleTree } from "@openzeppelin/merkle-tree";
import { buildTree, leafOf, hashPair, verifyProof } from "../lib/merkle.mjs";

const { ethers } = hre;
const sha = (s) => ethers.sha256(ethers.toUtf8Bytes(s));
const promo = (n, tag = "diplome") => Array.from({ length: n }, (_, i) => sha(`${tag}-${i}`));
const BATCH = ethers.encodeBytes32String("INSAT-GL-2026");
const UNKNOWN = 0n, VALID = 1n, REVOKED = 2n;

describe("CertificateRegistry", () => {
  let reg, admin, issuer, other;
  const H = sha("diplome individuel");

  beforeEach(async () => {
    [admin, issuer, other] = await ethers.getSigners();
    reg = (await ethers.deployContract("CertificateRegistry", [issuer.address], admin)).connect(issuer);
  });
  const asOther = () => reg.connect(other);
  const denied = (tx, who, role) => expect(tx).to.be.revertedWithCustomError(reg, "AccessControlUnauthorizedAccount").withArgs(who.address, role);

  describe("Rôles", () => {
    it("le déployeur est ADMIN, l'Université est ISSUER, sans cumul", async () => {
      const A = await reg.DEFAULT_ADMIN_ROLE(), I = await reg.ISSUER_ROLE();
      expect(await reg.hasRole(A, admin.address)).to.equal(true);
      expect(await reg.hasRole(I, issuer.address)).to.equal(true);
      expect(await reg.hasRole(I, admin.address)).to.equal(false);
      expect(await reg.hasRole(A, issuer.address)).to.equal(false);
    });
    it("l'ADMIN peut retirer le rôle d'un émetteur compromis", async () => {
      const I = await reg.ISSUER_ROLE();
      await reg.connect(admin).revokeRole(I, issuer.address);
      await denied(reg.issueCertificate(H), issuer, I);
    });
    it("un ISSUER ne peut pas nommer d'autres émetteurs", async () => {
      await denied(reg.grantRole(await reg.ISSUER_ROLE(), other.address), issuer, await reg.DEFAULT_ADMIN_ROLE());
    });
  });

  describe("Émission individuelle", () => {
    it("[1] émet un diplôme et déclenche CertificateIssued", async () => {
      await expect(reg.issueCertificate(H)).to.emit(reg, "CertificateIssued").withArgs(H, issuer.address);
    });
    it("[2] rejette une double émission", async () => {
      await reg.issueCertificate(H);
      await expect(reg.issueCertificate(H)).to.be.revertedWithCustomError(reg, "AlreadyIssued").withArgs(H);
    });
    it("[3] rejette l'émission par un compte non autorisé, y compris l'ADMIN", async () => {
      const I = await reg.ISSUER_ROLE();
      await denied(asOther().issueCertificate(H), other, I);
      await denied(reg.connect(admin).issueCertificate(H), admin, I);
      await denied(asOther().issueBatch(BATCH, H, 1), other, I);
    });
    it("rejette une empreinte nulle", async () => {
      await expect(reg.issueCertificate(ethers.ZeroHash)).to.be.revertedWithCustomError(reg, "EmptyValue");
    });
  });

  describe("Vérification et révocation", () => {
    it("[4] vérifie un diplôme émis, depuis un compte sans rôle", async () => {
      await reg.issueCertificate(H);
      const r = await asOther().verifyCertificate(H);
      expect(r.status).to.equal(VALID);
      expect(r.issuer).to.equal(issuer.address);
      expect(r.issuedAt).to.be.greaterThan(0n);
    });
    it("renvoie Unknown pour une empreinte jamais émise", async () => {
      expect((await reg.verifyCertificate(sha("inconnu"))).status).to.equal(UNKNOWN);
    });
    it("[5] révoque avec motif et déclenche CertificateRevoked", async () => {
      await reg.issueCertificate(H);
      await expect(reg.revokeCertificate(H, "Erreur administrative")).to.emit(reg, "CertificateRevoked")
        .withArgs(H, ethers.ZeroHash, issuer.address, "Erreur administrative");
    });
    it("[6] un diplôme révoqué est identifié comme révoqué, motif compris", async () => {
      await reg.issueCertificate(H);
      await reg.revokeCertificate(H, "Fraude");
      expect((await reg.verifyCertificate(H)).status).to.equal(REVOKED);
      const rev = await reg.getRevocation(H);
      expect(rev.reason).to.equal("Fraude");
      expect(rev.revoker).to.equal(issuer.address);
    });
    it("rejette les révocations illégitimes : tiers, inconnu, doublon, motif vide ou trop long", async () => {
      await expect(reg.revokeCertificate(H, "x")).to.be.revertedWithCustomError(reg, "UnknownCertificate");
      await reg.issueCertificate(H);
      await denied(asOther().revokeCertificate(H, "x"), other, await reg.ISSUER_ROLE());
      await expect(reg.revokeCertificate(H, "")).to.be.revertedWithCustomError(reg, "InvalidReason");
      await expect(reg.revokeCertificate(H, "x".repeat(129))).to.be.revertedWithCustomError(reg, "InvalidReason");
      await reg.revokeCertificate(H, "x");
      await expect(reg.revokeCertificate(H, "x")).to.be.revertedWithCustomError(reg, "AlreadyRevoked");
      await expect(reg.issueCertificate(H)).to.be.revertedWithCustomError(reg, "AlreadyIssued");
    });
  });

  describe("Émission par lot", () => {
    const hashes = promo(10);
    const tree = buildTree(hashes);
    beforeEach(() => reg.issueBatch(BATCH, tree.root, 10));

    it("enregistre le lot et déclenche BatchIssued", async () => {
      const t = buildTree(promo(3, "autre")), id = ethers.encodeBytes32String("LOT-2");
      await expect(reg.issueBatch(id, t.root, 3)).to.emit(reg, "BatchIssued").withArgs(id, t.root, issuer.address, 3);
      expect((await reg.getBatch(id)).merkleRoot).to.equal(t.root);
    });
    it("rejette un identifiant ou une racine déjà utilisés, et les valeurs vides", async () => {
      await expect(reg.issueBatch(BATCH, H, 1)).to.be.revertedWithCustomError(reg, "BatchAlreadyExists");
      await expect(reg.issueBatch(H, tree.root, 10)).to.be.revertedWithCustomError(reg, "RootAlreadyRegistered");
      await expect(reg.issueBatch(H, H, 0)).to.be.revertedWithCustomError(reg, "EmptyValue");
    });
    it("[7] accepte la preuve valide de chaque diplôme du lot", async () => {
      for (const [i, h] of hashes.entries()) expect((await asOther().verifyInBatch(BATCH, h, tree.proofs[i])).status).to.equal(VALID);
    });
    it("[8] rejette une preuve altérée, tronquée, d'un autre diplôme ou d'un autre lot", async () => {
      const p = tree.proofs[0];
      const flipped = [p[0].slice(0, -1) + (p[0].endsWith("0") ? "1" : "0"), ...p.slice(1)];
      for (const [id, h, proof] of [[BATCH, hashes[0], flipped], [BATCH, hashes[0], p.slice(1)], [BATCH, hashes[0], []],
        [BATCH, hashes[1], p], [BATCH, sha("faux"), p], [H, hashes[0], p]])
        expect((await reg.verifyInBatch(id, h, proof)).status).to.equal(UNKNOWN);
    });
    it("un noeud interne ne peut pas passer pour un diplôme", async () => {
      const inner = tree.layers[1][0];
      expect((await reg.verifyInBatch(BATCH, inner, tree.proofs[0].slice(1))).status).to.equal(UNKNOWN);
    });
    it("révoque un diplôme du lot sans affecter les autres", async () => {
      await expect(reg.revokeFromBatch(BATCH, hashes[3], tree.proofs[3], "Fraude")).to.emit(reg, "CertificateRevoked")
        .withArgs(hashes[3], BATCH, issuer.address, "Fraude");
      for (const [i, h] of hashes.entries())
        expect((await reg.verifyInBatch(BATCH, h, tree.proofs[i])).status).to.equal(i === 3 ? REVOKED : VALID);
      expect((await reg.verifyCertificate(hashes[3])).status).to.equal(REVOKED); // même sans preuve
    });
    it("rejette la révocation d'un lot sans preuve valide ou sans rôle", async () => {
      await expect(reg.revokeFromBatch(BATCH, sha("faux"), tree.proofs[3], "x")).to.be.revertedWithCustomError(reg, "UnknownCertificate");
      await denied(asOther().revokeFromBatch(BATCH, hashes[3], tree.proofs[3], "x"), other, await reg.ISSUER_ROLE());
    });
  });

  describe("Cohérence application / contrat", () => {
    it("même feuille en JavaScript et en Solidity", async () => {
      expect(leafOf(H)).to.equal(await reg.leafOf(H));
    });
    it("toutes les tailles de 1 à 17 (arbres déséquilibrés compris)", async () => {
      for (let n = 1; n <= 17; n++) {
        const hs = promo(n, `t${n}`), t = buildTree(hs), id = ethers.encodeBytes32String(`T${n}`);
        await reg.issueBatch(id, t.root, n);
        for (const [i, h] of hs.entries()) {
          expect(verifyProof(h, t.proofs[i], t.root)).to.equal(true);
          expect((await reg.verifyInBatch(id, h, t.proofs[i])).status).to.equal(VALID);
        }
      }
    });
    it("le hachage des paires est celui de la bibliothèque OpenZeppelin", () => {
      const [a, b] = promo(2).map(leafOf);
      expect(SimpleMerkleTree.of([a, b], { sortLeaves: true }).root).to.equal(hashPair(a, b));
    });
    it("refuse les promotions vides ou avec doublons", () => {
      expect(() => buildTree([])).to.throw("vide");
      expect(() => buildTree([H, H])).to.throw("double");
    });
  });
});
