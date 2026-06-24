' LIGHTMAN - WoL relay launcher (runs wol-relay.ps1 hidden, no console window)
' Place a copy of THIS file in the Startup folder so the relay auto-starts at
' login:  shell:startup  ->  %APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup
'
' It resolves wol-relay.ps1 from the same folder as this .vbs, so the copy in
' Startup must sit next to wol-relay.ps1 (copy both, or keep this .vbs in the
' repo's scripts\ folder and shortcut to it).
Dim fso, shell, here, ps1
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
here = fso.GetParentFolderName(WScript.ScriptFullName)
ps1 = here & "\wol-relay.ps1"
shell.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & ps1 & """", 0, False
