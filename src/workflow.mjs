export function createWorkflow(clock = () => new Date().toISOString()) {
  const assets = new Map(), incidents = new Map(), events = [];
  const copy = value => JSON.parse(JSON.stringify(value));
  function required(value, label, max = 120) {
    if (typeof value !== "string" || !value.trim() || value.trim().length > max) throw new Error("Invalid " + label);
    return value.trim();
  }
  function record(type, actor, data) {
    const event = {sequence: events.length + 1, at: clock(), type, actor: required(actor, "actor"), data: copy(data)};
    if (typeof event.at !== "string" || !Number.isFinite(Date.parse(event.at))) throw new Error("Invalid event time");
    events.push(event);
  }
  function find(map, id, label) {
    const item = map.get(required(id, label + " ID"));
    if (!item) throw new Error("Unknown " + label);
    return item;
  }
  return {
    registerAsset({id, name, location}, actor) {
      id = required(id, "asset ID");
      if (assets.has(id)) throw new Error("Duplicate asset");
      const asset = {id, name: required(name, "name"), location: required(location, "location")};
      record("asset.registered", actor, asset);
      assets.set(id, asset);
      return copy(asset);
    },
    reportIncident({id, assetId, description, severity}, actor) {
      id = required(id, "incident ID");
      if (incidents.has(id)) throw new Error("Duplicate incident");
      const asset = find(assets, assetId, "asset");
      if (!["low","medium","high","critical"].includes(severity)) throw new Error("Invalid severity");
      const incident = {id, assetId: asset.id, description: required(description,"description",2000),severity,status:"open",technician:null,resolution:null};
      record("incident.reported", actor, incident);
      incidents.set(id, incident);
      return copy(incident);
    },
    assignIncident(id, technician, actor) {
      const current = find(incidents,id,"incident");
      if (current.status !== "open" && current.status !== "assigned") throw new Error("Incident not assignable");
      const next = {...current, status:"assigned", technician:required(technician,"technician")};
      record("incident.assigned", actor, {id:current.id, previousTechnician:current.technician, technician:next.technician});
      incidents.set(current.id,next);
      return copy(next);
    },
    resolveIncident(id, resolution, actor) {
      const current = find(incidents,id,"incident");
      if (current.status !== "assigned") throw new Error("Incident must be assigned");
      const next = {...current,status:"resolved",resolution:required(resolution,"resolution",2000)};
      record("incident.resolved",actor,{id:current.id,resolution:next.resolution});
      incidents.set(current.id,next);
      return copy(next);
    },
    snapshot() {
      return copy({assets:[...assets.values()],incidents:[...incidents.values()],events});
    },
    summary() {
      const result = {assets:assets.size,open:0,assigned:0,resolved:0,criticalUnresolved:0};
      for (const i of incidents.values()) {
        result[i.status]++;
        if (i.severity === "critical" && i.status !== "resolved") result.criticalUnresolved++;
      }
      return result;
    }
  };
}
