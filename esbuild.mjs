import * as esbuild from "esbuild";

/** Lets VS Code/Cursor detect when the watch build is ready (preLaunchTask). */
const esbuildProblemMatcherPlugin = {
  name: "esbuild-problem-matcher",
  setup(build) {
    build.onStart(() => {
      console.log("[watch] build started");
    });
    build.onEnd((result) => {
      for (const error of result.errors) {
        console.error(`✘ [ERROR] ${error.text}`);
        const loc = error.location;
        if (loc) {
          console.error(`    ${loc.file}:${loc.line}:${loc.column}:`);
        }
      }
      console.log("[watch] build finished");
    });
  },
};

const watch = process.argv.includes("--watch");

const ctx = await esbuild.context({
  entryPoints: ["src/extension.ts"],
  bundle: true,
  outfile: "dist/extension.js",
  external: ["vscode"],
  format: "cjs",
  platform: "node",
  target: "node18",
  sourcemap: true,
  minify: process.env.NODE_ENV === "production",
  plugins: [esbuildProblemMatcherPlugin],
});

if (watch) {
  await ctx.watch();
} else {
  await ctx.rebuild();
  await ctx.dispose();
}
