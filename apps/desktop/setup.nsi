Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
Name "OpenBrand"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\OpenBrand"
RequestExecutionLevel user
SetCompressor /SOLID lzma
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_FUNCTION Launch
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Russian"

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK "Для OpenBrand требуется 64-разрядная Windows."
    Abort
  ${EndIf}
FunctionEnd

Function Launch
  Exec '"$INSTDIR\runtime\pythonw.exe" -I -B "$INSTDIR\launcher.py"'
FunctionEnd

Section
  SetOutPath "$INSTDIR"
  File /r "${PAYLOAD}/*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\OpenBrand.lnk" "$INSTDIR\runtime\pythonw.exe" '-I -B "$INSTDIR\launcher.py"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OpenBrand" "DisplayName" "OpenBrand"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OpenBrand" "UninstallString" '"$INSTDIR\Uninstall.exe"'
SectionEnd

Section "Uninstall"
  Delete "$SMPROGRAMS\OpenBrand.lnk"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OpenBrand"
  Delete "$INSTDIR\Uninstall.exe"
  !include "${REMOVE}"
  RMDir "$INSTDIR"
SectionEnd
