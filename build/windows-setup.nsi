Unicode true
!include MUI2.nsh
!include LogicLib.nsh
!include FileFunc.nsh
!include WinVer.nsh
!include nsDialogs.nsh
!include "${ACTION_PRESENTATION}"

!define HUB_OBSERVER_PROPERTY "DiagnosticHub.SetupObserver.v1"
!define HUB_REVIEW_ROOT_ID 61001
!define HUB_REVIEW_CHOICES_ID 61002

Name "Diagnostic Hub ${APP_VERSION}"
Caption "Diagnostic Hub Setup ${APP_VERSION}"
OutFile "${SETUP_OUT}"
InstallDir "$LOCALAPPDATA\Programs\DiagnosticHub"
RequestExecutionLevel user
CRCCheck on
SetCompressor /SOLID lzma
SetDatablockOptimize on
VIProductVersion "${FILE_VERSION}"
VIAddVersionKey "ProductName" "Diagnostic Hub Setup"
VIAddVersionKey "ProductVersion" "${APP_VERSION}"
VIAddVersionKey "FileVersion" "${FILE_VERSION}"
VIAddVersionKey "FileDescription" "Current-user Diagnostic Hub setup"
VIAddVersionKey "LegalCopyright" "Diagnostic Hub contributors"

Var HubPluginDir
Var HubRequest
Var HubResponse
Var HubCallIndex
Var HubChannelParked
Var HubOperation
Var HubToken
Var HubConsent
Var HubStartMenu
Var HubDesktop
Var HubLaunch
Var HubNoLaunch
Var HubResultText
Var HubLocationBox
Var HubActionBox
Var HubMenuBox
Var HubDesktopBox
Var HubLaunchBox
Var HubActionLabel
Var HubActionEffect
Var HubActionButton
Var HubActionEffectBox
Var HubReviewChoices
Var HubDialog
Var HubObserverBoundMode
Var HubObserverInstallRoot
Var HubObserverInstallApplied

!define MUI_ABORTWARNING
!define MUI_CUSTOMFUNCTION_ABORT HubObserverAcceptedAbort
!define MUI_WELCOMEPAGE_TEXT "Install Diagnostic Hub for your current user.$\r$\n$\r$\nReview the application folder and shortcuts before any install change. Your settings and reports stay separate and are retained during repair or removal.$\r$\n$\r$\nThis build is unsigned; normal Windows publisher policies still apply."
!insertmacro MUI_PAGE_WELCOME
Page custom LocationCreate LocationLeave
Page custom OptionsCreate OptionsLeave
Page custom ReviewCreate ReviewLeave
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TEXT "$HubResultText"
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE HubObserverFinishLeave
!insertmacro MUI_PAGE_FINISH
!ifdef MUI_PAGE_CUSTOMFUNCTION_LEAVE
  !undef MUI_PAGE_CUSTOMFUNCTION_LEAVE
!endif
!define MUI_UNCONFIRMPAGE_TEXT_TOP "Remove the owned Diagnostic Hub application from $INSTDIR?$\r$\n$\r$\nSettings and reports will be retained. Close that installation first."
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH
!insertmacro MUI_LANGUAGE English

; Source-fixed callback reports for the prebound collector path only. The
; inherited stdout pipe can have other writers: these bytes report callbacks,
; never authenticate a human, Finish activation or a completed installation.
Function HubObserverReport
  Exch $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  StrCpy $5 0
  IfErrors observerRememberError observerCheck
observerRememberError:
  StrCpy $5 1
observerCheck:
  ${If} $HubObserverBoundMode != 1
    Goto observerReportDone
  ${EndIf}
  System::Call 'user32::GetPropW(p $HWNDPARENT, w "${HUB_OBSERVER_PROPERTY}") p.r1'
  ${If} $1 != 1
  ${AndIf} $1 != 2
    Goto observerReportDone
  ${EndIf}
  System::Call 'kernel32::GetStdHandle(i -11) p.r1'
  System::Call 'kernel32::GetFileType(p r1) i.r2'
  ${If} $2 != 3
    Goto observerReportDone
  ${EndIf}
  StrLen $2 $0
  ${If} $2 > 96
    Goto observerReportDone
  ${EndIf}
  ; All callers below pass fixed ASCII tokens, so character and byte counts
  ; agree. A failed/partial write is never retried and cannot abort Setup.
  System::Call 'kernel32::WriteFile(p r1, m r0, i r2, *i .r3, p 0) i.r4'
observerReportDone:
  ${If} $5 == 1
    SetErrors
  ${Else}
    ClearErrors
  ${EndIf}
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

; Remove only this cooperating protocol's known intent while our own parent
; window still exists. The small property value is data, never a HANDLE to close.
Function HubObserverClearProperty
  Push $0
  Push $1
  StrCpy $1 0
  IfErrors observerClearRemember observerClearCheck
observerClearRemember:
  StrCpy $1 1
observerClearCheck:
  ${If} $HubObserverBoundMode == 1
    System::Call 'user32::GetPropW(p $HWNDPARENT, w "${HUB_OBSERVER_PROPERTY}") p.r0'
    ${If} $0 == 1
    ${OrIf} $0 == 2
      System::Call 'user32::RemovePropW(p $HWNDPARENT, w "${HUB_OBSERVER_PROPERTY}") p.r0'
    ${EndIf}
  ${EndIf}
  ${If} $1 == 1
    SetErrors
  ${Else}
    ClearErrors
  ${EndIf}
  Pop $1
  Pop $0
