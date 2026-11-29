// Physical topology (Core 2.3): site > building > floor > zone > door, with devices bound to a door.
const { getDb } = require("./db");

function resolveDevice(deviceId) {
  return getDb().prepare(`SELECT dv.id AS device_id, dv.name AS device_name,
      d.id AS door_id, d.name AS door, d.door_type, d.entry_exit_direction,
      z.id AS zone_id, z.name AS zone, z.security_level,
      f.id AS floor_id, f.name AS floor, f.floor_number,
      b.id AS building_id, b.name AS building,
      s.id AS site_id, s.name AS site, s.city, s.country, s.timezone
    FROM devices dv
    JOIN physical_doors d ON d.id = dv.door_id
    JOIN physical_zones z ON z.id = d.zone_id
    JOIN physical_floors f ON f.id = z.floor_id
    JOIN physical_buildings b ON b.id = f.building_id
    JOIN physical_sites s ON s.id = b.site_id
    WHERE dv.id = ?`).get(Number(deviceId)) || null;
}

const pathOf = (t) => (t ? [t.site, t.building, t.floor, t.zone, t.door].join(" › ") : null);

module.exports = { resolveDevice, pathOf };
