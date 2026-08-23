# Bundled fonts

`inter-latin-wght-normal.woff2` and `inter-latin-ext-wght-normal.woff2` are the Latin and
Latin-Extended subsets of **Inter Variable**, taken from the `@fontsource-variable/inter` npm
package (v5.3.0) and committed here so the app never reaches the network for a font.

Inter is licensed under the SIL Open Font License 1.1 — see `Inter-LICENSE.txt`.

To refresh them:

```bash
npm install --no-save @fontsource-variable/inter
cp node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2 resources/fonts/
cp node_modules/@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2 resources/fonts/
cp node_modules/@fontsource-variable/inter/LICENSE resources/fonts/Inter-LICENSE.txt
npm uninstall @fontsource-variable/inter
```
