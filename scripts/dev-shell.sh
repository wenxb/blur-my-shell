#!/bin/sh

set -eu

uuid=$1
mode=${2:-auto}
repo_root=$(pwd)
profile_root="$repo_root/build/dev-profile"
extension_dir="$profile_root/data/gnome-shell/extensions/$uuid"

if [ "$mode" = "auto" ]; then
    if [ -z "${WAYLAND_DISPLAY:-}${DISPLAY:-}" ]; then
        mode=native
    elif gnome-shell --help 2>&1 | grep -q -- '--devkit'; then
        mode=devkit
    else
        mode=nested
    fi
fi

case "$mode" in
    native) set -- --wayland --display-server ;;
    devkit)
        if [ ! -x /usr/libexec/mutter-devkit ] && ! command -v mutter-devkit >/dev/null 2>&1; then
            echo "Error: /usr/libexec/mutter-devkit is missing, so 'gnome-shell --devkit' cannot open a window." >&2
            echo "Install it first (Ubuntu/Debian: sudo apt install mutter-dev-bin), then re-run 'make dev-shell'." >&2
            exit 1
        fi
        set -- --devkit
        ;;
    nested) set -- --nested --wayland ;;
    *) echo "Invalid mode. Use auto, native or devkit/nested." >&2; exit 1 ;;
esac

export XDG_CONFIG_HOME="$profile_root/config"
export XDG_CACHE_HOME="$profile_root/cache"
export XDG_DATA_HOME="$profile_root/data"
export XDG_STATE_HOME="$profile_root/state"
export GSETTINGS_BACKEND=keyfile

first_run=0
if [ ! -f "$profile_root/.initialized" ]; then
    first_run=1
fi

mkdir -p "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME" "$XDG_STATE_HOME" \
    "$XDG_DATA_HOME/applications" "$extension_dir/schemas"

# Symlink JS/GLSL sources directly so edits apply immediately on restart.
for entry in "$repo_root"/src/*; do
    name=$(basename "$entry")
    if [ "$name" = "styles" ]; then
        continue
    fi
    ln -sfn "$entry" "$extension_dir/$name"
done

cp -f "$repo_root/build/stylesheet.css" "$extension_dir/stylesheet.css"
cp -f "$repo_root/build/metadata.json" "$extension_dir/metadata.json"
cp -f "$repo_root/build/resources.gresource" "$extension_dir/resources.gresource"
cp -f "$repo_root/schemas/org.gnome.shell.extensions.blur-my-shell.gschema.xml" \
    "$extension_dir/schemas/"
glib-compile-schemas "$extension_dir/schemas"

if [ "$first_run" -eq 1 ]; then
    cat > "$XDG_DATA_HOME/applications/blur-my-shell-settings.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Blur my Shell Settings
Icon=org.gnome.Shell.Extensions
Exec=gnome-extensions prefs $uuid
Terminal=false
EOF
    gsettings set org.gnome.shell favorite-apps "$(gsettings get org.gnome.shell favorite-apps \
        | sed "s/\[/['blur-my-shell-settings.desktop', /")"
    gsettings set org.gnome.shell welcome-dialog-last-shown-version 999
    gsettings set org.gnome.shell development-tools true
    gsettings --schemadir "$extension_dir/schemas" set org.gnome.shell.extensions.blur-my-shell debug true
    gsettings set org.gnome.shell enabled-extensions "['$uuid']"
    touch "$profile_root/.initialized"
fi

if [ "$mode" != "native" ]; then
    export MUTTER_DEBUG_DUMMY_MODE_SPECS="${DEV_SHELL_RES:-1500x1000}"
    export MUTTER_DEBUG_DUMMY_MONITOR_SCALES="${DEV_SHELL_SCALE:-1}"
fi

dbus-run-session -- sh scripts/test-shell-session.sh "$uuid" "$@"
