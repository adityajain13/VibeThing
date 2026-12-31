import { ChildProcessWithoutNullStreams, spawn } from 'child_process'
import { app } from 'electron'
import path from 'path'
import fs from 'fs'

import { log, LogLevel } from '../core/log.js'

/**
 * A long-lived PowerShell process hosting a small C# class (compiled once via
 * Add-Type) that talks to the Windows Core Audio APIs and sends keystrokes.
 * Avoids shipping native modules or third-party binaries.
 *
 * Protocol: one request per line "<id>|<command> <args>", one response per
 * line "<id>|<json>".
 */

const CSHARP = String.raw`
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace VibeThing {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
  class MMDeviceEnumeratorCom {}

  [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator {
    [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IntPtr devices);
    [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
  }

  [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice {
    [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
  }

  [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioEndpointVolume {
    [PreserveSig] int RegisterControlChangeNotify(IntPtr notify);
    [PreserveSig] int UnregisterControlChangeNotify(IntPtr notify);
    [PreserveSig] int GetChannelCount(out int count);
    [PreserveSig] int SetMasterVolumeLevel(float levelDB, ref Guid ctx);
    [PreserveSig] int SetMasterVolumeLevelScalar(float level, ref Guid ctx);
    [PreserveSig] int GetMasterVolumeLevel(out float levelDB);
    [PreserveSig] int GetMasterVolumeLevelScalar(out float level);
    [PreserveSig] int SetChannelVolumeLevel(uint channel, float levelDB, ref Guid ctx);
    [PreserveSig] int SetChannelVolumeLevelScalar(uint channel, float level, ref Guid ctx);
    [PreserveSig] int GetChannelVolumeLevel(uint channel, out float levelDB);
    [PreserveSig] int GetChannelVolumeLevelScalar(uint channel, out float level);
    [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
    [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
  }

  [Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionManager2 {
    [PreserveSig] int GetAudioSessionControl(IntPtr guid, int flags, out IntPtr control);
    [PreserveSig] int GetSimpleAudioVolume(IntPtr guid, int flags, out IntPtr volume);
    [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator sessions);
  }

  [Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionEnumerator {
    [PreserveSig] int GetCount(out int count);
    [PreserveSig] int GetSession(int index, out IAudioSessionControl2 session);
  }

  [Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionControl2 {
    [PreserveSig] int GetState(out int state);
    [PreserveSig] int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string name);
    [PreserveSig] int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string name, ref Guid ctx);
    [PreserveSig] int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string path);
    [PreserveSig] int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string path, ref Guid ctx);
    [PreserveSig] int GetGroupingParam(out Guid param);
    [PreserveSig] int SetGroupingParam(ref Guid param, ref Guid ctx);
    [PreserveSig] int RegisterAudioSessionNotification(IntPtr notify);
    [PreserveSig] int UnregisterAudioSessionNotification(IntPtr notify);
    [PreserveSig] int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
    [PreserveSig] int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
    [PreserveSig] int GetProcessId(out uint pid);
    [PreserveSig] int IsSystemSoundsSession();
    [PreserveSig] int SetDuckingPreference([MarshalAs(UnmanagedType.Bool)] bool optOut);
  }

  [Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISimpleAudioVolume {
    [PreserveSig] int SetMasterVolume(float level, ref Guid ctx);
    [PreserveSig] int GetMasterVolume(out float level);
    [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
    [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
  }

  public static class Api {
    const int CLSCTX_ALL = 23;
    const int E_RENDER = 0, E_CAPTURE = 1, E_MULTIMEDIA = 1, E_COMMUNICATIONS = 2;
    static Guid IID_EndpointVolume = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");
    static Guid IID_SessionManager2 = new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F");
    static Guid Ctx = Guid.Empty;

    [DllImport("user32.dll")]
    static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);

    static string Esc(string s) {
      if (s == null) return "";
      var sb = new StringBuilder();
      foreach (char c in s) {
        if (c == '"' || c == '\\') { sb.Append('\\'); sb.Append(c); }
        else if (c < 32) sb.Append(string.Format("\\u{0:x4}", (int)c));
        else sb.Append(c);
      }
      return sb.ToString();
    }

    static IMMDevice Device(int flow, int role) {
      var e = (IMMDeviceEnumerator)new MMDeviceEnumeratorCom();
      IMMDevice dev;
      if (e.GetDefaultAudioEndpoint(flow, role, out dev) != 0) return null;
      return dev;
    }

    static IAudioEndpointVolume Endpoint(int flow, int role) {
      var dev = Device(flow, role);
      if (dev == null) return null;
      object o;
      if (dev.Activate(ref IID_EndpointVolume, CLSCTX_ALL, IntPtr.Zero, out o) != 0) return null;
      return (IAudioEndpointVolume)o;
    }

    class Session { public uint Pid; public string Name; public string Desc; public float Vol; public bool Mute; public int State; public ISimpleAudioVolume V; }

    static List<Session> Sessions() {
      var list = new List<Session>();
      var dev = Device(E_RENDER, E_MULTIMEDIA);
      if (dev == null) return list;
      object o;
      if (dev.Activate(ref IID_SessionManager2, CLSCTX_ALL, IntPtr.Zero, out o) != 0) return list;
      var mgr = (IAudioSessionManager2)o;
      IAudioSessionEnumerator en;
      if (mgr.GetSessionEnumerator(out en) != 0) return list;
      int count; en.GetCount(out count);
      for (int i = 0; i < count; i++) {
        IAudioSessionControl2 ctl;
        if (en.GetSession(i, out ctl) != 0 || ctl == null) continue;
        int state; ctl.GetState(out state);
        if (state == 2) continue; // expired
        var s = new Session { State = state };
        ctl.GetProcessId(out s.Pid);
        if (ctl.IsSystemSoundsSession() == 0) { s.Name = "system"; s.Desc = "System sounds"; }
        else {
          try {
            var p = Process.GetProcessById((int)s.Pid);
            s.Name = p.ProcessName.ToLowerInvariant();
            try { s.Desc = p.MainModule.FileVersionInfo.FileDescription; } catch {}
            // a Java game: the file only says which Java it is, the window says which game
            if (s.Name == "javaw" || s.Name == "java") {
              string title = p.MainWindowTitle;
              if (!string.IsNullOrEmpty(title)) s.Desc = title.StartsWith("Minecraft", StringComparison.OrdinalIgnoreCase) ? "Minecraft" : title;
            }
            if (string.IsNullOrEmpty(s.Desc)) s.Desc = p.ProcessName;
          } catch { continue; }
        }
        s.V = ctl as ISimpleAudioVolume;
        if (s.V == null) continue;
        s.V.GetMasterVolume(out s.Vol);
        s.V.GetMute(out s.Mute);
        list.Add(s);
      }
      return list;
    }

    static string List() {
      var sb = new StringBuilder("{");
      var ep = Endpoint(E_RENDER, E_MULTIMEDIA);
      if (ep != null) {
        float v; bool m; ep.GetMasterVolumeLevelScalar(out v); ep.GetMute(out m);
        sb.AppendFormat("\"master\":{{\"volume\":{0},\"muted\":{1}}},", (int)Math.Round(v * 100), m ? "true" : "false");
      }
      var mic = Endpoint(E_CAPTURE, E_COMMUNICATIONS);
      if (mic != null) {
        bool mm; mic.GetMute(out mm);
        sb.AppendFormat("\"mic\":{{\"muted\":{0}}},", mm ? "true" : "false");
      }
      sb.Append("\"sessions\":[");
      bool first = true;
      foreach (var s in Sessions()) {
        if (!first) sb.Append(",");
        first = false;
        sb.AppendFormat("{{\"pid\":{0},\"name\":\"{1}\",\"desc\":\"{2}\",\"volume\":{3},\"muted\":{4},\"active\":{5}}}",
          s.Pid, Esc(s.Name), Esc(s.Desc), (int)Math.Round(s.Vol * 100), s.Mute ? "true" : "false", s.State == 1 ? "true" : "false");
      }
      sb.Append("]}");
      return sb.ToString();
    }

    static string SetVolume(string target, int level) {
      float f = Math.Max(0, Math.Min(100, level)) / 100f;
      if (target == "master") {
        var ep = Endpoint(E_RENDER, E_MULTIMEDIA);
        if (ep == null) return "{\"ok\":false}";
        ep.SetMasterVolumeLevelScalar(f, ref Ctx);
        if (f > 0) ep.SetMute(false, ref Ctx);
        return "{\"ok\":true}";
      }
      foreach (var s in Sessions()) if (s.Name == target) {
        s.V.SetMasterVolume(f, ref Ctx);
        if (f > 0 && s.Mute) s.V.SetMute(false, ref Ctx);
      }
      return "{\"ok\":true}";
    }

    // mode: "1" mute, "0" unmute, "t" toggle
    static string SetMute(string target, string mode) {
      if (target == "master" || target == "mic") {
        var ep = target == "mic" ? Endpoint(E_CAPTURE, E_COMMUNICATIONS) : Endpoint(E_RENDER, E_MULTIMEDIA);
        if (ep == null) return "{\"ok\":false}";
        bool cur; ep.GetMute(out cur);
        bool next = mode == "t" ? !cur : mode == "1";
        ep.SetMute(next, ref Ctx);
        return "{\"ok\":true,\"muted\":" + (next ? "true" : "false") + "}";
      }
      bool? result = null;
      foreach (var s in Sessions()) if (s.Name == target) {
        bool next = mode == "t" ? !s.Mute : mode == "1";
        s.V.SetMute(next, ref Ctx);
        result = next;
      }
      return "{\"ok\":" + (result.HasValue ? "true" : "false") + ",\"muted\":" + (result == true ? "true" : "false") + "}";
    }

    static string Icon(uint pid) {
      try {
        var path = Process.GetProcessById((int)pid).MainModule.FileName;
        using (var icon = System.Drawing.Icon.ExtractAssociatedIcon(path))
        using (var bmp = new Bitmap(icon.ToBitmap(), new Size(48, 48)))
        using (var ms = new MemoryStream()) {
          bmp.Save(ms, ImageFormat.Png);
          return "{\"icon\":\"data:image/png;base64," + Convert.ToBase64String(ms.ToArray()) + "\"}";
        }
      } catch { return "{\"icon\":null}"; }
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern uint PrivateExtractIcons(string file, int index, int cx, int cy, IntPtr[] icons, uint[] ids, uint count, uint flags);

    [DllImport("user32.dll")]
    static extern bool DestroyIcon(IntPtr icon);

    // An exe's icon at the given size (in pixels) as base64 PNG, or null. ExtractAssociatedIcon only gives 32x32.
    public static string IconPng(string path, int size) {
      IntPtr[] handles = new IntPtr[1];
      uint[] ids = new uint[1];
      uint found = PrivateExtractIcons(path, 0, size, size, handles, ids, 1, 0);
      if (found == 0 || handles[0] == IntPtr.Zero || handles[0] == new IntPtr(-1)) return null;
      try {
        using (var icon = System.Drawing.Icon.FromHandle(handles[0]))
        using (var bmp = icon.ToBitmap())
        using (var ms = new MemoryStream()) {
          bmp.Save(ms, ImageFormat.Png);
          return Convert.ToBase64String(ms.ToArray());
        }
      } catch { return null; }
      finally { DestroyIcon(handles[0]); }
    }

    [DllImport("user32.dll")]
    static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint msg, IntPtr w, IntPtr l, uint flags, uint ms, out IntPtr result);

    [DllImport("user32.dll", EntryPoint = "GetClassLongPtrW")]
    static extern IntPtr GetClassLongPtr(IntPtr hwnd, int index);

    // The icon a window shows, as base64 PNG, or null. These are small, so they are enlarged with hard edges.
    public static string WindowIconPng(IntPtr hwnd) {
      const uint WM_GETICON = 0x7F, SMTO_ABORTIFHUNG = 2;
      const int ICON_BIG = 1, GCLP_HICON = -14;
      IntPtr handle;
      SendMessageTimeout(hwnd, WM_GETICON, new IntPtr(ICON_BIG), IntPtr.Zero, SMTO_ABORTIFHUNG, 500, out handle);
      if (handle == IntPtr.Zero) handle = GetClassLongPtr(hwnd, GCLP_HICON);
      if (handle == IntPtr.Zero) return null;
      try {
        // the icon belongs to the window, so it is not destroyed here
        using (var icon = System.Drawing.Icon.FromHandle(handle))
        using (var small = icon.ToBitmap())
        using (var big = new Bitmap(256, 256))
        using (var g = Graphics.FromImage(big))
        using (var ms = new MemoryStream()) {
          g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.NearestNeighbor;
          g.PixelOffsetMode = System.Drawing.Drawing2D.PixelOffsetMode.Half;
          g.DrawImage(small, new Rectangle(0, 0, 256, 256));
          big.Save(ms, ImageFormat.Png);
          return Convert.ToBase64String(ms.ToArray());
        }
      } catch { return null; }
    }

    static readonly HashSet<byte> Extended = new HashSet<byte> {
      0x21,0x22,0x23,0x24,0x25,0x26,0x27,0x28,0x2D,0x2E,0x5B,0x5C,0xA3,0xA5,
      0xAD,0xAE,0xAF,0xB0,0xB1,0xB2,0xB3
    };

    static string Keys(string csv) {
      var codes = new List<byte>();
      foreach (var part in csv.Split(',')) { byte b; if (byte.TryParse(part.Trim(), out b)) codes.Add(b); }
      foreach (var k in codes) keybd_event(k, 0, Extended.Contains(k) ? 1u : 0u, UIntPtr.Zero);
      Thread.Sleep(30);
      for (int i = codes.Count - 1; i >= 0; i--)
        keybd_event(codes[i], 0, (Extended.Contains(codes[i]) ? 1u : 0u) | 2u, UIntPtr.Zero);
      return "{\"ok\":true}";
    }

    public static string Handle(string line) {
      try {
        var parts = line.Split(new[] { ' ' }, 3);
        switch (parts[0]) {
          case "list": return List();
          case "volume": return SetVolume(parts[1], int.Parse(parts[2]));
          case "mute": return SetMute(parts[1], parts[2]);
          case "icon": return Icon(uint.Parse(parts[1]));
          case "keys": return Keys(parts[1]);
          case "ping": return "{\"ok\":true}";
          default: return "{\"error\":\"unknown command\"}";
        }
      } catch (Exception ex) {
        return "{\"error\":\"" + Esc(ex.Message) + "\"}";
      }
    }
  }
}
`

const SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$source = @'
${CSHARP}
'@
Add-Type -TypeDefinition $source -ReferencedAssemblies System.Drawing

# Media timeline straight from Windows (WinRT GlobalSystemMediaTransportControls),
# used to correct position/length from the now-playing addon.
$script:vibeMedia = $null
$script:vibeAsTask = $null
function Invoke-VibeAwait($op, $type, $ms) {
  $task = $script:vibeAsTask.MakeGenericMethod($type).Invoke($null, @($op))
  if (-not $task.Wait($ms)) { return $null }
  return $task.Result
}
function Get-VibeSession {
    if ($script:vibeMedia -eq $null) {
      Add-Type -AssemblyName System.Runtime.WindowsRuntime
      $script:vibeAsTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
        $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
      $null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
      $script:vibeMedia = Invoke-VibeAwait ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]) 4000
    }
    if ($script:vibeMedia -eq $null) { return $null }
    return $script:vibeMedia.GetCurrentSession()
}
function Get-VibeTimeline {
  try {
    if ($script:vibeMedia -eq $null) { $null = Get-VibeSession }
    if ($script:vibeMedia -eq $null) { return '{"ok":false,"error":"no session manager"}' }
    $s = $script:vibeMedia.GetCurrentSession()
    if ($s -eq $null) { return '{"ok":true,"session":false}' }
    $tl = $s.GetTimelineProperties()
    $pi = $s.GetPlaybackInfo()
    $props = Invoke-VibeAwait ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]) 2000
    $o = [ordered]@{
      ok = $true
      session = $true
      app = [string]$s.SourceAppUserModelId
      title = $(if ($props) { [string]$props.Title } else { '' })
      status = [string]$pi.PlaybackStatus
      rate = $(if ($pi.PlaybackRate -ne $null) { [double]$pi.PlaybackRate } else { 1 })
      start = [double]$tl.StartTime.TotalMilliseconds
      end = [double]$tl.EndTime.TotalMilliseconds
      position = [double]$tl.Position.TotalMilliseconds
      thumb = [bool]($props -and $props.Thumbnail -ne $null)
      updated = [double]$tl.LastUpdatedTime.ToUnixTimeMilliseconds()
      now = [double][DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    }
    return ($o | ConvertTo-Json -Compress)
  } catch {
    return '{"ok":false,"error":' + (ConvertTo-Json -Compress ([string]$_.Exception.Message)) + '}'
  }
}

