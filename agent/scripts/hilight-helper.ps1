<#
.SYNOPSIS
    HiLight desktop capture/injection helper.

.DESCRIPTION
    The LIGHTMAN agent runs as LocalSystem in Session 0, where BitBlt returns a
    blank desktop and SendInput reaches nothing a visitor can see. This helper
    runs in the interactive session (Session 1, elevated, via the
    "HiLight Remote Helper" scheduled task) and does the two things the agent
    structurally cannot: capture the real screen and inject real input.

    It talks to the agent over a named pipe with a length-prefixed binary
    protocol. It never talks to the network.

    PowerShell 5.1 (powershell.exe) is required, not pwsh: 5.1 runs on the .NET
    Framework, where System.Drawing is guaranteed present on every Windows
    install. -STA is required for clipboard access.

.NOTES
    Wire format, both directions:  [u32 payloadLen LE][u8 type][payload]

      agent -> helper                 helper -> agent
      0x01 HELLO       {token}        0x81 HELLO_OK  {json}
      0x02 START       {json}         0x82 FRAME     [u8 key][u16 w][u16 h][u32 ms] + jpeg
      0x03 STOP                       0x83 EVENT     {json}
      0x04 INPUT       {json}         0x84 PONG
      0x05 SETTINGS    {json}
      0x06 KEYFRAME
      0x07 SCREENS
      0x08 CLIPBOARD_GET
      0x09 CLIPBOARD_SET {json}
      0x0A PING
#>

[CmdletBinding()]
param(
    [string]$PipeName  = 'hilight-remote',
    [string]$TokenPath = 'C:\ProgramData\Lightman\hilight.token',
    [string]$LogPath   = 'C:\ProgramData\Lightman\logs\hilight-helper.log',
    [switch]$SelfTest
)

$ErrorActionPreference = 'Stop'
$script:HelperVersion = '1.0.0'

# ---------------------------------------------------------------------------
#  Logging
# ---------------------------------------------------------------------------

$script:LogDir = Split-Path -Parent $LogPath
if ($script:LogDir -and -not (Test-Path $script:LogDir)) {
    New-Item -ItemType Directory -Path $script:LogDir -Force | Out-Null
}

function Write-Log {
    param([string]$Message, [string]$Level = 'INFO')
    $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') [$Level] $Message"
    Write-Host $line
    try {
        # Cheap rotation: this runs for months on an unattended kiosk.
        if ((Test-Path $LogPath) -and ((Get-Item $LogPath).Length -gt 2MB)) {
            Move-Item $LogPath "$LogPath.1" -Force -ErrorAction SilentlyContinue
        }
        Add-Content -Path $LogPath -Value $line -Encoding utf8 -ErrorAction SilentlyContinue
    } catch { }
}

# ---------------------------------------------------------------------------
#  Native layer
# ---------------------------------------------------------------------------

$nativeSource = @'
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public class HiLightMonitor
{
    public int Index;
    public int Left;
    public int Top;
    public int Width;
    public int Height;
    public bool Primary;
    public string Name;
}

/// <summary>Length-prefixed framing, kept in C# so PowerShell never touches a
/// per-byte loop on the hot path.</summary>
public class HiLightFramer
{
    private byte[] _store = new byte[64 * 1024];
    private int _start;
    private int _end;
    /// <summary>Refuse to buffer an implausible message rather than growing
    /// without bound if the peer desynchronises.</summary>
    public const int MaxMessage = 8 * 1024 * 1024;

    public void Feed(byte[] data, int count)
    {
        if (count <= 0) return;
        Compact(count);
        Buffer.BlockCopy(data, 0, _store, _end, count);
        _end += count;
    }

    private void Compact(int incoming)
    {
        if (_start > 0 && _end - _start + incoming <= _store.Length)
        {
            Buffer.BlockCopy(_store, _start, _store, 0, _end - _start);
            _end -= _start;
            _start = 0;
            return;
        }
        int needed = (_end - _start) + incoming;
        if (needed <= _store.Length) return;
        int size = _store.Length;
        while (size < needed) size *= 2;
        if (size > MaxMessage + 1024) throw new IOException("HiLight message too large");
        byte[] bigger = new byte[size];
        Buffer.BlockCopy(_store, _start, bigger, 0, _end - _start);
        _end -= _start;
        _start = 0;
        _store = bigger;
    }

    public bool TryRead(out byte type, out byte[] payload)
    {
        type = 0;
        payload = null;
        int available = _end - _start;
        if (available < 5) return false;

        uint len = (uint)(_store[_start] | (_store[_start + 1] << 8) |
                          (_store[_start + 2] << 16) | (_store[_start + 3] << 24));
        if (len > MaxMessage) throw new IOException("HiLight message length out of range: " + len);
        if (available < 5 + len) return false;

        type = _store[_start + 4];
        payload = new byte[len];
        if (len > 0) Buffer.BlockCopy(_store, _start + 5, payload, 0, (int)len);
        _start += 5 + (int)len;
        if (_start == _end) { _start = 0; _end = 0; }
        return true;
    }

    public static byte[] Frame(byte type, byte[] payload)
    {
        int len = payload == null ? 0 : payload.Length;
        byte[] outBuf = new byte[5 + len];
        outBuf[0] = (byte)(len & 0xFF);
        outBuf[1] = (byte)((len >> 8) & 0xFF);
        outBuf[2] = (byte)((len >> 16) & 0xFF);
        outBuf[3] = (byte)((len >> 24) & 0xFF);
        outBuf[4] = type;
        if (len > 0) Buffer.BlockCopy(payload, 0, outBuf, 5, len);
        return outBuf;
    }

    /// <summary>FRAME payload: [u8 keyframe][u16 w][u16 h][u32 captureMs] + jpeg.</summary>
    public static byte[] FramePayload(bool keyframe, int width, int height, uint captureMs, byte[] jpeg)
    {
        byte[] outBuf = new byte[9 + jpeg.Length];
        outBuf[0] = (byte)(keyframe ? 1 : 0);
        outBuf[1] = (byte)(width & 0xFF);
        outBuf[2] = (byte)((width >> 8) & 0xFF);
        outBuf[3] = (byte)(height & 0xFF);
        outBuf[4] = (byte)((height >> 8) & 0xFF);
        outBuf[5] = (byte)(captureMs & 0xFF);
        outBuf[6] = (byte)((captureMs >> 8) & 0xFF);
        outBuf[7] = (byte)((captureMs >> 16) & 0xFF);
        outBuf[8] = (byte)((captureMs >> 24) & 0xFF);
        Buffer.BlockCopy(jpeg, 0, outBuf, 9, jpeg.Length);
        return outBuf;
    }
}

