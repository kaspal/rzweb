# Reads or answers the native dialogs of one process, for the tests. Prints JSON.
param([int]$OfProcess, [string]$Action = 'list', [int]$Button = 0, [string]$File = '')
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class Native {
  delegate bool Each(IntPtr window, IntPtr more);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr more);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, Each each, IntPtr more);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr window);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder text, int most);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr window, uint message, IntPtr a, StringBuilder b);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr window, uint message, IntPtr a, string b);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, uint message, IntPtr a, IntPtr b);
  static string Class(IntPtr window) { var text = new StringBuilder(256); GetClassName(window, text, 256); return text.ToString(); }
  public static string Text(IntPtr window) { var text = new StringBuilder(8192); SendMessage(window, 13, (IntPtr)8192, text); return text.ToString(); }
  public static List<IntPtr> Of(int process, string kind) {
    var found = new List<IntPtr>();
    EnumWindows((window, more) => { uint owner; GetWindowThreadProcessId(window, out owner); if (owner == process && IsWindowVisible(window) && (String.IsNullOrEmpty(kind) || Class(window) == kind)) found.Add(window); return true; }, IntPtr.Zero);
    return found;
  }
  public static List<string[]> Inside(IntPtr dialog) {
    var found = new List<string[]>();
    EnumChildWindows(dialog, (window, more) => { found.Add(new[] { window.ToInt64().ToString(), Class(window), GetDlgCtrlID(window).ToString(), Text(window) }); return true; }, IntPtr.Zero);
    return found;
  }
  public static void Write(long window, string text) { SendMessage((IntPtr)window, 12, IntPtr.Zero, text); }
  // As the button itself tells its dialog. A simulated click only works in the active window.
  public static void Click(IntPtr dialog, int button, long window) { PostMessage(dialog, 0x111, (IntPtr)button, (IntPtr)window); }
  public static void Close(IntPtr window) { PostMessage(window, 0x10, IntPtr.Zero, IntPtr.Zero); }
}
'@
[Console]::OutputEncoding = [Text.Encoding]::UTF8
if ($Action -eq 'windows') { ConvertTo-Json -Compress @([Native]::Of($OfProcess, $null) | ForEach-Object { [Native]::Text($_) }); exit }
if ($Action -eq 'close') { $w = @([Native]::Of($OfProcess, $null) | Where-Object { [Native]::Text($_) -like "*$File*" }); if ($w) { [Native]::Close($w[0]) }; ConvertTo-Json @($w.Count); exit }
$dialogs = @()
foreach ($dialog in [Native]::Of($OfProcess, '#32770')) {
  $inside = [Native]::Inside($dialog)
  if ($Action -eq 'answer') {
    if ($File) { $inside | Where-Object { $_[1] -eq 'Edit' -and $_[2] -eq '1001' } | Select-Object -First 1 | ForEach-Object { [Native]::Write([long]$_[0], $File) } }
    # A message with only an OK button gives it the number of Cancel.
    $buttons = @($inside | Where-Object { $_[1] -eq 'Button' })
    $buttons | Where-Object { $buttons.Count -eq 1 -or $_[2] -eq "$Button" } | Select-Object -First 1 | ForEach-Object { [Native]::Click($dialog, [int]$_[2], [long]$_[0]) }
  }
  $dialogs += @{ title = [Native]::Text($dialog)
    text = (@($inside | Where-Object { $_[1] -eq 'Static' -and $_[3] } | ForEach-Object { $_[3] }) -join ' ')
    name = (@($inside | Where-Object { $_[1] -eq 'Edit' -and $_[2] -eq '1001' } | ForEach-Object { $_[3] }) -join '')
    buttons = @($inside | Where-Object { $_[1] -eq 'Button' } | ForEach-Object { $_[2] + ' ' + $_[3] }) }
}
ConvertTo-Json -Compress -Depth 4 @($dialogs)
