// BiomaxBridge - x86 command-line bridge between Node.js and the Biomax FK623Attend SDK.
// Every invocation connects to one device, performs one command and prints a single JSON object to stdout.
//
// Usage: BiomaxBridge.exe <command> --ip 192.168.1.201 [--port 5005] [--machine 1] [--password 0]
//                         [--timeout 5000] [--protocol 0] [--sdk C:\biomax] [command options]
// Commands: info | logs [--all] | users | setname --id N --name X | enable --id N --flag 1|0
//           adduser --id N --name X [--userpwd 1234] [--card 123456] [--privilege 0]
//           deluser --id N | settime [--time "yyyy-MM-dd HH:mm:ss"] | clearlogs
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;

static class FK
{
    const string DLL = "FK623Attend.dll";

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern bool SetDllDirectory(string lpPathName);

    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_ConnectNet(int anMachineNo, string astrIpAddress, int anNetPort, int anTimeOut, int anProtocolType, int anNetPassword, int anLicense);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern void FK_DisConnect(int anHandleIndex);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_EnableDevice(int anHandleIndex, byte anEnableFlag);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_GetDeviceStatus(int anHandleIndex, int anStatusIndex, ref int apnValue);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_GetDeviceTime(int anHandleIndex, ref DateTime apnDateTime);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_SetDeviceTime(int anHandleIndex, DateTime anDateTime);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_GetProductData(int anHandleIndex, int anDataIndex, [MarshalAs(UnmanagedType.BStr)] ref string apstrValue);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_GetIsSupportStringID(int anHandleIndex);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_GetLogDataIsSupportStringID(int anHandleIndex);

    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_LoadGeneralLogData(int anHandleIndex, int anReadMark);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_GetGeneralLogData(int anHandleIndex, ref uint apnEnrollNumber, ref int apnVerifyMode, ref int apnInOutMode, ref DateTime apnDateTime);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_GetGeneralLogData_StringID(int anHandleIndex, [MarshalAs(UnmanagedType.BStr)] ref string apnEnrollNumber, ref int apnVerifyMode, ref int apnInOutMode, ref DateTime apnDateTime);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_EmptyGeneralLogData(int anHandleIndex);

    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_ReadAllUserID(int anHandleIndex);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_GetAllUserID(int anHandleIndex, ref uint apnEnrollNumber, ref int apnBackupNumber, ref int apnMachinePrivilege, ref int apnEnable);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_GetAllUserID_StringID(int anHandleIndex, ref string apEnrollNumber, ref int apnBackupNumber, ref int apnMachinePrivilege, ref int apnEnableFlag);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_GetUserName(int anHandleIndex, uint anEnrollNumber, [MarshalAs(UnmanagedType.BStr)] ref string apstrUserName);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_GetUserName_StringID(int anHandleIndex, string apEnrollNumber, [MarshalAs(UnmanagedType.BStr)] ref string apstrUserName);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_SetUserName(int anHandleIndex, uint anEnrollNumber, string astrUserName);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_SetUserName_StringID(int anHandleIndex, string apEnrollNumber, string astrUserName);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_EnableUser(int anHandleIndex, uint anEnrollNumber, int anBackupNumber, int anEnableFlag);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_EnableUser_StringID(int anHandleIndex, string apEnrollNumber, int anBackupNumber, int anEnableFlag);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_DeleteEnrollData(int anHandleIndex, uint anEnrollNumber, int anBackupNumber);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_PutEnrollData(int anHandleIndex, uint anEnrollNumber, int anBackupNumber, int anMachinePrivilege, byte[] apnEnrollData, int anPassword);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_PutEnrollData_StringID(int anHandleIndex, string apEnrollNumber, int anBackupNumber, int anMachinePrivilege, byte[] apEnrollData, int anPassWord);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_SaveEnrollData(int anHandleIndex);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_GetEnrollData(int anHandleIndex, uint anEnrollNumber, int anBackupNumber, ref int apnMachinePrivilege, byte[] apnEnrollData, ref int apnPassword);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_GetEnrollData_StringID(int anHandleIndex, string apEnrollNumber, int anBackupNumber, ref int apnMachinePrivilege, byte[] apEnrollData, ref int apnPassWord);
    [DllImport(DLL, CharSet = CharSet.Ansi)] public static extern int FK_DeleteEnrollData_StringID(int anHandleIndex, string apEnrollNumber, int anBackupNumber);
}