FunctionEnd

Function .onInstSuccess
  Call HubObserverClearProperty
FunctionEnd

Function .onInstFailed
  Call HubObserverClearProperty
FunctionEnd

; MUI calls this only after its warning has accepted an abort. Declining the
; warning never reaches this callback and keeps the operation intent intact.
Function HubObserverAcceptedAbort
  Call HubObserverClearProperty
FunctionEnd

Function HubObserverFinishLeave
  ${If} $HubObserverBoundMode == 1
    StrCmpS "$INSTDIR" "$HubObserverInstallRoot" observerFinishRootMatches
    Abort "The bound observed install target changed."
observerFinishRootMatches:
    ${If} $HubOperation != "install"
    ${OrIf} $HubLaunch != 0
    ${OrIf} $HubObserverInstallApplied != 1
      Abort "The bound install has not reported successful Apply."
    ${EndIf}
    Push $9
    System::Call 'user32::GetPropW(p $HWNDPARENT, w "${HUB_OBSERVER_PROPERTY}") p.r9'
    ${If} $9 != 2
      Pop $9
      Abort "A bound Finish action was not requested."
    ${EndIf}
    Pop $9
  ${EndIf}
  ${If} $HubObserverInstallApplied == 1
    Push "DIAGNOSTIC_HUB_SETUP_FINISH_LEAVE_V1$\r$\n"
    Call HubObserverReport
  ${EndIf}
FunctionEnd

!macro WorkerFunctions PREFIX
Function ${PREFIX}ExtractWorker
  InitPluginsDir
  ; NSIS can expose its own native plugin directory through an 8.3 alias.
  ; Expand only that installer-owned path; never normalize a user target or
  ; weaken the worker's strict canonical-path/ancestor checks.
  StrCpy $HubPluginDir ""
  System::Call 'kernel32::GetLongPathNameW(w "$PLUGINSDIR", w .r0, i ${NSIS_MAX_STRLEN}) i.r1'
  ${If} $1 == 0
  ${OrIf} $1 >= ${NSIS_MAX_STRLEN}
    Goto pluginDirectoryFailed
  ${EndIf}
  StrLen $2 $0
  StrCmp $2 $1 +2
  Goto pluginDirectoryFailed
  StrCpy $HubPluginDir $0
  IntOp $2 $1 + 32
  ${If} $2 >= ${NSIS_MAX_STRLEN}
    Goto pluginDirectoryFailed
  ${EndIf}
  StrCpy $2 $HubPluginDir 2 1
  StrCmpS $2 ":\" +2
  Goto pluginDirectoryFailed
  ; Re-expand the long spelling and require exact stable text.
  System::Call 'kernel32::GetLongPathNameW(w "$HubPluginDir", w .r0, i ${NSIS_MAX_STRLEN}) i.r1'
  StrLen $2 $0
  ${If} $1 == 0
  ${OrIf} $1 >= ${NSIS_MAX_STRLEN}
  ${OrIf} $1 != $2
    Goto pluginDirectoryFailed
  ${EndIf}
  StrCmpS $0 $HubPluginDir +2
  Goto pluginDirectoryFailed
  ; Both names must resolve to the same short-path spelling (which may itself
  ; be long where short names are disabled) and the same plain-directory flags.
  ; This is named-path equivalence, not a hostile-namespace/physical hold claim.
  System::Call 'kernel32::GetShortPathNameW(w "$PLUGINSDIR", w .r0, i ${NSIS_MAX_STRLEN}) i.r1'
  StrLen $2 $0
  ${If} $1 == 0
  ${OrIf} $1 >= ${NSIS_MAX_STRLEN}
  ${OrIf} $1 != $2
    Goto pluginDirectoryFailed
  ${EndIf}
  StrCpy $3 $0
  System::Call 'kernel32::GetShortPathNameW(w "$HubPluginDir", w .r0, i ${NSIS_MAX_STRLEN}) i.r1'
  StrLen $2 $0
  ${If} $1 == 0
  ${OrIf} $1 >= ${NSIS_MAX_STRLEN}
  ${OrIf} $1 != $2
    Goto pluginDirectoryFailed
  ${EndIf}
  StrCmp $0 $3 +2
  Goto pluginDirectoryFailed
  System::Call 'kernel32::GetFileAttributesW(w "$PLUGINSDIR") i.r0'
  System::Call 'kernel32::GetFileAttributesW(w "$HubPluginDir") i.r1'
  StrCmp $0 -1 pluginDirectoryFailed
  StrCmp $1 -1 pluginDirectoryFailed
  StrCmp $0 $1 +2
  Goto pluginDirectoryFailed
  IntOp $2 $1 & 16
  StrCmp $2 16 +2
  Goto pluginDirectoryFailed
  IntOp $2 $1 & 1024
  StrCmp $2 0 +2
  Goto pluginDirectoryFailed
  ; All worker paths are expanded from this same canonical plugin directory.
  SetOutPath "$HubPluginDir\payload"
  File /r "${PAYLOAD_DIR}\*"
  StrCpy $HubRequest "$HubPluginDir\setup-request.ini"
  StrCpy $HubResponse "$HubPluginDir\setup-response.ini"
  Return