function Get-VibeThumbnail {
  try {
    $s = Get-VibeSession
    if ($s -eq $null) { return '{"ok":true,"data":null}' }
    $props = Invoke-VibeAwait ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]) 2000
    if ($props -eq $null -or $props.Thumbnail -eq $null) { return '{"ok":true,"data":null}' }
    $null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
    $stream = Invoke-VibeAwait ($props.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType]) 3000
    if ($stream -eq $null) { return '{"ok":false,"error":"thumbnail timed out"}' }
    $bytes = $null
    # WinRT streams have no Dispose() in PowerShell, so close the .NET wrapper instead
    try {
      $net = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)
      $ms = New-Object System.IO.MemoryStream
      $net.CopyTo($ms)
      $bytes = $ms.ToArray()
      try { $net.Dispose() } catch {}
    } catch {
      # fallback: read it with a DataReader
      $null = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]
      $size = [uint32]$stream.Size
      $reader = New-Object Windows.Storage.Streams.DataReader ($stream.GetInputStreamAt(0))
      $loaded = Invoke-VibeAwait ($reader.LoadAsync($size)) ([uint32]) 3000
      if ($loaded -gt 0) {
        $bytes = New-Object byte[] $loaded
        $reader.ReadBytes($bytes)
      }
    }
    if ($bytes -eq $null -or $bytes.Length -eq 0) { return '{"ok":true,"data":null}' }
    $o = [ordered]@{ ok = $true; title = [string]$props.Title; data = [Convert]::ToBase64String($bytes) }
    return ($o | ConvertTo-Json -Compress)
  } catch {
    return '{"ok":false,"error":' + (ConvertTo-Json -Compress ([string]$_.Exception.Message)) + '}'
  }
}

