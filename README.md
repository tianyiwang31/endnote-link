# Endnote link

Import saved PDF highlights from a local EndNote library into Obsidian. Each note contains **Authors, Journal, Date, DOI**, highlighted passages, and a **My notes** (“My notes”) section for your writing. Synchronization preserves everything from that heading onward. Filenames use article titles, without internal record numbers.

**Pre-release: not yet listed in the Obsidian Community directory.** Desktop only. The initial interface is in Chinese. Tested with macOS and EndNote 20; other EndNote versions and operating systems remain unverified. It reads EndNote's local SQLite storage, an undocumented format that may change. EndNote Online and mobile vaults are unsupported.

## Install

Download `main.js` and `manifest.json` from a release into `<vault>/.obsidian/plugins/endnote-link/`, then enable the plugin. Community installation will become available after directory review and publication.

### Required local tools

- Python **3.9+**, including the standard-library `sqlite3` module. Install Python yourself if needed; current macOS does not necessarily include it.
- A compatible [pdfannots2json executable](https://github.com/mgmeyers/pdfannots2json/releases) for your operating system and CPU. Download/install it manually and allow it to run according to your operating system's normal security controls. Configure its full executable path in settings. An existing installation may be reused.

The plugin **does not download, install, or update these tools**. The third-party extractor is not bundled and has its own AGPL-3.0 license and dependencies; see [its project](https://github.com/mgmeyers/pdfannots2json).

## Use

1. Set the full path to your `.enl` library; the matching `.Data` folder must remain beside it. Keep your normal EndNote backups.
2. Set Python and extractor paths and a note folder inside the vault. Run **检查连接** (Check connection).
3. Highlight text in EndNote's PDF reader and **save the PDF**.
4. Use the highlighter ribbon or the command to choose a reference. Use **同步全部已标注 PDF 和已有笔记** to synchronize all highlighted PDFs and tracked notes.
5. Write below **My notes** in Obsidian. Keep exactly one such level-two heading. Text above it is generated and replaced on sync. Additional custom properties are preserved.
6. Optionally enable synchronization on startup or when returning to Obsidian; both are off initially.

A PDF error preserves the original note. Missing PDFs are not downloaded. Scanned text without selectable text, drawings, and image annotations are not converted. Sticky-note comments alone are not displayed; this minimal format displays extracted highlighted text. Optional PDF copies are off initially.

## Privacy and file access

No accounts, telemetry, network requests, or paid service are used by this plugin. It starts your configured Python and PDF extractor as local subprocesses. It reads the selected EndNote database and linked PDFs **outside the vault**, using read-only SQLite access, and does not edit EndNote or its PDFs.

It writes literature notes into the selected vault folder. Metadata mappings, extracted-text caches (which may contain private passages and file paths), and pre-update note backups are stored in the plugin's local folder. Optional PDF copying writes a copy into the vault. Your vault sync provider may upload these files; exclude them if needed. Do not publish `data.json`, caches, backups, or personal libraries.

Keep the plugin's `data.json` when moving a vault: it maps references to notes. Renaming a note inside Obsidian updates this mapping. Removing the mapping can cause a later sync to create another note. Moving the EndNote library changes its library identifier. Only one library is configured at a time.

## Development

Build: `python3 scripts/build.py` (no package manager required). For official lint checks, install development dependencies with `pnpm install`, then run `pnpm lint`.

Test: `node --test tests/notes.test.cjs` and `python3 -m unittest discover -s tests -p 'test_*.py'`.

`main.js` is generated from readable `src/main.cjs`, `src/notes.cjs`, and `src/bridge.py`. The Python source is embedded because community installation downloads only standard plugin assets. No external Python packages are required. Synthetic tests contain no personal bibliography.

## License and affiliation

MIT for this repository's code. The separately installed PDF extractor is not covered by this license. This project is independent and is not affiliated with or endorsed by Clarivate EndNote or Obsidian.

## 中文

笔记保留文献信息、高亮段落和“My notes”；你手动写在“My notes”下面的内容会保留。先自行安装 Python 3.9+ 与 pdfannots2json，再配置文献库和工具路径。请先在 EndNote 保存 PDF。插件仅在本地读取，不修改文献库，不联网；自动同步默认关闭。当前公开版尚未进入社区目录。
