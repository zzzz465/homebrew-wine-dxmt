#!/usr/bin/env bun
/**
 * Builds the release tarball: Gcenx's Wine Staging + our patched Wine modules + patched DXMT.
 *
 *   bun scripts/build.ts [--work <dir>]
 *
 * Only the Wine modules we patch are compiled; everything else comes from Gcenx's build of the same version.
 * DXMT's Metal shaders are taken from its official release (same tag), so Xcode is not needed.
 */
import { $ } from "bun";
import { chmod, mkdir, readdir, rm, symlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, join, resolve } from "node:path";

const WINE = "11.23";
const DXMT = "0.81";
const REVISION = "1";

const SHA256 = {
  gcenx: "a0ed1eb91bdb90e255c62c4ad60521ac4b7b88bbb8759775c61d8921ef5eed63",
  dxmt: "476e59eccd974c3dc74510ea8a9d8d923684414ff1a67c3c76d919cc05eccbe3",
};

const LLVM_MINGW = process.env.LLVM_MINGW ?? "/opt/local/libexec/llvm-mingw";
const GNU_TOOLS = process.env.GNU_TOOLS ?? "/opt/local/bin"; // bison >= 3, flex, autoconf
const LLVM15 = process.env.LLVM15 ?? "/usr/local/opt/llvm@15"; // x86_64 static libs
const SYSTEM_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";

const ARCHS = ["x86_64", "i386"] as const;
const PE_MODULES = ["kernelbase.dll", "mfreadwrite.dll", "winemac.drv"];

// winegstreamer only needs these. Scanning all ~200 plugins stalls the first video for almost a minute.
const GST_PLUGINS = `app applemedia asf audioconvert audioparsers audioresample autodetect avi coreelements
  deinterlace id3demux isomp4 libav matroska mpegpsdemux mpegtsdemux mpg123 ogg opus opusparse playback
  typefindfunctions videoconvertscale videofilter videoparsersbad volume vorbis vpx wavparse`.split(/\s+/);

const repo = resolve(import.meta.dir, "..");
const workFlag = process.argv.indexOf("--work");
const work = resolve(workFlag > 0 ? process.argv[workFlag + 1]! : join(repo, "build"));
const at = (...parts: string[]) => join(work, ...parts);

async function step(name: string, run: () => Promise<unknown>) {
  const started = performance.now();
  console.log(`==> ${name}`);
  await run();
  console.log(`    ${((performance.now() - started) / 1000).toFixed(1)}s`);
}

async function download(url: string, sha256: string, extractTo: string) {
  const file = at("downloads", basename(url));
  if (!existsSync(file)) await $`curl -fsSL -o ${file} ${url}`;
  const actual = new Bun.CryptoHasher("sha256").update(await Bun.file(file).arrayBuffer()).digest("hex");
  if (actual !== sha256) throw new Error(`${file}: sha256 mismatch (${actual})`);
  await mkdir(extractTo, { recursive: true });
  await $`tar -xf ${file} -C ${extractTo}`;
}

const clone = (url: string, tag: string, dir: string) =>
  $`git -c advice.detachedHead=false clone -q --depth 1 --recurse-submodules --shallow-submodules --branch ${tag} ${url} ${dir}`;

async function applyPatches(kind: "wine" | "dxmt", cwd: string) {
  for (const file of (await readdir(join(repo, "patches", kind))).sort())
    await $`patch -p1 --no-backup-if-mismatch -i ${join(repo, "patches", kind, file)}`.cwd(cwd).quiet();
}