$script:vibeGamePaths = $null
$script:vibeGamePathsAt = [datetime]::MinValue
$script:vibeGameIcons = @{}
$script:vibeDrawingLoaded = $false

# exe paths of PC games Windows' Game Bar knows about, refreshed every 5 minutes
function Update-VibeGamePaths {
  if ($null -ne $script:vibeGamePaths -and ((Get-Date) - $script:vibeGamePathsAt).TotalMinutes -lt 5) { return }
  $set = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
  foreach ($child in @(Get-ChildItem 'HKCU:\\System\\GameConfigStore\\Children' -ErrorAction SilentlyContinue)) {
    try {
      $exe = (Get-ItemProperty -Path $child.PSPath -ErrorAction SilentlyContinue).MatchedExeFullPath
      if ($exe) { [void]$set.Add([string]$exe) }
    } catch {}
  }
  $script:vibeGamePaths = $set
  $script:vibeGamePathsAt = Get-Date
}

# base64 PNG of an exe's icon (256px when Windows has it), converted once per path
function Get-VibeGameIcon($exePath) {
  if ($script:vibeGameIcons.ContainsKey($exePath)) { return $script:vibeGameIcons[$exePath] }
  $b64 = $null
  try { $b64 = [VibeThing.Api]::IconPng($exePath, 256) } catch {}
  if ($b64 -eq $null) {
    try {
      if (-not $script:vibeDrawingLoaded) { Add-Type -AssemblyName System.Drawing; $script:vibeDrawingLoaded = $true }
      $bmp = [System.Drawing.Icon]::ExtractAssociatedIcon($exePath).ToBitmap()
      $ms = New-Object System.IO.MemoryStream
      $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
      $b64 = [Convert]::ToBase64String($ms.ToArray())
    } catch {}
  }
  $script:vibeGameIcons[$exePath] = $b64
  return $b64
}

