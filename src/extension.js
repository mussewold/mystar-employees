import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

Gio._promisify(Gio.Subprocess.prototype, 'communicate_utf8_async');

const MAX_RECENT = 15;
// The first one installed is used. The rest is what each needs before a command.
const TERMINALS = [
    // -u: a running Terminator would otherwise re-split the command.
    ['terminator', '-u', '-x'],
    ['ptyxis', '--'],
    ['kgx', '--'],
    ['gnome-terminal', '--'],
    ['konsole', '-e'],
    ['kitty'],
    ['alacritty', '-e'],
    ['xterm', '-e'],
];
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function findClaude() {
    // GNOME Shell's PATH often lacks ~/.local/bin, where the installer puts it.
    const local = GLib.build_filenamev([GLib.get_home_dir(), '.local', 'bin', 'claude']);
    return GLib.file_test(local, GLib.FileTest.IS_EXECUTABLE)
        ? local : GLib.find_program_in_path('claude');
}

function age(mtime) {
    const minutes = Math.floor((Date.now() / 1000 - mtime) / 60);
    if (minutes < 1)
        return 'now';
    if (minutes < 60)
        return `${minutes} min ago`;
    if (minutes < 60 * 24)
        return `${Math.floor(minutes / 60)} h ago`;
    return `${Math.floor(minutes / 60 / 24)} d ago`;
}

