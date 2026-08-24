; NSIS customisations for the LookAway installer.
;
; Two things beyond the defaults:
;
;   1. A running instance is closed before files are replaced. Without this the
;      installer either fails on a locked executable or leaves the old version
;      running against new resources.
;   2. Uninstalling *asks* before deleting settings and statistics, rather than
;      silently keeping them (which leaves a stale config for the next install
;      to inherit) or silently deleting them (which loses thirty days of history
;      on what might have been a reinstall).

!macro customInit
  ; electron-builder defines this from the appId; closing the app here means the
  ; user is never told to "close the application and try again".
  nsExec::Exec 'taskkill /F /IM "LookAway.exe" /T'
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    MessageBox MB_YESNO|MB_ICONQUESTION \
      "Also delete your LookAway settings and statistics?$\r$\n$\r$\nChoose No to keep them for a future reinstall." \
      /SD IDNO IDNO keepUserData

    ; %APPDATA%\LookAway holds settings.json, stats.json and the log directory.
    RMDir /r "$APPDATA\LookAway"

    keepUserData:
  ${endIf}

  ; The login item is ours to clean up whatever the user chose above: leaving it
  ; behind would have Windows try to launch an application that is gone.
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "LookAway"
!macroend