# VLC's own icon from the running vlc.exe, or from where VLC is installed
function Get-VibeVlcIcon {
  try {
    $exe = $null
    foreach ($proc in @(Get-Process -Name vlc -ErrorAction SilentlyContinue)) {
      try { if ($proc.Path) { $exe = [string]$proc.Path; break } } catch {}
    }
    if (-not $exe) {
      foreach ($key in @('HKLM:\\SOFTWARE\\VideoLAN\\VLC', 'HKLM:\\SOFTWARE\\WOW6432Node\\VideoLAN\\VLC')) {
        $reg = Get-ItemProperty -Path $key -ErrorAction SilentlyContinue
        if ($reg -and $reg.InstallDir) {
          $candidate = Join-Path ([string]$reg.InstallDir) 'vlc.exe'
          if (Test-Path -LiteralPath $candidate) { $exe = $candidate; break }
        }
      }
    }
    if (-not $exe) { return '{"ok":true,"icon":null}' }
    $icon = Get-VibeGameIcon $exe
    $o = [ordered]@{ ok = $true; icon = $icon }
    return ($o | ConvertTo-Json -Compress)
  } catch {
    return '{"ok":false,"error":' + (ConvertTo-Json -Compress ([string]$_.Exception.Message)) + '}'
  }
}