const Indicator = GObject.registerClass(
class MyStarEmployees extends PanelMenu.Button {
    _init(dir) {
        super._init(0.5, 'MyStar Employees');
        this._script = GLib.build_filenamev([dir, 'sessions.js']);
        this._file = Gio.File.new_for_path(GLib.build_filenamev(
            [GLib.get_user_config_dir(), 'mystar-employees.json']));
        this._cancellable = new Gio.Cancellable();
        this._sessions = [];
        this._loaded = false;
        this._error = null;
        this._editing = null;
        this._favorites = this._load();

        this.add_child(new St.Icon({
            icon_name: 'starred-symbolic',
            style_class: 'system-status-icon',
        }));

        this._search = new St.Entry({
            hint_text: 'Search sessions',
            can_focus: true,
            x_expand: true,
            style_class: 'mystar-search',
        });
        this._search.clutter_text.connect('text-changed', () => this._render());
        const searchItem = new PopupMenu.PopupBaseMenuItem({
            reactive: false, can_focus: false,
        });
        searchItem.add_child(this._search);
        this.menu.addMenuItem(searchItem);

        this._list = new PopupMenu.PopupMenuSection();
        this._scroll = new St.ScrollView({
            style_class: 'mystar-scroll',
            overlay_scrollbars: true,
        });
        this._scroll.set_policy(St.PolicyType.NEVER, St.PolicyType.AUTOMATIC);
        this._scroll.add_child(this._list.actor);
        const holder = new PopupMenu.PopupMenuSection();
        holder.actor.add_child(this._scroll);
        this.menu.addMenuItem(holder);
    }

    // Call after the panel has adopted the menu: its own handler moves the
    // keyboard focus on open, so ours has to run second.
    watchMenu() {
        this.menu.connect('open-state-changed', (_menu, open) => {
            if (!open)
                return;
            this._editing = null;
            this._search.set_text('');
            this._render();
            this._search.grab_key_focus();
            this._refresh().catch(e => {
                if (!this._cancellable.is_cancelled())
                    logError(e, 'MyStar Employees');
            });
        });
    }

    _load() {
        let bytes;
        try {
            [, bytes] = this._file.load_contents(null);
        } catch {
            return {};
        }
        try {
            const data = JSON.parse(new TextDecoder().decode(bytes));
            if (data && typeof data === 'object' && !Array.isArray(data))
                return data;
        } catch {}
        // Unreadable: set it aside so the next save does not destroy it.
        this._file.move(Gio.File.new_for_path(`${this._file.get_path()}.broken`),
            Gio.FileCopyFlags.OVERWRITE, null, null);
        return {};
    }

    _save() {
        try {
            this._file.get_parent().make_directory_with_parents(null);
        } catch {}
        try {
            this._file.replace_contents(
                new TextEncoder().encode(JSON.stringify(this._favorites, null, 2)),
                null, false, Gio.FileCreateFlags.PRIVATE, null);
        } catch (e) {
            Main.notifyError('MyStar Employees', `Could not save: ${e.message}`);
        }
    }

    async _refresh() {
        const proc = Gio.Subprocess.new(['gjs', '-m', this._script],
            Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
        this._reader = proc;
        const [out, err] = await proc.communicate_utf8_async(null, this._cancellable);
        this._loaded = true;
        if (proc.get_successful()) {
            this._sessions = JSON.parse(out);
            this._error = null;
        } else {
            this._error = 'Could not read sessions';
            console.error(`MyStar Employees: ${err}`);
        }
        // Do not wipe a name that is being typed.
        if (!this._editing)
            this._render();
    }

    _render() {
        this._list.removeAll();
        const query = this._search.get_text().trim().toLowerCase();
        const matches = s => `${s.name ?? ''} ${s.title} ${s.cwd}`.toLowerCase().includes(query);
        const byId = new Map(this._sessions.map(s => [s.id, s]));

        const favorites = Object.entries(this._favorites)
            .map(([id, saved]) => ({
                ...saved, ...byId.get(id), id, name: saved.name,
                missing: this._loaded && !this._error && !byId.has(id),
            }))
            .filter(matches);
        const recent = this._sessions
            .filter(s => !(s.id in this._favorites) && matches(s))
            .slice(0, MAX_RECENT);

        this._list.addMenuItem(new PopupMenu.PopupSeparatorMenuItem('Favorites'));
        for (const s of favorites)
            this._addRow(s, true);
        if (!favorites.length)
            this._addNote(query ? 'No matches' : 'Click a star below to add one');

        this._list.addMenuItem(new PopupMenu.PopupSeparatorMenuItem('Recent'));
        for (const s of recent)
            this._addRow(s, false);
        if (this._error)
            this._addNote(this._error);
        else if (!recent.length)
            this._addNote(this._loaded ? 'No matches' : 'Loading…');
    }

    _addNote(text) {
        this._list.addMenuItem(new PopupMenu.PopupMenuItem(text, {reactive: false}));
    }

    _addRow(session, starred) {
        if (this._editing === session.id) {
            this._addEditor(session);
            return;
        }
        const item = new PopupMenu.PopupBaseMenuItem();
        const text = new St.BoxLayout({vertical: true, x_expand: true});
        text.add_child(new St.Label({
            text: session.name || session.title,
            style_class: 'mystar-title',
        }));
        const folder = session.cwd.replace(GLib.get_home_dir(), '~');
        const state = session.missing ? 'deleted'
            : session.running ? 'open now'
                : session.mtime ? age(session.mtime) : '';
        text.add_child(new St.Label({
            text: state ? `${folder} · ${state}` : folder,
            style_class: 'mystar-detail',
        }));
        item.add_child(text);

        if (starred) {
            item.add_child(this._button('document-edit-symbolic', 'Rename', () => {
                this._editing = session.id;
                this._render();
            }));
        }
        item.add_child(this._button(
            starred ? 'starred-symbolic' : 'non-starred-symbolic',
            starred ? 'Remove from favorites' : 'Add to favorites',
            () => this._toggle(session, starred)));
        item.connect('activate', () => {
            this.menu.close();
            this._open(session);
        });
        this._list.addMenuItem(item);
    }

    _button(icon, name, callback) {
        const button = new St.Button({
            style_class: 'mystar-button',
            child: new St.Icon({icon_name: icon, style_class: 'popup-menu-icon'}),
            accessible_name: name,
            can_focus: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        button.connect('clicked', callback);
        return button;
    }

    _addEditor(session) {
        const item = new PopupMenu.PopupBaseMenuItem({activate: false, can_focus: false});
        const entry = new St.Entry({
            text: session.name || session.title,
            can_focus: true,
            x_expand: true,
            style_class: 'mystar-search',
        });
        // Escape closes the whole menu (GNOME handles it), which drops the edit.
        entry.clutter_text.connect('activate', () => {
            // An empty name goes back to Claude's own title.
            this._favorites[session.id].name = entry.get_text().trim();
            this._save();
            this._editing = null;
            this._render();
            this._search.grab_key_focus();
        });
        item.add_child(entry);
        this._list.addMenuItem(item);
        entry.grab_key_focus();
        entry.clutter_text.set_selection(0, -1);
    }

    _toggle(session, starred) {
        if (starred)
            delete this._favorites[session.id];
        else
            this._favorites[session.id] = {name: '', title: session.title, cwd: session.cwd};
        this._save();
        this._render();
        this._search.grab_key_focus();
    }

    _open(session) {
        const name = session.name || session.title;
        if (session.missing) {
            Main.notify(name, 'This session no longer exists on this PC.');
            return;
        }
        if (session.running) {
            Main.notify(name, 'This session is already open in another window.');
            return;
        }
        if (!UUID.test(session.id) || !GLib.file_test(session.cwd, GLib.FileTest.IS_DIR)) {
            Main.notify(name, `Folder not found: ${session.cwd}`);
            return;
        }
        const claude = findClaude();
        const terminal = TERMINALS.find(([program]) => GLib.find_program_in_path(program));
        if (!claude || !terminal) {
            Main.notifyError(name, claude
                ? 'No supported terminal found.' : 'Claude Code is not installed.');
            return;
        }
        try {
            // Values are passed as arguments, never pasted into the shell command.
            Gio.Subprocess.new([
                ...terminal, 'bash', '-c', 'cd "$1" && "$0" --resume "$2"; exec bash',
                claude, session.cwd, session.id,
            ], Gio.SubprocessFlags.NONE);
        } catch (e) {
            Main.notifyError(name, e.message);
        }
    }

    destroy() {
        this._cancellable.cancel();
        this._reader?.force_exit();
        super.destroy();
    }
});

export default class MyStarEmployeesExtension extends Extension {
    enable() {
        this._indicator = new Indicator(this.path);
        Main.panel.addToStatusArea(this.uuid, this._indicator);
        this._indicator.watchMenu();
    }

    disable() {
        this._indicator?.destroy();
        this._indicator = null;
    }
}
