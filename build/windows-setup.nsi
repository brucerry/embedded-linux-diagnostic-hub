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

Var HubRequest
Var HubResponse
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
Var HubObserverAttempt
Var HubObserverDetailActive
Var HubObserverLaunchClass
Var HubObserverResponseClass
Var HubObserverStageClass
Var HubObserverEcho
Var HubObserverStageEcho
Var HubObserverSavedError
Var HubObserverCorrelation
Var HubObserverOkEcho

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

!macro HubWorkerExec
  ExecWait '$\"$PLUGINSDIR\payload\Diagnostic Hub.exe$\" --user-data-dir=$\"$PLUGINSDIR\hub-worker-bootstrap$\" --diagnostic-hub-setup-worker --request=$\"$HubRequest$\" --response=$\"$HubResponse$\"' $0
!macroend

!macro WorkerFunctions PREFIX
Function ${PREFIX}ExtractWorker
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\payload"
  File /r "${PAYLOAD_DIR}\*"
  StrCpy $HubRequest "$PLUGINSDIR\setup-request.ini"
  StrCpy $HubResponse "$PLUGINSDIR\setup-response.ini"
FunctionEnd

Function ${PREFIX}CallWorker
  FileOpen $0 "$HubRequest" w
  FileWriteUTF16LE /BOM $0 "[setup]$\r$\n"
  FileClose $0
  WriteINIStr "$HubRequest" setup operation "$HubOperation"
  WriteINIStr "$HubRequest" setup root "$INSTDIR"
  WriteINIStr "$HubRequest" setup token "$HubToken"
  WriteINIStr "$HubRequest" setup consent "$HubConsent"
  WriteINIStr "$HubRequest" setup startMenu "$HubStartMenu"
  WriteINIStr "$HubRequest" setup desktop "$HubDesktop"
  WriteINIStr "$HubRequest" setup launch "$HubLaunch"
  WriteINIStr "$HubRequest" setup uninstaller "$PLUGINSDIR\Uninstall Diagnostic Hub.exe"
  !if "installer${PREFIX}" S== "installer"
    StrCpy $HubObserverDetailActive 0
    ${If} $HubObserverBoundMode == 1
    ${AndIf} $HubOperation == "install"
    ${AndIf} $HubObserverAttempt < 9999
      StrCpy $HubObserverDetailActive 1
      StrCpy $HubObserverCorrelation 0
      StrCpy $HubObserverSavedError 0
      IfErrors observerWorkerRequestRemember observerWorkerRequestWrite
observerWorkerRequestRemember:
      StrCpy $HubObserverSavedError 1
observerWorkerRequestWrite:
      IntOp $HubObserverAttempt $HubObserverAttempt + 1
      ClearErrors
      WriteINIStr "$HubRequest" setup diagnosticAttempt "$HubObserverAttempt"
      IfErrors observerWorkerRequestRestore
      ClearErrors
      ReadINIStr $HubObserverEcho "$HubRequest" setup diagnosticAttempt
      IfErrors observerWorkerRequestRestore
      StrCmpS "$HubObserverEcho" "$HubObserverAttempt" 0 observerWorkerRequestRestore
      StrCpy $HubObserverCorrelation 1
observerWorkerRequestRestore:
      ${If} $HubObserverSavedError == 1
        SetErrors
      ${Else}
        ClearErrors
      ${EndIf}
    ${EndIf}
  !endif
  !if "installer${PREFIX}" S== "installer"
    ${If} $HubObserverBoundMode == 1
    ${AndIf} $HubOperation == "install"
      ${If} $HubObserverDetailActive != 1
      ${OrIf} $HubObserverCorrelation != 1
        StrCpy $HubResultText "Setup could not verify the current diagnostic request."
        StrCpy $0 "failed"
        Return
      ${EndIf}
    ${EndIf}
  !endif
  System::Call 'kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", p 0)'
  ; Electron chooses its native data path before the worker JavaScript starts.
  ; Keep that bootstrap profile in this installer instance, outside the payload.
  !if "installer${PREFIX}" S== "installer"
    StrCmpS "$HubObserverDetailActive" "1" observerWorkerDiagnosticExec observerWorkerOrdinaryExec