$script:vibeJava = @{}

# Whether a Java process is Minecraft, from its folder or command line, looked up once per process.
# The command line holds the player's login, so only yes or no ever leaves this function.
function Test-VibeMinecraft($proc, $exePath) {
  $id = "$($proc.Id) $exePath"
  if ($script:vibeJava.ContainsKey($id)) { return $script:vibeJava[$id] }
  $yes = $exePath -match 'minecraft|modrinth|prismlauncher|curseforge'
  if (-not $yes) {
    try {
      $info = Get-CimInstance Win32_Process -Filter "ProcessId = $($proc.Id)" -OperationTimeoutSec 2
      $yes = [string]$info.CommandLine -match 'minecraft'
    } catch {}
  }
  if ($script:vibeJava.Count -gt 50) { $script:vibeJava.Clear() }
  $script:vibeJava[$id] = $yes
  return $yes
}

# The PC game being played: Steam apps that are running, then other running games from the Game Bar list
function Get-VibeGame {
  try {
    $steamPath = ''
    $steamKey = Get-ItemProperty 'HKCU:\\Software\\Valve\\Steam' -ErrorAction SilentlyContinue
    if ($steamKey -and $steamKey.SteamPath) { $steamPath = [string]$steamKey.SteamPath }

    $steam = New-Object System.Collections.ArrayList
    foreach ($key in @(Get-ChildItem 'HKCU:\\Software\\Valve\\Steam\\Apps' -ErrorAction SilentlyContinue)) {
      try {
        $app = Get-ItemProperty -Path $key.PSPath -ErrorAction SilentlyContinue
        if ($app -and $app.Running -eq 1) {
          [void]$steam.Add([ordered]@{ id = [string]$key.PSChildName; name = [string]$app.Name })
        }
      } catch {}
    }

    Update-VibeGamePaths
    $others = New-Object System.Collections.ArrayList
    $java = New-Object System.Collections.ArrayList
    $seen = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
    foreach ($proc in @(Get-Process -ErrorAction SilentlyContinue)) {
      try {
        $exePath = [string]$proc.Path
        if ($exePath -eq '') { continue }
        if ($proc.ProcessName -eq 'javaw' -or $proc.ProcessName -eq 'java') {
          # no window: a server, a launcher's helper, or a game that is still starting
          $title = ([string]$proc.MainWindowTitle).Trim()
          if ($title -eq '') { continue }
          $isMinecraft = Test-VibeMinecraft $proc $exePath
          if (-not $isMinecraft -and -not $script:vibeGamePaths.Contains($exePath)) { continue }
          $icon = $null
          try { $icon = [VibeThing.Api]::WindowIconPng($proc.MainWindowHandle) } catch {}
          [void]$java.Add([ordered]@{ path = $exePath; title = $title; minecraft = [bool]$isMinecraft; icon = $icon })
          continue
        }
        if (-not $script:vibeGamePaths.Contains($exePath)) { continue }
        if (-not $seen.Add($exePath)) { continue }
        $info = (Get-Item -LiteralPath $exePath).VersionInfo
        $name = ([string]$info.ProductName).Trim()
        if ($name -eq '') { $name = ([string]$info.FileDescription).Trim() }
        if ($name -eq '') { $name = [System.IO.Path]::GetFileNameWithoutExtension($exePath) }
        $icon = $null
        try { $icon = Get-VibeGameIcon $exePath } catch {}
        [void]$others.Add([ordered]@{ path = $exePath; name = $name; icon = $icon })
      } catch {}
    }

    $steamList = $steam.ToArray()
    $otherList = $others.ToArray()
    $javaList = $java.ToArray()
    $o = [ordered]@{
      ok = $true
      steamPath = $steamPath
      steam = $steamList
      others = $otherList
      java = $javaList
    }
    return ($o | ConvertTo-Json -Compress -Depth 4)
  } catch {
    return '{"ok":false,"error":' + (ConvertTo-Json -Compress ([string]$_.Exception.Message)) + '}'
  }
}

