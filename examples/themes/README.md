# Gratux Themes

Applies colour themes to the whole app with the `gratux.setTheme` command and lets the user
create their own.

```ts
await commands.executeCommand("gratux.setTheme", {
  name: "GitHub Light",
  colors: { background: "#ffffff", foreground: "#1f2328", gutter: "#f6f8fa", accent: "#ddf4ff" },
});

await commands.executeCommand("gratux.setTheme"); // back to the default look
```

`setTheme` resolves to `false` when the theme has no usable colour.

## Colours

| Key | Used for |
| --- | --- |
| `background` | Editor, terminal and app background |
| `foreground` | Text |
| `gutter` | Line number bar and secondary surfaces |
| `accent` | Current line in the editor |

Send `#rrggbb` values, and send all four: a missing colour falls back to a dark default.

## Light themes

Gratux treats a theme as light when its background is bright. It then deepens muted text,
icons and syntax colours so they stay readable, so pick a dark `foreground`.
