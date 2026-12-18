import { deepStrictEqual } from "node:assert";
import { createWorkflow, openWorkflow } from "./workflow.mjs";

const persistent = process.argv.includes("--sqlite");
const demoFile = "data/demo.sqlite";
const demo = persistent ? openWorkflow(demoFile) : createWorkflow();

let snapshot;
try {
  if (!demo.summary().assets) {
    demo.registerAsset({ id: "A-001", name: "Demo conveyor", location: "Training zone" }, "demo-operator");
    demo.reportIncident({
      id: "I-001", assetId: "A-001", description: "Synthetic sensor fault", severity: "high",
    }, "demo-operator");
    demo.assignIncident("I-001", "demo-technician", "demo-operator");
    demo.resolveIncident("I-001", "Synthetic inspection completed", "demo-technician");
  }
  snapshot = { summary: demo.summary(), ...demo.snapshot() };
} finally {
  demo.close();
}

if (persistent) {
  const reopened = openWorkflow(demoFile);
  try {
    deepStrictEqual({ summary: reopened.summary(), ...reopened.snapshot() }, snapshot);
  } finally {
    reopened.close();
  }
}

console.log(JSON.stringify(snapshot, null, 2));