async function buildWine() {
  const src = at("wine");
  await $`${at("wine-staging/staging/patchinstall.py")} --all`
    .cwd(src)
    .env({ ...process.env, PATH: `${GNU_TOOLS}:${SYSTEM_PATH}` })
    .quiet();
  await applyPatches("wine", src);

  const env = {
    ...process.env,
    PATH: `${LLVM_MINGW}/bin:${GNU_TOOLS}:${SYSTEM_PATH}`,
    MACOSX_DEPLOYMENT_TARGET: "10.15",
    CC: "/usr/bin/clang -arch x86_64",
    CXX: "/usr/bin/clang++ -arch x86_64",
    CFLAGS: "-O2",
    CROSSCFLAGS: "-O2",
  };
  const without = `x wayland freetype gstreamer ffmpeg gnutls sdl cups dbus krb5 gphoto sane pcap opencl capi usb
    v4l2 alsa pulse oss udev inotify pcsclite gettext`.split(/\s+/).map((lib) => `--without-${lib}`);
  const cwd = at("wine-build");
  await mkdir(cwd, { recursive: true });
  await $`arch -x86_64 ${src}/configure --build=x86_64-apple-darwin --enable-archs=i386,x86_64 --enable-win64 --with-mingw=llvm-mingw --with-vulkan --disable-tests --disable-winebth_sys ${without} ac_cv_lib_soname_vulkan=libvulkan.1.dylib`
    .cwd(cwd).env(env).quiet();

  const targets = [
    ...ARCHS.flatMap((arch) => PE_MODULES.map((m) => modulePath(arch, m))),
    "dlls/winemac.drv/winemac.so",
    // DXMT links against these
    "dlls/ntdll/ntdll.so",
    "dlls/ntdll/x86_64-windows/libntdll.a",
    "dlls/dbghelp/x86_64-windows/libdbghelp.a",
    "libs/winecrt0/x86_64-windows/libwinecrt0.a",
  ];
  await $`arch -x86_64 make -j${navigator.hardwareConcurrency} ${targets}`.cwd(cwd).env(env).quiet();
}

const modulePath = (arch: string, module: string) =>
  `dlls/${module.replace(/\.dll$/, "")}/${arch}-windows/${module}`;

/** Stands in for `xcrun metal`/`metallib`, handing out the shaders embedded in the official DXMT binaries. */
async function createMetalShim() {
  const official = at("dxmt-release", `v${DXMT}`);
  const shaders = at("shim/shaders");
  await mkdir(shaders, { recursive: true });

  const unixPath = join(official, "x86_64-unix/winemetal.so");
  const unix = Buffer.from(await Bun.file(unixPath).arrayBuffer());
  const symbols = new Map(
    (await $`nm ${unixPath}`.text()).split("\n").map((l) => l.split(" ")).filter((f) => f.length === 3)
      .map(([address, , name]) => [name!, parseInt(address!, 16)] as const),
  );
  for (const name of ["air_msad", "air_samplepos", "air_tessellation"]) {
    // winemetal.so is a plain dylib based at 0, so addresses in __DATA equal file offsets
    const start = symbols.get(`_${name}`)!;
    const air = unix.subarray(start, start + unix.readUInt32LE(symbols.get(`_${name}_len`)!));
    if (air.readUInt32LE(0) !== 0x0b17c0de) throw new Error(`${name} not found in ${unixPath}`);
    await Bun.write(join(shaders, `${name}.air`), air);
  }

  const d3d11 = Buffer.from(await Bun.file(join(official, "x86_64-windows/d3d11.dll")).arrayBuffer());
  const start = d3d11.indexOf("MTLB");
  const size = Number(d3d11.readBigUInt64LE(start + 16));
  if (start < 0 || size > d3d11.length - start) throw new Error("dxmt_command.metallib not found in d3d11.dll");
  await Bun.write(join(shaders, "dxmt_command.metallib"), d3d11.subarray(start, start + size));
  await Bun.write(join(shaders, "dxmt_command.air"), "unused: the metallib is copied as is");

  await Bun.write(at("shim/xcrun"), `#!/bin/bash
# xcrun -sdk macosx metal|metallib -o OUTPUT ...
if [[ "$3" == metal || "$3" == metallib ]]; then exec cp "${shaders}/$(basename "$5")" "$5"; fi
exec /usr/bin/xcrun "$@"
`);
  await chmod(at("shim/xcrun"), 0o755);
}

async function buildDxmt() {
  const src = at("dxmt");
  await applyPatches("dxmt", src);
  await createMetalShim();
  await Bun.write(at("native.txt"), `[binaries]
c = ['/usr/bin/clang', '-arch', 'x86_64']
cpp = ['/usr/bin/clang++', '-arch', 'x86_64']
`);
  const env = { ...process.env, PATH: `${at("shim")}:${LLVM_MINGW}/bin:/opt/homebrew/bin:${SYSTEM_PATH}` };
  await $`meson setup build --cross-file build-win64.txt --native-file ${at("native.txt")} -Dwine_build_path=${at("wine-build")} -Dnative_llvm_path=${LLVM15} --buildtype=release`
    .cwd(src).env(env).quiet();
  await $`ninja -C build`.cwd(src).env(env).quiet();
}

