# ITKDraw Board

ITKDraw Board is a local-first architecture and teaching canvas built with React,
TypeScript, Vite, and Excalidraw. The desktop shell uses Tauri 2 and the native
macOS WebView; it does not bundle Chromium.

The existing Excalidraw canvas and local icon libraries remain the application
frontend. Create and switch between independent pages using the page dropdown.
**Manage** shows searchable page thumbnails, drag-to-reorder and keyboard-accessible move
buttons, duplication, and page trash. The delete button moves the current page
to trash; restore it there or explicitly delete it permanently. Trash has no
automatic expiry. Rename the current page in its name field.

Pages and drawings are saved locally in the browser or desktop WebView's IndexedDB.
Existing single-board data is preserved as the first page. Local storage is tied
to the browser or WebView, is not synced, and can be lost when browser data is
cleared. Avoid editing the same board in multiple tabs at the same time.

For GitHub Pages, set **Settings → Pages → Build and deployment → Source** to
**GitHub Actions**. The deployment workflow builds the app on pushes to `main`;
publishing the repository root directly serves unbuilt source and will not work.

Use **Icons** and **Templates** beside the drawing toolbar to open the left-side
library. Hover over the compact toolbar icons to see their names.
Select **Icons** to browse the bundled collections, search or
filter them, and click an icon or drag it onto the current page. Use **Show
more icons** to browse beyond the first results. Search understands common
aliases and ranks exact names and close matches ahead of related results. Star an entry for **Favorites**; **Recently used** tracks insertions.
Searching for VPC puts the primary AWS virtual private cloud icon first.
Both lists are stored locally in the browser or desktop WebView.
Select the desired objects on the canvas, then in **Templates → My architecture templates**
enter a name and choose **Save selection as template**. Bound text and selected
frame contents are included; select connectors too if you want to keep them.
Alternatively, save the entire current page. Select a saved template and click or
drag a copy onto any page. Your saved diagrams also appear with previews under
**Start a diagram**. To replace a saved template with an updated selection, choose
it in **My architecture templates** and select **Update from selection**; existing
copies on pages do not change. Starter and architecture templates
can also be clicked or dragged onto the canvas. Templates include embedded images and are
stored in the same local IndexedDB as the pages. They are not synced; deleting a
template does not affect drawings already inserted.
Newly inserted icons include an editable name beneath the artwork, grouped
with it so they move together. Editable icon names use Cascadia Code by default.
Drag an icon's connection handle to empty canvas to choose the next icon from
the nearby searchable picker, or keep the same icon. Double-click an icon to
replace it while keeping its connected arrows.
New pages start with a black canvas and white stroke; existing pages retain
their saved settings. Icons that already contain their name do not
receive a duplicate label. Existing drawings are not changed.
The arrowhead controls show separate grids of available styles for the start
and end of an arrow. When you select the arrow tool, new arrows default to an
elbow shape, a flat start, and a filled triangle end; each can be changed.
Select a curved arrow and choose **Shape curve** to drag its points and segment
handles; choose **Done shaping** or press Escape to finish.
Select an individual shape and choose **Connect to shape** in its properties,
then drag from it to another shape to use Excalidraw's native bound arrows.
Select a shape or image and click a connection handle to create a connected copy
in that direction. Drag a handle onto another item to snap to its midpoint, or
onto empty canvas to position a copy with the same content and style. Select a
connected rectangle and use **Replace with icon** to choose an icon while
retaining its connections. Use the arrow's
properties to switch between elbow and curved styles.
Select text to apply editable title, heading, body, or code styles from the
text toolbar. These presets do not add rich-text formatting.
Use **Code block** in the toolbar to paste or write code and choose its language.
Select the block and choose **Edit code block** to change or copy the original
text, including indentation. Blocks are stored with the page and can be copied
into templates; code is displayed, never executed. The language is a label, not
syntax highlighting. Drag a side handle to resize the block independently; for
blocks connected to arrows, use the corner handles to keep the connections intact.
For example, search `load balancer`, `loadbalancer`, `ELB`, `ALB`, or `NLB`
to find the corresponding AWS load-balancing icons.

The Kubernetes catalog uses the official architecture icons, with full names and
common aliases. These SVG icons insert as images; existing drawings and the
editable legacy icons in Excalidraw's native library are unchanged.

