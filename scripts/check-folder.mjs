import process from "node:process";

const cwd = process.cwd();
if (/onedrive/i.test(cwd)) {
  console.warn(
    `[podium] Warning: workspace "${cwd}" appears to be inside OneDrive. Move outside OneDrive (e.g. C:\\dev\\podium) if you hit Windows file locks during npm install.`
  );
}
if (/\s/.test(cwd)) {
  console.warn(
    `[podium] Warning: workspace path "${cwd}" contains spaces, which can cause issues with some Windows CLI tools.`
  );
}
