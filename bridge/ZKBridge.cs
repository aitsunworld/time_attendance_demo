// ZKBridge - x86 command-line bridge between Node.js and the ZKTeco Standalone SDK (zkemkeeper.dll, COM).
// Same command set and JSON output as BiomaxBridge so the app can treat both brands alike.
//
// Requires the ZKTeco "Standalone SDK" to be installed/registered (zkemkeeper.ZKEM.1 COM class).
// The ZKFinger / "Fingerprint Reader Standard Driver" package is NOT this SDK (it is for USB scanners).
//
// Usage: ZKBridge.exe <command> --ip 192.168.1.201 [--port 4370] [--machine 1] [--password 0] [--timeout 5000]
// Commands: ping | info | logs [--all] | users | setname --id N --name X | enable --id N --flag 1|0
//           adduser --id N --name X [--userpwd 1234] [--card 123456] [--privilege 0]
//           deluser --id N | settime | clearlogs
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

static class Program
{
    static readonly Dictionary<string, string> Opt = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    static dynamic Zk;
    static int M = 1;

    static int Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        if (args.Length == 0) { Fail("No command given", -100); return 2; }
        string cmd = args[0].ToLowerInvariant();
        for (int i = 1; i < args.Length; i++)
        {
            if (args[i].StartsWith("--"))
            {
                string key = args[i].Substring(2);
                string val = (i + 1 < args.Length && !args[i + 1].StartsWith("--")) ? args[++i] : "1";
                Opt[key] = val;
            }
        }
        try
        {
            Type t = Type.GetTypeFromProgID("zkemkeeper.ZKEM.1") ?? Type.GetTypeFromProgID("zkemkeeper.ZKEM");
            if (t == null)
            {
                Fail("ZKTeco Standalone SDK is not installed (zkemkeeper.dll is not registered). Install the ZKTeco Standalone SDK and run its register script as Administrator.", -101);
                return 1;
            }
            Zk = Activator.CreateInstance(t);
            if (cmd == "ping") { Out("{\"ok\":true,\"bridge\":\"ZKBridge 1.0\"}"); return 0; }

            string err = Connect();
            if (err != null) { Fail(err, -2); return 1; }
            try
            {
                switch (cmd)
                {
                    case "info": Info(); break;
                    case "logs": Logs(); break;
                    case "users": Users(); break;
                    case "setname": SetName(); break;
                    case "enable": EnableUser(); break;
                    case "adduser": AddUser(); break;
                    case "deluser": DelUser(); break;
                    case "getenroll": GetEnroll(); break;
                    case "putenroll": PutEnroll(); break;
                    case "settime": SetTime(); break;
                    case "clearlogs": ClearLogs(); break;
                    default: Fail("Unknown command: " + cmd, -100); return 2;
                }
            }
            finally
            {
                try { Zk.EnableDevice(M, true); } catch { }
                try { Zk.Disconnect(); } catch { }
            }
            return 0;
        }
        catch (Exception ex) { Fail(ex.GetType().Name + ": " + ex.Message, -1); return 1; }
    }

    static string Get(string k, string d) { string v; return Opt.TryGetValue(k, out v) ? v : d; }
    static int GetInt(string k, int d) { int v; return int.TryParse(Get(k, ""), out v) ? v : d; }

    static int LastError() { int e = 0; try { Zk.GetLastError(ref e); } catch { } return e; }

    static string Connect()
    {
        string ip = Get("ip", "");
        if (ip.Length == 0) return "No IP address";
        M = GetInt("machine", 1);
        int pwd = GetInt("password", 0);
        int attempts = Math.Max(1, GetInt("retries", 3));
        for (int i = 0; i < attempts; i++)
        {
            try { if (pwd != 0) Zk.SetCommPassword(pwd); } catch { }
            bool ok = Zk.Connect_Net(ip, GetInt("port", 4370));
            if (ok) return null;
            int e = LastError();
            if (e == -4 || e == 4) return "Cannot connect: wrong communication password";
            System.Threading.Thread.Sleep(1500);
        }
        return "Cannot connect to device at " + ip + ":" + GetInt("port", 4370) + " (error " + LastError() + ")";
    }

    static void Info()
    {
        var sb = new StringBuilder("{\"ok\":true");
        var stat = new[] { new[] { "1", "managers" }, new[] { "2", "users" }, new[] { "3", "fingerprints" }, new[] { "4", "passwords" },
                           new[] { "6", "generalLogs" }, new[] { "8", "maxUsers" }, new[] { "9", "maxLogs" }, new[] { "21", "faces" } };
        foreach (var s in stat)
        {
            int v = 0;
            try { if (Zk.GetDeviceStatus(M, int.Parse(s[0]), ref v)) sb.Append(",\"" + s[1] + "\":" + v); } catch { }
        }
        string str = "";
        try { if (Zk.GetSerialNumber(M, out str)) sb.Append(",\"serialNumber\":" + J(Clean(str))); } catch { }
        str = "";
        try { if (Zk.GetProductCode(M, out str)) sb.Append(",\"productCode\":" + J(Clean(str))); } catch { }
        str = "";
        try { if (Zk.GetDeviceStrInfo(M, 1, out str)) sb.Append(",\"productName\":" + J(Clean(str))); } catch { }
        str = "";
        try { if (Zk.GetFirmwareVersion(M, ref str)) sb.Append(",\"firmware\":" + J(Clean(str))); } catch { }
        str = "";
        try { if (Zk.GetPlatform(M, ref str)) sb.Append(",\"platform\":" + J(Clean(str))); } catch { }
        int y = 0, mo = 0, d = 0, h = 0, mi = 0, se = 0;
        try { if (Zk.GetDeviceTime(M, ref y, ref mo, ref d, ref h, ref mi, ref se)) sb.Append(",\"deviceTime\":" + J(Fmt(y, mo, d, h, mi, se))); } catch { }
        sb.Append(",\"stringId\":true}");
        Out(sb.ToString());
    }

    // ZK devices have no "read mark"; logs always returns all records (the app de-duplicates).
    static void Logs()
    {
        Zk.EnableDevice(M, false);
        if (!Zk.ReadGeneralLogData(M))
        {
            int e = LastError();
            if (e == 0 || e == -100 || e == 100) { Out("{\"ok\":true,\"count\":0,\"logs\":[]}"); return; }
            Fail("ReadGeneralLogData failed (error " + e + ")", e); return;
        }
        var sb = new StringBuilder();
        int count = 0;
        string id = ""; int verify = 0, io = 0, y = 0, mo = 0, d = 0, h = 0, mi = 0, se = 0, wc = 0;
        while (Zk.SSR_GetGeneralLogData(M, out id, out verify, out io, out y, out mo, out d, out h, out mi, out se, ref wc))
        {
            if (count > 0) sb.Append(',');
            sb.Append("{\"id\":" + J(Clean(id)) + ",\"verify\":" + MapVerify(verify) + ",\"io\":" + MapIo(io) +
                      ",\"time\":" + J(Fmt(y, mo, d, h, mi, se)) + "}");
            count++;
        }
        Out("{\"ok\":true,\"count\":" + count + ",\"logs\":[" + sb + "]}");
    }

    // ZK verify codes -> app (Biomax-style) verify codes so reports show the same labels.
    static int MapVerify(int v)
    {
        switch (v) { case 0: return 2; case 1: return 1; case 2: return 3; case 15: return 20; default: return v >= 15 ? 20 : v; }
    }
    // ZK in/out: 0 check-in, 1 check-out, 2 break-out, 3 break-in, 4 OT-in, 5 OT-out
    static int MapIo(int io)
    {
        switch (io) { case 0: return 1; case 1: return 2; case 2: return 4; case 3: return 3; case 4: return 5; case 5: return 6; default: return 0; }
    }

    static void Users()
    {
        Zk.EnableDevice(M, false);
        Zk.ReadAllUserID(M);
        var sb = new StringBuilder();
        int count = 0;
        string id = "", name = "", pwd = ""; int priv = 0; bool en = true;
        var ids = new List<string>();
        while (Zk.SSR_GetAllUserInfo(M, out id, out name, out pwd, out priv, out en))
        {
            string card = "";
            try { string c; if (Zk.GetStrCardNumber(out c)) card = Clean(c); } catch { }
            if (card == "0") card = "";
            if (count > 0) sb.Append(',');
            sb.Append("{\"id\":" + J(Clean(id)) + ",\"name\":" + J(Clean(name)) + ",\"privilege\":" + priv +
                      ",\"enabled\":" + (en ? 1 : 0) + ",\"card\":" + J(card) + ",\"backups\":[]}");
            count++;
        }
        Out("{\"ok\":true,\"count\":" + count + ",\"users\":[" + sb + "]}");
    }

    // Reads one user. Returns false if not on the device.
    static bool GetUser(string id, out string name, out string pwd, out int priv, out bool en)
    {
        name = ""; pwd = ""; priv = 0; en = true;
        try { return Zk.SSR_GetUserInfo(M, id, out name, out pwd, out priv, out en); } catch { return false; }
    }

    static void SetName()
    {
        string id = Get("id", ""), name = Get("name", "");
        string oldName, pwd; int priv; bool en;
        if (!GetUser(id, out oldName, out pwd, out priv, out en)) { Fail("User " + id + " not found on device", -8); return; }
        if (!Zk.SSR_SetUserInfo(M, id, name, pwd, priv, en)) { Fail("SetUserInfo failed (error " + LastError() + ")", LastError()); return; }
        try { Zk.RefreshData(M); } catch { }
        Out("{\"ok\":true}");
    }

    static void EnableUser()
    {
        string id = Get("id", ""); bool flag = GetInt("flag", 1) == 1;
        string n, p; int pr; bool e;
        if (!GetUser(id, out n, out p, out pr, out e)) { Fail("User " + id + " not found on device", -8); return; }
        if (!Zk.SSR_EnableUser(M, id, flag)) { Fail("EnableUser failed (error " + LastError() + ")", LastError()); return; }
        Out("{\"ok\":true}");
    }

    // ZK devices accept a user with just a name, so card/PIN are optional here.
    static void AddUser()
    {
        string id = Get("id", ""), name = Get("name", "");
        string pwd = Get("userpwd", null), card = Get("card", "");
        string oldName, oldPwd; int priv; bool en;
        bool exists = GetUser(id, out oldName, out oldPwd, out priv, out en);
        if (!exists) { priv = GetInt("privilege", 0); en = true; oldPwd = ""; }
        Zk.EnableDevice(M, false);
        if (card.Length > 0) { try { Zk.SetStrCardNumber(card); } catch { } }
        else if (exists) { try { string c; if (Zk.GetStrCardNumber(out c)) Zk.SetStrCardNumber(c); } catch { } }
        else { try { Zk.SetStrCardNumber("0"); } catch { } }
        if (!Zk.SSR_SetUserInfo(M, id, name, pwd ?? oldPwd, priv, en))
        {
            Fail("SetUserInfo failed (error " + LastError() + ")", LastError()); return;
        }
        try { Zk.RefreshData(M); } catch { }
        Out("{\"ok\":true,\"saved\":" + J(exists ? "updated" : "created") + "}");
    }

    // Read-only: card, PIN, fingerprint templates (0-9) and face template of one user, as opaque items
    // "F|index|flag|template" / "V|index|length|template" that putenroll writes back on another ZKTeco terminal.
    static void GetEnroll()
    {
        string id = Get("id", "").Trim();
        string name, pwd; int priv; bool en;
        Zk.EnableDevice(M, false);
        Zk.ReadAllUserID(M);
        try { Zk.ReadAllTemplate(M); } catch { }
        if (!GetUser(id, out name, out pwd, out priv, out en)) { Out("{\"ok\":true,\"found\":false,\"id\":" + J(id) + "}"); return; }
        string card = "";
        try { string c; if (Zk.GetStrCardNumber(out c)) card = Clean(c); } catch { }
        if (card == "0") card = "";
        var items = new List<string>();
        int fingers = 0, faces = 0;
        for (int i = 0; i < 10; i++)
        {
            try
            {
                int flag = 0, len = 0; string tmp = "";
                if (Zk.GetUserTmpExStr(M, id, i, out flag, out tmp, out len) && !string.IsNullOrEmpty(tmp))
                { items.Add("F|" + i + "|" + flag + "|" + tmp); fingers++; }
            }
            catch { }
        }
        try
        {
            string face = ""; int flen = 0;
            if (Zk.GetUserFaceStr(M, id, 50, ref face, ref flen) && !string.IsNullOrEmpty(face))
            { items.Add("V|50|" + flen + "|" + face); faces++; }
        }
        catch { }
        var sb = new StringBuilder();
        for (int i = 0; i < items.Count; i++) { if (i > 0) sb.Append(','); sb.Append(J(items[i])); }
        Out("{\"ok\":true,\"found\":true,\"brand\":\"zkteco\",\"id\":" + J(id) + ",\"name\":" + J(Clean(name)) + ",\"privilege\":" + priv +
            ",\"card\":" + J(card) + ",\"pin\":" + J(Clean(pwd)) + ",\"fingers\":" + fingers + ",\"faces\":" + faces + ",\"items\":[" + sb + "]}");
    }

    // Creates/updates --id with --name, --card, --userpwd, --privilege, then writes the template items in --file.
    static void PutEnroll()
    {
        string id = Get("id", "").Trim(), name = Get("name", ""), card = Get("card", ""), pin = Get("userpwd", ""), path = Get("file", "");
        if (id.Length == 0) { Fail("Enroll number is required", -5); return; }
        string oldName, oldPwd; int priv; bool en;
        bool exists = GetUser(id, out oldName, out oldPwd, out priv, out en);
        if (!exists) { priv = 0; en = true; oldPwd = ""; }
        priv = GetInt("privilege", priv);
        Zk.EnableDevice(M, false);
        try
        {
            if (card.Length > 0) Zk.SetStrCardNumber(card);
            else if (exists) { string c; if (Zk.GetStrCardNumber(out c)) Zk.SetStrCardNumber(c); }
            else Zk.SetStrCardNumber("0");
        }
        catch { }
        if (!Zk.SSR_SetUserInfo(M, id, name.Length > 0 ? name : oldName, pin.Length > 0 ? pin : oldPwd, priv, true))
        { Fail("SetUserInfo failed (error " + LastError() + ")", LastError()); return; }
        int written = 0; var errors = new List<string>();
        if (path.Length > 0 && System.IO.File.Exists(path))
        {
            foreach (string line in System.IO.File.ReadAllLines(path, Encoding.ASCII))
            {
                string[] p = line.Trim().Split(new[] { '|' }, 4);
                if (p.Length != 4) continue;
                int idx = int.Parse(p[1], CultureInfo.InvariantCulture), n = int.Parse(p[2], CultureInfo.InvariantCulture);
                bool ok = false;
                try
                {
                    if (p[0] == "F") ok = Zk.SetUserTmpExStr(M, id, idx, n, p[3]);
                    else if (p[0] == "V") ok = Zk.SetUserFaceStr(M, id, idx, p[3], n);
                }
                catch (Exception ex) { errors.Add((p[0] == "F" ? "fingerprint " + (idx + 1) : "face") + ": " + ex.Message); continue; }
                if (ok) written++; else errors.Add((p[0] == "F" ? "fingerprint " + (idx + 1) : "face") + ": error " + LastError());
            }
        }
        try { Zk.RefreshData(M); } catch { }
        Out("{\"ok\":true,\"written\":" + written + ",\"saved\":" + J(exists ? "updated" : "created") + ",\"warnings\":" + J(string.Join("; ", errors)) + "}");
    }

    static void DelUser()
    {
        string id = Get("id", "");
        string n, p; int pr; bool e;
        if (!GetUser(id, out n, out p, out pr, out e)) { Fail("User " + id + " not found on device", -8); return; }
        Zk.EnableDevice(M, false);
        // backup 12 = delete the user together with all fingerprints, password and card
        if (!Zk.SSR_DeleteEnrollData(M, id, 12)) { Fail("DeleteEnrollData failed (error " + LastError() + ")", LastError()); return; }
        try { Zk.RefreshData(M); } catch { }
        Out("{\"ok\":true,\"deleted\":1}");
    }

    static void SetTime()
    {
        DateTime t = DateTime.Now;
        if (!Zk.SetDeviceTime2(M, t.Year, t.Month, t.Day, t.Hour, t.Minute, t.Second))
        {
            if (!Zk.SetDeviceTime(M)) { Fail("SetDeviceTime failed (error " + LastError() + ")", LastError()); return; }
        }
        Out("{\"ok\":true,\"time\":" + J(t.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture)) + "}");
    }

    static void ClearLogs()
    {
        Zk.EnableDevice(M, false);
        if (!Zk.ClearGLog(M)) { Fail("ClearGLog failed (error " + LastError() + ")", LastError()); return; }
        try { Zk.RefreshData(M); } catch { }
        Out("{\"ok\":true}");
    }

    // ---------- helpers ----------
    static string Clean(string s) { s = s ?? ""; int z = s.IndexOf('\0'); if (z >= 0) s = s.Substring(0, z); return s.Trim(); }
    static string Fmt(int y, int mo, int d, int h, int mi, int s)
    {
        return string.Format(CultureInfo.InvariantCulture, "{0:0000}-{1:00}-{2:00} {3:00}:{4:00}:{5:00}", y, mo, d, h, mi, s);
    }
    static void Out(string json) { Console.WriteLine(json); }
    static void Fail(string msg, int code) { Out("{\"ok\":false,\"code\":" + code + ",\"error\":" + J(msg) + "}"); }

    static string J(string s)
    {
        var sb = new StringBuilder("\"");
        foreach (char c in s ?? "")
        {
            switch (c)
            {
                case '"': sb.Append("\\\""); break;
                case '\\': sb.Append("\\\\"); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': sb.Append("\\r"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    if (c < 0x20) sb.Append("\\u" + ((int)c).ToString("x4"));
                    else sb.Append(c);
                    break;
            }
        }
        return sb.Append('"').ToString();
    }
}