observerWorkerDiagnosticExec:
    ClearErrors
  !insertmacro HubWorkerExec
    ; Capture ExecWait error immediately. On launch error $0 is undefined.
    IfErrors observerWorkerLaunchError observerWorkerLaunched
observerWorkerLaunchError:
    StrCpy $HubObserverLaunchClass "launch-error"
    SetErrors
    Goto observerWorkerLaunchSampled
observerWorkerLaunched:
    ${If} $0 == 0
      StrCpy $HubObserverLaunchClass "exit-zero"
    ${Else}
      StrCpy $HubObserverLaunchClass "exit-nonzero"
    ${EndIf}
    ClearErrors
    Goto observerWorkerLaunchSampled
observerWorkerOrdinaryExec:
  !endif
  !insertmacro HubWorkerExec
  !if "installer${PREFIX}" S== "installer"
observerWorkerLaunchSampled:
    ${If} $HubObserverDetailActive == 1
    ${AndIf} $HubObserverLaunchClass != "exit-zero"
      ; ExecWait need not define $0 on launch failure. The class is authoritative.
      StrCpy $0 "1"
    ${EndIf}
  !endif
  ReadINIStr $1 "$HubResponse" setup ok
  ReadINIStr $HubResultText "$HubResponse" setup message
  !if "installer${PREFIX}" S== "installer"
    ${If} $HubObserverDetailActive == 1
    ${AndIf} $HubOperation == "install"
    ${AndIf} $0 == 0
    ${AndIf} $1 == "1"
      ClearErrors
      ReadINIStr $HubObserverEcho "$HubResponse" setup diagnosticAttempt
      IfErrors observerNativeIdentityNotVerified
      StrCmpS "$HubObserverEcho" "$HubObserverAttempt" 0 observerNativeIdentityNotVerified
      ClearErrors
      ReadINIStr $HubObserverStageEcho "$HubResponse" setup diagnosticStage
      IfErrors observerNativeIdentityNotVerified
      StrCmpS "$HubObserverStageEcho" "identity-native-verified" 0 observerNativeIdentityNotVerified
      ClearErrors
      ReadINIStr $HubObserverEcho "$HubResponse" setup diagnosticAttempt
      IfErrors observerNativeIdentityNotVerified
      StrCmpS "$HubObserverEcho" "$HubObserverAttempt" observerNativeIdentityFenceDone
observerNativeIdentityNotVerified:
      StrCpy $1 "0"
      StrCpy $HubResultText "Setup could not verify the native identity of the current diagnostic request."
observerNativeIdentityFenceDone:
    ${EndIf}
  !endif
  ${If} $0 != 0
  ${OrIf} $1 != "1"
    ${If} $HubResultText == ""
      StrCpy $HubResultText "Setup could not verify this operation. The application and data have not been declared ready."
    ${EndIf}
    ; Only the existing cooperating installer observer receives a fixed failure
    ; branch token. ExecWait status can be undefined on launch failure; do not
    ; describe $0 as an observed process exit or emit the response message.
    !if "installer${PREFIX}" S== "installer"
      ${If} $HubOperation == "install"
        ${If} $0 != 0
          ${If} $1 != "1"
            Push "DIAGNOSTIC_HUB_SETUP_INSTALL_WORKER_BOTH_V1$\r$\n"
          ${Else}
            Push "DIAGNOSTIC_HUB_SETUP_INSTALL_WORKER_STATUS_NOT_ZERO_V1$\r$\n"
          ${EndIf}
        ${Else}
          Push "DIAGNOSTIC_HUB_SETUP_INSTALL_WORKER_RESPONSE_NOT_OK_V1$\r$\n"
        ${EndIf}
        Call HubObserverReport
        ${If} $HubObserverDetailActive == 1
          StrCpy $HubObserverSavedError 0
          IfErrors observerWorkerRememberError observerWorkerResponseStart
observerWorkerRememberError:
          StrCpy $HubObserverSavedError 1
