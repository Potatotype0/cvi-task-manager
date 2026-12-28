# New project with its pCloud folder and tracker row (ProjectNamer inside CVI Tasks)

Approved by the owner in chat, 2026-12-28 ("Build it this way").

**Why:** a manager starts a project from the phone or the website, with no office PC on.
**Not included:** Clean up Tracker, Refresh Activity, Upgrade Tracker, Site plans. They stay in ProjectNamer, which keeps working next to the app.
**Never:** delete, rename or overwrite anything in a project folder; touch the tracker without a backup; let employees use it.

## Approaches
1. **The server does it in pCloud (picked).** Works from any phone. The tracker becomes the first existing file the app may overwrite.
2. The app sends the job to ProjectNamer on an office PC. Reuses its code, does nothing while that PC is off.

## Rules, same as ProjectNamer (`C:\Users\cviar\ProjectNamer\project_namer.py`)
- Folder `NNN-SEC-ABC-FULL NAME`, upper case, without `< > : " / \ | ? *`, no dot or space at the end.
- Sections: Residential, Residential Villas, Residential Farms, Commercial, Industrial, Services, Mosques and Hussainiyas; each goes in its own category folder, found by name.
- Number 1-999, suggested = lowest free. Code 1-4 letters or digits, suggested from the name. City required.
- Same name, similar name (85%) or used code: warn, create only after the person confirms.
- Small project: full structure, `SUP\SOW\<folder name>.xlsx`, observation log, site report, material schedule. Big: the empty folder only.
- Component: `NN-SEC-FULL NAME` in any project folder, full structure, SOW with its own name. Not in the tracker, not a project in the app.
- Tracker row: No. as text, name as typed, plain category, city, "Not Started", folder path as a link, today; in number order; dropdowns, filter and Summary cities kept up.

## Where the app differs, on purpose
- A used number is refused, not only warned about (this is how 97 was used twice). Any folder starting `NNN-` counts, even `097-NIC-…`.
- No category folder: refused, not created in the base folder.
- Summary cities: `BAGHDAD` and `baghdad` are one line (COUNTIF counts them together already).

## How
- Master folder `P:\CVI\#1 Projects Organizing Template\CVI Tasks - project template\`: `Structure\` (copied whole) and `SOW_TEMPLATE.xlsx`. After copying, the result is compared with the master and anything missing is added.
- One row per folder in `project_folders` (0053). Only the server writes it. An interrupted job can be finished from the app; every step can run twice safely.
- Tracker: skipped while Excel's `~$` file is younger than 24 hours; copied to `_TrackerBackups` first; the new file is checked before upload; not uploaded if the tracker changed meanwhile. Rows wait in the app. For 7 days a written row is checked and put back (at most 3 times) if Excel erased it, as long as the project and folder still exist.
- The workbook is edited as XML, only the parts that change. ExcelJS was tried and duplicates the dropdown ranges.