pluginDirectoryFailed:
  MessageBox MB_OK|MB_ICONSTOP "Setup could not resolve its private worker directory. (HUB-SETUP-CHANNEL-PATH)"
  SetErrorLevel 64
  Quit
FunctionEnd

Function ${PREFIX}CallWorker
  Push $2
  Push $3
  Push $4
  Push $5
  StrCmp $HubChannelParked 1 workerChannelParked
  ; A fresh exclusive per-call directory prevents an earlier worker response
  ; from being mistaken for this operation's response.
  IntOp $HubCallIndex $HubCallIndex + 1
  ${If} $HubCallIndex < 1
  ${OrIf} $HubCallIndex > 1024
    Goto requestDirectoryFailed
  ${EndIf}
  StrLen $1 "$HubPluginDir"
  StrLen $2 "$HubCallIndex"
  IntOp $2 $2 + $1
  IntOp $2 $2 + 10
  StrCpy $5 "$HubPluginDir\hub-call-$HubCallIndex"
  StrLen $1 $5
  StrCmp $1 $2 +2
  Goto requestDirectoryFailed
  StrCpy $HubRequest "$5\setup-request.ini"
  StrCpy $HubResponse "$5\setup-response.ini"
  IntOp $1 $2 + 18
  StrLen $4 $HubRequest
  StrCmp $4 $1 +2
  Goto requestDirectoryFailed
  IntOp $1 $2 + 19
  StrLen $4 $HubResponse
  StrCmp $4 $1 +2
  Goto requestDirectoryFailed
  System::Call 'kernel32::CreateDirectoryW(w r5, p 0) i.r1'
  StrCmp $1 0 requestDirectoryFailed
  System::Call 'kernel32::GetFileAttributesW(w r5) i.r1'
  StrCmp $1 -1 requestDirectoryFailed
  IntOp $4 $1 & 16
  StrCmp $4 16 +2
  Goto requestDirectoryFailed
  IntOp $4 $1 & 1024
  StrCmp $4 0 +2
  Goto requestDirectoryFailed
  System::Call 'kernel32::SetLastError(i 0)'
  System::Call 'kernel32::GetFileAttributesW(w "$HubRequest") i.r1 ?e'
  Pop $4
  StrCmp $1 -1 +2
  Goto requestDirectoryFailed
  StrCmp $4 2 +2
  Goto requestDirectoryFailed
  System::Call 'kernel32::SetLastError(i 0)'
  System::Call 'kernel32::GetFileAttributesW(w "$HubResponse") i.r1 ?e'
  Pop $4
  StrCmp $1 -1 +2
  Goto requestDirectoryFailed
  StrCmp $4 2 +2
  Goto requestDirectoryFailed
  ; Write the exact worker INI protocol as one checked UTF-16LE stream.
  ; No Win32 profile writer/cache participates in the worker request.
  StrCpy $HubResultText ""
  StrCpy $2 9
  StrLen $1 "$HubOperation"
  IntOp $4 $1 + 12
  ${If} $4 > 1022
    Goto requestLengthFailed
  ${EndIf}
  IntOp $2 $2 + $4
  StrLen $1 "$INSTDIR"
  IntOp $4 $1 + 7
  ${If} $4 > 1022
    Goto requestLengthFailed
  ${EndIf}
  IntOp $2 $2 + $4
  StrLen $1 "$HubToken"
  IntOp $4 $1 + 8
  ${If} $4 > 1022
    Goto requestLengthFailed
  ${EndIf}
  IntOp $2 $2 + $4
  StrLen $1 "$HubConsent"
  IntOp $4 $1 + 10
  ${If} $4 > 1022
    Goto requestLengthFailed
  ${EndIf}
  IntOp $2 $2 + $4
  StrLen $1 "$HubStartMenu"
  IntOp $4 $1 + 12
  ${If} $4 > 1022
    Goto requestLengthFailed
  ${EndIf}
  IntOp $2 $2 + $4
  StrLen $1 "$HubDesktop"
  IntOp $4 $1 + 10
  ${If} $4 > 1022
    Goto requestLengthFailed
  ${EndIf}
  IntOp $2 $2 + $4
  StrLen $1 "$HubLaunch"
  IntOp $4 $1 + 9
  ${If} $4 > 1022
    Goto requestLengthFailed
  ${EndIf}
  IntOp $2 $2 + $4
  StrLen $1 "$HubPluginDir\Uninstall Diagnostic Hub.exe"
  IntOp $4 $1 + 14
  ${If} $4 > 1022
    Goto requestLengthFailed
  ${EndIf}
  IntOp $2 $2 + $4
  IntOp $2 $2 * 2
  IntOp $2 $2 + 2
  ${If} $2 > 16384
    Goto requestLengthFailed
  ${EndIf}
  ; CREATE_NEW refuses a raced existing leaf; never truncate a prior file.
  System::Call 'kernel32::CreateFileW(w "$HubRequest", i 0x40000000, i 0, p 0, i 1, i 0x80, p 0) p.r0'
  IntCmp $0 -1 requestOpenFailed
  IntCmp $0 0 requestOpenFailed
  ClearErrors
  FileWriteUTF16LE /BOM $0 "[setup]$\r$\n"
  IfErrors requestWriteFailed
  FileWriteUTF16LE $0 "operation=$HubOperation$\r$\n"
  IfErrors requestWriteFailed
  FileWriteUTF16LE $0 "root=$INSTDIR$\r$\n"
  IfErrors requestWriteFailed
  FileWriteUTF16LE $0 "token=$HubToken$\r$\n"
  IfErrors requestWriteFailed
  FileWriteUTF16LE $0 "consent=$HubConsent$\r$\n"
  IfErrors requestWriteFailed
  FileWriteUTF16LE $0 "startMenu=$HubStartMenu$\r$\n"
  IfErrors requestWriteFailed
  FileWriteUTF16LE $0 "desktop=$HubDesktop$\r$\n"
  IfErrors requestWriteFailed
  FileWriteUTF16LE $0 "launch=$HubLaunch$\r$\n"
  IfErrors requestWriteFailed
  FileWriteUTF16LE $0 "uninstaller=$HubPluginDir\Uninstall Diagnostic Hub.exe$\r$\n"
  IfErrors requestWriteFailed
  System::Call 'kernel32::FlushFileBuffers(p r0) i.r1'
  StrCmp $1 0 requestWriteFailed
  System::Call 'kernel32::CloseHandle(p r0) i.r1'
  StrCmp $1 0 requestCloseFailed
  ; A fresh direct reader checks the entire protocol, including line boundaries
  ; and byte count, before the worker is launched.
  ClearErrors
  FileOpen $0 "$HubRequest" r
  IfErrors requestReadOpenFailed
  ClearErrors
  FileReadWord $0 $1
  IfErrors requestReadFailed
  StrCmp $1 65279 +2
  Goto requestReadFailed
  ClearErrors
  FileReadUTF16LE $0 $1
  IfErrors requestReadFailed
  StrCmpS $1 "[setup]$\r$\n" +2
  Goto requestReadFailed
  ClearErrors
  FileReadUTF16LE $0 $1
  IfErrors requestReadFailed
  StrCmpS $1 "operation=$HubOperation$\r$\n" +2
  Goto requestReadFailed
  ClearErrors
  FileReadUTF16LE $0 $1
  IfErrors requestReadFailed
  StrCmpS $1 "root=$INSTDIR$\r$\n" +2
  Goto requestReadFailed
  ClearErrors
  FileReadUTF16LE $0 $1
  IfErrors requestReadFailed
  StrCmpS $1 "token=$HubToken$\r$\n" +2
  Goto requestReadFailed
  ClearErrors
  FileReadUTF16LE $0 $1
  IfErrors requestReadFailed
  StrCmpS $1 "consent=$HubConsent$\r$\n" +2
  Goto requestReadFailed
  ClearErrors
  FileReadUTF16LE $0 $1
  IfErrors requestReadFailed
  StrCmpS $1 "startMenu=$HubStartMenu$\r$\n" +2
  Goto requestReadFailed
  ClearErrors
  FileReadUTF16LE $0 $1
  IfErrors requestReadFailed
  StrCmpS $1 "desktop=$HubDesktop$\r$\n" +2
  Goto requestReadFailed
  ClearErrors
  FileReadUTF16LE $0 $1
  IfErrors requestReadFailed
  StrCmpS $1 "launch=$HubLaunch$\r$\n" +2
  Goto requestReadFailed
  ClearErrors
  FileReadUTF16LE $0 $1
  IfErrors requestReadFailed
  StrCmpS $1 "uninstaller=$HubPluginDir\Uninstall Diagnostic Hub.exe$\r$\n" +2
  Goto requestReadFailed
  StrCpy $1 -1
  FileSeek $0 0 CUR $1
  StrCmp $1 -1 requestReadFailed
  StrCmp $1 $2 +2
  Goto requestReadFailed
  StrCpy $1 -1
  FileSeek $0 0 END $1
  StrCmp $1 -1 requestReadFailed
  StrCmp $1 $2 +2
  Goto requestReadFailed
  System::Call 'kernel32::CloseHandle(p r0) i.r1'
  StrCmp $1 0 requestCloseFailed
  ; Check deletion only if a variable exists. Confirm absent with the exact
  ; Win32 ERROR_ENVVAR_NOT_FOUND status, not an empty-string approximation.
  System::Call 'kernel32::SetLastError(i 0)'
  System::Call 'kernel32::GetEnvironmentVariableW(w "ELECTRON_RUN_AS_NODE", p 0, i 0) i.r1 ?e'
  Pop $4
  ${If} $1 == 0
  ${AndIf} $4 == 203
    Goto workerEnvironmentReady
  ${EndIf}
  ${If} $1 == 0
  ${AndIf} $4 != 0
    Goto workerEnvironmentFailed
  ${EndIf}
  System::Call 'kernel32::SetEnvironmentVariableW(w "ELECTRON_RUN_AS_NODE", p 0) i.r1'
  StrCmp $1 0 workerEnvironmentFailed
  System::Call 'kernel32::SetLastError(i 0)'
  System::Call 'kernel32::GetEnvironmentVariableW(w "ELECTRON_RUN_AS_NODE", p 0, i 0) i.r1 ?e'
  Pop $4
  StrCmp $1 0 +2
  Goto workerEnvironmentFailed
  StrCmp $4 203 +2
  Goto workerEnvironmentFailed