[Console]::Out.WriteLine('ready')
[Console]::Out.Flush()
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { break }
  $sep = $line.IndexOf('|')
  if ($sep -lt 0) { continue }
  $id = $line.Substring(0, $sep)
  $cmd = $line.Substring($sep + 1)
  if ($cmd -eq 'timeline') { $res = Get-VibeTimeline } elseif ($cmd -eq 'thumbnail') { $res = Get-VibeThumbnail } elseif ($cmd -eq 'game') { $res = Get-VibeGame } elseif ($cmd -eq 'vlcicon') { $res = Get-VibeVlcIcon } else { $res = [VibeThing.Api]::Handle($cmd) }
  [Console]::Out.WriteLine($id + '|' + $res)
  [Console]::Out.Flush()
}
`

type Pending = { resolve: (v: unknown) => void; timer: NodeJS.Timeout }

class WindowsHelper {
  private proc: ChildProcessWithoutNullStreams | null = null
  private ready: Promise<boolean> | null = null
  private pending = new Map<number, Pending>()
  private nextId = 1
  private buffer = ''

  get supported() {
    return process.platform === 'win32'
  }

  private start(): Promise<boolean> {
    if (this.ready) return this.ready
    if (!this.supported) return Promise.resolve(false)

    this.ready = new Promise<boolean>(resolve => {
      const scriptPath = path.join(app.getPath('userData'), 'vibething-helper.ps1')
      fs.writeFileSync(scriptPath, SCRIPT, 'utf8')

      const proc = spawn(
        'powershell.exe',
        [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          scriptPath
        ],
        { windowsHide: true }
      )
      this.proc = proc

      const startTimer = setTimeout(() => {
        log('Helper did not start in time', 'WindowsHelper', LogLevel.ERROR)
        resolve(false)
      }, 20000)

      proc.stdout.setEncoding('utf8')
      proc.stdout.on('data', (chunk: string) => {
        this.buffer += chunk
        let idx: number
        while ((idx = this.buffer.indexOf('\n')) >= 0) {
          const line = this.buffer.slice(0, idx).trim()
          this.buffer = this.buffer.slice(idx + 1)
          if (line === 'ready') {
            clearTimeout(startTimer)
            log('Helper ready', 'WindowsHelper')
            resolve(true)
            continue
          }
          const sep = line.indexOf('|')
          if (sep < 0) continue
          const id = Number(line.slice(0, sep))
          const p = this.pending.get(id)
          if (!p) continue
          this.pending.delete(id)
          clearTimeout(p.timer)
          try {
            p.resolve(JSON.parse(line.slice(sep + 1)))
          } catch {
            p.resolve(null)
          }
        }
      })

      proc.stderr.setEncoding('utf8')
      proc.stderr.on('data', (d: string) =>
        log(`stderr: ${d.trim()}`, 'WindowsHelper', LogLevel.WARN)
      )

      proc.on('exit', code => {
        log(`Helper exited (${code})`, 'WindowsHelper', LogLevel.WARN)
        clearTimeout(startTimer)
        resolve(false)
        this.proc = null
        this.ready = null
        for (const p of this.pending.values()) {
          clearTimeout(p.timer)
          p.resolve(null)
        }
        this.pending.clear()
      })
    })

    return this.ready
  }

  async call<T = unknown>(command: string): Promise<T | null> {
    if (!(await this.start()) || !this.proc) return null
    const id = this.nextId++
    return new Promise<T | null>(resolve => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        resolve(null)
      }, 5000)
      this.pending.set(id, {
        resolve: v => resolve(v as T),
        timer
      })
      this.proc!.stdin.write(`${id}|${command.replace(/[\r\n]/g, ' ')}\n`)
    })
  }

  stop() {
    this.proc?.kill()
    this.proc = null
    this.ready = null
  }
}

export const windowsHelper = new WindowsHelper()

const VK: Record<string, number> = {
  ctrl: 0x11, control: 0x11, shift: 0x10, alt: 0x12, win: 0x5b, meta: 0x5b,
  enter: 0x0d, return: 0x0d, esc: 0x1b, escape: 0x1b, space: 0x20, tab: 0x09,
  backspace: 0x08, delete: 0x2e, del: 0x2e, insert: 0x2d, home: 0x24,
  end: 0x23, pageup: 0x21, pagedown: 0x22, up: 0x26, down: 0x28,
  left: 0x25, right: 0x27, printscreen: 0x2c, capslock: 0x14,
  playpause: 0xb3, play: 0xb3, nexttrack: 0xb0, next: 0xb0, prevtrack: 0xb1,
  previous: 0xb1, prev: 0xb1, stop: 0xb2, volumeup: 0xaf, volumedown: 0xae,
  volumemute: 0xad, mute: 0xad,
  ';': 0xba, '=': 0xbb, ',': 0xbc, '-': 0xbd, '.': 0xbe, '/': 0xbf,
  '`': 0xc0, '[': 0xdb, '\\': 0xdc, ']': 0xdd, "'": 0xde
}

/** Parse "ctrl+shift+m" into Windows virtual-key codes. Returns null if invalid. */
export function parseKeys(combo: string): number[] | null {
  const codes: number[] = []
  for (const raw of combo.toLowerCase().split('+')) {
    const key = raw.trim()
    if (!key) return null
    if (VK[key] !== undefined) codes.push(VK[key])
    else if (/^[a-z]$/.test(key)) codes.push(key.toUpperCase().charCodeAt(0))
    else if (/^[0-9]$/.test(key)) codes.push(key.charCodeAt(0))
    else if (/^f([1-9]|1[0-9]|2[0-4])$/.test(key))
      codes.push(0x6f + parseInt(key.slice(1)))
    else return null
  }
  return codes
}

export async function sendKeys(combo: string): Promise<boolean> {
  const codes = parseKeys(combo)
  if (!codes) {
    log(`Invalid key combination: ${combo}`, 'Keys', LogLevel.WARN)
    return false
  }
  if (!windowsHelper.supported) {
    log('Sending keys is only supported on Windows', 'Keys', LogLevel.WARN)
    return false
  }
  const res = await windowsHelper.call<{ ok: boolean }>(`keys ${codes.join(',')}`)
  return Boolean(res?.ok)
}
