#!/usr/bin/gjs -m
// Print the user's own Claude Code sessions as JSON, newest first. Read-only.
// Runs as its own process so that reading large files cannot freeze GNOME Shell.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {programArgs} from 'system';

const HEAD_LINES = 200;
const decoder = new TextDecoder();

function read(path) {
    return decoder.decode(GLib.file_get_contents(path)[1]);
}

function list(path) {
    const names = [];
    try {
        const children = Gio.File.new_for_path(path).enumerate_children(
            'standard::name', Gio.FileQueryInfoFlags.NONE, null);
        let info;
        while ((info = children.next_file(null)))
            names.push(info.get_name());
        children.close(null);
    } catch {
        return names;
    }
    return names;
}

function findRunning(claudeDir) {
    const ids = new Set();
    for (const name of list(`${claudeDir}/sessions`)) {
        if (!name.endsWith('.json'))
            continue;
        try {
            const info = JSON.parse(read(`${claudeDir}/sessions/${name}`));
            if (read(`/proc/${parseInt(info.pid)}/cmdline`).includes('claude'))
                ids.add(info.sessionId);
        } catch {
            continue;
        }
    }
    return ids;
}

function promptText(record) {
    let content = record.message?.content;
    if (Array.isArray(content))
        content = content.find(block => block?.type === 'text')?.text;
    if (typeof content !== 'string' || !content.trim() || content.trimStart().startsWith('<'))
        return null;
    return [...content.trim().replace(/\s+/g, ' ')].slice(0, 80).join('');
}

function* splitLines(text) {
    let start = 0;
    while (start < text.length) {
        let end = text.indexOf('\n', start);
        if (end < 0)
            end = text.length;
        yield text.slice(start, end);
        start = end + 1;
    }
}

// Returns null if a script started the session or it has no prompt.
function readSession(path, folder, id) {
    let cwd, firstCwd, prompt, customTitle, aiTitle;
    let number = 0;
    for (const line of splitLines(read(path))) {
        if (number++ >= HEAD_LINES && !line.slice(0, 200).includes('-title"'))
            continue;
        let record;
        try {
            record = JSON.parse(line);
        } catch {
            continue;
        }
        if (!record || typeof record !== 'object')
            continue;
        if (String(record.entrypoint ?? '').startsWith('sdk'))
            return null;
        customTitle = record.customTitle || customTitle;
        aiTitle = record.aiTitle || aiTitle;
        if (record.cwd) {
            firstCwd ??= record.cwd;
            // --resume only finds a session from the folder it is filed under.
            if (!cwd && record.cwd.replace(/[^A-Za-z0-9]/gu, '-') === folder)
                cwd = record.cwd;
        }
        if (!prompt && record.type === 'user' && !record.isMeta)
            prompt = promptText(record);
    }
    const title = customTitle || aiTitle || prompt;
    if (!title || !firstCwd)
        return null;
    const mtime = Gio.File.new_for_path(path)
        .query_info('time::modified', Gio.FileQueryInfoFlags.NONE, null)
        .get_attribute_uint64('time::modified');
    return {id, title, cwd: cwd ?? firstCwd, mtime};
}

const claudeDir = programArgs[0] ?? `${GLib.get_home_dir()}/.claude`;
const running = findRunning(claudeDir);
const sessions = [];
for (const folder of list(`${claudeDir}/projects`)) {
    for (const name of list(`${claudeDir}/projects/${folder}`)) {
        if (!name.endsWith('.jsonl'))
            continue;
        const id = name.slice(0, -'.jsonl'.length);
        try {
            const session = readSession(`${claudeDir}/projects/${folder}/${name}`, folder, id);
            if (session)
                sessions.push({...session, running: running.has(id)});
        } catch {
            continue;
        }
    }
}
sessions.sort((a, b) => b.mtime - a.mtime);
print(JSON.stringify(sessions));
