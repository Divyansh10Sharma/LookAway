/// <reference types="vite/client" />

/**
 * Vite resolves bundled media imports to a URL string. The built-in
 * `vite/client` types cover the common extensions but not `.wav`.
 */
declare module '*.wav' {
  const src: string
  export default src
}
