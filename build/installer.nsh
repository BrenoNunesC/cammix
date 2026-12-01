; Registra a câmera virtual "CamMix Camera" no Windows (64 e 32 bits) e remove na desinstalação.
; O instalador é 32 bits: "Sysnative" alcança o regsvr32 de 64 bits.
!macro customInstall
  DetailPrint "Registrando a câmera virtual CamMix Camera..."
  ExecWait '"$WINDIR\Sysnative\regsvr32.exe" /s "$INSTDIR\resources\vcam\x64\cammixcam.dll"'
  ExecWait '"$WINDIR\SysWOW64\regsvr32.exe" /s "$INSTDIR\resources\vcam\x86\cammixcam.dll"'
!macroend

!macro customUnInstall
  DetailPrint "Removendo a câmera virtual CamMix Camera..."
  ExecWait '"$WINDIR\Sysnative\regsvr32.exe" /u /s "$INSTDIR\resources\vcam\x64\cammixcam.dll"'
  ExecWait '"$WINDIR\SysWOW64\regsvr32.exe" /u /s "$INSTDIR\resources\vcam\x86\cammixcam.dll"'
!macroend
