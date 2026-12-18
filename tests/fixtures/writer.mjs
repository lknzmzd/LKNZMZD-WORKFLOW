import { openWorkflow } from "../../src/workflow.mjs";

const [, , file, task] = process.argv;
if (task === "interrupt") {
  // The clock is called after updating the row and before inserting its event.
  const interrupted = openWorkflow(file, () => process.exit(73));
  interrupted.resolveIncident("I-1", "Should roll back", "tech-1");
  throw new Error("Missing interruption");
}

const workflow = openWorkflow(file);
try {
  for (let i = 0; i < 10; i++) {
    workflow.assignIncident("I-1", `${task}-${i}`, task);
  }
} finally {
  workflow.close();
}