workerEnvironmentReady:
  System::Call 'kernel32::SetLastError(i 0)'
  System::Call 'kernel32::GetFileAttributesW(w "$HubResponse") i.r1 ?e'
  Pop $4
  StrCmp $1 -1 +2
  Goto requestDirectoryFailed
  StrCmp $4 2 +2
  Goto requestDirectoryFailed
  ; Bound the fully expanded command before NSIS can truncate it.
  StrLen $1 $HubPluginDir
  IntOp $2 $1 * 2
  StrLen $1 $HubRequest
  IntOp $2 $2 + $1
  StrLen $1 $HubResponse
  IntOp $2 $2 + $1
  IntOp $2 $2 + 126
  ${If} $2 >= ${NSIS_MAX_STRLEN}
    Goto requestLengthFailed
  ${EndIf}
  ; Electron chooses its native data path before the worker JavaScript starts.
  ; Keep that bootstrap profile in this installer instance, outside the payload.
  ClearErrors
  ExecWait '$\"$HubPluginDir\payload\Diagnostic Hub.exe$\" --user-data-dir=$\"$HubPluginDir\hub-worker-bootstrap$\" --diagnostic-hub-setup-worker --request=$\"$HubRequest$\" --response=$\"$HubResponse$\"' $0
  IfErrors workerLaunchFailed
  StrCpy $3 $0
  ; Distinguish an absent/malformed response from a reported worker refusal.
  ; The worker writes these three fixed lines before its other fields.
  ClearErrors
  FileOpen $0 "$HubResponse" r
  IfErrors workerResponseMissing
  StrCpy $1 -1
  FileSeek $0 0 END $1
  ${If} $1 < 2
  ${OrIf} $1 > 65536
    Goto workerResponseMalformed
  ${EndIf}
  IntOp $4 $1 & 1
  StrCmp $4 0 +2
  Goto workerResponseMalformed
  StrCpy $1 -1
  FileSeek $0 0 SET $1
  StrCmp $1 0 +2
  Goto workerResponseMalformed
  ClearErrors
  FileReadWord $0 $1
  IfErrors workerResponseMalformed
  StrCmp $1 65279 +2
  Goto workerResponseMalformed
  ClearErrors
  FileReadUTF16LE $0 $1
  IfErrors workerResponseMalformed
  StrCmpS $1 "[setup]$\r$\n" +2
  Goto workerResponseMalformed
  FileReadUTF16LE $0 $1
  IfErrors workerResponseMalformed
  StrCmpS $1 "product=DiagnosticHub$\r$\n" +2
  Goto workerResponseMalformed
  FileReadUTF16LE $0 $1
  IfErrors workerResponseMalformed
  StrCmpS $1 "ok=1$\r$\n" workerResponseOK
  StrCmpS $1 "ok=0$\r$\n" workerResponseRefused workerResponseMalformed
