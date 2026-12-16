# Media Picker 2.2

A self-contained, zero-dependency file explorer and media library modal built with vanilla JavaScript and CSS, backed by a lightweight PHP REST endpoint (`api.php`).

## Features

- **Full File Explorer UI:** Breadcrumb address bar, back/forward/up navigation history, live folder search, collapsible sidebar folder tree, and grid/list view toggles.
- **Drag-and-Drop Everywhere:** Drag files from your desktop into the main canvas or sidebar dropzone to upload with parallel progress queues (`MAX_PARALLEL_UPLOADS = 3`), or drag existing files onto folders/breadcrumbs to move them.
- **File Management:** Create folders, rename files/folders, duplicate files, move across directories, copy full URLs, and delete items with confirmation prompts.
- **Built-in Preview Drawer:** Slide-over inspection panel supporting images (with transparency checkerboard), HTML5 video/audio players, PDF iframes, plain text/CSV previews, dimensions, file size, and direct URL copying.
- **Self-Contained Styling:** Zero external stylesheet dependencies. Automatically adapts between dark mode (default) and light mode via `:root[data-theme="light"]`, featuring translucent blurred panels (`backdrop-filter`) and brand gradient highlights.
- **Dual Integration Modes:** Trigger via Promise-based JavaScript API (`MediaPicker.open()`) or zero-JS declarative HTML `data-*` attributes.
- **Accessible:** Full keyboard navigation (roving tabindex, arrow keys, `Ctrl/Cmd+A`, `Delete`, `Escape`), focus trapping, and ARIA roles.

---

## File Structure

Keep `media-picker.js` and `api.php` in the **same directory**—`media-picker.js` automatically resolves `api.php` relative to its own script URL.

```text
/assets/media-picker/
├── api.php            # Backend REST & upload handler
├── media-picker.css   # Self-contained styles & theme tokens
└── media-picker.js    # Frontend modal logic

```

---

## Quick Start

### 1. Include the Assets

```html
<link rel="stylesheet" href="/assets/media-picker/media-picker.css">
<script src="/assets/media-picker/media-picker.js" defer></script>

```

### 2. Trigger via HTML Attributes (No JS Required)

Add `data-media-picker` to any button to populate an `<input>` and optional `<img>` preview on selection:

```html
<input type="text" id="cover-url" name="cover_url" readonly>
<img id="cover-preview" src="" alt="Cover preview" hidden>

<button
  type="button"
  data-media-picker
  data-mp-accept="image"
  data-mp-folder="covers"
  data-mp-target="#cover-url"
  data-mp-preview="#cover-preview"
  data-mp-title="Select Cover Image"
  data-mp-confirm-label="Use Image">
  Choose Cover
</button>

```

### 3. Trigger via JavaScript API

`MediaPicker.open()` returns a `Promise` that resolves to an array of selected file objects, or `null` if the user cancels/closes the modal.

```javascript
document.getElementById('pick-btn').addEventListener('click', async () => {
  const files = await MediaPicker.open({
    multiple: true,
    accept: ['image', 'video'],
    folder: 'campaigns/2026',
    title: 'Select Campaign Media',
    confirmLabel: 'Insert Media'
  });

  if (!files) {
    console.log('Picker dismissed');
    return;
  }

  files.forEach(file => {
    console.log(file.name, file.url, file.fullUrl, file.size);
  });
});

```

---

## Configuration Options

Pass these keys to `MediaPicker.open(options)` or use their `data-mp-*` equivalents on a trigger element:

| JS Option | HTML Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `multiple` | `data-mp-multiple` | `boolean` | `false` | Allow selecting multiple files at once (`Shift`/`Ctrl`/`Cmd` + click or checkboxes). |
| `accept` | `data-mp-accept` | `string | string[]` | `null` | Restrict selectable files by category (`image`, `video`, `audio`, `document`, `archive`), MIME (`image/*`, `application/pdf`), or extension (`.png`, `.mp4`). |
| `folder` | `data-mp-folder` | `string` | `""` | Initial subfolder path to open (e.g. `"products/shoes"`). |
| `title` | `data-mp-title` | `string` | `"Media library"` | Modal header title. |
| `confirmLabel` | `data-mp-confirm-label` | `string` | `"Select"` | Primary action button text in the footer. |
| `allowUpload` | `data-mp-allow-upload` | `boolean` | `true` | Show/enable upload buttons and drag-and-drop uploads. |
| `allowManage` | `data-mp-allow-manage` | `boolean` | `true` | Show/enable creating folders, renaming, duplicating, moving, and deleting items. |
| `onSelect` | — | `function(files)` | `null` | Callback fired when files are confirmed. |
| `onCancel` | — | `function()` | `null` | Callback fired when the modal is closed without selecting. |
| — | `data-mp-target` | `string` (selector) | — | Input element selector whose `.value` receives `files[0].url`. |
| — | `data-mp-preview` | `string` (selector) | — | `<img>` element selector updated with `files[0].url` when an image is chosen. |

