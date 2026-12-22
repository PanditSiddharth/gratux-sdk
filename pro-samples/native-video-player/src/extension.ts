import { commands, pro, type ExtensionContext } from "@gratux/sdk";

const SAMPLE_VIDEO = "https://download.blender.org/peach/bigbuckbunny_movies/BigBuckBunny_320x180.mp4";

export async function activate(context: ExtensionContext): Promise<void> {
  const ui = pro.ui;
  let videoUri = SAMPLE_VIDEO;
  let status = "Ready";
  let lastPhoto = "";

  const player = ui.video("player");

  const home = ui.screen({
    id: "home",
    title: "Native Player",
    render: () =>
      ui.Column(
        { padding: 16, spacing: 12, fillMaxSize: true, scroll: true },
        ui.Text("Native video player", { style: "headline" }),
        ui.Text(status, { style: "caption" }),
        // Media3 player. The `id` is how ui.video("player") finds it.
        ui.Video({ id: "player", uri: videoUri, controls: true, fillMaxWidth: true }),
        ui.Row(
          { spacing: 8 },
          ui.Button("Play", () => void player.play()),
          ui.Button("Pause", () => void player.pause(), { variant: "outlined" }),
          ui.Button("Restart", () => void player.seekTo(0), { variant: "text" }),
        ),
        ui.Button("Pick a video file", async () => {
          const [file] = await ui.pickFile({ mimeTypes: ["video/*"] });
          if (file) {
            videoUri = file.uri;
            status = `Playing ${file.name}`;
          }
        }),
        ui.Button("Camera", async () => {
          const granted = await ui.requestPermissions(["camera"]);
          if (!granted.camera) return void (await ui.toast("Camera permission was not granted"));
          await camera.show();
        }),
        lastPhoto ? ui.Text(`Last photo: ${lastPhoto}`, { style: "caption" }) : null,
      ),
  });

  const camera = ui.screen({
    id: "camera",
    title: "Camera",
    render: () =>
      ui.Column(
        { fillMaxSize: true, spacing: 8, padding: 8 },
        ui.Box({ weight: 1, fillMaxWidth: true }, ui.CameraPreview({ id: "cam", fillMaxSize: true })),
        ui.Button("Take photo", async () => {
          const { path } = await ui.camera("cam").capture();
          lastPhoto = path;
          await ui.back();
          await ui.toast("Photo saved");
        }),
      ),
  });

  player.onEvent((e) => {
    if (e.event === "error") {
      status = `Playback error: ${e.message}`;
      void home.update();
    }
  });

  context.subscriptions.push(
    commands.registerCommand("nativePlayer.open", async () => {
      await home.show();
    }),
  );
}

export function deactivate(): void {
  // Native screens are closed by the host when the extension is deactivated.
}