public static class HiLight
{
    // ---- DPI awareness -----------------------------------------------------

    [DllImport("user32.dll")] private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr ctx);
    [DllImport("user32.dll")] private static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
    [DllImport("shcore.dll")] private static extern int SetProcessDpiAwareness(int value);
    [DllImport("user32.dll")] private static extern bool SetProcessDPIAware();

    public static string DpiMode = "none";

    /// <summary>
    /// MUST run before anything reads screen geometry.
    ///
    /// Without per-monitor-v2 awareness a 4K panel at 150% scaling reports
    /// 2560x1440: you capture a blurred upscale and every click lands ~33% off.
    /// That is the highest-probability silent failure in this whole feature.
    ///
    /// powershell.exe ships a manifest that already declares DPI awareness, so
    /// the process-level call usually fails with ACCESS_DENIED. The thread-level
    /// context overrides the manifest and is what actually matters here, because
    /// this same thread does both the capture and the injection.
    /// </summary>
    public static void EnsureDpiAware()
    {
        IntPtr perMonitorV2 = new IntPtr(-4);
        try { if (SetProcessDpiAwarenessContext(perMonitorV2)) DpiMode = "process-v2"; } catch { }
        if (DpiMode == "none") { try { if (SetProcessDpiAwareness(2) == 0) DpiMode = "process-permonitor"; } catch { } }
        if (DpiMode == "none") { try { if (SetProcessDPIAware()) DpiMode = "process-system"; } catch { } }
        try
        {
            if (SetThreadDpiAwarenessContext(perMonitorV2) != IntPtr.Zero)
                DpiMode = (DpiMode == "none" ? "thread-v2" : DpiMode + "+thread-v2");
        }
        catch { }
    }

    // ---- Monitors ----------------------------------------------------------

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct MONITORINFOEX
    {
        public int cbSize;
        public RECT rcMonitor;
        public RECT rcWork;
        public uint dwFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string szDevice;
    }

    private delegate bool MonitorEnumProc(IntPtr hMonitor, IntPtr hdc, ref RECT rect, IntPtr data);

    [DllImport("user32.dll")] private static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr clip, MonitorEnumProc cb, IntPtr data);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFOEX info);
    [DllImport("user32.dll")] private static extern int GetSystemMetrics(int index);

    private static MonitorEnumProc _enumCallback; // held so the GC can't reclaim it mid-call

    public static HiLightMonitor[] Monitors()
    {
        List<HiLightMonitor> found = new List<HiLightMonitor>();
        _enumCallback = delegate(IntPtr hMon, IntPtr hdc, ref RECT r, IntPtr data)
        {
            MONITORINFOEX info = new MONITORINFOEX();
            info.cbSize = Marshal.SizeOf(typeof(MONITORINFOEX));
            if (GetMonitorInfo(hMon, ref info))
            {
                HiLightMonitor m = new HiLightMonitor();
                m.Index = found.Count;
                m.Left = info.rcMonitor.Left;
                m.Top = info.rcMonitor.Top;
                m.Width = info.rcMonitor.Right - info.rcMonitor.Left;
                m.Height = info.rcMonitor.Bottom - info.rcMonitor.Top;
                m.Primary = (info.dwFlags & 1) != 0;
                m.Name = info.szDevice;
                found.Add(m);
            }
            return true;
        };
        EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, _enumCallback, IntPtr.Zero);

        // Primary first, then left-to-right — the same order a person would
        // number the monitors standing in front of them.
        found.Sort(delegate(HiLightMonitor a, HiLightMonitor b)
        {
            if (a.Primary != b.Primary) return a.Primary ? -1 : 1;
            if (a.Left != b.Left) return a.Left.CompareTo(b.Left);
            return a.Top.CompareTo(b.Top);
        });
        for (int i = 0; i < found.Count; i++) found[i].Index = i;
        return found.ToArray();
    }

    // ---- GDI capture -------------------------------------------------------

    [DllImport("user32.dll")] private static extern IntPtr GetDC(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);
    [DllImport("gdi32.dll")] private static extern IntPtr CreateCompatibleDC(IntPtr hdc);
    [DllImport("gdi32.dll")] private static extern bool DeleteDC(IntPtr hdc);
    [DllImport("gdi32.dll")] private static extern IntPtr SelectObject(IntPtr hdc, IntPtr obj);
    [DllImport("gdi32.dll")] private static extern bool DeleteObject(IntPtr obj);
    [DllImport("gdi32.dll")] private static extern int SetStretchBltMode(IntPtr hdc, int mode);
    [DllImport("gdi32.dll")] private static extern bool StretchBlt(IntPtr hdcDest, int xd, int yd, int wd, int hd,
                                                                  IntPtr hdcSrc, int xs, int ys, int ws, int hs, int rop);
    [DllImport("gdi32.dll")] private static extern IntPtr CreateDIBSection(IntPtr hdc, ref BITMAPINFO bmi, uint usage,
                                                                          out IntPtr bits, IntPtr section, uint offset);
    [DllImport("gdi32.dll")] private static extern bool GdiFlush();

    [StructLayout(LayoutKind.Sequential)]
    private struct BITMAPINFOHEADER
    {
        public uint biSize;
        public int biWidth;
        public int biHeight;
        public ushort biPlanes;
        public ushort biBitCount;
        public uint biCompression;
        public uint biSizeImage;
        public int biXPelsPerMeter;
        public int biYPelsPerMeter;
        public uint biClrUsed;
        public uint biClrImportant;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BITMAPINFO
    {
        public BITMAPINFOHEADER bmiHeader;
        public int c1, c2, c3;
    }

    private const int SRCCOPY = 0x00CC0020;
    private const int COLORONCOLOR = 3;
    private const int HALFTONE = 4;

    /// <summary>
    /// HALFTONE resamples properly but costs real milliseconds; COLORONCOLOR
    /// just drops pixels. Chosen per session from the actual scale factor in
    /// BeginCapture — at a near-1:1 ratio HALFTONE buys nothing visible.
    /// </summary>
    public static int StretchMode = HALFTONE;

    /// <summary>Per-frame split, surfaced through hilight:stats so a slow
    /// device can be diagnosed without guessing which half is slow.</summary>
    public static double LastBltMs;
    public static double LastEncodeMs;

    private static IntPtr _screenDc = IntPtr.Zero;
    private static IntPtr _memDc = IntPtr.Zero;
    private static IntPtr _dib = IntPtr.Zero;
    private static IntPtr _prevObj = IntPtr.Zero;
    private static IntPtr _bits = IntPtr.Zero;
    private static Bitmap _wrapper;
    private static MemoryStream _encoded = new MemoryStream(512 * 1024);
    private static ImageCodecInfo _jpegCodec;
    private static ulong _lastHash;

    private static int _srcX, _srcY, _srcW, _srcH, _dstW, _dstH;

    public static int DestWidth { get { return _dstW; } }
    public static int DestHeight { get { return _dstH; } }
    public static bool Capturing { get { return _dib != IntPtr.Zero; } }

    /// <summary>
    /// Allocate the capture surface once per session.
    ///
    /// Graphics.CopyFromScreen would allocate a fresh 33 MB Bitmap for every
    /// frame at 4K — 50-90 ms and ~500 MB/s of GC churn, which is exactly what
    /// trips the agent watchdog's memory ceiling. One DIB reused for the whole
    /// session costs a single allocation.
    ///
    /// Measured at 1920x1080 -> 1280x720 on an Intel iGPU: 38 ms blit with
    /// COLORONCOLOR, 55 ms with HALFTONE, and only 5.6 ms to JPEG-encode. The
    /// cost is the GPU-to-CPU readback of the composited desktop, and it is
    /// almost independent of the destination size — so raising the resolution
    /// is nearly free, while the stretch mode is worth choosing deliberately.
    /// </summary>
    public static void BeginCapture(int srcX, int srcY, int srcW, int srcH, int dstW, int dstH)
    {
        EndCapture();
        if (srcW <= 0 || srcH <= 0 || dstW <= 0 || dstH <= 0)
            throw new ArgumentException("Invalid capture geometry");

        _srcX = srcX; _srcY = srcY; _srcW = srcW; _srcH = srcH;
        _dstW = dstW; _dstH = dstH;

        // Below ~0.9 the downscale is real and HALFTONE keeps small text
        // legible, which is the whole point of looking at an exhibit remotely.
        // At or above it there is nothing to resample, so don't pay the 45%.
        StretchMode = ((double)dstW / srcW) < 0.9 ? HALFTONE : COLORONCOLOR;

        _screenDc = GetDC(IntPtr.Zero);
        if (_screenDc == IntPtr.Zero) throw new InvalidOperationException("GetDC(NULL) failed — no accessible desktop");
        _memDc = CreateCompatibleDC(_screenDc);
        if (_memDc == IntPtr.Zero) { EndCapture(); throw new InvalidOperationException("CreateCompatibleDC failed"); }

        BITMAPINFO bmi = new BITMAPINFO();
        bmi.bmiHeader.biSize = (uint)Marshal.SizeOf(typeof(BITMAPINFOHEADER));
        bmi.bmiHeader.biWidth = dstW;
        // Negative height = top-down rows, which is the order GDI+ expects from
        // a positive stride. With a bottom-up DIB every frame arrives mirrored.
        bmi.bmiHeader.biHeight = -dstH;
        bmi.bmiHeader.biPlanes = 1;
        bmi.bmiHeader.biBitCount = 32;
        bmi.bmiHeader.biCompression = 0; // BI_RGB

        _dib = CreateDIBSection(_screenDc, ref bmi, 0, out _bits, IntPtr.Zero, 0);
        if (_dib == IntPtr.Zero) { EndCapture(); throw new InvalidOperationException("CreateDIBSection failed"); }
        _prevObj = SelectObject(_memDc, _dib);

        // Wraps the DIB bits in place — no copy, no second buffer.
        _wrapper = new Bitmap(dstW, dstH, dstW * 4, PixelFormat.Format32bppRgb, _bits);
        _lastHash = 0;

        if (_jpegCodec == null)
        {
            foreach (ImageCodecInfo codec in ImageCodecInfo.GetImageEncoders())
            {
                if (codec.MimeType == "image/jpeg") { _jpegCodec = codec; break; }
            }
            if (_jpegCodec == null) throw new InvalidOperationException("No JPEG encoder available");
        }
    }

    public static void EndCapture()
    {
        if (_wrapper != null) { _wrapper.Dispose(); _wrapper = null; }
        if (_memDc != IntPtr.Zero && _prevObj != IntPtr.Zero) SelectObject(_memDc, _prevObj);
        if (_dib != IntPtr.Zero) { DeleteObject(_dib); _dib = IntPtr.Zero; }
        if (_memDc != IntPtr.Zero) { DeleteDC(_memDc); _memDc = IntPtr.Zero; }
        if (_screenDc != IntPtr.Zero) { ReleaseDC(IntPtr.Zero, _screenDc); _screenDc = IntPtr.Zero; }
        _prevObj = IntPtr.Zero;
        _bits = IntPtr.Zero;
        _lastHash = 0;
    }

    /// <summary>
    /// One frame, or null when nothing on screen changed.
    ///
    /// Skipping unchanged frames is what makes this cheap on a static exhibit:
    /// a still display costs the hash and nothing else — no encode, no bytes on
    /// the wire. `force` bypasses it for the periodic keyframe.
    /// </summary>
    public static byte[] CaptureJpeg(long quality, bool force)
    {
        if (_dib == IntPtr.Zero) throw new InvalidOperationException("Capture not started");

        long t0 = System.Diagnostics.Stopwatch.GetTimestamp();
        SetStretchBltMode(_memDc, StretchMode);
        // SRCCOPY without CAPTUREBLT: CAPTUREBLT forces layered windows to
        // repaint, which visitors standing at the exhibit see as a flicker.
        // Missing a layered overlay is the better trade on a public display.
        StretchBlt(_memDc, 0, 0, _dstW, _dstH, _screenDc, _srcX, _srcY, _srcW, _srcH, SRCCOPY);
        // GDI batches drawing; without this the bits can still be stale or torn
        // when GDI+ reads them a moment later.
        GdiFlush();
        long t1 = System.Diagnostics.Stopwatch.GetTimestamp();
        LastBltMs = (t1 - t0) * 1000.0 / System.Diagnostics.Stopwatch.Frequency;

        ulong hash = HashBits();
        if (!force && hash == _lastHash) { LastEncodeMs = 0; return null; }
        _lastHash = hash;

        _encoded.SetLength(0);
        using (EncoderParameters parameters = new EncoderParameters(1))
        {
            // Fully qualified: `using System.Text` also brings a type named
            // Encoder into scope, and the two are ambiguous otherwise.
            parameters.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, quality);
            _wrapper.Save(_encoded, _jpegCodec, parameters);
        }
        LastEncodeMs = (System.Diagnostics.Stopwatch.GetTimestamp() - t1) * 1000.0 / System.Diagnostics.Stopwatch.Frequency;
        return _encoded.ToArray();
    }

    /// <summary>FNV-1a over every 4th pixel: ~1 ms at 720p, and no UI change
    /// worth streaming is narrower than four pixels.</summary>
    private static ulong HashBits()
    {
        ulong hash = 14695981039346656037UL;
        int pixels = _dstW * _dstH;
        for (int i = 0; i < pixels; i += 4)
        {
            hash ^= (ulong)(uint)Marshal.ReadInt32(_bits, i * 4);
            hash *= 1099511628211UL;
        }
        return hash;
    }

    // ---- Input injection ---------------------------------------------------

    [StructLayout(LayoutKind.Sequential)]
    private struct MOUSEINPUT
    {
        public int dx, dy;
        public uint mouseData, dwFlags, time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct KEYBDINPUT
    {
        public ushort wVk, wScan;
        public uint dwFlags, time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Explicit)]
    private struct INPUTUNION
    {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct INPUT
    {
        public uint type;
        public INPUTUNION u;
    }

    [DllImport("user32.dll", SetLastError = true)] private static extern uint SendInput(uint count, INPUT[] inputs, int size);
    [DllImport("user32.dll")] private static extern uint MapVirtualKey(uint code, uint mapType);

    private const uint INPUT_MOUSE = 0, INPUT_KEYBOARD = 1;
    private const uint MOUSEEVENTF_MOVE = 0x0001, MOUSEEVENTF_ABSOLUTE = 0x8000, MOUSEEVENTF_VIRTUALDESK = 0x4000;
    private const uint MOUSEEVENTF_LEFTDOWN = 0x0002, MOUSEEVENTF_LEFTUP = 0x0004;
    private const uint MOUSEEVENTF_RIGHTDOWN = 0x0008, MOUSEEVENTF_RIGHTUP = 0x0010;
    private const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020, MOUSEEVENTF_MIDDLEUP = 0x0040;
    private const uint MOUSEEVENTF_XDOWN = 0x0080, MOUSEEVENTF_XUP = 0x0100;
    private const uint MOUSEEVENTF_WHEEL = 0x0800, MOUSEEVENTF_HWHEEL = 0x1000;
    private const uint KEYEVENTF_EXTENDEDKEY = 0x0001, KEYEVENTF_KEYUP = 0x0002, KEYEVENTF_UNICODE = 0x0004;

    private const int SM_XVIRTUALSCREEN = 76, SM_YVIRTUALSCREEN = 77;
    private const int SM_CXVIRTUALSCREEN = 78, SM_CYVIRTUALSCREEN = 79;

    private static INPUT MakeMouse(uint flags, uint data, int vx, int vy)
    {
        int vLeft = GetSystemMetrics(SM_XVIRTUALSCREEN);
        int vTop = GetSystemMetrics(SM_YVIRTUALSCREEN);
        int vWidth = Math.Max(1, GetSystemMetrics(SM_CXVIRTUALSCREEN));
        int vHeight = Math.Max(1, GetSystemMetrics(SM_CYVIRTUALSCREEN));

        // The (W-1) divisor is not optional. Dividing by W instead means the
        // rightmost and bottom columns are unreachable — precisely where scroll
        // bars and close buttons live.
        long spanX = Math.Max(1, vWidth - 1);
        long spanY = Math.Max(1, vHeight - 1);
        int dx = (int)(((long)(vx - vLeft) * 65535 + spanX / 2) / spanX);
        int dy = (int)(((long)(vy - vTop) * 65535 + spanY / 2) / spanY);

        INPUT input = new INPUT();
        input.type = INPUT_MOUSE;
        input.u.mi.dx = Math.Max(0, Math.Min(65535, dx));
        input.u.mi.dy = Math.Max(0, Math.Min(65535, dy));
        input.u.mi.mouseData = data;
        input.u.mi.dwFlags = flags | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK;
        return input;
    }

    private static INPUT MakeKey(ushort vk, bool down, bool extended)
    {
        INPUT input = new INPUT();
        input.type = INPUT_KEYBOARD;
        input.u.ki.wVk = vk;
        input.u.ki.wScan = (ushort)MapVirtualKey(vk, 0);
        input.u.ki.dwFlags = (down ? 0u : KEYEVENTF_KEYUP) | (extended ? KEYEVENTF_EXTENDEDKEY : 0u);
        return input;
    }

    private static void Send(params INPUT[] inputs)
    {
        if (inputs.Length == 0) return;
        SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT)));
    }

    public static void MouseMove(int vx, int vy)
    {
        Send(MakeMouse(MOUSEEVENTF_MOVE, 0, vx, vy));
    }

    /// <summary>button: 0 left, 1 middle, 2 right, 3 back, 4 forward.</summary>
    public static void MouseButton(int button, bool down, int vx, int vy)
    {
        uint flags = MOUSEEVENTF_MOVE;
        uint data = 0;
        switch (button)
        {
            case 1: flags |= down ? MOUSEEVENTF_MIDDLEDOWN : MOUSEEVENTF_MIDDLEUP; break;
            case 2: flags |= down ? MOUSEEVENTF_RIGHTDOWN : MOUSEEVENTF_RIGHTUP; break;
            case 3: flags |= down ? MOUSEEVENTF_XDOWN : MOUSEEVENTF_XUP; data = 1; break;
            case 4: flags |= down ? MOUSEEVENTF_XDOWN : MOUSEEVENTF_XUP; data = 2; break;
            default: flags |= down ? MOUSEEVENTF_LEFTDOWN : MOUSEEVENTF_LEFTUP; break;
        }
        // MOVE travels in the same INPUT as the button, so the press cannot land
        // at a stale cursor position.
        Send(MakeMouse(flags, data, vx, vy));
    }

    public static void MouseWheel(int deltaX, int deltaY, int vx, int vy)
    {
        List<INPUT> batch = new List<INPUT>(2);
        // Browser wheel deltas are positive-down; Windows is positive-up.
        if (deltaY != 0) batch.Add(MakeMouse(MOUSEEVENTF_WHEEL, unchecked((uint)(-deltaY)), vx, vy));
        if (deltaX != 0) batch.Add(MakeMouse(MOUSEEVENTF_HWHEEL, unchecked((uint)deltaX), vx, vy));
        if (batch.Count > 0) Send(batch.ToArray());
    }

    public static void Key(ushort vk, bool down, bool extended)
    {
        Send(MakeKey(vk, down, extended));
    }

    public static void TypeText(string text)
    {
        if (string.IsNullOrEmpty(text)) return;
        List<INPUT> batch = new List<INPUT>(text.Length * 2);
        foreach (char ch in text)
        {
            if (ch == '\n') { batch.Add(MakeKey(0x0D, true, false)); batch.Add(MakeKey(0x0D, false, false)); continue; }
            if (ch == '\r') continue;
            for (int pass = 0; pass < 2; pass++)
            {
                INPUT input = new INPUT();
                input.type = INPUT_KEYBOARD;
                input.u.ki.wVk = 0;
                input.u.ki.wScan = ch;
                input.u.ki.dwFlags = KEYEVENTF_UNICODE | (pass == 0 ? 0u : KEYEVENTF_KEYUP);
                batch.Add(input);
            }
            // SendInput takes an array; chunk it so a 4096-char paste doesn't
            // build a 8192-element struct array in one go.
            if (batch.Count >= 512) { Send(batch.ToArray()); batch.Clear(); }
        }
        if (batch.Count > 0) Send(batch.ToArray());
    }

    /// <summary>
    /// Unconditional key-up for every modifier.
    ///
    /// A dropped connection mid-chord leaves Ctrl or Alt physically stuck down
    /// on an unattended kiosk, and every subsequent visitor touch becomes a
    /// Ctrl-click. Cheap to send, so send it on every state change.
    /// </summary>
    public static void ReleaseModifiers()
    {
        ushort[] modifiers = new ushort[] { 0x10, 0x11, 0x12, 0xA0, 0xA1, 0xA2, 0xA3, 0xA4, 0xA5, 0x5B, 0x5C };
        List<INPUT> batch = new List<INPUT>(modifiers.Length);
        foreach (ushort vk in modifiers) batch.Add(MakeKey(vk, false, vk == 0x5B || vk == 0x5C));
        Send(batch.ToArray());
    }

    // ---- Desktop state -----------------------------------------------------

    [DllImport("user32.dll", SetLastError = true)] private static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern bool GetUserObjectInformation(IntPtr obj, int index, StringBuilder info, uint length, out uint needed);
    [DllImport("user32.dll")] private static extern bool CloseDesktop(IntPtr desktop);

    /// <summary>
    /// "Default" is the normal desktop. "Winlogon" means a UAC prompt or the
    /// lock screen has taken over the secure desktop, where neither capture nor
    /// injection is permitted — the admin needs to be told that, not shown a
    /// frozen frame.
    /// </summary>
    public static string InputDesktopName()
    {
        IntPtr desktop = OpenInputDesktop(0, false, 0x0001 /* DESKTOP_READOBJECTS */);
        if (desktop == IntPtr.Zero) return "";
        try
        {
            StringBuilder name = new StringBuilder(256);
            uint needed;
            if (GetUserObjectInformation(desktop, 2 /* UOI_NAME */, name, 256, out needed)) return name.ToString();
            return "";
        }
        finally { CloseDesktop(desktop); }
    }
}
'@

