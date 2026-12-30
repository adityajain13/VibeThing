'use strict';

const { invoke } = window.__TAURI__.core;
const here = window.__TAURI__.window.getCurrentWindow();
const el = (id) => document.getElementById(id);
const PARTS = ['choose', 'remove', 'working', 'done', 'failed'];
let folder = '';
let busy = false;
let updating = false;
let version = '';
let retry = 'choose';
let deleteSettings = false;
const STAYS = el('remove_lead').textContent;

function showFolder({ folder: path, asks }) {
  folder = path;
  el('asks').hidden = !asks;
  el('folder').textContent = path;
  el('folder').title = path;
}

function show(id) {
  for (const part of PARTS) el(part).hidden = part !== id;
}

function working(title) {
  el('working_title').textContent = title;
  show('working');
}

function failed(title, why, again) {
  el('failed_title').textContent = title;
  el('failed_text').textContent = String(why);
  retry = again;
  show('failed');
  el('failed_retry').focus();
}

const leave = () => busy || invoke('finish', { open: null });

el('hide').onclick = () => here.minimize();
el('close').onclick = leave;
el('leave').onclick = leave;
el('keep').onclick = leave;
el('failed_close').onclick = leave;
el('failed_retry').onclick = () => show(retry);
el('open').onclick = () => invoke('finish', { open: folder });
addEventListener('keydown', (e) => e.key === 'Escape' && leave());
addEventListener('contextmenu', (e) => e.preventDefault());

el('change').onclick = async () => {
  const picked = await invoke('pick_folder', { now: folder });
  if (picked) showFolder(picked);
};

el('choose').onsubmit = async (e) => {
  e.preventDefault();
  busy = true;
  working(updating ? 'Updating VibeThing' : 'Installing VibeThing');
  try {
    const choices = { folder, start_menu: el('start_menu').checked, desktop: el('desktop').checked };
    await invoke('install', { choices });
    el('done_title').textContent = updating ? 'VibeThing is updated' : 'VibeThing is installed';
    el('done_lead').textContent = `VibeThing ${version} is ready to open.`;
    el('open').hidden = false;
    show('done');
    el('open').focus();
  } catch (why) {
    failed(updating ? 'Could not update VibeThing' : 'Could not install VibeThing', why, 'choose');
  }
  busy = false;
};

// The settings go only when it is asked for: the box, and then a button that says so.
el('delete_settings').onchange = () => {
  deleteSettings = el('delete_settings').checked;
  el('danger').hidden = !deleteSettings;
  el('remove_lead').textContent = deleteSettings ? 'This takes VibeThing and its settings off this PC.' : STAYS;
  el('remove_go').textContent = deleteSettings ? 'Uninstall and delete settings' : 'Uninstall';
  el('remove_go').className = deleteSettings ? 'bad' : 'main';
};

el('remove').onsubmit = async (e) => {
  e.preventDefault();
  busy = true;
  working('Uninstalling VibeThing');
  try {
    await invoke('uninstall', { deleteSettings });
    el('done_title').textContent = 'VibeThing is uninstalled';
    el('done_lead').textContent = deleteSettings
      ? 'VibeThing and its settings are gone from this PC.'
      : 'Your settings are still on this PC. Install VibeThing again to go on with them.';
    el('open').hidden = true;
    show('done');
    el('leave').focus();
  } catch (why) {
    failed('Could not uninstall VibeThing', why, 'remove');
  }
  busy = false;
};

invoke('facts').then((f) => {
  version = f.version;
  showFolder(f.folder);
  el('start_menu').checked = f.start_menu;
  el('desktop').checked = f.desktop;
  el('version').textContent = `Version ${f.version}`;
  if (f.uninstaller) {
    el('working_title').textContent = 'Uninstalling VibeThing';
    el('done_title').textContent = 'VibeThing is uninstalled';
    el('open').hidden = true;
    show('remove');
    el('keep').focus();
    return;
  }
  show('choose');
  if (f.installed) {
    updating = true;
    el('choose_title').textContent = `Update to ${f.version}`;
    el('lead').textContent = 'You have VibeThing already. This updates it and keeps your settings.';
    el('go').textContent = 'Update';
  }
  el('go').focus();
});