observerWorkerResponseStart:
          StrCpy $HubObserverResponseClass "unconfirmed"
          StrCpy $HubObserverStageClass "unknown"
          StrCmpS "$HubObserverCorrelation" "1" 0 observerWorkerDetail
          StrCpy $HubObserverResponseClass "not-visible"
          IfFileExists "$HubResponse" observerWorkerResponseExists observerWorkerDetail
observerWorkerResponseExists:
          StrCpy $HubObserverResponseClass "unbound"
          ClearErrors
          ReadINIStr $HubObserverEcho "$HubResponse" setup diagnosticAttempt
          IfErrors observerWorkerDetail
          StrCmpS "$HubObserverEcho" "" observerWorkerDetail
          StrCmpS "$HubObserverEcho" "$HubObserverAttempt" observerWorkerResponseCurrent
          StrCpy $HubObserverResponseClass "mismatch"
          Goto observerWorkerDetail
observerWorkerResponseCurrent:
          StrCpy $HubObserverResponseClass "current-invalid"
          ClearErrors
          ReadINIStr $HubObserverOkEcho "$HubResponse" setup ok
          IfErrors observerWorkerDetail
          ClearErrors
          ReadINIStr $HubObserverStageEcho "$HubResponse" setup diagnosticStage
          IfErrors observerWorkerDetail
          ClearErrors
          ReadINIStr $HubObserverEcho "$HubResponse" setup diagnosticAttempt
          IfErrors observerWorkerAmbiguous
          StrCmpS "$HubObserverEcho" "$HubObserverAttempt" 0 observerWorkerAmbiguous
          StrCmpS "$HubObserverOkEcho" "0" observerWorkerNotOk
          StrCmpS "$HubObserverOkEcho" "1" observerWorkerOk observerWorkerDetail
observerWorkerAmbiguous:
          StrCpy $HubObserverResponseClass "ambiguous"
          Goto observerWorkerDetail
observerWorkerNotOk:
          StrCpy $HubObserverResponseClass "current-not-ok"
          Goto observerWorkerReadStage
observerWorkerOk:
          StrCpy $HubObserverResponseClass "current-ok"
