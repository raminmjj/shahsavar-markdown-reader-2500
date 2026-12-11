!define MARKDOWN_PROG_ID "ir.markdownreader.desktop.Document"
!define MARKDOWN_CAPABILITIES "Software\ir.markdownreader.desktop\Capabilities"
!define MARKDOWN_PROG_KEY "Software\Classes\${MARKDOWN_PROG_ID}"
!define MARKDOWN_DESCRIPTION "خواننده فایل Markdown"

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "${UNINSTKEY}" "Comments" "${MARKDOWN_DESCRIPTION}"

  WriteRegStr SHCTX "${MARKDOWN_CAPABILITIES}" "ApplicationName" "${PRODUCTNAME}"
  WriteRegStr SHCTX "${MARKDOWN_CAPABILITIES}" "ApplicationDescription" "${MARKDOWN_DESCRIPTION}"
  WriteRegStr SHCTX "${MARKDOWN_CAPABILITIES}" "ApplicationIcon" '$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0'
  WriteRegStr SHCTX "${MARKDOWN_CAPABILITIES}\FileAssociations" ".md" "${MARKDOWN_PROG_ID}"
  WriteRegStr SHCTX "${MARKDOWN_CAPABILITIES}\FileAssociations" ".markdown" "${MARKDOWN_PROG_ID}"
  WriteRegStr SHCTX "Software\RegisteredApplications" "${PRODUCTNAME}" "${MARKDOWN_CAPABILITIES}"

  WriteRegStr SHCTX "${MARKDOWN_PROG_KEY}" "" "فایل Markdown"
  WriteRegStr SHCTX "${MARKDOWN_PROG_KEY}\DefaultIcon" "" '$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0'
  WriteRegStr SHCTX "${MARKDOWN_PROG_KEY}\shell\open\command" "" '$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\"'
  WriteRegStr SHCTX "Software\Classes\.md\OpenWithProgids" "${MARKDOWN_PROG_ID}" ""
  WriteRegStr SHCTX "Software\Classes\.markdown\OpenWithProgids" "${MARKDOWN_PROG_ID}" ""
  !insertmacro UPDATEFILEASSOC
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegValue SHCTX "Software\RegisteredApplications" "${PRODUCTNAME}"
  DeleteRegKey SHCTX "${MARKDOWN_CAPABILITIES}"
  DeleteRegKey /ifempty SHCTX "Software\ir.markdownreader.desktop"
  DeleteRegKey SHCTX "${MARKDOWN_PROG_KEY}"
  DeleteRegValue SHCTX "Software\Classes\.md\OpenWithProgids" "${MARKDOWN_PROG_ID}"
  DeleteRegValue SHCTX "Software\Classes\.markdown\OpenWithProgids" "${MARKDOWN_PROG_ID}"
  DeleteRegKey /ifempty SHCTX "Software\Classes\.md\OpenWithProgids"
  DeleteRegKey /ifempty SHCTX "Software\Classes\.markdown\OpenWithProgids"
  !insertmacro UPDATEFILEASSOC
!macroend