async function assemble() {
  const wine = at("gcenx/Wine Staging.app/Contents/Resources/wine");
  const lib = join(wine, "lib/wine");
  const official = at("dxmt-release", `v${DXMT}`);
  const built = at("dxmt/build/src");

  for (const arch of ARCHS) {
    const dest = join(lib, `${arch}-windows/`);
    await $`cp ${PE_MODULES.map((m) => at("wine-build", modulePath(arch, m)))} ${dest}`;
    await $`cp -R ${official}/${arch}-windows/. ${dest}`; // 32-bit DXMT and the NVIDIA stubs stay official
  }
  await $`cp ${built}/d3d10/d3d10core.dll ${built}/d3d11/d3d11.dll ${built}/dxgi/dxgi.dll ${built}/winemetal/winemetal.dll ${lib}/x86_64-windows/`;
  await $`cp ${at("wine-build/dlls/winemac.drv/winemac.so")} ${built}/winemetal/unix/winemetal.so ${lib}/x86_64-unix/`;

  const gst = join(wine, "lib/GStreamer.framework/Versions/1.0/lib");
  const keep = new Set(GST_PLUGINS.map((name) => `libgst${name}.dylib`));
  const plugins = (await readdir(join(gst, "gstreamer-1.0"))).filter((f) => f.endsWith(".dylib"));
  const missing = [...keep].filter((f) => !plugins.includes(f));
  if (missing.length) throw new Error(`GStreamer plugins missing: ${missing.join(", ")}`);
  for (const f of plugins) if (!keep.has(f)) await rm(join(gst, "gstreamer-1.0", f));

  // Two copies of MoltenVK in one process clash over their Objective-C classes
  await rm(join(gst, "libMoltenVK.dylib"));
  await symlink("../../../../libMoltenVK.dylib", join(gst, "libMoltenVK.dylib"));
}

async function verify() {
  const lib = at("gcenx/Wine Staging.app/Contents/Resources/wine/lib/wine");
  if (!(await $`nm -gU ${lib}/x86_64-unix/winemac.so`.text()).includes("_macdrv_functions"))
    throw new Error("winemac.so does not export macdrv_functions");
  const kernelbase = Buffer.from(await Bun.file(`${lib}/x86_64-windows/kernelbase.dll`).arrayBuffer());
  if (!kernelbase.includes(Buffer.from("steamwebhelper.exe", "utf16le")))
    throw new Error("kernelbase.dll lacks the CEF hack");
}

const version = `${WINE}_${REVISION}`;
const tarball = at(`wine-dxmt-${version}.tar.xz`);

await $`mkdir -p ${at("downloads")}`;
for (const dir of ["wine", "wine-staging", "wine-build", "dxmt", "dxmt-release", "gcenx", "shim"])
  await rm(at(dir), { recursive: true, force: true });

await step("Fetching sources and official builds", () =>
  Promise.all([
    clone("https://github.com/wine-mirror/wine.git", `wine-${WINE}`, at("wine")),
    clone("https://github.com/wine-staging/wine-staging.git", `v${WINE}`, at("wine-staging")),
    clone("https://github.com/3Shain/dxmt.git", `v${DXMT}`, at("dxmt")),
    download(`https://github.com/Gcenx/macOS_Wine_builds/releases/download/${WINE}/wine-staging-${WINE}-macos-x64.tar.xz`, SHA256.gcenx, at("gcenx")),
    download(`https://github.com/3Shain/dxmt/releases/download/v${DXMT}/dxmt-v${DXMT}.tar.gz`, SHA256.dxmt, at("dxmt-release")),
  ]));
await step("Building patched Wine modules", buildWine);
await step("Building DXMT", buildDxmt);
await step("Assembling", assemble);
await step("Verifying", verify);
await step("Packing", () => $`tar -c -C ${at("gcenx")} -f - ${"Wine Staging.app"} | xz -T0 -6 > ${tarball}`);

const sha256 = (await $`shasum -a 256 ${tarball}`.text()).split(" ")[0];
console.log(`\n${tarball}\nversion "${version}"\nsha256 "${sha256}"`);