class UserRec { public string Id; public List<int> Backups = new List<int>(); public int Privilege; public int Enabled; public string Name = ""; public string Card = ""; }

static class Program
{
    static readonly Dictionary<string, string> Opt = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    static int Handle = 0;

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
            FK.SetDllDirectory(Get("sdk", @"C:\biomax"));
            if (cmd == "ping") { Out("{\"ok\":true,\"bridge\":\"BiomaxBridge 1.0\"}"); return 0; }

            int r = Connect();
            if (r <= 0) { Fail("Cannot connect to device (" + ErrText(r) + ")", r); return 1; }
            try
            {
                switch (cmd)
                {
                    case "info": Info(); break;
                    case "logs": Logs(); break;
                    case "users": Users(); break;
                    case "setname": SetName(); break;
                    case "enable": EnableUser(); break;
                    case "deluser": DelUser(); break;
                    case "adduser": AddUser(); break;
                    case "scan": Scan(); break;
                    case "addusers": AddUsersBatch(); break;
                    case "getenroll": GetEnroll(); break;
                    case "putenroll": PutEnroll(); break;
                    case "settime": SetTime(); break;
                    case "clearlogs": ClearLogs(); break;
                    default: Fail("Unknown command: " + cmd, -100); return 2;
                }
            }
            finally
            {
                try { FK.FK_EnableDevice(Handle, 1); } catch { }
                try { FK.FK_DisConnect(Handle); } catch { }
            }
            return 0;
        }
        catch (DllNotFoundException ex) { Fail("SDK DLL not found. Check SDK folder (" + Get("sdk", @"C:\biomax") + "): " + ex.Message, -101); return 1; }
        catch (BadImageFormatException ex) { Fail("SDK DLL architecture mismatch: " + ex.Message, -102); return 1; }
        catch (Exception ex) { Fail(ex.GetType().Name + ": " + ex.Message, -1); return 1; }
    }

    static string Get(string k, string d) { string v; return Opt.TryGetValue(k, out v) ? v : d; }
    static int GetInt(string k, int d) { int v; return int.TryParse(Get(k, ""), out v) ? v : d; }

    static int Connect()
    {
        string ip = Get("ip", "");
        if (ip.Length == 0) return -5;
        // Terminals refuse a new connection for a moment after the previous one closes, so retry a few times.
        int attempts = Math.Max(1, GetInt("retries", 4));
        for (int i = 0; i < attempts; i++)
        {
            Handle = FK.FK_ConnectNet(GetInt("machine", 1), ip, GetInt("port", 5005), GetInt("timeout", 5000),
                                      GetInt("protocol", 0), GetInt("password", 0), GetInt("license", 1261));
            if (Handle > 0 || Handle == -10) break;   // connected, or wrong comm password (retrying won't help)
            System.Threading.Thread.Sleep(1500);
        }
        return Handle;
    }

    static bool StrIdLogs() { try { return FK.FK_GetLogDataIsSupportStringID(Handle) == 1; } catch { return false; } }
    static bool StrIdUsers() { try { return FK.FK_GetIsSupportStringID(Handle) == 1; } catch { return false; } }

    static void Info()
    {
        var sb = new StringBuilder("{\"ok\":true");
        string[] names = { "", "managers", "users", "fingerprints", "passwords", "superLogs", "generalLogs", "", "", "cards", "faces" };
        foreach (int idx in new[] { 1, 2, 3, 4, 5, 6, 9, 10 })
        {
            int v = 0;
            if (FK.FK_GetDeviceStatus(Handle, idx, ref v) == 1) sb.Append(",\"" + names[idx] + "\":" + v);
        }
        int max = 0;
        if (FK.FK_GetDeviceStatus(Handle, 200, ref max) == 1) sb.Append(",\"maxUsers\":" + max);
        if (FK.FK_GetDeviceStatus(Handle, 207, ref max) == 1) sb.Append(",\"maxLogs\":" + max);
        string[] prod = { "", "serialNumber", "backupNumber", "productCode", "productName", "web", "productDate", "sendTo" };
        foreach (int idx in new[] { 1, 3, 4, 6 })
        {
            string s = new string(' ', 256);
            if (FK.FK_GetProductData(Handle, idx, ref s) == 1) sb.Append(",\"" + prod[idx] + "\":" + J(Clean(s)));
        }
        DateTime dt = DateTime.Now;
        if (FK.FK_GetDeviceTime(Handle, ref dt) == 1) sb.Append(",\"deviceTime\":" + J(Fmt(dt)));
        sb.Append(",\"stringId\":" + (StrIdLogs() ? "true" : "false"));
        sb.Append("}");
        Out(sb.ToString());
    }

    static void Logs()
    {
        int readMark = Opt.ContainsKey("all") ? 0 : 1;
        FK.FK_EnableDevice(Handle, 0);
        int r = FK.FK_LoadGeneralLogData(Handle, readMark);
        if (r == -8 || r == -7) { Out("{\"ok\":true,\"count\":0,\"logs\":[]}"); return; }
        if (r != 1) { Fail("LoadGeneralLogData failed (" + ErrText(r) + ")", r); return; }

        bool strId = StrIdLogs();
        var sb = new StringBuilder();
        int count = 0;
        while (true)
        {
            int verify = 0, io = 0; DateTime dt = DateTime.MinValue; string id;
            if (strId)
            {
                string s = new string(' ', 32);
                r = FK.FK_GetGeneralLogData_StringID(Handle, ref s, ref verify, ref io, ref dt);
                id = Clean(s);
            }
            else
            {
                uint n = 0;
                r = FK.FK_GetGeneralLogData(Handle, ref n, ref verify, ref io, ref dt);
                id = n.ToString();
            }
            if (r != 1) break;
            if (count > 0) sb.Append(',');
            sb.Append("{\"id\":" + J(id) + ",\"verify\":" + verify + ",\"io\":" + io + ",\"time\":" + J(Fmt(dt)) + "}");
            count++;
        }
        Out("{\"ok\":true,\"count\":" + count + ",\"logs\":[" + sb + "]}");
    }

    static Dictionary<string, UserRec> ReadUsers(bool withNames)
    {
        var map = new Dictionary<string, UserRec>();
        var order = new List<string>();
        FK.FK_EnableDevice(Handle, 0);
        int r = FK.FK_ReadAllUserID(Handle);
        // HS firmware answers -1 instead of -8 when no user has any fingerprint, PIN, card or face
        // (e.g. after deleting every user, name-only users can remain). Treat that as an empty list.
        if (r != 1 && r != -8 && NoEnrollData()) r = -8;
        if (r != 1 && r != -8) throw new Exception("ReadAllUserID failed (" + ErrText(r) + ")");
        if (r == -8) return map;
        bool strId = StrIdUsers();
        while (true)
        {
            int backup = 0, priv = 0, en = 0; string id;
            if (strId)
            {
                string s = new string(' ', 32);
                r = FK.FK_GetAllUserID_StringID(Handle, ref s, ref backup, ref priv, ref en);
                id = Clean(s);
            }
            else
            {
                uint n = 0;
                r = FK.FK_GetAllUserID(Handle, ref n, ref backup, ref priv, ref en);
                id = n.ToString();
            }
            if (r != 1) break;
            UserRec u;
            if (!map.TryGetValue(id, out u)) { u = new UserRec { Id = id }; map[id] = u; order.Add(id); }
            if (!u.Backups.Contains(backup)) u.Backups.Add(backup);
            u.Privilege = Math.Max(u.Privilege, priv);
            u.Enabled = en;
        }
        if (withNames)
        {
            foreach (var u in map.Values)
            {
                string name = new string(' ', 128);
                int nr = strId ? FK.FK_GetUserName_StringID(Handle, u.Id, ref name)
                               : FK.FK_GetUserName(Handle, ParseU(u.Id), ref name);
                if (nr == 1) u.Name = Clean(name);
            }
        }
        return map;
    }

    // True when the device reports zero fingerprints, passwords, cards and faces.
    static bool NoEnrollData()
    {
        foreach (int idx in new[] { 3, 4, 9, 10 })
        {
            int v = 0;
            if (FK.FK_GetDeviceStatus(Handle, idx, ref v) != 1 || v != 0) return false;
        }
        return true;
    }

    // Card number stored in backup 11. HS firmware: "IDC_HS1:" + ASCII number in the data; older: the number in apnPassword.
    static string ReadCard(bool strId, string id)
    {
        byte[] data = new byte[20080];
        int priv = 0, pwd = 0;
        int r = strId ? FK.FK_GetEnrollData_StringID(Handle, id, 11, ref priv, data, ref pwd)
                      : FK.FK_GetEnrollData(Handle, ParseU(id), 11, ref priv, data, ref pwd);
        if (r != 1) return "";
        string head = Encoding.ASCII.GetString(data, 0, 8);
        if (head.StartsWith("IDC"))
        {
            int end = 8;
            while (end < data.Length && data[end] != 0) end++;
            long n;
            if (long.TryParse(Encoding.ASCII.GetString(data, 8, end - 8).Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out n))
            {
                if (n < 0) n += 4294967296L;
                return n.ToString(CultureInfo.InvariantCulture);
            }
            return "";
        }
        uint plain = unchecked((uint)pwd);
        return plain == 0 ? "" : plain.ToString(CultureInfo.InvariantCulture);
    }

    static void Users()
    {
        var map = ReadUsers(true);
        bool strId = StrIdUsers();
        foreach (var u in map.Values)
        {
            if (u.Backups.Contains(11)) { try { u.Card = ReadCard(strId, u.Id); } catch { } }
        }
        var sb = new StringBuilder();
        int i = 0;
        foreach (var u in map.Values)
        {
            if (i++ > 0) sb.Append(',');
            sb.Append("{\"id\":" + J(u.Id) + ",\"name\":" + J(u.Name) + ",\"privilege\":" + u.Privilege +
                      ",\"enabled\":" + u.Enabled + ",\"card\":" + J(u.Card) + ",\"backups\":[" + string.Join(",", u.Backups) + "]}");
        }
        Out("{\"ok\":true,\"count\":" + map.Count + ",\"users\":[" + sb + "]}");
    }

    // Read-only: finds users by asking for the name of each enroll number in a range.
    // Catches users that have a name but no fingerprint/password/card, which ReadAllUserID does not list.
    static void Scan()
    {
        uint from = (uint)Math.Max(1, GetInt("from", 1)), to = (uint)Math.Max(1, GetInt("to", 1000));
        bool strId = StrIdUsers();
        var sw = System.Diagnostics.Stopwatch.StartNew();
        var sb = new StringBuilder();
        int found = 0;
        for (uint id = from; id <= to; id++)
        {
            string name = new string(' ', 128);
            int r = strId ? FK.FK_GetUserName_StringID(Handle, id.ToString(), ref name) : FK.FK_GetUserName(Handle, id, ref name);
            if (r != 1) continue;
            string n = Clean(name);
            if (found++ > 0) sb.Append(',');
            sb.Append("{\"id\":" + J(id.ToString()) + ",\"name\":" + J(n) + "}");
        }
        Out("{\"ok\":true,\"from\":" + from + ",\"to\":" + to + ",\"ms\":" + sw.ElapsedMilliseconds + ",\"count\":" + found + ",\"users\":[" + sb + "]}");
    }

    // Devices without string-ID support only accept numeric enroll numbers.
    static string CheckId(bool strId, string id)
    {
        if (id.Length == 0) return "Enroll number is required";
        if (strId) return id.Length > 16 ? "Enroll number is too long for this device (max 16 characters)" : null;
        uint n;
        if (!uint.TryParse(id, NumberStyles.None, CultureInfo.InvariantCulture, out n) || n == 0)
            return "This device only accepts numeric enroll numbers (got '" + id + "'). Use a number, or a device model that supports letters in IDs.";
        return null;
    }

    static void SetName()
    {
        string id = Get("id", ""), name = Get("name", "");
        string idErr = CheckId(StrIdUsers(), id);
        if (idErr != null) { Fail(idErr, -5); return; }
        FK.FK_EnableDevice(Handle, 0);
        int r = StrIdUsers() ? FK.FK_SetUserName_StringID(Handle, id, name) : FK.FK_SetUserName(Handle, ParseU(id), name);
        if (r != 1) { Fail("SetUserName failed (" + ErrText(r) + ")", r); return; }
        Out("{\"ok\":true}");
    }

    static void EnableUser()
    {
        string id = Get("id", ""); int flag = GetInt("flag", 1);
        var map = ReadUsers(false);
        UserRec u;
        if (!map.TryGetValue(id, out u)) { Fail("User " + id + " not found on device", -8); return; }
        bool strId = StrIdUsers();
        int r = 1;
        foreach (int b in u.Backups)
        {
            r = strId ? FK.FK_EnableUser_StringID(Handle, id, b, flag) : FK.FK_EnableUser(Handle, ParseU(id), b, flag);
            if (r != 1) break;
        }
        if (r != 1) { Fail("EnableUser failed (" + ErrText(r) + ")", r); return; }
        Out("{\"ok\":true}");
    }

    // Create or update a user on the device: optional password (backup 10) and card (backup 11), then the name.
    // A new user needs a credential to appear on the terminal: card, PIN, or (with --autopin) a random hidden PIN.
    static void AddUser()
    {
        bool strId = StrIdUsers();
        FK.FK_EnableDevice(Handle, 0);
        var existing = new HashSet<string>(ReadUsers(false).Keys);
        string saved;
        string err = AddOne(strId, existing, Get("id", ""), Get("name", ""), Get("userpwd", ""), Get("card", ""),
                            GetInt("privilege", 0), Opt.ContainsKey("autopin"), out saved);
        if (err != null) { Fail(err, -8); return; }
        Out("{\"ok\":true,\"saved\":" + J(saved) + "}");
    }

    // Batch: --file <json lines: {"id","name","card","pin"}> over one connection. Always auto-PINs new users
    // without a card/PIN. Prints one result per user.
    static void AddUsersBatch()
    {
        string path = Get("file", "");
        if (!System.IO.File.Exists(path)) { Fail("Batch file not found", -5); return; }
        bool strId = StrIdUsers();
        FK.FK_EnableDevice(Handle, 0);
        var existing = new HashSet<string>(ReadUsers(false).Keys);
        var sb = new StringBuilder();
        int ok = 0, failed = 0, i = 0;
        foreach (string line in System.IO.File.ReadAllLines(path, Encoding.UTF8))
        {
            if (line.Trim().Length == 0) continue;
            string id = JsonField(line, "id"), name = JsonField(line, "name"), card = JsonField(line, "card"), pin = JsonField(line, "pin");
            string saved;
            string err = AddOne(strId, existing, id, name, pin, card, 0, true, out saved);
            if (i++ > 0) sb.Append(',');
            if (err == null) { ok++; sb.Append("{\"id\":" + J(id) + ",\"ok\":true,\"saved\":" + J(saved) + "}"); }
            else { failed++; sb.Append("{\"id\":" + J(id) + ",\"ok\":false,\"error\":" + J(err) + "}"); }
        }
        Out("{\"ok\":true,\"done\":" + ok + ",\"failed\":" + failed + ",\"results\":[" + sb + "]}");
    }

    // Returns null on success, else an error message.
    static string AddOne(bool strId, HashSet<string> existing, string id, string name, string pwd, string card, int priv, bool autoPin, out string saved)
    {
        saved = "";
        id = (id ?? "").Trim(); pwd = (pwd ?? "").Trim(); card = (card ?? "").Trim(); name = name ?? "";
        string idErr = CheckId(strId, id);
        if (idErr != null) return idErr;
        var steps = new List<string>();
        int r;
        if (pwd.Length == 0 && card.Length == 0 && !existing.Contains(id))
        {
            if (!autoPin)
                return "User " + id + " is not on this device yet. Enter a card number or device password to create it, or enroll a fingerprint/face on the terminal with this enroll number.";
            pwd = Rng.Next(100000, 1000000).ToString(CultureInfo.InvariantCulture);
            steps.Add("auto-pin");
        }
        if (pwd.Length > 0)
        {
            int p; if (!int.TryParse(pwd, out p) || p < 0) return "Password must be numeric";
            r = Put(strId, id, 10, priv, p, HsPassword(pwd));
            if (r != 1) return "Saving password on device failed (" + ErrText(r) + ")";
            steps.Add("password");
        }
        if (card.Length > 0)
        {
            long c; if (!long.TryParse(card, out c) || c < 0 || c > uint.MaxValue) return "Card number must be numeric";
            r = Put(strId, id, 11, priv, unchecked((int)(uint)c), HsCard(c));
            if (r != 1) return "Saving card on device failed (" + ErrText(r) + ")";
            steps.Add("card");
        }
        if (steps.Contains("password") || steps.Contains("card"))
        {
            r = FK.FK_SaveEnrollData(Handle);
            if (r != 1) return "SaveEnrollData failed (" + ErrText(r) + ")";
        }
        if (name.Length > 0)
        {
            r = strId ? FK.FK_SetUserName_StringID(Handle, id, name) : FK.FK_SetUserName(Handle, ParseU(id), name);
            if (r != 1) return steps.Count == 0 ? "Setting the name failed (" + ErrText(r) + ")" : "User created but setting the name failed (" + ErrText(r) + ")";
            steps.Add("name");
        }
        existing.Add(id);
        saved = string.Join(",", steps);
        return null;
    }

    static readonly Random Rng = new Random(Guid.NewGuid().GetHashCode());

    const int EnrollBuf = 20080;

    // Read-only: every enroll record (fingerprints 0-9, PIN 10, card 11, face 12+) of one user, as opaque
    // "backup|privilege|password|base64" items that putenroll writes back unchanged on another Biomax terminal.
    // Also returns the decoded card and PIN so they can be copied to other brands.
    static void GetEnroll()
    {
        string id = Get("id", "").Trim();
        bool strId = StrIdUsers();
        string idErr = CheckId(strId, id);
        if (idErr != null) { Fail(idErr, -5); return; }
        var map = ReadUsers(true);
        UserRec u;
        if (!map.TryGetValue(id, out u)) { Out("{\"ok\":true,\"found\":false,\"id\":" + J(id) + "}"); return; }
        var items = new List<string>();
        int fingers = 0, faces = 0; string card = "", pin = "";
        foreach (int b in u.Backups)
        {
            byte[] data = new byte[EnrollBuf];
            int priv = 0, pwd = 0;
            int r = strId ? FK.FK_GetEnrollData_StringID(Handle, id, b, ref priv, data, ref pwd)
                          : FK.FK_GetEnrollData(Handle, ParseU(id), b, ref priv, data, ref pwd);
            if (r != 1) continue;
            int len = data.Length;
            while (len > 0 && data[len - 1] == 0) len--;
            items.Add(b + "|" + priv + "|" + pwd + "|" + Convert.ToBase64String(data, 0, len));
            if (b < 10) fingers++;
            else if (b == 10) pin = DecodePin(data, pwd);
            else if (b == 11) card = ReadCard(strId, id);
            else faces++;
        }
        var sb = new StringBuilder();
        for (int i = 0; i < items.Count; i++) { if (i > 0) sb.Append(','); sb.Append(J(items[i])); }
        Out("{\"ok\":true,\"found\":true,\"brand\":\"biomax\",\"id\":" + J(id) + ",\"name\":" + J(u.Name) + ",\"privilege\":" + u.Privilege +
            ",\"card\":" + J(card) + ",\"pin\":" + J(pin) + ",\"fingers\":" + fingers + ",\"faces\":" + faces + ",\"items\":[" + sb + "]}");
    }

    // Writes items from getenroll (file: one item per line) for --id, then sets --name.
    static void PutEnroll()
    {
        string id = Get("id", "").Trim(), name = Get("name", ""), path = Get("file", "");
        bool strId = StrIdUsers();
        string idErr = CheckId(strId, id);
        if (idErr != null) { Fail(idErr, -5); return; }
        if (!System.IO.File.Exists(path)) { Fail("Enroll data file not found", -5); return; }
        FK.FK_EnableDevice(Handle, 0);
        int written = 0; var errors = new List<string>();
        foreach (string line in System.IO.File.ReadAllLines(path, Encoding.ASCII))
        {
            string[] p = line.Trim().Split('|');
            if (p.Length != 4) continue;
            int b = int.Parse(p[0], CultureInfo.InvariantCulture), priv = int.Parse(p[1], CultureInfo.InvariantCulture), pwd = int.Parse(p[2], CultureInfo.InvariantCulture);
            byte[] raw = Convert.FromBase64String(p[3]);
            byte[] data = new byte[Math.Max(EnrollBuf, raw.Length)];
            Array.Copy(raw, data, raw.Length);
            int r = strId ? FK.FK_PutEnrollData_StringID(Handle, id, b, priv, data, pwd)
                          : FK.FK_PutEnrollData(Handle, ParseU(id), b, priv, data, pwd);
            if (r == 1) written++; else errors.Add(BackupName(b) + ": " + ErrText(r));
        }
        if (written > 0)
        {
            int r = FK.FK_SaveEnrollData(Handle);
            if (r != 1) { Fail("SaveEnrollData failed (" + ErrText(r) + ")", r); return; }
        }
        if (written == 0 && errors.Count > 0) { Fail("Nothing was written: " + string.Join("; ", errors), -6); return; }
        if (name.Length > 0)
        {
            int r = strId ? FK.FK_SetUserName_StringID(Handle, id, name) : FK.FK_SetUserName(Handle, ParseU(id), name);
            if (r != 1) errors.Add("name: " + ErrText(r));
        }
        Out("{\"ok\":true,\"written\":" + written + ",\"warnings\":" + J(string.Join("; ", errors)) + "}");
    }

    static string BackupName(int b) { return b < 10 ? "fingerprint " + (b + 1) : b == 10 ? "PIN" : b == 11 ? "card" : "face"; }

    // Backup 10: "PWD_HS1:" + 32 encrypted bytes (HS firmware), else the plain number in apnPassword.
    static string DecodePin(byte[] data, int pwd)
    {
        if (Encoding.ASCII.GetString(data, 0, 8) == "PWD_HS1:")
        {
            int key = 12415; var sb = new StringBuilder();
            for (int i = 0; i < 32; i++)
            {
                byte o = data[8 + i];
                byte c = (byte)(o ^ (byte)(key >> 8));
                key = unchecked((o + key) * 28904 + 35756);
                if (c == 0) break;
                sb.Append((char)c);
            }
            return sb.ToString();
        }
        return pwd > 0 ? pwd.ToString(CultureInfo.InvariantCulture) : "";
    }

    // Minimal reader for flat {"key":"value"} JSON lines written by the app (string values only).
    static string JsonField(string json, string key)
    {
        string k = "\"" + key + "\":";
        int i = json.IndexOf(k, StringComparison.Ordinal);
        if (i < 0) return "";
        i += k.Length;
        while (i < json.Length && json[i] == ' ') i++;
        if (i >= json.Length || json[i] != '"') return "";
        var sb = new StringBuilder();
        for (i++; i < json.Length; i++)
        {
            char c = json[i];
            if (c == '"') break;
            if (c == '\\' && i + 1 < json.Length)
            {
                char n = json[++i];
                if (n == 'u' && i + 4 < json.Length) { sb.Append((char)Convert.ToInt32(json.Substring(i + 1, 4), 16)); i += 4; }
                else sb.Append(n == 'n' ? '\n' : n == 't' ? '\t' : n == 'r' ? '\r' : n);
            }
            else sb.Append(c);
        }
        return sb.ToString();
    }

    // payload goes in the data buffer (HS firmware); value is the plain number (older FK firmware). Both are sent.
    static int Put(bool strId, string id, int backup, int priv, int value, byte[] payload)
    {
        byte[] data = new byte[1680];
        Array.Copy(payload, data, payload.Length);
        return strId ? FK.FK_PutEnrollData_StringID(Handle, id, backup, priv, data, value)
                     : FK.FK_PutEnrollData(Handle, ParseU(id), backup, priv, data, value);
    }

    // "PWD_HS1:" + 32 bytes (ASCII password, zero padded) encrypted with the FK HS3760 cipher = 40 bytes.
    static byte[] HsPassword(string pwd)
    {
        byte[] plain = new byte[32];
        byte[] src = Encoding.ASCII.GetBytes(pwd);
        Array.Copy(src, plain, Math.Min(src.Length, 32));
        int key = 12415;
        byte[] enc = new byte[32];
        for (int i = 0; i < 32; i++)
        {
            byte o = (byte)(plain[i] ^ (byte)(key >> 8));
            key = unchecked((o + key) * 28904 + 35756);
            enc[i] = o;
        }
        return Concat(Encoding.ASCII.GetBytes("PWD_HS1:"), enc);
    }

    // "IDC_HS1:" + 32 bytes ASCII card number (zero padded). Numbers above int.MaxValue are stored as signed 32-bit.
    static byte[] HsCard(long card)
    {
        if (card > int.MaxValue) card -= 4294967296L;
        byte[] num = new byte[32];
        byte[] src = Encoding.ASCII.GetBytes(card.ToString(CultureInfo.InvariantCulture));
        Array.Copy(src, num, Math.Min(src.Length, 32));
        return Concat(Encoding.ASCII.GetBytes("IDC_HS1:"), num);
    }

    static byte[] Concat(byte[] a, byte[] b)
    {
        byte[] r = new byte[a.Length + b.Length];
        Array.Copy(a, r, a.Length);
        Array.Copy(b, 0, r, a.Length, b.Length);
        return r;
    }

    static void DelUser()
    {
        string id = Get("id", "");
        var map = ReadUsers(false);
        UserRec u;
        if (!map.TryGetValue(id, out u)) { Fail("User " + id + " not found on device", -8); return; }
        bool strId = StrIdUsers();
        int deleted = 0, r = 1;
        foreach (int b in u.Backups)
        {
            r = strId ? FK.FK_DeleteEnrollData_StringID(Handle, id, b) : FK.FK_DeleteEnrollData(Handle, ParseU(id), b);
            if (r == 1) deleted++;
        }
        if (deleted == 0) { Fail("DeleteEnrollData failed (" + ErrText(r) + ")", r); return; }
        Out("{\"ok\":true,\"deleted\":" + deleted + "}");
    }

    static void SetTime()
    {
        DateTime t = DateTime.Now;
        string s = Get("time", "");
        if (s.Length > 0) t = DateTime.ParseExact(s, "yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture);
        int r = FK.FK_SetDeviceTime(Handle, t);
        if (r != 1) { Fail("SetDeviceTime failed (" + ErrText(r) + ")", r); return; }
        Out("{\"ok\":true,\"time\":" + J(Fmt(t)) + "}");
    }

    static void ClearLogs()
    {
        FK.FK_EnableDevice(Handle, 0);
        int r = FK.FK_EmptyGeneralLogData(Handle);
        if (r != 1) { Fail("EmptyGeneralLogData failed (" + ErrText(r) + ")", r); return; }
        Out("{\"ok\":true}");
    }

    // ---------- helpers ----------
    static uint ParseU(string s) { uint v; uint.TryParse(s, out v); return v; }
    // Some firmware returns ANSI bytes packed inside a BSTR (two bytes per UTF-16 char). Detect and re-decode.
    static string Clean(string s)
    {
        s = s ?? "";
        bool packed = false;
        foreach (char c in s) { if (c >= 0x100 && c < 0x8000 && (c & 0xFF) >= 0x20 && (c & 0xFF) < 0x7F && (c >> 8) >= 0x20 && (c >> 8) < 0x7F) { packed = true; break; } }
        if (packed)
        {
            byte[] raw = Encoding.Unicode.GetBytes(s);
            int n = Array.IndexOf(raw, (byte)0);
            s = Encoding.Default.GetString(raw, 0, n < 0 ? raw.Length : n);
        }
        int z = s.IndexOf('\0');
        if (z >= 0) s = s.Substring(0, z);
        return s.Trim();
    }
    static string Fmt(DateTime d) { return d.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture); }
    static void Out(string json) { Console.WriteLine(json); }
    static void Fail(string msg, int code) { Out("{\"ok\":false,\"code\":" + code + ",\"error\":" + J(msg) + "}"); }

    static string ErrText(int code)
    {
        switch (code)
        {
            case 0: return "not supported";
            case -1: return "unknown error";
            case -2: return "no open communication / unreachable";
            case -3: return "write failed";
            case -4: return "read failed";
            case -5: return "invalid parameter";
            case -6: return "not carried out";
            case -7: return "end of data";
            case -8: return "no data";
            case -9: return "memory error";
            case -10: return "wrong communication password";
            case -11: return "memory over";
            case -12: return "duplicate data";
            case -14: return "manager over";
            case -15: return "fingerprint data version mismatch";
            default: return "code " + code;
        }
    }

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