Add-Type -TypeDefinition $nativeSource -ReferencedAssemblies 'System.Drawing' -ErrorAction Stop
Add-Type -AssemblyName System.Windows.Forms -ErrorAction SilentlyContinue

[HiLight]::EnsureDpiAware()
Write-Log "HiLight helper v$script:HelperVersion starting (DPI: $([HiLight]::DpiMode), PID $PID)"

# ---------------------------------------------------------------------------
#  Session state
# ---------------------------------------------------------------------------

$script:Capturing   = $false
$script:Fps         = 8
$script:Quality     = 55
$script:MaxWidth    = 1280
$script:MaxHeight   = 800
$script:ScreenIndex = 0
$script:Monitor     = $null
$script:NextFrameAt = 0
$script:LastKeyAt   = 0
$script:Seq         = 0

# A full frame at least this often, so a dropped one can't leave the admin's
# canvas permanently stale on a static exhibit.
$script:KeyframeIntervalMs = 5000

# Deliberately not [Environment]::TickCount: that is an Int32 of milliseconds
# since boot, so it wraps to negative after 24.8 days — and these machines run
# for months. Every frame-interval comparison would break at the wrap. A
# Stopwatch is monotonic and 64-bit.
$script:Clock = [System.Diagnostics.Stopwatch]::StartNew()
function Get-NowMs { return $script:Clock.ElapsedMilliseconds }