workerResponseOK:
  System::Call 'kernel32::CloseHandle(p r0) i.r1'
  StrCmp $1 0 workerResponseCloseFailed
  StrCmp $3 0 +2
  Goto workerExitFailed
  ; A profile cache flush returns zero by API contract. Do not treat that
  ; return as success/failure. The direct header is authoritative for ok.
  System::Call 'kernel32::WritePrivateProfileStringW(p 0, p 0, p 0, w "$HubResponse")'
  ClearErrors
  ReadINIStr $1 "$HubResponse" setup ok
  IfErrors workerCachedResponseFailed
  StrCmpS $1 "1" +2
  Goto workerCachedResponseFailed
  ClearErrors
  ReadINIStr $HubResultText "$HubResponse" setup message
  IfErrors workerCachedResponseFailed
  StrCpy $0 "ok"
  Goto workerDone
workerResponseRefused:
  System::Call 'kernel32::CloseHandle(p r0) i.r1'
  StrCmp $1 0 workerResponseCloseFailed
  StrCmp $3 0 workerCachedResponseFailed
  System::Call 'kernel32::WritePrivateProfileStringW(p 0, p 0, p 0, w "$HubResponse")'
  ClearErrors
  ReadINIStr $1 "$HubResponse" setup ok
  IfErrors workerCachedResponseFailed
  StrCmpS $1 "0" +2
  Goto workerCachedResponseFailed
  ClearErrors
  ReadINIStr $HubResultText "$HubResponse" setup message
  IfErrors workerCachedResponseFailed
  ${If} $HubResultText == ""
    StrCpy $HubResultText "Setup worker refused this operation. (HUB-SETUP-WORKER-REFUSED)"
  ${EndIf}
  Goto workerFailed
requestDirectoryFailed:
  StrCpy $HubResultText "Setup could not establish a fresh request channel. (HUB-SETUP-CHANNEL-CREATE)"
  Goto workerFailed
requestLengthFailed:
  StrCpy $HubResultText "Setup request exceeds its supported bounds. (HUB-SETUP-REQUEST-LENGTH)"
  Goto workerFailed
requestCloseFailed:
  StrCpy $HubChannelParked 1
  StrCpy $HubResultText "Setup could not close its request channel. (HUB-SETUP-REQUEST-CLOSE)"
  Goto workerFailed
workerEnvironmentFailed:
  StrCpy $HubResultText "Setup could not establish its worker environment. (HUB-SETUP-WORKER-ENV)"
  Goto workerFailed
requestOpenFailed:
  StrCpy $HubResultText "Setup could not open its request. (HUB-SETUP-REQUEST-OPEN)"
  Goto workerFailed