observerWorkerReadStage:
            ; Compare exact stage tokens and emit only canonical literals.
            StrCmpS "$HubObserverStageEcho" "platform-elevation" observerWorkerStage0
            StrCmpS "$HubObserverStageEcho" "profile-singleton" observerWorkerStage1
            StrCmpS "$HubObserverStageEcho" "ready" observerWorkerStage2
            StrCmpS "$HubObserverStageEcho" "context" observerWorkerStage3
            StrCmpS "$HubObserverStageEcho" "transaction" observerWorkerStage4
            StrCmpS "$HubObserverStageEcho" "post-transaction" observerWorkerStage5
            StrCmpS "$HubObserverStageEcho" "response-write" observerWorkerStage6
            StrCmpS "$HubObserverStageEcho" "txn-review" observerWorkerStage7
            StrCmpS "$HubObserverStageEcho" "txn-lock" observerWorkerStage8
            StrCmpS "$HubObserverStageEcho" "txn-recheck" observerWorkerStage9
            StrCmpS "$HubObserverStageEcho" "txn-space" observerWorkerStage10
            StrCmpS "$HubObserverStageEcho" "txn-verify-source" observerWorkerStage11
            StrCmpS "$HubObserverStageEcho" "txn-uninstaller" observerWorkerStage12
            StrCmpS "$HubObserverStageEcho" "txn-stage-meta" observerWorkerStage13
            StrCmpS "$HubObserverStageEcho" "txn-copy" observerWorkerStage14
            StrCmpS "$HubObserverStageEcho" "txn-verify-stage" observerWorkerStage15
            StrCmpS "$HubObserverStageEcho" "txn-activate" observerWorkerStage16
            StrCmpS "$HubObserverStageEcho" "txn-integrate" observerWorkerStage17
            StrCmpS "$HubObserverStageEcho" "txn-release" observerWorkerStage18
            StrCmpS "$HubObserverStageEcho" "lock-parent" observerWorkerStage19
            StrCmpS "$HubObserverStageEcho" "lock-work" observerWorkerStage20
            StrCmpS "$HubObserverStageEcho" "lock-existing" observerWorkerStage21
            StrCmpS "$HubObserverStageEcho" "lock-owner-live" observerWorkerStage22
            StrCmpS "$HubObserverStageEcho" "lock-stale-remove" observerWorkerStage23
            StrCmpS "$HubObserverStageEcho" "lock-identity" observerWorkerStage24
            StrCmpS "$HubObserverStageEcho" "lock-create" observerWorkerStage25
            StrCmpS "$HubObserverStageEcho" "lock-write" observerWorkerStage26
            StrCmpS "$HubObserverStageEcho" "lock-sync" observerWorkerStage27
            StrCmpS "$HubObserverStageEcho" "lock-close" observerWorkerStage28
            StrCmpS "$HubObserverStageEcho" "identity-root" observerWorkerStage29
            StrCmpS "$HubObserverStageEcho" "identity-image" observerWorkerStage30
            StrCmpS "$HubObserverStageEcho" "identity-spawn" observerWorkerStage31
            StrCmpS "$HubObserverStageEcho" "identity-timeout" observerWorkerStage32
            StrCmpS "$HubObserverStageEcho" "identity-nonzero" observerWorkerStage33
            StrCmpS "$HubObserverStageEcho" "identity-query" observerWorkerStage34
            StrCmpS "$HubObserverStageEcho" "identity-module" observerWorkerStage35
            StrCmpS "$HubObserverStageEcho" "identity-time" observerWorkerStage36
            StrCmpS "$HubObserverStageEcho" "identity-serialize" observerWorkerStage37
            StrCmpS "$HubObserverStageEcho" "identity-nonjson" observerWorkerStage38
            StrCmpS "$HubObserverStageEcho" "identity-shape" observerWorkerStage39
            StrCmpS "$HubObserverStageEcho" "identity-pid" observerWorkerStage40
            StrCmpS "$HubObserverStageEcho" "identity-path" observerWorkerStage41
            StrCmpS "$HubObserverStageEcho" "identity-time-reply" observerWorkerStage42
            StrCmpS "$HubObserverStageEcho" "identity-absent" observerWorkerStage43
            StrCmpS "$HubObserverStageEcho" "identity-self-path" observerWorkerStage44
            StrCmpS "$HubObserverStageEcho" "identity-lock-serialize" observerWorkerStage45
            StrCmpS "$HubObserverStageEcho" "txn-recheck-busy-query" observerWorkerStage46
            StrCmpS "$HubObserverStageEcho" "txn-recheck-busy-timeout" observerWorkerStage47
            StrCmpS "$HubObserverStageEcho" "txn-recheck-busy-json" observerWorkerStage48
            StrCmpS "$HubObserverStageEcho" "txn-recheck-busy-paths" observerWorkerStage49
            StrCmpS "$HubObserverStageEcho" "txn-recheck-busy-uninspectable" observerWorkerStage50
            StrCmpS "$HubObserverStageEcho" "txn-recheck-busy-compare" observerWorkerStage51
            StrCmpS "$HubObserverStageEcho" "txn-recheck-busy-live" observerWorkerStage52
            StrCmpS "$HubObserverStageEcho" "txn-recheck-probe" observerWorkerStage53
            StrCmpS "$HubObserverStageEcho" "txn-recheck-token" observerWorkerStage54
            StrCmpS "$HubObserverStageEcho" "txn-recheck-recovery" observerWorkerStage55
            StrCmpS "$HubObserverStageEcho" "txn-recheck-owned" observerWorkerStage56
            StrCmpS "$HubObserverStageEcho" "txn-recheck-inventory" observerWorkerStage57
            StrCmpS "$HubObserverStageEcho" "txn-int-prior" observerWorkerStage58
            StrCmpS "$HubObserverStageEcho" "txn-int-shortcut-read" observerWorkerStage59
            StrCmpS "$HubObserverStageEcho" "txn-int-shortcut-remove" observerWorkerStage60
            StrCmpS "$HubObserverStageEcho" "txn-int-shortcut-parent" observerWorkerStage61
            StrCmpS "$HubObserverStageEcho" "txn-int-shortcut-ancestry" observerWorkerStage62
            StrCmpS "$HubObserverStageEcho" "txn-int-shortcut-write" observerWorkerStage63
            StrCmpS "$HubObserverStageEcho" "txn-int-shortcut-digest" observerWorkerStage64
            StrCmpS "$HubObserverStageEcho" "txn-int-shortcut-save" observerWorkerStage65
            StrCmpS "$HubObserverStageEcho" "txn-int-reg-read" observerWorkerStage66
            StrCmpS "$HubObserverStageEcho" "txn-int-reg-write" observerWorkerStage67
            StrCmpS "$HubObserverStageEcho" "txn-int-reg-save" observerWorkerStage68
            StrCmpS "$HubObserverStageEcho" "txn-int-final-owner" observerWorkerStage69
            StrCmpS "$HubObserverStageEcho" "txn-reg-key" observerWorkerStage70
            StrCmpS "$HubObserverStageEcho" "txn-reg-root" observerWorkerStage71
            StrCmpS "$HubObserverStageEcho" "txn-reg-image" observerWorkerStage72
            StrCmpS "$HubObserverStageEcho" "txn-reg-spawn" observerWorkerStage73
            StrCmpS "$HubObserverStageEcho" "txn-reg-timeout" observerWorkerStage74
            StrCmpS "$HubObserverStageEcho" "txn-reg-nonzero" observerWorkerStage75
            StrCmpS "$HubObserverStageEcho" "txn-reg-json" observerWorkerStage76
            StrCmpS "$HubObserverStageEcho" "txn-reg-conflict" observerWorkerStage77
            Goto observerWorkerDetail
