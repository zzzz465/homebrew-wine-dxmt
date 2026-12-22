cask "wine-dxmt" do
  version "11.23_1"
  sha256 "4b24602e63f243d19415aefc25d8d1bf4529d9a1f7ff95773eafdc83725a43e1"

  # Built by scripts/build.ts: Wine, DXMT and GStreamer are all inside the tarball.
  url "https://github.com/zzzz465/homebrew-wine-dxmt/releases/download/v#{version}/wine-dxmt-#{version}.tar.xz"
  name "Wine DXMT"
  desc "Patched Wine Staging + DXMT (DX11-to-Metal) for macOS gaming"
  homepage "https://github.com/zzzz465/homebrew-wine-dxmt"

  depends_on macos: :sequoia # DXMT's winemetal.so targets macOS 15

  preflight do
    # --- Ensure Rosetta 2 is installed (needed for x86_64 Wine) ---
    unless system_command("/usr/bin/arch", args: ["-x86_64", "/usr/bin/true"], print_stderr: false, must_succeed: false).exit_status.zero?
      ohai "Installing Rosetta 2..."
      system_command "/usr/sbin/softwareupdate", args: ["--install-rosetta", "--agree-to-license"]
    end
  end

  postflight do
    wine_dir = "#{ENV["HOME"]}/Wine/dxmt"
    config_dir = "#{ENV["HOME"]}/.config/wine-dxmt"

    # --- 1. Install Wine ---
    system "/bin/rm", "-rf", wine_dir
    system "/bin/mkdir", "-p", File.dirname(wine_dir), config_dir
    system "/bin/cp", "-Rc", "#{staged_path}/Wine Staging.app/Contents/Resources/wine", wine_dir, exception: true
    system "/usr/bin/xattr", "-drs", "com.apple.quarantine", wine_dir

    # --- 2. Create wine-dxmt wrapper ---
    wrapper = "#{wine_dir}/bin/wine-dxmt"
    File.write(wrapper, <<~SCRIPT)
      #!/bin/bash
      WINE_DXMT_DIR="#{wine_dir}"
      CONFIG_DIR="#{config_dir}"

      if [[ "$1" == "--set-prefix" ]]; then
        echo "$2" > "$CONFIG_DIR/prefix"
        echo "Prefix set to: $2"
        exit 0
      fi

      # Resolve prefix: env > config > default
      if [[ -n "$WINEPREFIX" ]]; then
        PREFIX="$WINEPREFIX"
      elif [[ -f "$CONFIG_DIR/prefix" ]]; then
        PREFIX="$(cat "$CONFIG_DIR/prefix")"
      else
        PREFIX="$HOME/Bottles/DXMT"
      fi

      export WINEPREFIX="$PREFIX"
      # msync (Mach semaphore sync) — macOS-native, avoids esync audio thread
      # starvation that caused XAudio2 buffer underruns in UE5 games.
      export WINEESYNC=0
      export WINEMSYNC=1
      export WINE_DO_NOT_CREATE_DXGI_DEVICE_MANAGER=1
      # Use the bundled GStreamer plugins, with a registry separate from any
      # other GStreamer install on this Mac.
      unset GST_PLUGIN_PATH GST_PLUGIN_PATH_1_0 GST_PLUGIN_SYSTEM_PATH GST_PLUGIN_SYSTEM_PATH_1_0
      export GST_REGISTRY_1_0="$CONFIG_DIR/gstreamer-registry.x86_64.bin"

      exec "$WINE_DXMT_DIR/bin/wine" "$@"
    SCRIPT
    system "/bin/chmod", "+x", wrapper
    system "/bin/ln", "-sf", wrapper, "#{HOMEBREW_PREFIX}/bin/wine-dxmt"
  end

  uninstall delete: [
    "#{HOMEBREW_PREFIX}/bin/wine-dxmt",
    "/usr/local/bin/wine-dxmt", # created by versions before 11.23
    "#{ENV["HOME"]}/Wine/dxmt",
  ]

  zap trash: "#{ENV["HOME"]}/.config/wine-dxmt"

  caveats <<~EOS
    Wine DXMT installed to ~/Wine/dxmt/

    With existing prefix:
      wine-dxmt --set-prefix /path/to/your/prefix
      wine-dxmt your_game.exe
  EOS
end