requestWriteFailed:
  System::Call 'kernel32::CloseHandle(p r0) i.r1'
  StrCmp $1 0 requestCloseFailed
  StrCpy $HubResultText "Setup could not write and flush its request. (HUB-SETUP-REQUEST-WRITE)"
  Goto workerFailed
requestReadFailed:
  System::Call 'kernel32::CloseHandle(p r0) i.r1'
  StrCmp $1 0 requestCloseFailed
requestReadOpenFailed:
  StrCpy $HubResultText "Setup request readback did not match. (HUB-SETUP-REQUEST-READBACK)"
  Goto workerFailed
workerLaunchFailed:
  StrCpy $HubChannelParked 1
  StrCpy $HubResultText "Setup could not launch its worker. (HUB-SETUP-WORKER-LAUNCH)"
  Goto workerFailed
workerResponseMissing:
  StrCpy $HubResultText "Setup worker did not return a readable response. (HUB-SETUP-RESPONSE-MISSING)"
  Goto workerFailed
workerResponseMalformed:
  System::Call 'kernel32::CloseHandle(p r0) i.r1'
  StrCmp $1 0 workerResponseCloseFailed
  StrCpy $HubResultText "Setup worker response was invalid. (HUB-SETUP-RESPONSE-INVALID)"
  Goto workerFailed
workerResponseCloseFailed:
  StrCpy $HubChannelParked 1
  StrCpy $HubResultText "Setup could not close its worker response. (HUB-SETUP-RESPONSE-CLOSE)"
  Goto workerFailed
workerExitFailed:
  StrCpy $HubResultText "Setup worker exited unsuccessfully. (HUB-SETUP-WORKER-EXIT)"
  Goto workerFailed
workerCachedResponseFailed:
  StrCpy $HubResultText "Setup could not verify its response fields. (HUB-SETUP-RESPONSE-READBACK)"
  Goto workerFailed
workerChannelParked:
  StrCpy $HubResultText "Setup cannot reuse an uncertain worker channel. Close this wizard. (HUB-SETUP-CHANNEL-PARKED)"
workerFailed:
  MessageBox MB_OK|MB_ICONSTOP "$HubResultText"
  StrCpy $0 "failed"
workerDone:
  Pop $5
  Pop $4
  Pop $3
  Pop $2
FunctionEnd
!macroend
!insertmacro WorkerFunctions ""
!insertmacro WorkerFunctions "un."

Function .onInit
  ${IfNot} ${AtLeastWin10}
    MessageBox MB_OK|MB_ICONSTOP "Windows 10 or later is required."
    SetErrorLevel 64
    Quit
  ${EndIf}
  ReadEnvStr $0 PROCESSOR_ARCHITEW6432
  ${If} $0 == ""
    ReadEnvStr $0 PROCESSOR_ARCHITECTURE
  ${EndIf}
  ${If} $0 != "AMD64"
    MessageBox MB_OK|MB_ICONSTOP "This setup requires Windows x64."
    SetErrorLevel 64
    Quit
  ${EndIf}
  ${If} ${Silent}
    SetErrorLevel 64
    Quit
  ${EndIf}
  SetShellVarContext current
  SetRegView 64
  StrCpy $HubConsent 0
  StrCpy $HubStartMenu 1
  StrCpy $HubDesktop 0
  StrCpy $HubLaunch 0
  StrCpy $HubNoLaunch 0
  StrCpy $HubObserverBoundMode 0
  StrCpy $HubObserverInstallRoot ""
  StrCpy $HubObserverInstallApplied 0
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/allusers" $1
  ${IfNot} ${Errors}
    MessageBox MB_OK|MB_ICONSTOP "Only current-user installation is available. Run without /allusers."
    SetErrorLevel 64
    Quit
  ${EndIf}
  ClearErrors
  ${GetOptions} $0 "/NOLAUNCH" $1
  ${IfNot} ${Errors}
    StrCpy $HubNoLaunch 1
  ${EndIf}
  ClearErrors
  ${GetOptions} $0 "/OBSERVEINSTALLROOT=" $HubObserverInstallRoot
  ${IfNot} ${Errors}
    ${If} $HubObserverInstallRoot == ""
      SetErrorLevel 64
      Quit
    ${EndIf}
    StrCpy $HubObserverBoundMode 1
    StrCpy $INSTDIR "$HubObserverInstallRoot"
  ${EndIf}
  Call ExtractWorker
  WriteUninstaller "$HubPluginDir\Uninstall Diagnostic Hub.exe"
FunctionEnd

Function LocationCreate
  !insertmacro MUI_HEADER_TEXT "Application location" "Current user only; settings and reports stay separate"
  nsDialogs::Create 1018
  Pop $HubDialog
  ${NSD_CreateLabel} 0u 0u 290u 28u "Choose an empty folder within your user profile, or select an existing owned installation to launch, update or repair."
  Pop $0
  ${NSD_CreateDirRequest} 0u 36u 225u 14u "$INSTDIR"
  Pop $HubLocationBox
  ${NSD_CreateBrowseButton} 232u 36u 58u 14u "Browse..."
  Pop $0
  ${NSD_OnClick} $0 BrowseLocation
  ${NSD_CreateLabel} 0u 64u 290u 32u "Setup will verify the selected location before enabling its maintenance choices. Protected, aliased or unowned nonempty folders are refused."
  Pop $0
  nsDialogs::Show
FunctionEnd

