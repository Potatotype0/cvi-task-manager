# pCloud: one company connection + files on tasks

Status: approved by the owner 2026-12-09 ("ok lets do the a").

## Why
Givers want to point a worker at the exact drawings (Revit, CAD, Blender, PSD, PPTX, PDF, Excel…),
not just a folder. And employees should not need their own pCloud sign-in: being signed in to
CVI Tasks must be enough to browse.

## Goals
- Pick several files, from several folders, of any type, plus (optionally) one folder, for a task.
- The worker sees the chosen files on the task: type badge, size, P:\ path (Copy), Download.
- Nobody but the admin ever signs in to pCloud. The pCloud key never reaches an employee's browser.

## Non-goals / anti-goals
- No uploading, renaming or deleting in pCloud (the pCloud app has no write access).
- No file previews inside the app (Download or open from P: instead).
- The key must never sit in a table employees can read (option C, rejected).

## Approaches considered
- **A. One company connection on the server (chosen).** Admin connects once; an Edge Function holds
  the key and browses / makes download links for any signed-in, active person.
- B. A share link per project folder: no server, but manual work for 66+ projects and the links are public.
- C. Key in the database for all: rejected, every browser would hold a key to the whole account.

## Decisions
- `pcloud_config` (one row): token, host, top folder id + its P: path. RLS on, **no policies, no grants**:
  only the Edge Function (service role) reads it. Admin writes through `admin_set_pcloud(token, host)`,
  `admin_set_pcloud_top(folder_id, path)`, `admin_disconnect_pcloud()`. Everyone reads only
  `pcloud_status()` (connected?, top path, when).
- Top folder: starts as the whole pCloud; the admin can make any folder the top from the picker
  (Claude's call, owner didn't choose a folder). Browsing and downloads outside the top are refused
  by walking a folder's parents up to the top.
- `task_pcloud_files`: task, pCloud file id, name, P: path, ext, size, who added. Seen by whoever can
  see the task; added / removed by whoever can manage it (giver, managers), same as the folder.
- Edge Function `pcloud`: needs a signed-in active profile. Actions `list {folderid}` and
  `link {fileid}` (a short-lived download link).
- Picker: tick boxes on files, ticks kept across folders, a tray of chosen files; "Choose this folder"
  still works. Admin sees Connect / Make this the top folder / Disconnect; others see
  "ask the admin to connect pCloud" until it is connected.
- File types recognised in groups: Revit, CAD, 3D (Blender, FBX, OBJ, SketchUp, Rhino, Max, IFC,
  Navisworks, Lumion, Twinmotion), design (PSD, AI, INDD), PDF, slides, sheets, docs, images,
  video, archives.

## Owner steps
1. Run `0021_pcloud_company.sql` on staging, then live.
2. Deploy the `pcloud` Edge Function (JWT verification ON).
3. As admin: Choose from pCloud → Connect company pCloud (once).
