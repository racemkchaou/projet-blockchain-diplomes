import { expect } from "chai";
import { encodeBytes32String, sha256, toUtf8Bytes } from "ethers";
import { batchProofs, byName, matchOrder, proofError, proofName } from "../lib/proofs.mjs";

const info = { address: "0x5FbDB2315678afecb367f032d93F642f64180aa3", chainId: 4243 };
const file = (name) => ({ name, sha256: sha256(toUtf8Bytes(name)) });
const root = (files) => batchProofs("LOT", files.map((f) => f.sha256), info).root;

describe("Fichiers de preuve d'un lot", () => {
  const files = ["d1.pdf", "d2.pdf", "d10.pdf"].map(file);
  const { batchId, proofs } = batchProofs("LOT", files.map((f) => f.sha256), info);

  it("contiennent les champs demandés et une preuve cohérente", () => {
    expect(batchId).to.equal(encodeBytes32String("LOT"));
    for (const [i, p] of proofs.entries()) {
      expect(p).to.include({ batchId, sha256: files[i].sha256, merkleRoot: root(files), contract: info.address, chainId: 4243 });
      expect(proofError(files[i].sha256, p)).to.equal(null);
    }
  });
  it("retrouve l'ordre alphabétique, l'ordre de l'explorateur ou l'ordre fourni", () => {
    const alpha = [...files].sort(byName);
    expect(alpha.map((f) => f.name)).to.deep.equal(["d1.pdf", "d10.pdf", "d2.pdf"]);
    expect(matchOrder(files, root(alpha))).to.deep.equal(alpha);
    expect(matchOrder(alpha, root(files))).to.deep.equal(files);
    // Ordre quelconque sur quatre fichiers : reconnu seulement s'il est fourni tel quel
    const four = [...files, file("d3.pdf")], odd = [four[0], four[3], four[2], four[1]];
    expect(matchOrder(odd, root(odd))).to.deep.equal(odd);
    expect(matchOrder(four, root(odd))).to.equal(null);
  });
  it("refuse un dossier où un PDF manque ou a changé", () => {
    expect(matchOrder(files.slice(1), root(files))).to.equal(null);
    expect(matchOrder([file("autre"), ...files.slice(1)], root(files))).to.equal(null);
  });
  it("explique le rejet d'une preuve altérée, étrangère ou mal formée", () => {
    const [p] = proofs, h = files[0].sha256;
    expect(proofError(h, { ...p, proof: [...p.proof].reverse() })).to.contain("incorrecte");
    expect(proofError(files[1].sha256, p)).to.contain("ne correspond pas");
    for (const bad of [null, {}, { ...p, proof: undefined }, { ...p, proof: ["0x12"] }]) expect(proofError(h, bad)).to.contain("mal formé");
  });
  it("nomme la preuve d'après le PDF", () => {
    expect(proofName("diplome-001.PDF")).to.equal("diplome-001.preuve.json");
  });
});
