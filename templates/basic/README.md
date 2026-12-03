# Hello Gratux (basic template)

A minimal code extension: one command, one notification.

## Build

```bash
cd gratux-sdk
npm run build   # builds the SDK once
npx esbuild templates/basic/src/extension.ts --bundle --format=cjs \
  --platform=neutral --external:@gratux/sdk \
  --outfile=templates/basic/dist/extension.js
node scripts/validate-extension.mjs templates/basic
```

To produce a `.gxpkg`, zip `gratux.json` and `dist/extension.js` at the archive
root (or copy the folder into `samples/` and run `npm run build:samples`).
