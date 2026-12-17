import { createWorkflow } from "./workflow.mjs";
const w=createWorkflow();
w.registerAsset({id:"A-001",name:"Demo conveyor",location:"Training zone"},"demo-operator");
w.reportIncident({id:"I-001",assetId:"A-001",description:"Synthetic sensor fault",severity:"high"},"demo-operator");
w.assignIncident("I-001","demo-technician","demo-operator");
w.resolveIncident("I-001","Synthetic inspection completed","demo-technician");
console.log(JSON.stringify({summary:w.summary(),...w.snapshot()},null,2));
