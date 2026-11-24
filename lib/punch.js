// Decoding of verify method / in-out values and the "punch type" shown to users.
//
// Biomax HS firmware packs values (see FK SDK sample GetStringVerifyMode / GetIoModeAndDoorMode):
//   verify: each byte from the top holds up to two methods (high nibble, low nibble), e.g. 0x10000000 = FP,
//           0x30000000 = Card, 0x14000000 = FP+Face.  Older firmware uses small codes (1 = FP, 20 = Face ...).
//   io:     low nibble of byte 0 = in/out mode. Push messages deliver it byte-swapped (0x01000000 = 1).

const METHOD = { 1: "Fingerprint", 2: "Password", 3: "Card", 4: "Face", 5: "Finger vein", 6: "Iris", 7: "Voice", 8: "Palm vein" };

const LEGACY_VERIFY = {
  1: "Fingerprint", 2: "Password", 3: "Card", 4: "FP + Password", 5: "FP + Card", 6: "Password + FP",
  7: "Card + FP", 8: "Job No", 9: "Card + Password", 20: "Face", 21: "Face + Card", 22: "Face + Password",
  23: "Card + Face", 24: "Password + Face",
};

// Device-reported types (enumGLogIOMode). 0/1 carry no real information on most terminals.
const IO_LABEL = { 2: "Check Out", 3: "Break In", 4: "Break Out", 5: "OT In", 6: "OT Out", 7: "In (4)", 8: "Out (4)" };

function decodeVerify(v) {
  if (v === null || v === undefined || v === "") return "";
  const n = Number(v) >>> 0;
  if (n < 0x01000000) return LEGACY_VERIFY[n] || (n ? `Mode ${n}` : "");
  const parts = [];
  for (let shift = 24; shift >= 0; shift -= 8) {
    const byte = (n >>> shift) & 0xff;
    const hi = byte >> 4, lo = byte & 0x0f;
    if (!hi) break;
    parts.push(METHOD[hi] || `M${hi}`);
    if (lo) parts.push(METHOD[lo] || `M${lo}`);
  }
  return parts.join(" + ");
}

function decodeIo(io) {
  if (io === null || io === undefined || io === "") return null;
  let n = Number(io) >>> 0;
  if (n >= 0x01000000 && (n & 0x00ffffff) === 0) n = n >>> 24; // byte-swapped (push)
  return n & 0x0f;
}

// seq = 1-based position of this punch within the employee's day.
// explicit = the type was entered by a person (import/manual), so "In" (1) is trusted too.
function punchType(io, seq, explicit, count) {
  const d = decodeIo(io);
  if (d !== null && IO_LABEL[d]) return IO_LABEL[d];
  if (explicit && d === 1) return "Check In";
  if (!seq) return d === 1 ? "Check In" : "";
  // No usable type: derive it from the punch's place in the employee's day.
  // first = Check In, last = Check Out, in between = Break Out / Break In alternately.
  if (!count) return seq % 2 === 1 ? "Check In" : "Check Out";
  if (seq === 1) return "Check In";
  if (seq === count) return "Check Out";
  return seq % 2 === 0 ? "Break Out" : "Break In";
}

// SQL fragment: attendance_logs with seq (position within employee+day), optional date bounds.
function seqCte(fromDate, toDate) {
  const where = [];
  const args = [];
  if (fromDate) { where.push("punch_time >= ?"); args.push(`${fromDate} 00:00:00`); }
  if (toDate) { where.push("punch_time <= ?"); args.push(`${toDate} 23:59:59`); }
  const sql = `WITH lseq AS (
    SELECT l.*, ROW_NUMBER() OVER (PARTITION BY enroll_no, substr(punch_time,1,10) ORDER BY punch_time, id) AS seq,
      COUNT(*) OVER (PARTITION BY enroll_no, substr(punch_time,1,10)) AS day_count
    FROM attendance_logs l ${where.length ? "WHERE " + where.join(" AND ") : ""})`;
  return { sql, args };
}

function decorate(row) {
  const explicit = row.source === "import" || row.source === "manual";
  return {
    ...row,
    verify: decodeVerify(row.verify_mode) || (row.source === "import" ? "Imported" : row.source === "manual" ? "Manual" : ""),
    punch_type: punchType(row.io_mode, row.seq, explicit, row.day_count),
  };
}

module.exports = { decodeVerify, decodeIo, punchType, seqCte, decorate };