observerWorkerStage0:
            StrCpy $HubObserverStageClass "platform-elevation"
            Goto observerWorkerDetail
observerWorkerStage1:
            StrCpy $HubObserverStageClass "profile-singleton"
            Goto observerWorkerDetail
observerWorkerStage2:
            StrCpy $HubObserverStageClass "ready"
            Goto observerWorkerDetail
observerWorkerStage3:
            StrCpy $HubObserverStageClass "context"
            Goto observerWorkerDetail
observerWorkerStage4:
            StrCpy $HubObserverStageClass "transaction"
            Goto observerWorkerDetail
observerWorkerStage5:
            StrCpy $HubObserverStageClass "post-transaction"
            Goto observerWorkerDetail
observerWorkerStage6:
            StrCpy $HubObserverStageClass "response-write"
            Goto observerWorkerDetail
observerWorkerStage7:
            StrCpy $HubObserverStageClass "txn-review"
            Goto observerWorkerDetail
observerWorkerStage8:
            StrCpy $HubObserverStageClass "txn-lock"
            Goto observerWorkerDetail
observerWorkerStage9:
            StrCpy $HubObserverStageClass "txn-recheck"
            Goto observerWorkerDetail
observerWorkerStage10:
            StrCpy $HubObserverStageClass "txn-space"
            Goto observerWorkerDetail
observerWorkerStage11:
            StrCpy $HubObserverStageClass "txn-verify-source"
            Goto observerWorkerDetail
observerWorkerStage12:
            StrCpy $HubObserverStageClass "txn-uninstaller"
            Goto observerWorkerDetail
observerWorkerStage13:
            StrCpy $HubObserverStageClass "txn-stage-meta"
            Goto observerWorkerDetail
observerWorkerStage14:
            StrCpy $HubObserverStageClass "txn-copy"
            Goto observerWorkerDetail
observerWorkerStage15:
            StrCpy $HubObserverStageClass "txn-verify-stage"
            Goto observerWorkerDetail
observerWorkerStage16:
            StrCpy $HubObserverStageClass "txn-activate"
            Goto observerWorkerDetail
observerWorkerStage17:
            StrCpy $HubObserverStageClass "txn-integrate"
            Goto observerWorkerDetail
observerWorkerStage18:
            StrCpy $HubObserverStageClass "txn-release"
            Goto observerWorkerDetail
observerWorkerStage19:
            StrCpy $HubObserverStageClass "lock-parent"
            Goto observerWorkerDetail
observerWorkerStage20:
            StrCpy $HubObserverStageClass "lock-work"
            Goto observerWorkerDetail