function Stop-Capture {
    if ($script:Capturing) {
        try { [HiLight]::EndCapture() } catch { }
        $script:Capturing = $false
        Write-Log 'Capture stopped'
    }
    try { [HiLight]::ReleaseModifiers() } catch { }
}

function Start-Capture {
    param([int]$Index, [int]$FpsValue, [int]$QualityValue, [int]$MaxW, [int]$MaxH)

    $monitors = [HiLight]::Monitors()
    if ($monitors.Count -eq 0) { throw 'No monitors detected' }
    if ($Index -lt 0 -or $Index -ge $monitors.Count) { $Index = 0 }
    $mon = $monitors[$Index]

    # Preserve aspect ratio inside the requested box, and never upscale — a
    # 1024x768 panel streamed at 1280 wide is bytes spent on nothing.
    $scale = [Math]::Min(1.0, [Math]::Min($MaxW / [double]$mon.Width, $MaxH / [double]$mon.Height))
    $dstW = [int][Math]::Max(16, [Math]::Round($mon.Width * $scale))
    $dstH = [int][Math]::Max(16, [Math]::Round($mon.Height * $scale))
    # 32bpp DIB rows are DWORD-aligned by construction, but an even width keeps
    # the JPEG chroma subsampling from padding.
    if ($dstW % 2 -ne 0) { $dstW-- }
    if ($dstH % 2 -ne 0) { $dstH-- }

    [HiLight]::BeginCapture($mon.Left, $mon.Top, $mon.Width, $mon.Height, $dstW, $dstH)

    $script:Capturing   = $true
    $script:ScreenIndex = $Index
    $script:Monitor     = $mon
    $script:Fps         = [Math]::Max(1, [Math]::Min(30, $FpsValue))
    $script:Quality     = [Math]::Max(20, [Math]::Min(90, $QualityValue))
    $script:MaxWidth    = $MaxW
    $script:MaxHeight   = $MaxH
    $script:NextFrameAt = 0
    $script:LastKeyAt   = 0

    Write-Log ("Capture started: monitor {0} ({1}x{2} at {3},{4}) -> {5}x{6} @ {7}fps q{8}" -f `
        $Index, $mon.Width, $mon.Height, $mon.Left, $mon.Top, $dstW, $dstH, $script:Fps, $script:Quality)

    return @{
        screenIndex = $Index
        width       = $dstW
        height      = $dstH
        sourceWidth = $mon.Width
        sourceHeight= $mon.Height
        monitor     = $mon.Name
        dpiMode     = [HiLight]::DpiMode
    }
}

function Get-MonitorList {
    $list = @()
    foreach ($m in [HiLight]::Monitors()) {
        $list += @{
            index   = $m.Index
            name    = $m.Name
            width   = $m.Width
            height  = $m.Height
            left    = $m.Left
            top     = $m.Top
            primary = $m.Primary
        }
    }
    return ,$list
}

# ---------------------------------------------------------------------------
#  Input dispatch
# ---------------------------------------------------------------------------

# Named combos the browser can never hand us as key events.
$script:Combos = @{
    'alt-tab'        = @(@(0x12, $false), @(0x09, $false))
    'win'            = @(@(0x5B, $true))
    'win-d'          = @(@(0x5B, $true), @(0x44, $false))
    'win-r'          = @(@(0x5B, $true), @(0x52, $false))
    'ctrl-shift-esc' = @(@(0x11, $false), @(0x10, $false), @(0x1B, $false))
    'alt-f4'         = @(@(0x12, $false), @(0x73, $false))
    'esc'            = @(@(0x1B, $false))
}

# Keys that must carry KEYEVENTF_EXTENDEDKEY or land on the numpad twin instead.
$script:ExtendedVks = @(0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2D, 0x2E, 0x5B, 0x5C, 0x5D, 0x6F, 0x90, 0xA3, 0xA5)

function Convert-ToVirtual {
    param([double]$FracX, [double]$FracY)
    $mon = $script:Monitor
    if (-not $mon) { return @(0, 0) }
    $x = [int][Math]::Round($mon.Left + ([Math]::Max(0.0, [Math]::Min(1.0, $FracX)) * ($mon.Width - 1)))
    $y = [int][Math]::Round($mon.Top + ([Math]::Max(0.0, [Math]::Min(1.0, $FracY)) * ($mon.Height - 1)))
    return @($x, $y)
}

function Invoke-Input {
    param($Message)

    switch ($Message.kind) {
        'mouse' {
            $pos = Convert-ToVirtual -FracX ([double]$Message.x) -FracY ([double]$Message.y)
            if ($Message.action -eq 'move') {
                [HiLight]::MouseMove($pos[0], $pos[1])
            } else {
                $button = switch ($Message.button) {
                    'middle'  { 1 }
                    'right'   { 2 }
                    'back'    { 3 }
                    'forward' { 4 }
                    default   { 0 }
                }
                [HiLight]::MouseButton($button, ($Message.action -eq 'down'), $pos[0], $pos[1])
            }
        }
        'wheel' {
            $pos = Convert-ToVirtual -FracX ([double]$Message.x) -FracY ([double]$Message.y)
            [HiLight]::MouseWheel([int]$Message.deltaX, [int]$Message.deltaY, $pos[0], $pos[1])
        }
        'key' {
            $vk = [int]$Message.windowsVirtualKeyCode
            if ($vk -le 0 -or $vk -gt 255) { return }
            $extended = $script:ExtendedVks -contains $vk
            [HiLight]::Key([uint16]$vk, ($Message.action -eq 'down'), $extended)
        }
        'text' {
            [HiLight]::TypeText([string]$Message.text)
        }
        'touch' {
            # No touch injection API is reachable from here without a native
            # module, so a finger becomes a left-button drag. On the desktop —
            # the taskbar, a dialog, Explorer — that is the correct mapping
            # anyway; gesture fidelity is what CDP mode is for.
            $points = $Message.points
            if ($Message.action -eq 'end' -or $Message.action -eq 'cancel') {
                $pos = Convert-ToVirtual -FracX $script:LastTouchX -FracY $script:LastTouchY
                [HiLight]::MouseButton(0, $false, $pos[0], $pos[1])
                return
            }
            if (-not $points -or $points.Count -eq 0) { return }
            $script:LastTouchX = [double]$points[0].x
            $script:LastTouchY = [double]$points[0].y
            $pos = Convert-ToVirtual -FracX $script:LastTouchX -FracY $script:LastTouchY
            if ($Message.action -eq 'start') {
                [HiLight]::MouseButton(0, $true, $pos[0], $pos[1])
            } else {
                [HiLight]::MouseMove($pos[0], $pos[1])
            }
        }
        'combo' {
            $name = [string]$Message.combo
            if ($name -eq 'ctrl-alt-del') {
                # SAS cannot be synthesised by SendInput at all; it needs the
                # SoftwareSASGeneration policy and SendSAS() from sas.dll.
                throw 'ctrl-alt-del cannot be sent: Windows reserves the secure attention sequence'
            }
            $chord = $script:Combos[$name]
            if (-not $chord) { throw "Unknown combo: $name" }
            foreach ($step in $chord) { [HiLight]::Key([uint16]$step[0], $true, [bool]$step[1]) }
            # Release in reverse order, on a copy — reversing the shared table
            # in place would leave it inverted if a key event threw halfway.
            for ($i = $chord.Count - 1; $i -ge 0; $i--) {
                [HiLight]::Key([uint16]$chord[$i][0], $false, [bool]$chord[$i][1])
            }
        }
    }
}

$script:LastTouchX = 0.0
$script:LastTouchY = 0.0

# ---------------------------------------------------------------------------
#  Pipe protocol
# ---------------------------------------------------------------------------

$MSG_HELLO = 0x01; $MSG_START = 0x02; $MSG_STOP = 0x03; $MSG_INPUT = 0x04
$MSG_SETTINGS = 0x05; $MSG_KEYFRAME = 0x06; $MSG_SCREENS = 0x07
$MSG_CLIP_GET = 0x08; $MSG_CLIP_SET = 0x09; $MSG_PING = 0x0A

$OUT_HELLO_OK = 0x81; $OUT_FRAME = 0x82; $OUT_EVENT = 0x83; $OUT_PONG = 0x84

function New-PipeSecurity {
    # libuv gives a Node-created pipe a NULL DACL, so this side sets the policy:
    # SYSTEM (the agent) and Administrators only. The HELLO token is the second
    # lock, not the only one.
    $security = New-Object System.IO.Pipes.PipeSecurity
    $full = [System.IO.Pipes.PipeAccessRights]::FullControl
    $allow = [System.Security.AccessControl.AccessControlType]::Allow

    $system = New-Object System.Security.Principal.SecurityIdentifier([System.Security.Principal.WellKnownSidType]::LocalSystemSid, $null)
    $admins = New-Object System.Security.Principal.SecurityIdentifier([System.Security.Principal.WellKnownSidType]::BuiltinAdministratorsSid, $null)
    $self = [System.Security.Principal.WindowsIdentity]::GetCurrent().User

    $security.AddAccessRule((New-Object System.IO.Pipes.PipeAccessRule($system, $full, $allow)))
    $security.AddAccessRule((New-Object System.IO.Pipes.PipeAccessRule($admins, $full, $allow)))
    $security.AddAccessRule((New-Object System.IO.Pipes.PipeAccessRule($self, $full, $allow)))
    return $security
}

function Read-Token {
    if (-not (Test-Path $TokenPath)) { return $null }
    try { return ([System.IO.File]::ReadAllText($TokenPath)).Trim() } catch { return $null }
}

function Send-Message {
    param([System.IO.Stream]$Stream, [byte]$Type, [byte[]]$Payload)
    $framed = [HiLightFramer]::Frame($Type, $Payload)
    $Stream.Write($framed, 0, $framed.Length)
    $Stream.Flush()
}

function Send-Json {
    param([System.IO.Stream]$Stream, [byte]$Type, $Object)
    $json = ($Object | ConvertTo-Json -Depth 6 -Compress)
    Send-Message -Stream $Stream -Type $Type -Payload ([System.Text.Encoding]::UTF8.GetBytes($json))
}

function Send-Event {
    param([System.IO.Stream]$Stream, [string]$Event, $Payload)
    Send-Json -Stream $Stream -Type $OUT_EVENT -Object @{ event = $Event; payload = $Payload }
}

function Invoke-Connection {
    param([System.IO.Pipes.NamedPipeServerStream]$Pipe)

    $framer = New-Object HiLightFramer
    $readBuffer = New-Object byte[] 65536
    $pending = $null
    $authorised = $false
    $expected = Read-Token
    $lastActivity = Get-NowMs

    while ($Pipe.IsConnected) {
        # One async read outstanding at a time; polling it keeps this single
        # thread free to capture between commands.
        if ($null -eq $pending) {
            $pending = $Pipe.BeginRead($readBuffer, 0, $readBuffer.Length, $null, $null)
        }

        if ($pending.IsCompleted) {
            $count = $Pipe.EndRead($pending)
            $pending = $null
            if ($count -le 0) { break }
            $framer.Feed($readBuffer, $count)

            $type = [byte]0
            $payload = $null
            while ($framer.TryRead([ref]$type, [ref]$payload)) {
                $lastActivity = Get-NowMs
                $text = if ($payload.Length -gt 0) { [System.Text.Encoding]::UTF8.GetString($payload) } else { '' }

                if (-not $authorised) {
                    if ($type -ne $MSG_HELLO) { Write-Log 'Rejected a command before HELLO' 'WARN'; return }
                    $offered = ($text | ConvertFrom-Json).token
                    if (-not $expected -or -not $offered -or $offered -ne $expected) {
                        Write-Log 'Rejected a connection with a bad token' 'WARN'
                        return
                    }
                    $authorised = $true
                    $desktop = [HiLight]::InputDesktopName()
                    Send-Json -Stream $Pipe -Type $OUT_HELLO_OK -Object @{
                        version    = $script:HelperVersion
                        dpiMode    = [HiLight]::DpiMode
                        desktop    = $desktop
                        pid        = $PID
                        monitors   = (Get-MonitorList)
                        clipboard  = $true
                        uptimeMs   = (Get-NowMs)
                    }
                    Write-Log "Agent connected (desktop: '$desktop')"
                    continue
                }

                try {
                    switch ($type) {
                        $MSG_START {
                            # Not $args — that is an automatic variable here.
                            $req = $text | ConvertFrom-Json
                            $info = Start-Capture `
                                -Index ([int]$req.screenIndex) `
                                -FpsValue $(if ($req.fps) { [int]$req.fps } else { 8 }) `
                                -QualityValue $(if ($req.quality) { [int]$req.quality } else { 55 }) `
                                -MaxW $(if ($req.maxWidth) { [int]$req.maxWidth } else { 1280 }) `
                                -MaxH $(if ($req.maxHeight) { [int]$req.maxHeight } else { 800 })
                            Send-Event -Stream $Pipe -Event 'started' -Payload $info
                        }
                        $MSG_STOP { Stop-Capture; Send-Event -Stream $Pipe -Event 'stopped' -Payload @{} }
                        $MSG_INPUT {
                            try { Invoke-Input -Message ($text | ConvertFrom-Json) }
                            catch { Send-Event -Stream $Pipe -Event 'input-error' -Payload @{ message = $_.Exception.Message } }
                        }
                        $MSG_SETTINGS {
                            $patch = $text | ConvertFrom-Json
                            if ($patch.fps) { $script:Fps = [Math]::Max(1, [Math]::Min(30, [int]$patch.fps)) }
                            if ($patch.quality) { $script:Quality = [Math]::Max(20, [Math]::Min(90, [int]$patch.quality)) }
                            # A width change needs a differently sized DIB, so
                            # restart capture rather than scale after the fact.
                            if ($patch.maxWidth -and $script:Capturing) {
                                $info = Start-Capture -Index $script:ScreenIndex -FpsValue $script:Fps `
                                    -QualityValue $script:Quality -MaxW ([int]$patch.maxWidth) `
                                    -MaxH $(if ($patch.maxHeight) { [int]$patch.maxHeight } else { $script:MaxHeight })
                                Send-Event -Stream $Pipe -Event 'started' -Payload $info
                            }
                        }
                        $MSG_KEYFRAME { $script:LastKeyAt = 0; $script:NextFrameAt = 0 }
                        $MSG_SCREENS { Send-Event -Stream $Pipe -Event 'screens' -Payload @{ screens = (Get-MonitorList) } }
                        $MSG_CLIP_GET {
                            $clip = ''
                            try { $clip = [System.Windows.Forms.Clipboard]::GetText() } catch { }
                            Send-Event -Stream $Pipe -Event 'clipboard' -Payload @{ text = $clip }
                        }
                        $MSG_CLIP_SET {
                            $value = ($text | ConvertFrom-Json).text
                            try {
                                if ([string]::IsNullOrEmpty($value)) { [System.Windows.Forms.Clipboard]::Clear() }
                                else { [System.Windows.Forms.Clipboard]::SetText($value) }
                                Send-Event -Stream $Pipe -Event 'clipboard-set' -Payload @{ length = $value.Length }
                            } catch {
                                Send-Event -Stream $Pipe -Event 'error' -Payload @{ message = "Clipboard write failed: $($_.Exception.Message)" }
                            }
                        }
                        $MSG_PING { Send-Message -Stream $Pipe -Type $OUT_PONG -Payload ([byte[]]@()) }
                        default { }
                    }
                } catch {
                    Write-Log "Command 0x$('{0:X2}' -f $type) failed: $($_.Exception.Message)" 'WARN'
                    Send-Event -Stream $Pipe -Event 'error' -Payload @{ message = $_.Exception.Message }
                }
            }
        }

        if ($script:Capturing) {
            $now = Get-NowMs
            if ($now -ge $script:NextFrameAt) {
                $script:NextFrameAt = $now + [int](1000 / $script:Fps)
                $force = ($now - $script:LastKeyAt) -ge $script:KeyframeIntervalMs

                $desktop = ''
                try { $desktop = [HiLight]::InputDesktopName() } catch { }
                if ($desktop -and $desktop -ne 'Default') {
                    # UAC or the lock screen owns the input desktop; GDI here
                    # would return black. Say so instead of streaming nothing.
                    Send-Event -Stream $Pipe -Event 'secure-desktop' -Payload @{ desktop = $desktop }
                } else {
                    try {
                        $jpeg = [HiLight]::CaptureJpeg([long]$script:Quality, $force)
                        if ($jpeg) {
                            if ($force) { $script:LastKeyAt = $now }
                            # Truncated to u32 for the wire header, as the CDP
                            # source does; the receiver only ever diffs it.
                            $stamp = [uint32]($now -band 0xFFFFFFFF)
                            $payload = [HiLightFramer]::FramePayload($force, [HiLight]::DestWidth, [HiLight]::DestHeight, $stamp, $jpeg)
                            Send-Message -Stream $Pipe -Type $OUT_FRAME -Payload $payload
                        }
                    } catch {
                        Write-Log "Capture failed: $($_.Exception.Message)" 'WARN'
                        Send-Event -Stream $Pipe -Event 'error' -Payload @{ message = "Capture failed: $($_.Exception.Message)" }
                        Stop-Capture
                    }
                }
            }
        }

        # 4 ms keeps a 30 fps ceiling reachable while leaving the core alone.
        Start-Sleep -Milliseconds 4

        if (-not $script:Capturing -and ((Get-NowMs) - $lastActivity) -gt 5000) {
            # Idle with nothing to capture: make sure no modifier is left down.
            [HiLight]::ReleaseModifiers()
            $lastActivity = Get-NowMs
        }
    }
}

