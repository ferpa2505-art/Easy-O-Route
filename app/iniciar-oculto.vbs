' Easy-o-Route: inicia sem janela, espera o OmniRoute abrir e entao abre o painel.
' Log em easy-o-route.log nesta mesma pasta.
' Uso:  wscript iniciar-oculto.vbs            -> inicia agora
'       wscript iniciar-oculto.vbs instalar   -> cria o atalho na Inicializacao do Windows
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
pasta = fso.GetParentFolderName(WScript.ScriptFullName)

If WScript.Arguments.Count > 0 Then
  If LCase(WScript.Arguments(0)) = "instalar" Then
    Set lnk = sh.CreateShortcut(sh.SpecialFolders("Startup") & "\Easy-o-Route.lnk")
    lnk.TargetPath = "wscript.exe"
    lnk.Arguments = """" & WScript.ScriptFullName & """"
    lnk.WorkingDirectory = pasta
    lnk.Description = "Easy-o-Route: abre o painel quando o OmniRoute abrir"
    lnk.Save
    WScript.Quit
  End If
End If

sh.CurrentDirectory = pasta
sh.Run "cmd /c node """ & pasta & "\easy-o-route.mjs"" --aguardar > """ & pasta & "\easy-o-route.log"" 2>&1", 0, False
