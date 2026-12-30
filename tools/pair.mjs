// npm run pair -- <11-digit Matter code> [lamp IP]
// Pairs this program with a lamp that is already on your network. Get the code from the app that controls the lamp now
// (Apple Home: lamp settings > Turn On Pairing Mode. Google Home: Linked Matter apps & services). Your current app keeps working.
import path from "node:path";
import { fileURLToPath } from "node:url";
import "@matter/nodejs";
import { Environment, Logger } from "@matter/main";
import { GeneralCommissioning } from "@matter/main/clusters";
import { ManualPairingCodeCodec } from "@matter/main/types";
import { CommissioningController } from "@project-chip/matter.js";

const code = String(process.argv[2] || "").replace(/\D/g, ""), ip = process.argv[3];
if (code.length !== 11 && code.length !== 21) { console.error("Usage: npm run pair -- <11-digit Matter code> [lamp IP]"); process.exit(1); }
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const env = Environment.default;
env.vars.set("storage.path", path.join(process.env.DUSK_DATA || path.join(root, "data"), "matter"));
Logger.level = process.env.MATTER_LOG || "warn";
let pairing;
try { pairing = ManualPairingCodeCodec.decode(code); } catch (e) { console.error("That code is not valid: " + e.message); process.exit(1); }
const { shortDiscriminator, passcode } = pairing;
const controller = new CommissioningController({ environment: { environment: env, id: "dusk-light" }, autoConnect: false, adminFabricLabel: "dusk-light" });
await controller.start();
if (controller.getCommissionedNodes().length) { console.error("A lamp is already paired. Move the data/matter folder away to start over."); process.exit(1); }
console.log("Looking for the lamp, this can take a minute…");
try {
  const id = await controller.commissionNode({
    commissioning: { regulatoryLocation: GeneralCommissioning.RegulatoryLocationType.IndoorOutdoor, regulatoryCountryCode: "XX" },
    discovery: ip ? { knownAddress: { ip, port: 5540, type: "udp" }, identifierData: { shortDiscriminator } } : { identifierData: { shortDiscriminator }, discoveryCapabilities: { ble: false } },
    passcode,
  });
  console.log(`Paired as node ${id}. Now run: npm start`);
  await controller.close();
  process.exit(0);
} catch (e) { console.error("Pairing failed: " + e.message); process.exit(1); }
