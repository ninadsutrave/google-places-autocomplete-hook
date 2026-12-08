import { defineConfig } from 'tsup'

export default defineConfig({
  entry: ['src/index.ts', 'src/compat.ts', 'src/react-google-autocomplete.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  // shared chunks for the entries in CJS too, so MapsError and module state stay single
  splitting: true,
  target: 'es2019',
  external: ['react'],
})
