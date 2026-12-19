# ⭐ MyStar Employees

**Keep your best Claude Code sessions one click away in the GNOME top bar.**

![GNOME Shell 46](https://img.shields.io/badge/GNOME_Shell-46-4A86CF?logo=gnome&logoColor=white)
![MIT License](https://img.shields.io/badge/license-MIT-green)

<img src="docs/screenshots/menu.png" width="420" alt="The MyStar Employees menu: three starred sessions named Frontend lead, Payments engineer and Code reviewer, with recent sessions below">

## The idea

After a while, a good Claude Code session is like a good employee. It knows the
project, remembers the decisions you made, and you don't have to explain
everything again.

But sessions are easy to lose. They end up in a long list, across many folders,
with titles you don't recognize.

MyStar Employees treats the good ones like your team. Star a session, give it a
job title such as "Payments engineer", and call it back to work when you need it.

## What it does

- **Star** the sessions you want to keep at hand.
- **Rename** them to something you'll recognize.
- **Search** by name, title or folder.
- **Resume** with one click: a terminal opens in the right folder and the
  conversation continues.
- **See what's recent**: your latest 15 unstarred sessions, from every project.
- **See what's open**: a session that's already running is marked "open now".

| Search | Rename |
|---|---|
| <img src="docs/screenshots/search.png" width="360" alt="Searching for api shows only the matching sessions"> | <img src="docs/screenshots/rename.png" width="360" alt="Editing the name of a starred session in the menu"> |

## Requirements

- GNOME Shell 46
- [Claude Code](https://code.claude.com)
- One of these terminals. The first one found, in this order, is used:
  Terminator, Ptyxis, GNOME Console, GNOME Terminal, Konsole, kitty, Alacritty, xterm

Tested with Terminator and GNOME Terminal.

## Install

```sh
git clone https://github.com/mussewold/mystar-employees.git
cd mystar-employees
gnome-extensions pack src --extra-source=sessions.js --extra-source=../LICENSE --force
gnome-extensions install --force mystar-employees@mussewold.github.io.shell-extension.zip
```

Log out and back in, then turn it on:

```sh
gnome-extensions enable mystar-employees@mussewold.github.io
```

## How to use it

| To do this | Do this |
|---|---|
| Open the menu | Click the star in the top bar |
| Add or remove a favorite | Click the star next to a session |
| Rename a favorite | Click the pencil, type a name, press Enter |
| Go back to the original title | Rename it to nothing and press Enter |
| Resume a session | Click it |

> [!TIP]
> Claude Code deletes old sessions after 30 days by default, starred or not. To
> keep them longer, set `"cleanupPeriodDays": 365` in `~/.claude/settings.json`.

## Privacy

Everything stays on your computer. The extension only reads Claude Code's
session files in `~/.claude`, never changes them, and makes no network requests.
Your favorites are saved in `~/.config/mystar-employees.json`.

## Project structure

```
mystar-employees/
├── src/                  The extension itself
│   ├── extension.js      Top bar button and menu
│   ├── sessions.js       Finds your Claude Code sessions
│   ├── stylesheet.css    Look of the menu
│   └── metadata.json     Name, ID and supported GNOME version
├── docs/screenshots/     Images for this page
├── LICENSE
└── README.md
```

`sessions.js` runs as a separate process, so large session files can't freeze
the desktop.

## Problems or ideas?

[Open an issue](https://github.com/mussewold/mystar-employees/issues).

## License

[MIT](LICENSE)

This is an unofficial project, not affiliated with or endorsed by Anthropic.