observerWorkerStage21:
            StrCpy $HubObserverStageClass "lock-existing"
            Goto observerWorkerDetail
observerWorkerStage22:
            StrCpy $HubObserverStageClass "lock-owner-live"
            Goto observerWorkerDetail
observerWorkerStage23:
            StrCpy $HubObserverStageClass "lock-stale-remove"
            Goto observerWorkerDetail
observerWorkerStage24:
            StrCpy $HubObserverStageClass "lock-identity"
            Goto observerWorkerDetail
observerWorkerStage25:
            StrCpy $HubObserverStageClass "lock-create"
            Goto observerWorkerDetail
observerWorkerStage26:
            StrCpy $HubObserverStageClass "lock-write"
            Goto observerWorkerDetail
observerWorkerStage27:
            StrCpy $HubObserverStageClass "lock-sync"
            Goto observerWorkerDetail
observerWorkerStage28:
            StrCpy $HubObserverStageClass "lock-close"
            Goto observerWorkerDetail
observerWorkerStage29:
            StrCpy $HubObserverStageClass "identity-root"
            Goto observerWorkerDetail
observerWorkerStage30:
            StrCpy $HubObserverStageClass "identity-image"
            Goto observerWorkerDetail
observerWorkerStage31:
            StrCpy $HubObserverStageClass "identity-spawn"
            Goto observerWorkerDetail
observerWorkerStage32:
            StrCpy $HubObserverStageClass "identity-timeout"
            Goto observerWorkerDetail
observerWorkerStage33:
            StrCpy $HubObserverStageClass "identity-nonzero"
            Goto observerWorkerDetail
observerWorkerStage34:
            StrCpy $HubObserverStageClass "identity-query"
            Goto observerWorkerDetail
observerWorkerStage35:
            StrCpy $HubObserverStageClass "identity-module"
            Goto observerWorkerDetail
observerWorkerStage36:
            StrCpy $HubObserverStageClass "identity-time"
            Goto observerWorkerDetail
observerWorkerStage37:
            StrCpy $HubObserverStageClass "identity-serialize"
            Goto observerWorkerDetail
observerWorkerStage38:
            StrCpy $HubObserverStageClass "identity-nonjson"
            Goto observerWorkerDetail
observerWorkerStage39:
            StrCpy $HubObserverStageClass "identity-shape"
            Goto observerWorkerDetail
observerWorkerStage40:
            StrCpy $HubObserverStageClass "identity-pid"
            Goto observerWorkerDetail
observerWorkerStage41:
            StrCpy $HubObserverStageClass "identity-path"
            Goto observerWorkerDetail
observerWorkerStage42:
            StrCpy $HubObserverStageClass "identity-time-reply"
            Goto observerWorkerDetail
observerWorkerStage43:
            StrCpy $HubObserverStageClass "identity-absent"
            Goto observerWorkerDetail
observerWorkerStage44:
            StrCpy $HubObserverStageClass "identity-self-path"
            Goto observerWorkerDetail
observerWorkerStage45:
            StrCpy $HubObserverStageClass "identity-lock-serialize"
            Goto observerWorkerDetail
observerWorkerStage46:
            StrCpy $HubObserverStageClass "txn-recheck-busy-query"
            Goto observerWorkerDetail
observerWorkerStage47:
            StrCpy $HubObserverStageClass "txn-recheck-busy-timeout"
            Goto observerWorkerDetail
observerWorkerStage48:
            StrCpy $HubObserverStageClass "txn-recheck-busy-json"
            Goto observerWorkerDetail
observerWorkerStage49:
            StrCpy $HubObserverStageClass "txn-recheck-busy-paths"
            Goto observerWorkerDetail
observerWorkerStage50:
            StrCpy $HubObserverStageClass "txn-recheck-busy-uninspectable"
            Goto observerWorkerDetail
observerWorkerStage51:
            StrCpy $HubObserverStageClass "txn-recheck-busy-compare"
            Goto observerWorkerDetail
observerWorkerStage52:
            StrCpy $HubObserverStageClass "txn-recheck-busy-live"
            Goto observerWorkerDetail