Function BrowseLocation
  ${NSD_GetText} $HubLocationBox $0
  nsDialogs::SelectFolderDialog "Choose the application folder" "$0"
  Pop $0
  ${If} $0 != "error"
    ${NSD_SetText} $HubLocationBox "$0"
  ${EndIf}
FunctionEnd

Function LocationLeave
  ${NSD_GetText} $HubLocationBox $INSTDIR
  StrCpy $HubOperation "probe"
  StrCpy $HubConsent 0
  StrCpy $HubLaunch 0
  Call CallWorker
  ${If} $0 != "ok"
    Abort
  ${EndIf}
  StrCpy $HubActionLabel ""
  ReadINIStr $HubToken "$HubResponse" setup reviewToken
  ReadINIStr $HubStartMenu "$HubResponse" setup startMenu
  ReadINIStr $HubDesktop "$HubResponse" setup desktop
FunctionEnd

Function OptionsCreate
  !insertmacro MUI_HEADER_TEXT "Options and maintenance" "$HubResultText"
  nsDialogs::Create 1018
  Pop $HubDialog
  ${NSD_CreateLabel} 0u 0u 290u 12u "Choose an action"
  Pop $0
  ${NSD_CreateDropList} 0u 16u 290u 13u ""
  Pop $HubActionBox
  !insertmacro HubAddActions
  ${If} $HubActionLabel == ""
  SendMessage $HubActionBox ${CB_SETCURSEL} 0 0
  ${Else}
    ${NSD_CB_SelectString} $HubActionBox "$HubActionLabel"
  ${EndIf}
  ${NSD_CreateLabel} 0u 36u 290u 25u ""
  Pop $HubActionEffectBox
  ${NSD_CreateCheckbox} 0u 64u 290u 12u "Create a Start menu shortcut (recommended)"
  Pop $HubMenuBox
  ${NSD_SetState} $HubMenuBox $HubStartMenu
  ${NSD_CreateCheckbox} 0u 80u 290u 12u "Create a desktop shortcut"
  Pop $HubDesktopBox
  ${NSD_SetState} $HubDesktopBox $HubDesktop
  ${NSD_CreateCheckbox} 0u 96u 290u 12u "Launch after install, update or repair"
  Pop $HubLaunchBox
  ${NSD_SetState} $HubLaunchBox $HubLaunch
  ${NSD_CreateLabel} 0u 116u 290u 18u "Settings and reports are retained. Setup does not migrate credentials, reconnect devices or change host security permissions."
  Pop $0
  ${NSD_OnChange} $HubActionBox OptionsActionChanged
  Call UpdateActionUI
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:Next >"
  nsDialogs::Show
FunctionEnd

Function OptionsActionChanged
  Pop $0
  Call UpdateActionUI
FunctionEnd

Function UpdateActionUI
  ${NSD_GetText} $HubActionBox $HubActionLabel
  !insertmacro HubResolveAction
  !insertmacro HubDescribeAction
  ${NSD_SetText} $HubActionEffectBox "$HubActionEffect"
  ${If} $HubOperation == "install"
  ${OrIf} $HubOperation == "update"
  ${OrIf} $HubOperation == "repair"
    EnableWindow $HubMenuBox 1
    EnableWindow $HubDesktopBox 1
    ${If} $HubNoLaunch == 0
      EnableWindow $HubLaunchBox 1
    ${Else}
      EnableWindow $HubLaunchBox 0
    ${EndIf}
  ${Else}
    EnableWindow $HubMenuBox 0
    EnableWindow $HubDesktopBox 0
    EnableWindow $HubLaunchBox 0
  ${EndIf}
FunctionEnd

Function OptionsLeave
  Call UpdateActionUI
  ${NSD_GetState} $HubMenuBox $HubStartMenu
  ${NSD_GetState} $HubDesktopBox $HubDesktop
  ${NSD_GetState} $HubLaunchBox $HubLaunch
  ${If} $HubOperation == ""
    MessageBox MB_OK|MB_ICONSTOP "Choose an available action. A newer installed version may require its matching setup for repair."
    Abort
  ${EndIf}
FunctionEnd

