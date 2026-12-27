import hre from "hardhat";
import { expect } from "chai";
import { readJournal } from "../lib/journal.mjs";

const { ethers } = hre;
const H = ethers.sha256(ethers.toUtf8Bytes("diplome"));
const LOT = ethers.encodeBytes32String("INSAT-GL-2026");

describe("Journal du registre", () => {
  let reg, admin, issuer, other, deployTx, ISSUER;
  beforeEach(async () => {
    [admin, issuer, other] = await ethers.getSigners();
    const c = await ethers.deployContract("CertificateRegistry", [issuer.address], admin);
    deployTx = c.deploymentTransaction().hash;
    reg = c.connect(issuer);
    ISSUER = await reg.ISSUER_ROLE();
  });

  it("les rôles du déploiement figurent au journal, sans alerte", async () => {
    const j = await readJournal(reg, deployTx);
    expect(j.alerts).to.equal(0);
    expect(j.rows.map((r) => r.detail)).to.deep.equal([`ISSUER à ${issuer.address}`, `ADMIN à ${admin.address}`]);
  });
  it("retrace émission, lot et révocation, du plus récent au plus ancien", async () => {
    await reg.issueCertificate(H);
    await reg.issueBatch(LOT, H, 12);
    await reg.revokeCertificate(H, "Fraude");
    const { rows, total, alerts } = await readJournal(reg, deployTx);
    expect([total, alerts]).to.deep.equal([5, 0]);
    expect(rows.slice(0, 3).map((r) => r.operation)).to.deep.equal(["Révocation", "Émission d'un lot", "Émission"]);
    expect(rows[0].detail).to.contain("Fraude");
    expect(rows[1].detail).to.equal("INSAT-GL-2026 (12 diplômes déclarés)");
    expect(rows[2]).to.include({ account: issuer.address, detail: H });
    expect(rows[2].time).to.be.greaterThan(0);
  });
  it("signale un émetteur nommé après le déploiement", async () => {
    await reg.connect(admin).grantRole(ISSUER, other.address);
    const { rows, alerts } = await readJournal(reg, deployTx);
    expect(alerts).to.equal(1);
    expect(rows[0].alert).to.equal("Rôle accordé après le déploiement");
  });
  it("signale l'ADMIN qui s'attribue le rôle ISSUER, même une fois le rôle retiré", async () => {
    await reg.connect(admin).grantRole(ISSUER, admin.address);
    await reg.connect(admin).revokeRole(ISSUER, admin.address);
    const { rows, alerts } = await readJournal(reg, deployTx);
    expect(alerts).to.equal(1);
    expect(rows[1].alert).to.equal("Cumul des rôles ADMIN et ISSUER");
  });
  it("garde les alertes au-delà de la limite d'affichage", async () => {
    await reg.connect(admin).grantRole(ISSUER, other.address);
    for (let i = 0; i < 3; i++) await reg.issueCertificate(ethers.id(`d${i}`));
    const { rows, total } = await readJournal(reg, deployTx, 2);
    expect(total).to.equal(6);
    expect(rows.map((r) => r.operation)).to.deep.equal(["Émission", "Émission", "Rôle accordé"]);
  });
});
