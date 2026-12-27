/// <reference types="vite-plugin-electron/electron-env" />

declare namespace NodeJS {
  interface ProcessEnv {
    /**
     * The built directory structure
     *
     * ```tree
     * ├─┬─┬ dist
     * │ │ └── index.html
     * │ │
     * │ ├─┬ dist-electron
     * │ │ ├── main.js
     * │ │ └── preload.js
     * │
     * ```
     */
    APP_ROOT: string
    /** /dist/ or /public/ */
    VITE_PUBLIC: string
  }
}

// Used in Renderer process, expose in `preload.ts`
interface Window {
  workspaceApi: import('../src/shared/types').WorkspaceApi
  pdfApi: import('../src/shared/types').PdfApi
  docRenameApi: import('../src/shared/types').DocRenameApi
  spArchiveApi: import('../src/shared/types').SpArchiveApi
  emailDraftApi: import('../src/shared/types').EmailDraftApi
  settingsApi: import('../src/shared/types').SettingsApi
  ciphertextApi: import('../src/shared/types').CiphertextApi
  compareApi: import('../src/shared/types').CompareApi
}