---

## Returned File Object

Each item in the resolved `files` array has the following structure:

```json
{
  "name": "hero-banner.webp",
  "path": "campaigns/hero-banner.webp",
  "folder": "campaigns",
  "url": "/uploads/campaigns/hero-banner.webp",
  "fullUrl": "[https://example.com/uploads/campaigns/hero-banner.webp](https://example.com/uploads/campaigns/hero-banner.webp)",
  "type": "image",
  "ext": "webp",
  "mime": "image/webp",
  "size": 184320,
  "width": 1920,
  "height": 1080,
  "modified": 1797436800
}

```

---

## Methods & Events

### Public Methods

* `MediaPicker.open(options)` — Opens the modal and returns a `Promise<File[] | null>`.
* `MediaPicker.close()` — Programmatically closes the modal (resolves as cancelled).
* `MediaPicker.destroy()` — Unmounts the modal DOM node, cancels active uploads, and cleans up listeners.
* `MediaPicker.on(event, handler)` / `MediaPicker.off(event, handler)` — Subscribe or unsubscribe to lifecycle events.

### Events

Events are emitted both via `MediaPicker.on(name, fn)` and as `CustomEvent`s on `document` prefixed with `mediapicker:` (e.g., `mediapicker:select`):

| Event | `detail` Payload | Description |
| --- | --- | --- |
| `open` | `{ options }` | Modal opened. |
| `select` | `{ files, trigger? }` | User confirmed file selection. |
| `cancel` | `{}` | User closed/cancelled without selecting. |
| `close` | `{ selected: boolean }` | Modal finished closing. |
| `upload` | `{ file }` | Individual file finished uploading. |
| `error` | `{ error }` | API or network error occurred while loading. |

---

## Theming & Customization

`media-picker.css` is completely self-contained and scopes all design tokens under `.mp-root`:

* **Dark / Light Mode:** Defaults to dark mode. Toggle light mode by setting `data-theme="light"` on the `<html>` element (`<html data-theme="light">`).
* **Brand Tokens:** Override the brand variables on `.mp-root` to re-skin accents, active folder states, selection borders, and primary buttons:

```css
.mp-root {
  --brand-primary: #4F46E5;
  --brand-secondary: #D92D4F;
  --brand-gradient: linear-gradient(135deg, var(--brand-primary), var(--brand-secondary));
}

```

---

## Backend API Contract (`api.php`)

`media-picker.js` communicates with `api.php` using same-origin credentials and an `X-CSRF-Token` header on mutating requests. All responses return `{ "ok": true, "data": ... }` or `{ "ok": false, "error": { "code": "...", "message": "..." } }`.

| Method | Query `?action=` | Payload / Params | Expected `data` Response |
| --- | --- | --- | --- |
| `GET` | `init` | — | `{ csrf, maxUploads, maxFileSize, types }` |
| `GET` | `tree` | — | `{ children: [{ name, path, children }] }` |
| `GET` | `list` | `?path=` | `{ path, folders, files, truncated }` |
| `GET` | `search` | `?q=&path=` | `{ path, folders, files, truncated }` |
| `POST` | `upload` | `FormData` (`folder`, `files[]`) | `{ uploaded: [...] }` |
| `POST` | `create_folder` | `{ path, name }` | `{ item: { name, path, folder, items, modified } }` |
| `PATCH` | `rename_file` | `{ path, name }` | `{ item }` |
| `PATCH` | `rename_folder` | `{ path, name }` | `{ item }` |
| `PATCH` | `move` | `{ paths: [], destination }` | `{ moved: [{ from, to }] }` |
| `DELETE` | `delete_file` | `{ paths: [] }` | `{ deleted: [] }` |
| `DELETE` | `delete_folder` | `{ path, recursive: true }` | `{ deleted }` |

```
