# Hello View (WebView template)

A WebView view that exchanges messages with the extension.

## Build

```bash
cd gratux-sdk
npm run build   # builds the SDK once
npx esbuild templates/webview/src/extension.ts --bundle --format=cjs \
  --platform=neutral --external:@gratux/sdk \
  --outfile=templates/webview/dist/extension.js
node scripts/validate-extension.mjs templates/webview
```

To produce a `.gxpkg`, zip `gratux.json` and `dist/extension.js` at the archive
root (or copy the folder into `samples/` and run `npm run build:samples`).
