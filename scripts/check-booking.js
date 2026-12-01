"use strict";

/** @file Recursively check application JavaScript syntax and compile every page template. */
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const Module = require("node:module");
const {
  spawnSync
} = require("node:child_process");
const pug = require("pug");

// Discover source recursively so new models, controllers, and scripts are checked.
const projectRoot = path.resolve(__dirname, "..");
const sourceFolders = ["app", "config", "controllers", "middleware", "models", "repositories", "routes", "services", "utils", "lib", "public/js", "scripts", "test"];
function javascriptFiles(directory) {
  return fs.readdirSync(directory, {
    withFileTypes: true
  }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? javascriptFiles(file) : entry.name.endsWith(".js") ? [file] : [];
  });
}
let failures = 0;
const files = [path.join(projectRoot, "server.js"), ...sourceFolders.flatMap(folder => javascriptFiles(path.join(projectRoot, folder)))];
for (const file of files) {
  try {
    new vm.Script(Module.wrap(fs.readFileSync(file, "utf8")), {
      filename: file
    });
  } catch (error) {
    // Browser modules such as scene.js contain imports; Node can check those
    // directly while ordinary CommonJS files use the faster in-process parser.
    const result = spawnSync(process.execPath, ["--check", file], {
      encoding: "utf8"
    });
    if (result.status !== 0) {
      failures++;
      console.error(path.relative(projectRoot, file), result.stderr || error.message);
    }
  }
}

// Compile views without executing their data-dependent rendering logic.
for (const file of fs.readdirSync(path.join(projectRoot, "views")).filter(name => name.endsWith(".pug"))) {
  try {
    pug.compileFile(path.join(projectRoot, "views", file));
  } catch (error) {
    failures++;
    console.error(file, error.message);
  }
}
console.log(failures ? `${failures} checks failed.` : `${files.length} JavaScript files and all Pug templates passed.`);
process.exitCode = failures ? 1 : 0;