Function ReviewCreate
  !insertmacro MUI_HEADER_TEXT "Review" "Confirm these choices before continuing"
  nsDialogs::Create 1018
  Pop $HubDialog
  !insertmacro HubDescribeAction
  ReadINIStr $1 "$HubResponse" setup candidateVersion
  ReadINIStr $2 "$HubResponse" setup installedVersion
  ReadINIStr $3 "$HubResponse" setup profile
  ${If} $2 == ""
    StrCpy $2 "None"
  ${EndIf}
  ${NSD_CreateLabel} 0u 0u 290u 10u "$HubActionLabel"
  Pop $0
  ${NSD_CreateLabel} 0u 12u 290u 10u "Setup version: $1    Installed version: $2"
  Pop $0
  ${NSD_CreateLabel} 0u 24u 290u 25u "$HubActionEffect"
  Pop $0
  ${NSD_CreateLabel} 0u 63u 290u 9u "Application folder (select or scroll to read the full path)"
  Pop $0
  nsDialogs::CreateControl "EDIT" ${DEFAULT_STYLES}|${WS_TABSTOP}|${WS_VSCROLL}|${ES_MULTILINE}|${ES_AUTOVSCROLL}|${ES_READONLY} ${WS_EX_CLIENTEDGE} 0u 73u 290u 24u "$INSTDIR"
  Pop $0
  Push $9
  System::Call 'user32::SetWindowLongW(p r0, i -12, i ${HUB_REVIEW_ROOT_ID}) i.r9'
  Pop $9
  ${NSD_CreateLabel} 0u 100u 290u 9u "Settings and reports folder (retained)"
  Pop $0
  nsDialogs::CreateControl "EDIT" ${DEFAULT_STYLES}|${WS_TABSTOP}|${WS_VSCROLL}|${ES_MULTILINE}|${ES_AUTOVSCROLL}|${ES_READONLY} ${WS_EX_CLIENTEDGE} 0u 110u 290u 24u "$3"
  Pop $0
  StrCpy $HubReviewChoices "Shortcut and launch choices do not apply to this action."
  ${If} $HubOperation == "install"
  ${OrIf} $HubOperation == "update"
  ${OrIf} $HubOperation == "repair"
    StrCpy $1 "No"
    StrCpy $2 "No"
    StrCpy $3 "No"
    ${If} $HubStartMenu == 1
      StrCpy $1 "Yes"
    ${EndIf}
    ${If} $HubDesktop == 1
      StrCpy $2 "Yes"
    ${EndIf}
    ${If} $HubLaunch == 1
      StrCpy $3 "Yes"
    ${EndIf}
    StrCpy $HubReviewChoices "Start menu: $1    Desktop: $2    Launch: $3"
  ${EndIf}
  ${NSD_CreateLabel} 0u 50u 290u 10u "$HubReviewChoices"
  Pop $0
  Push $9
  System::Call 'user32::SetWindowLongW(p r0, i -12, i ${HUB_REVIEW_CHOICES_ID}) i.r9'
  Pop $9
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:$HubActionButton"
  nsDialogs::Show
FunctionEnd

Function ReviewLeave
  ${If} $HubObserverBoundMode == 1
    Push $9
    System::Call 'user32::GetPropW(p $HWNDPARENT, w "${HUB_OBSERVER_PROPERTY}") p.r9'
    ${If} $9 != 1
      Pop $9
      Abort "A bound install action was not requested."
    ${EndIf}
    Pop $9
    StrCmpS "$INSTDIR" "$HubObserverInstallRoot" observerReviewRootMatches
    Abort "The bound observed install target changed."
observerReviewRootMatches:
    ${If} $HubOperation != "install"
    ${OrIf} $HubLaunch != 0
      Abort "Only the bound install with launch disabled is allowed."
    ${EndIf}
  ${EndIf}
  StrCpy $HubConsent 1
  Push "DIAGNOSTIC_HUB_SETUP_REVIEW_LEAVE_V1$\r$\n"
  Call HubObserverReport
FunctionEnd


Section "Apply reviewed operation"
  ${If} $HubObserverBoundMode == 1
    Push $9
    System::Call 'user32::GetPropW(p $HWNDPARENT, w "${HUB_OBSERVER_PROPERTY}") p.r9'
    ${If} $9 != 1
      Pop $9
      SetErrorLevel 64
      Abort "A bound install action was not requested."
    ${EndIf}
    Pop $9
    StrCmpS "$INSTDIR" "$HubObserverInstallRoot" observerApplyRootMatches
    SetErrorLevel 64
    Abort "The bound observed install target changed."
observerApplyRootMatches:
    ${If} $HubOperation != "install"
    ${OrIf} $HubLaunch != 0
      SetErrorLevel 64
      Abort "Only the bound install with launch disabled is allowed."
    ${EndIf}
  ${EndIf}
  DetailPrint "Verifying the reviewed identity and complete package bytes..."
  Call CallWorker
  ${If} $0 != "ok"
    SetErrorLevel 1
    Abort
  ${EndIf}
  ${If} $HubOperation == "install"
    StrCpy $HubObserverInstallApplied 1
    Push "DIAGNOSTIC_HUB_SETUP_INSTALL_WORKER_OK_V1$\r$\n"
    Call HubObserverReport
  ${EndIf}
  ReadINIStr $1 "$HubResponse" setup warnings
  StrCpy $HubResultText "$HubResultText$\r$\n$\r$\n$1$\r$\n$\r$\nApplication: $INSTDIR$\r$\nSettings and reports retained."
  DetailPrint "$HubResultText"
SectionEnd

Function un.onInit
  SetShellVarContext current
  SetRegView 64
  ${If} ${Silent}
    SetErrorLevel 64
    Quit
  ${EndIf}
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/ROOT=" $1
  ${IfNot} ${Errors}
    StrCpy $INSTDIR $1
  ${EndIf}
  StrCpy $HubConsent 0
  StrCpy $HubStartMenu 0
  StrCpy $HubDesktop 0
  StrCpy $HubLaunch 0
  Call un.ExtractWorker
  StrCpy $HubOperation "probe"
  Call un.CallWorker
  ${If} $0 != "ok"
    SetErrorLevel 1
    Quit
  ${EndIf}
  ReadINIStr $HubToken "$HubResponse" setup reviewToken
FunctionEnd

Section "Uninstall"
  StrCpy $HubOperation "remove"
  StrCpy $HubConsent 1
  DetailPrint "Checking owned files and active processes. Settings/reports will be retained..."
  Call un.CallWorker
  ${If} $0 != "ok"
    SetErrorLevel 1
    Abort
  ${EndIf}
  DetailPrint "$HubResultText"
SectionEnd