For personal use, import an AWS icon package downloaded from
[AWS Architecture Icons](https://aws.amazon.com/architecture/icons/):

```sh
node scripts/import-local-aws-icons.mjs "/path/to/Icon-package"
```

The imported files live in `public/local-aws-icons/`. The development server
can use them locally. Normal production builds exclude them by default; the
GitHub Pages workflow explicitly includes the AWS, Azure, and local brand icon
collections from `public/`, so updates appear after the change is merged to
`main` and the deployment completes. The Pages site is public; review the
applicable licenses and brand guidelines before publishing these collections.
To include AWS icons in a personal desktop build, use
`ITKDRAW_INCLUDE_LOCAL_AWS=1 npm run desktop:build:mac`; do not redistribute
that build without permission. The local AWS SVGs insert as images.
When the local collection is available, it replaces the legacy AWS entries in
the icon browser and the automatically loaded Excalidraw library. Builds without
the local package retain the legacy AWS entries.

For personal use, import an Azure icon package containing an `Icons` directory:

```sh
node scripts/import-local-azure-icons.mjs "/path/to/Azure_Public_Service_Icons"
```

The SVGs are stored in `public/local-azure-icons/`. They appear in the Azure
category and replace the legacy Microsoft Azure collection while available;
otherwise the legacy icons remain. Normal builds exclude these files.
Review the package's Microsoft terms before sharing a build containing them.

User-supplied ChatGPT, GitHub, Claude, GitHub Actions, Terraform, and Docker PNGs can be
kept in the `public/local-brand-icons/` directory. Its
`manifest.json` maps `chatgpt`, `github`, `claude`, `github-actions`,
`terraform`, and `docker` to PNG filenames in that directory. The supplied GitHub image already
contains its name, so it is inserted without an extra label. Other local images
receive an editable label. Existing board items are not changed.

Local brand images are excluded from normal builds. For a personal desktop
build containing all three local collections, run:

```sh
ITKDRAW_INCLUDE_LOCAL_AWS=1 ITKDRAW_INCLUDE_LOCAL_AZURE=1 ITKDRAW_INCLUDE_LOCAL_BRAND_ICONS=1 npm run desktop:build:mac
```

These local images are included in the GitHub Pages deployment. Review their
rights and brand guidelines before publishing them.

To add the local [Devicon](https://github.com/devicons/devicon) development SVGs,
run the following with the flattened `svg-icons` folder inside its Devicon checkout
(the parent must contain `devicon.json` and `LICENSE`):

```sh
node scripts/import-local-devicon-icons.mjs "/path/to/devicon/svg-icons"
```

Find them under **Icons → Development** or search by name, alias, or technology.
Different variants are identified in the picker without adding variant suffixes to inserted
labels; byte-identical SVGs for the same technology are shown once. The imported collection is Git-ignored and
excluded from normal builds; include it in a personal build with
`ITKDRAW_INCLUDE_LOCAL_DEVICON=1 npm run desktop:build:mac`. Devicon's MIT license
is copied with the files; check applicable brand and trademark guidelines before
redistributing logos.

Technology entries without verified artwork are labeled **Logo unavailable**
and insert a text label instead. The older collections are still available and
marked **Legacy**; their artwork has not been independently reviewed for
licensing. Duplicate names within a legacy category are shown once in the
custom browser; the original collections remain in Excalidraw's library.

Without local artwork, ChatGPT and Claude remain text-only entries, as do
GitHub Copilot and Visual Studio Code:
their respective [OpenAI](https://openai.com/brand/),
[Anthropic](https://www.anthropic.com/legal/trademark-guidelines),
[GitHub](https://brand.github.com/foundations/logo) and
[Visual Studio Code](https://code.visualstudio.com/brand) guidelines do not
establish permission to redistribute their logos in this app.

Newly inserted legacy artwork uses grouped Excalidraw shapes. Select the group
to change its fill or stroke; double-click to edit individual shapes. A
transparent group anchor preserves a single bounding shape for the artwork.
Group-wide fill or stroke changes also apply to that anchor; edit an individual
shape when you want to recolor just part of an icon.
Existing drawings are unchanged: icons previously inserted as images must be
inserted again to edit their shapes. Official SVG logos remain images and cannot
be recolored with Excalidraw's shape controls.

Use **Export** to save the current page as a high-quality JPEG (at least 2048
pixels on the longest side and normally 4×, limited to 8192 pixels per side
and 16 megapixels). **PDF · all pages** opens
the system print dialog: choose **Save as PDF** to include every page, including
blank pages. PDF pages use A4 landscape and preserve vector artwork and text
where supported by the print system; embedded images retain their source
resolution. JPEG and PDF exports preserve page backgrounds but do not include
the visual grid. Exports are flattened and are not editable board backups.

Use **Export → Download editable backup** to save a JSON backup of every page,
deleted page, saved template, and embedded image. Store copies separately from
the app. **Restore backup alongside current work** validates the file and adds
its pages, trash, and templates without replacing existing ones; conflicting names
are marked as imported. The restore writes pages and templates together. A backup
can contain private drawing content and embedded images, so share it only with
people you trust. It does not include separate local icon collections, favorites,
or recently used icons. Closing the app during an in-progress restore is not
recommended.

On desktop, **Export → Choose automatic backup folder** enables backups to a
folder you choose. The app backs up on opening and checks for changes every five
minutes while it is running, retaining the latest 20 automatic backup files in
that folder. Other files are left untouched. Errors are shown in the app; keep
separate copies as well. A close warning appears when changes are unsaved or a
save is in progress.

### Logo attribution and usage

- Kubernetes architecture icons are from the
  [Kubernetes community icon set](https://github.com/kubernetes/community/tree/b7bb7d7c98dbdd362c4c4a631c1c1046ff404617/icons),
  licensed under [Apache 2.0](public/third-party-licenses/kubernetes-community-apache-2.0.txt).
  They are unmodified. Kubernetes trademarks are subject to the
  [Linux Foundation trademark guidelines](https://www.linuxfoundation.org/legal/trademark-usage).
- Hugging Face's color icon is from [Lobe Icons](https://github.com/lobehub/lobe-icons),
  copyright 2023 LobeHub, under the [MIT license](public/third-party-licenses/lobe-icons.txt).
  Hugging Face provides [brand assets for use in projects](https://huggingface.co/brand);
  its name and marks belong to their owner.
- Jenkins artwork is by the [Jenkins project](https://www.jenkins.io/),
  [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). The original
  [logo.svg](https://get.jenkins.io/art/jenkins-logo/logo.svg) is unmodified.
  Attribution is required when displaying it, including in exported diagrams.
- Kubernetes, Helm, containerd, Prometheus and Argo artwork is taken unmodified from
  the [CNCF artwork repository](https://github.com/cncf/artwork/tree/61532d8121546117e3383c3c1654a22c9eec49a7/projects)
  under its [artwork terms](https://github.com/cncf/artwork/blob/61532d8121546117e3383c3c1654a22c9eec49a7/LICENSE.md)
  and the [Linux Foundation trademark guidelines](https://www.linuxfoundation.org/legal/trademark-usage).
  For Kubernetes, Helm, containerd and Prometheus, an official black or white
  variant is chosen when inserting, according to the canvas background; it does
  not change if the background changes later. Argo represents the project, not
  a distinct Argo CD logo.
- Tekton artwork is the unmodified color variant from the
  [Continuous Delivery Foundation artwork repository](https://github.com/cdfoundation/artwork/tree/3e748ca9cf9c3136a4a571f7655271b568c16a64/tekton/icon/color),
  under its [artwork terms](https://github.com/cdfoundation/artwork/blob/3e748ca9cf9c3136a4a571f7655271b568c16a64/LICENSE.md).

All marks belong to their respective owners; inclusion does not imply
affiliation or endorsement. Review each brand's current terms and attribution
requirements before redistributing exported diagrams. To add artwork, update
`src/technologyIcons.ts` only after verifying its license and usage terms.

Use **Canvas & grid** to choose a background preset or custom color for the
current page. This does not change the colors of existing drawings. Choose no
grid, visual dots, or Excalidraw's line grid with snapping. Snapping and the
native line grid are linked; selecting dots turns snapping off. Dots are a
visual overlay and can appear over drawings. Grid settings are saved per page.

## Requirements

- Node.js and npm
- Rust stable toolchain and macOS Xcode Command Line Tools to run/package Tauri

See the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for
platform setup.

For the Rust toolchain installed on this external SSD, set these variables in
each terminal used for desktop development:

```sh
export RUSTUP_HOME=/Volumes/ManojData/ITKDrawBoard/toolchain/rustup
export CARGO_HOME=/Volumes/ManojData/ITKDrawBoard/toolchain/cargo
export PATH="$CARGO_HOME/bin:$PATH"
```

## Development

```sh
npm install
npm run dev
```

To run the same frontend in the Tauri desktop window:

```sh
npm run desktop:dev
```

For the browser integration test, build to a separate directory and provide a
local Chrome or Chromium executable. The test starts its own loopback server and
temporary browser profile; it does not open your saved board.

```sh
npm run build -- --outDir /tmp/itkdraw-test-build
ITKDRAW_INTEGRATION_DIR=/tmp/itkdraw-test-build \
ITKDRAW_CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
npm run test:integration
```

Without both environment variables, the browser test is skipped.

## Build

```sh
npm run build
npm run desktop:build:mac
```

The Tauri build produces a macOS `.app` bundle and `.dmg` under
`src-tauri/target/release/bundle/`. Build output stays inside the project tree;
copy the app to `/Applications` when ready to install it.

Unsigned personal builds may trigger macOS Gatekeeper. For local use, open the
app using Finder's **Open** action and follow the macOS confirmation. Do not
disable Gatekeeper globally. Distribution outside personal use requires proper
code signing and notarization.

updated the code