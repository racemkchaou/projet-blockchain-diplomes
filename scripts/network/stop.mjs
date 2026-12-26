// Usage : node scripts/network/stop.mjs <pow|poa>
import { getNet } from "./config.mjs";
import { stopNode } from "./control.mjs";
for (const n of getNet(process.argv[2]).nodes) { await stopNode(n); console.log(`${n.label} arrêté`); }