# ---------------------------------------------------------------------------
#  Entry point
# ---------------------------------------------------------------------------

if ($SelfTest) {
    # Answers `hilight:helper-status`, and is the measurement the plan asks for
    # before anyone builds on the desktop path: what a StretchBlt + JPEG encode
    # actually costs on this hardware, and whether GDI returns black where
    # Chrome uses a hardware video overlay.
    $monitors = [HiLight]::Monitors()
    $mon = $monitors[0]
    [HiLight]::BeginCapture($mon.Left, $mon.Top, $mon.Width, $mon.Height, 1280, 720)

    # Discard the first: it pays for the GDI+ encoder warm-up, not per-frame cost.
    [HiLight]::CaptureJpeg(55, $true) | Out-Null

    $samples = @()
    $bytes = 0
    $black = 0
    for ($i = 0; $i -lt 10; $i++) {
        $sw = [System.Diagnostics.Stopwatch]::StartNew()
        $jpeg = [HiLight]::CaptureJpeg(55, $true)
        $sw.Stop()
        $samples += $sw.Elapsed.TotalMilliseconds
        if ($jpeg) {
            $bytes = $jpeg.Length
            # A 1280x720 frame that encodes to under 3 KB is a flat colour —
            # the signature of GDI missing a hardware video overlay.
            if ($jpeg.Length -lt 3072) { $black++ }
        }
        Start-Sleep -Milliseconds 20
    }
    [HiLight]::EndCapture()

    $sorted = $samples | Sort-Object
    @{
        version       = $script:HelperVersion
        dpiMode       = [HiLight]::DpiMode
        desktop       = [HiLight]::InputDesktopName()
        monitors      = $monitors.Count
        sourceWidth   = $mon.Width
        sourceHeight  = $mon.Height
        captureMsMin  = [Math]::Round($sorted[0], 1)
        captureMsMed  = [Math]::Round($sorted[[int]($sorted.Count / 2)], 1)
        captureMsMax  = [Math]::Round($sorted[-1], 1)
        jpegBytes     = $bytes
        suspectBlank  = $black
        sessionId     = (Get-Process -Id $PID).SessionId
    } | ConvertTo-Json -Compress
    exit 0
}

