require("@nomicfoundation/hardhat-ethers");
require("@nomicfoundation/hardhat-chai-matchers");
require("hardhat-gas-reporter");

/** @type {import("hardhat/config").HardhatUserConfig} */
module.exports = {
  solidity: {
    version: "0.8.28",
    // Pas de PUSH0 sur nos réseaux (antérieurs à Shanghai) : cible « paris » obligatoire.
    settings: { evmVersion: "paris", optimizer: { enabled: true, runs: 200 } },
  },
  networks: { hardhat: { hardfork: "london", initialBaseFeePerGas: 1_000_000_000 } },
  gasReporter: { enabled: !!process.env.REPORT_GAS, noColors: true, outputFile: process.env.GAS_FILE, offline: true },
};