observerWorkerStage53:
            StrCpy $HubObserverStageClass "txn-recheck-probe"
            Goto observerWorkerDetail
observerWorkerStage54:
            StrCpy $HubObserverStageClass "txn-recheck-token"
            Goto observerWorkerDetail
observerWorkerStage55:
            StrCpy $HubObserverStageClass "txn-recheck-recovery"
            Goto observerWorkerDetail
observerWorkerStage56:
            StrCpy $HubObserverStageClass "txn-recheck-owned"
            Goto observerWorkerDetail
observerWorkerStage57:
            StrCpy $HubObserverStageClass "txn-recheck-inventory"
            Goto observerWorkerDetail
observerWorkerStage58:
            StrCpy $HubObserverStageClass "txn-int-prior"
            Goto observerWorkerDetail
observerWorkerStage59:
            StrCpy $HubObserverStageClass "txn-int-shortcut-read"
            Goto observerWorkerDetail
observerWorkerStage60:
            StrCpy $HubObserverStageClass "txn-int-shortcut-remove"
            Goto observerWorkerDetail
observerWorkerStage61:
            StrCpy $HubObserverStageClass "txn-int-shortcut-parent"
            Goto observerWorkerDetail
observerWorkerStage62:
            StrCpy $HubObserverStageClass "txn-int-shortcut-ancestry"
            Goto observerWorkerDetail
observerWorkerStage63:
            StrCpy $HubObserverStageClass "txn-int-shortcut-write"
            Goto observerWorkerDetail
observerWorkerStage64:
            StrCpy $HubObserverStageClass "txn-int-shortcut-digest"
            Goto observerWorkerDetail
observerWorkerStage65:
            StrCpy $HubObserverStageClass "txn-int-shortcut-save"
            Goto observerWorkerDetail
observerWorkerStage66:
            StrCpy $HubObserverStageClass "txn-int-reg-read"
            Goto observerWorkerDetail
observerWorkerStage67:
            StrCpy $HubObserverStageClass "txn-int-reg-write"
            Goto observerWorkerDetail
observerWorkerStage68:
            StrCpy $HubObserverStageClass "txn-int-reg-save"
            Goto observerWorkerDetail
observerWorkerStage69:
            StrCpy $HubObserverStageClass "txn-int-final-owner"
            Goto observerWorkerDetail
observerWorkerStage70:
            StrCpy $HubObserverStageClass "txn-reg-key"
            Goto observerWorkerDetail
observerWorkerStage71:
            StrCpy $HubObserverStageClass "txn-reg-root"
            Goto observerWorkerDetail
observerWorkerStage72:
            StrCpy $HubObserverStageClass "txn-reg-image"
            Goto observerWorkerDetail
observerWorkerStage73:
            StrCpy $HubObserverStageClass "txn-reg-spawn"
            Goto observerWorkerDetail
observerWorkerStage74:
            StrCpy $HubObserverStageClass "txn-reg-timeout"
            Goto observerWorkerDetail
observerWorkerStage75:
            StrCpy $HubObserverStageClass "txn-reg-nonzero"
            Goto observerWorkerDetail
observerWorkerStage76:
            StrCpy $HubObserverStageClass "txn-reg-json"
            Goto observerWorkerDetail
observerWorkerStage77:
            StrCpy $HubObserverStageClass "txn-reg-conflict"
            Goto observerWorkerDetail
observerWorkerDetail:
          Push "HUB_SETUP_WORKER_DETAIL_V1 $HubObserverLaunchClass $HubObserverResponseClass $HubObserverStageClass$\r$\n"
          Call HubObserverReport
          ${If} $HubObserverSavedError == 1
            SetErrors
          ${Else}
            ClearErrors
          ${EndIf}
        ${EndIf}
      ${EndIf}
    !endif
    MessageBox MB_OK|MB_ICONSTOP "$HubResultText"
    StrCpy $0 "failed"
  ${Else}
    StrCpy $0 "ok"
  ${EndIf}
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
  StrCpy $HubObserverAttempt 0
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
  WriteUninstaller "$PLUGINSDIR\Uninstall Diagnostic Hub.exe"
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
