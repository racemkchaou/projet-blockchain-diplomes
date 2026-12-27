import { expect } from "chai";
import { crossCheck } from "../app/public/verdict.js";

const [UNKNOWN, VALID, REVOKED] = [0n, 1n, 2n];

describe("Contre-vérification par un second noeud", () => {
  it("deux réponses identiques ne changent pas le verdict", () => {
    for (const s of [UNKNOWN, VALID, REVOKED]) expect(crossCheck(s, s).conflict).to.equal(undefined);
  });
  it("un témoin muet est signalé sans bloquer la vérification", () => {
    const r = crossCheck(VALID, null);
    expect(r.conflict).to.equal(undefined);
    expect(r.note).to.contain("non effectuée");
  });
  it("une révocation connue du seul témoin empêche de conclure « Valide »", () => {
    expect(crossCheck(VALID, REVOKED).conflict).to.contain("révoqué");
    expect(crossCheck(UNKNOWN, REVOKED).conflict).to.contain("révoqué");
  });
  it("un diplôme connu d'un seul noeud donne une divergence", () => {
    expect(crossCheck(UNKNOWN, VALID).conflict).to.contain("réessayez");
    expect(crossCheck(VALID, UNKNOWN).conflict).to.contain("réessayez");
  });
  it("une révocation connue de notre noeud l'emporte sur un témoin en retard", () => {
    const r = crossCheck(REVOKED, VALID);
    expect(r.conflict).to.equal(undefined);
    expect(r.note).to.contain("réponse différente");
  });
});