$mutex = New-Object System.Threading.Mutex($false, 'Global\HiLightHelper')
if (-not $mutex.WaitOne(0)) {
    Write-Log 'Another helper instance already holds the mutex — exiting' 'WARN'
    exit 0
}

try {
    while ($true) {
        $pipe = $null
        try {
            $pipe = New-Object System.IO.Pipes.NamedPipeServerStream(
                $PipeName,
                [System.IO.Pipes.PipeDirection]::InOut,
                1,
                [System.IO.Pipes.PipeTransmissionMode]::Byte,
                [System.IO.Pipes.PipeOptions]::Asynchronous,
                65536,
                4194304,
                (New-PipeSecurity)
            )
            Write-Log "Waiting for the agent on \\.\pipe\$PipeName"
            $pipe.WaitForConnection()
            Invoke-Connection -Pipe $pipe
        } catch {
            Write-Log "Connection ended: $($_.Exception.Message)" 'WARN'
        } finally {
            Stop-Capture
            if ($pipe) {
                try { if ($pipe.IsConnected) { $pipe.Disconnect() } } catch { }
                try { $pipe.Dispose() } catch { }
            }
        }
        Start-Sleep -Milliseconds 250
    }
} finally {
    Stop-Capture
    try { $mutex.ReleaseMutex() } catch { }
    $mutex.Dispose()
    Write-Log 'Helper exiting'
}
