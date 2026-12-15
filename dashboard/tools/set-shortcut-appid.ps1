<#
  Define o AppUserModelID de um atalho (.lnk). E o que faz o Windows juntar a janela do app
  com o icone fixado na barra de tarefas, em vez de fixar o Chrome.
  Uso:  . .\tools\set-shortcut-appid.ps1 ; Set-ShortcutAppId -Path "...\Meuapp.lnk" -AppId "..."
#>
if (-not ('LnkId' -as [type])) {
  Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class LnkId {
  [StructLayout(LayoutKind.Sequential, Pack = 4)] public struct PROPERTYKEY { public Guid fmtid; public uint pid; }
  [StructLayout(LayoutKind.Explicit)] public struct PROPVARIANT { [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public IntPtr p; [FieldOffset(16)] public IntPtr p2; }
  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IPropertyStore {
    void GetCount(out uint c);
    void GetAt(uint i, out PROPERTYKEY k);
    void GetValue(ref PROPERTYKEY k, out PROPVARIANT v);
    void SetValue(ref PROPERTYKEY k, ref PROPVARIANT v);
    void Commit();
  }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
  static extern int SHGetPropertyStoreFromParsingName(string path, IntPtr bc, int flags, ref Guid riid, [MarshalAs(UnmanagedType.Interface)] out IPropertyStore ps);
  const int GPS_READWRITE = 2;
  static PROPERTYKEY Key() { return new PROPERTYKEY { fmtid = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), pid = 5 }; }
  static IPropertyStore Open(string path) {
    Guid iid = new Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99");
    IPropertyStore ps;
    int hr = SHGetPropertyStoreFromParsingName(path, IntPtr.Zero, GPS_READWRITE, ref iid, out ps);
    if (hr != 0) throw new InvalidOperationException("Nao consegui abrir o atalho (HRESULT 0x" + hr.ToString("X") + ")");
    return ps;
  }
  public static void Set(string path, string id) {
    IPropertyStore ps = Open(path);
    PROPERTYKEY k = Key();
    PROPVARIANT v = new PROPVARIANT(); v.vt = 31; v.p = Marshal.StringToCoTaskMemUni(id);
    try { ps.SetValue(ref k, ref v); ps.Commit(); } finally { Marshal.FreeCoTaskMem(v.p); Marshal.ReleaseComObject(ps); }
  }
  public static string Get(string path) {
    IPropertyStore ps = Open(path);
    PROPERTYKEY k = Key(); PROPVARIANT v;
    try { ps.GetValue(ref k, out v); return (v.vt == 31 && v.p != IntPtr.Zero) ? Marshal.PtrToStringUni(v.p) : ""; }
    finally { Marshal.ReleaseComObject(ps); }
  }
}
"@
}

function Set-ShortcutAppId([string]$Path, [string]$AppId) {
  [LnkId]::Set($Path, $AppId)
  $back = [LnkId]::Get($Path)
  if ($back -ne $AppId) { throw "AppUserModelID nao gravado (leu '$back')." }
}
